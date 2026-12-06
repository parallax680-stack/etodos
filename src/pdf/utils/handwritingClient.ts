import type { NormalizedPoint, NormalizedRect } from '../types/models';
import { computeStrokesBoundingBox, smoothStrokePoints } from './studyLogic';
import { buildAiHeaders, hasUserGeminiApiKey, NO_USER_API_KEY_MESSAGE } from './aiSettingsClient';

export interface DraftHandwritingStroke {
  points: NormalizedPoint[];
}

/**
 * Renders ONLY the user's handwritten strokes (never the PDF page) onto a clean
 * high-contrast white PNG with generous padding so handwriting OCR reads messy
 * mouse or finger writing accurately and keeps payload tiny.
 */
export function renderHandwritingStrokesToPng(
  strokes: DraftHandwritingStroke[],
  pageWidthPx: number,
  pageHeightPx: number
): { base64: string; bbox: NormalizedRect } | null {
  const bbox = computeStrokesBoundingBox(strokes);
  if (!bbox) return null;

  const safeW = Math.max(200, pageWidthPx);
  const safeH = Math.max(200, pageHeightPx);

  const rawPxW = Math.max(48, bbox.w * safeW);
  const rawPxH = Math.max(36, bbox.h * safeH);

  // Normalize canvas scale so tiny or huge scribbles always render clearly (~120-880px)
  const targetScale = Math.max(
    1.2,
    Math.min(3.0, 560 / Math.max(rawPxW, rawPxH * 1.4))
  );
  const pad = 34;
  const canvasW = Math.min(960, Math.max(160, Math.ceil(rawPxW * targetScale + pad * 2)));
  const canvasH = Math.min(640, Math.max(110, Math.ceil(rawPxH * targetScale + pad * 2)));

  const drawW = canvasW - pad * 2;
  const drawH = canvasH - pad * 2;
  const fitScale = Math.min(drawW / rawPxW, drawH / rawPxH);
  const offsetX = pad + (drawW - rawPxW * fitScale) / 2;
  const offsetY = pad + (drawH - rawPxH * fitScale) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.strokeStyle = '#0f172a';
  ctx.fillStyle = '#0f172a';
  ctx.lineWidth = Math.max(3.2, Math.min(5.5, fitScale * 2.6));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const s of strokes) {
    const pts = smoothStrokePoints(s.points);
    if (pts.length === 0) continue;
    const toCanvas = (pt: NormalizedPoint) => ({
      x: offsetX + (pt.x - bbox.x) * safeW * fitScale,
      y: offsetY + (pt.y - bbox.y) * safeH * fitScale,
    });

    if (pts.length === 1) {
      const p = toCanvas(pts[0]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, ctx.lineWidth * 0.65, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }

    const first = toCanvas(pts[0]);
    ctx.beginPath();
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < pts.length - 1; i++) {
      const curr = toCanvas(pts[i]);
      const next = toCanvas(pts[i + 1]);
      const midX = (curr.x + next.x) / 2;
      const midY = (curr.y + next.y) / 2;
      ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
    }
    const last = toCanvas(pts[pts.length - 1]);
    ctx.lineTo(last.x, last.y);
    ctx.stroke();
  }

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  canvas.width = 0;
  canvas.height = 0;
  return { base64, bbox };
}

export async function recognizeHandwritingStrokes(
  strokes: DraftHandwritingStroke[],
  pageWidthPx: number,
  pageHeightPx: number,
  subject?: string
): Promise<{ text: string; bbox: NormalizedRect }> {
  const rendered = renderHandwritingStrokesToPng(strokes, pageWidthPx, pageHeightPx);
  if (!rendered) {
    throw new Error('Düzeltilecek el yazısı bulunamadı.');
  }

  if (!hasUserGeminiApiKey()) {
    throw new Error(NO_USER_API_KEY_MESSAGE);
  }

  const res = await fetch('/api/handwriting/recognize', {
    method: 'POST',
    headers: buildAiHeaders(),
    body: JSON.stringify({
      imageBase64: rendered.base64,
      subject: subject || '',
    }),
  });

  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) {
    throw new Error(data.error || 'El yazısı düzeltme servisi yanıt vermedi.');
  }

  return {
    text: (data.text || '').trim(),
    bbox: rendered.bbox,
  };
}
