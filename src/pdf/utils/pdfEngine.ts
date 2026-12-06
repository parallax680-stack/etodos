import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { NormalizedRect } from '../types/models';
import {
  computeEffectivePageRotation,
  detectAutoUprightRotation,
  detectQuestionOptionHotspots,
  findMatchesInPageTexts,
  type DetectedOptionHotspot,
  type PositionedTextItem,
  type TextOrientationSample,
} from './studyLogic';
import { recognizePageCanvasLocally } from './localOcr';
import { buildAiHeaders, hasUserGeminiApiKey, NO_USER_API_KEY_MESSAGE } from './aiSettingsClient';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type { PDFDocumentProxy };

export class PdfPasswordRequiredError extends Error {
  incorrect: boolean;
  constructor(incorrect = false) {
    super(incorrect ? 'Girilen PDF parolası hatalı.' : 'Bu PDF dosyası parola korumalı.');
    this.name = 'PdfPasswordRequiredError';
    this.incorrect = incorrect;
  }
}

export interface LoadedPdfHandle {
  doc: PDFDocumentProxy;
  destroy: () => Promise<void>;
}

// Priority-ordered render scheduler: prevents simultaneous multi-page render storms
// from starving the single PDF.js worker or exhausting mobile GPU canvas memory.
interface QueuedRenderJob {
  id: number;
  priority: number;
  cancelled: boolean;
  start: () => void;
}

let nextRenderJobId = 1;
let activeRenderJobs = 0;
const renderJobQueue: QueuedRenderJob[] = [];

function getMaxConcurrentPageRenders(): number {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 1;
  }
  return 2;
}

function pumpRenderQueue(): void {
  const limit = getMaxConcurrentPageRenders();
  while (activeRenderJobs < limit && renderJobQueue.length > 0) {
    renderJobQueue.sort((a, b) => a.priority - b.priority || a.id - b.id);
    const next = renderJobQueue.shift();
    if (!next || next.cancelled) continue;
    activeRenderJobs++;
    next.start();
  }
}

export function acquirePdfRenderSlot(priority: number): {
  promise: Promise<() => void>;
  cancel: () => void;
} {
  let job: QueuedRenderJob | null = null;
  let released = false;

  const release = () => {
    if (released) return;
    released = true;
    activeRenderJobs = Math.max(0, activeRenderJobs - 1);
    pumpRenderQueue();
  };

  const promise = new Promise<() => void>((resolve, reject) => {
    job = {
      id: nextRenderJobId++,
      priority,
      cancelled: false,
      start: () => {
        if (job?.cancelled) {
          release();
          reject(Object.assign(new Error('Render queue cancelled'), { name: 'RenderingCancelledException' }));
          return;
        }
        resolve(release);
      },
    };
    renderJobQueue.push(job);
    pumpRenderQueue();
  });

  return {
    promise,
    cancel: () => {
      if (!job || job.cancelled) return;
      job.cancelled = true;
      const idx = renderJobQueue.indexOf(job);
      if (idx !== -1) {
        renderJobQueue.splice(idx, 1);
      }
    },
  };
}

export async function loadPdfDocumentFromBlob(
  blob: Blob,
  password?: string
): Promise<LoadedPdfHandle> {
  const data = await blob.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(data),
    password,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
    wasmUrl: '/pdfjs/wasm/',
    iccUrl: '/pdfjs/iccs/',
    useSystemFonts: true,
    isOffscreenCanvasSupported: false,
    disableAutoFetch: false,
    disableStream: false,
  });

  try {
    const doc = await loadingTask.promise;
    return {
      doc,
      destroy: async () => {
        try {
          if (typeof doc.cleanup === 'function') {
            await doc.cleanup();
          }
        } catch {
          // ignore
        }
        try {
          if (typeof loadingTask.destroy === 'function') {
            await loadingTask.destroy();
          }
        } catch {
          // ignore
        }
      },
    };
  } catch (err) {
    const maybe = err as { name?: string; code?: number };
    if (maybe?.name === 'PasswordException') {
      // code === 2 means incorrect password, code === 1 means password needed
      throw new PdfPasswordRequiredError(maybe.code === 2);
    }
    throw err;
  }
}

export async function inspectPdfPageCount(blob: Blob, password?: string): Promise<number> {
  const handle = await loadPdfDocumentFromBlob(blob, password);
  const count = handle.doc.numPages;
  await handle.destroy();
  return count;
}

export async function extractPageText(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number
): Promise<string> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  const content = await page.getTextContent();
  const parts = content.items
    .map((item) => ('str' in item ? item.str : ''))
    .filter(Boolean);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

const autoUprightCache = new WeakMap<PDFDocumentProxy, Map<number, number>>();

/**
 * Inspects a page's text layer orientation (after respecting its intrinsic PDF /Rotate)
 * and caches any automatic 90°/180°/270° upright correction needed so upside-down or
 * sideways pages open right-side-up automatically.
 */
export async function getAutoUprightCorrection(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number
): Promise<number> {
  let docMap = autoUprightCache.get(pdfDoc);
  if (!docMap) {
    docMap = new Map();
    autoUprightCache.set(pdfDoc, docMap);
  }
  const cached = docMap.get(pageNumber);
  if (cached !== undefined) return cached;

  try {
    const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
    const page = await pdfDoc.getPage(safePage);
    const intrinsicRotate = computeEffectivePageRotation(page.rotate, 0);
    const baseViewport = page.getViewport({ scale: 1, rotation: intrinsicRotate });
    const textContent = await page.getTextContent();
    const samples: TextOrientationSample[] = [];
    for (const raw of textContent.items) {
      if ('str' in raw && raw.str && Array.isArray(raw.transform) && raw.transform.length >= 4) {
        samples.push({ str: raw.str, transform: raw.transform });
      }
    }
    const correction = detectAutoUprightRotation(baseViewport.transform, samples);
    docMap.set(pageNumber, correction);
    return correction;
  } catch {
    docMap.set(pageNumber, 0);
    return 0;
  }
}

export async function extractPageOptionHotspots(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  rotation = 0,
  questionRange?: { start: number; end: number }
): Promise<DetectedOptionHotspot[]> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  const autoCorrection = await getAutoUprightCorrection(pdfDoc, safePage);
  const effectiveRotation = computeEffectivePageRotation(page.rotate, rotation + autoCorrection);
  const viewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
  const content = await page.getTextContent();
  const positioned: PositionedTextItem[] = [];

  for (const raw of content.items) {
    if (!('str' in raw) || !raw.str || !raw.str.trim()) continue;
    const tr = raw.transform;
    if (!Array.isArray(tr) || tr.length < 6) continue;
    const [vx, vy] = viewport.convertToViewportPoint(tr[4], tr[5]);
    const fontHeight = Math.max(9, Math.hypot(tr[2], tr[3]) || raw.height || 12);
    const rawW = typeof raw.width === 'number' && raw.width > 0 ? raw.width : fontHeight * raw.str.length * 0.52;

    const x = vx / Math.max(1, viewport.width);
    const y = (vy - fontHeight * 0.82) / Math.max(1, viewport.height);
    const w = rawW / Math.max(1, viewport.width);
    const h = fontHeight / Math.max(1, viewport.height);

    positioned.push({ str: raw.str, x, y, w, h });
  }

  return detectQuestionOptionHotspots(positioned, questionRange);
}

export interface PdfSearchMatch {
  page: number;
  snippet: string;
  countOnPage: number;
}

export interface PdfSearchResult {
  matches: PdfSearchMatch[];
  hasTextLayer: boolean;
}

const nativeTextCache = new WeakMap<PDFDocumentProxy, { texts: Map<number, string>; hasTextLayer: boolean }>();

export async function extractAllNativePageTexts(
  pdfDoc: PDFDocumentProxy
): Promise<{ texts: Map<number, string>; hasTextLayer: boolean }> {
  const existing = nativeTextCache.get(pdfDoc);
  if (existing) return existing;

  const texts = new Map<number, string>();
  let extractedChars = 0;

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const text = await extractPageText(pdfDoc, p);
    extractedChars += text.length;
    if (text) {
      texts.set(p, text);
    }
  }

  const record = {
    texts,
    hasTextLayer: extractedChars >= 12,
  };
  nativeTextCache.set(pdfDoc, record);
  return record;
}

export async function searchPdfText(
  pdfDoc: PDFDocumentProxy,
  query: string,
  cachedOcrTexts?: ReadonlyMap<number, string>
): Promise<PdfSearchResult> {
  if (!query.trim()) return { matches: [], hasTextLayer: true };

  const native = await extractAllNativePageTexts(pdfDoc);
  const combined = new Map<number, string>();

  for (let p = 1; p <= pdfDoc.numPages; p++) {
    const nativeText = native.texts.get(p);
    if (nativeText && nativeText.trim()) {
      combined.set(p, nativeText);
    } else if (cachedOcrTexts) {
      const ocrText = cachedOcrTexts.get(p);
      if (ocrText && ocrText.trim()) {
        combined.set(p, ocrText);
      }
    }
  }

  return {
    matches: findMatchesInPageTexts(combined, query),
    hasTextLayer: native.hasTextLayer,
  };
}

export async function ocrPdfPagesBatch(
  pdfDoc: PDFDocumentProxy,
  pageNumbers: number[],
  getExtraRotation: (page: number) => number,
  signal?: AbortSignal
): Promise<Array<{ page: number; text: string }>> {
  const rendered: Array<{ page: number; imageBase64: string }> = [];
  for (const pageNum of pageNumbers) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    const imageBase64 = await renderPageToPngBase64(pdfDoc, pageNum, getExtraRotation(pageNum), 1024);
    if (imageBase64) {
      rendered.push({ page: pageNum, imageBase64 });
    }
  }

  if (rendered.length === 0) return [];
  if (!hasUserGeminiApiKey()) {
    throw new Error(NO_USER_API_KEY_MESSAGE);
  }

  const response = await fetch('/api/pdf/ocr-pages', {
    method: 'POST',
    headers: buildAiHeaders(),
    body: JSON.stringify({ pages: rendered }),
    signal,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    pages?: Array<{ page: number; text: string }>;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(payload.error || 'Taranmış PDF sayfaları okunamadı.');
  }

  return Array.isArray(payload.pages) ? payload.pages : [];
}

/**
 * Renders a PDF page to a crisp offscreen white-backed canvas tuned for local Tesseract LSTM OCR.
 * Caller MUST zero out canvas.width/height after recognition to release mobile GPU memory.
 */
export async function renderPageToOcrCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  rotation = 0,
  targetWidth = 1400
): Promise<HTMLCanvasElement | null> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  try {
    const autoCorrection = await getAutoUprightCorrection(pdfDoc, safePage);
    const effectiveRotation = computeEffectivePageRotation(page.rotate, rotation + autoCorrection);
    const baseVp = page.getViewport({ scale: 1, rotation: effectiveRotation });
    const scale = Math.min(2.5, Math.max(1.5, targetWidth / Math.max(1, baseVp.width)));
    const viewport = page.getViewport({ scale, rotation: effectiveRotation });

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      canvas.width = 0;
      canvas.height = 0;
      return null;
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas;
  } finally {
    page.cleanup();
  }
}

/**
 * Runs 100% local client-side Turkish WebAssembly OCR on a single scanned PDF page.
 * Zero server/API rate limits, works offline, and immediately frees canvas memory.
 */
export async function ocrSinglePageLocally(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  extraRotation = 0,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
  const canvas = await renderPageToOcrCanvas(pdfDoc, pageNumber, extraRotation, 1400);
  if (!canvas) return '';
  try {
    return await recognizePageCanvasLocally(canvas, signal);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Renders a normalized 0-1 bounding box crop from a local PDF page onto a canvas.
 * Used by Yanlış Defteri & Snapshot tool.
 */
export async function renderCroppedRegionToCanvas(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  rect: NormalizedRect,
  targetCanvas: HTMLCanvasElement,
  renderScale = 1.8,
  rotation = 0
): Promise<void> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  const autoCorrection = await getAutoUprightCorrection(pdfDoc, safePage);
  const effectiveRotation = computeEffectivePageRotation(page.rotate, rotation + autoCorrection);
  const viewport = page.getViewport({ scale: renderScale, rotation: effectiveRotation });

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = Math.ceil(viewport.width);
  fullCanvas.height = Math.ceil(viewport.height);
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) return;

  await page.render({
    canvas: fullCanvas,
    canvasContext: fullCtx,
    viewport,
  }).promise;

  const sx = Math.max(0, Math.floor(rect.x * fullCanvas.width));
  const sy = Math.max(0, Math.floor(rect.y * fullCanvas.height));
  const sw = Math.max(24, Math.min(fullCanvas.width - sx, Math.ceil(rect.w * fullCanvas.width)));
  const sh = Math.max(24, Math.min(fullCanvas.height - sy, Math.ceil(rect.h * fullCanvas.height)));

  targetCanvas.width = sw;
  targetCanvas.height = sh;
  const ctx = targetCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
  }

  fullCanvas.width = 0;
  fullCanvas.height = 0;
  page.cleanup();
}

export async function renderSnapshotPngBlob(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  rect: NormalizedRect,
  rotation = 0
): Promise<{ blob: Blob; dataUrl: string }> {
  const canvas = document.createElement('canvas');
  await renderCroppedRegionToCanvas(pdfDoc, pageNumber, rect, canvas, 2.2, rotation);
  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG oluşturulamadı'))), 'image/png');
  });
  canvas.width = 0;
  canvas.height = 0;
  return { blob, dataUrl };
}

export async function renderPageToPngBase64(
  pdfDoc: PDFDocumentProxy,
  pageNumber: number,
  rotation = 0,
  maxWidth = 1280
): Promise<string> {
  const safePage = Math.max(1, Math.min(pdfDoc.numPages, pageNumber));
  const page = await pdfDoc.getPage(safePage);
  try {
    const autoCorrection = await getAutoUprightCorrection(pdfDoc, safePage);
    const effectiveRotation = computeEffectivePageRotation(page.rotate, rotation + autoCorrection);
    const baseVp = page.getViewport({ scale: 1, rotation: effectiveRotation });
    const scale = Math.min(2, Math.max(1, maxWidth / Math.max(1, baseVp.width)));
    const viewport = page.getViewport({ scale, rotation: effectiveRotation });

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
    canvas.width = 0;
    canvas.height = 0;
    return dataUrl;
  } finally {
    page.cleanup();
  }
}

