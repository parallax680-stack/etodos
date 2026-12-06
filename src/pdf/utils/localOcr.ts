import { createWorker, OEM, type Worker } from 'tesseract.js';
import { cleanLocalOcrText } from './studyLogic';

let workerPromise: Promise<Worker> | null = null;
let activeWorker: Worker | null = null;

function getAssetBaseOrigin(): string {
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin;
  }
  return '';
}

/**
 * Lazily initializes and reuses a single local WebAssembly Turkish OCR worker.
 * Serves worker, WASM core, and compact Turkish LSTM language model directly
 * from our own origin (/ocr/*) so scanned PDF search has zero cloud quota limits
 * and works reliably offline.
 */
export async function getLocalTurkishOcrWorker(): Promise<Worker> {
  if (activeWorker) return activeWorker;
  if (!workerPromise) {
    const origin = getAssetBaseOrigin();
    workerPromise = createWorker('tur', OEM.LSTM_ONLY, {
      workerPath: `${origin}/ocr/worker/worker.min.js`,
      corePath: `${origin}/ocr/core`,
      langPath: `${origin}/ocr/lang`,
      workerBlobURL: false,
      gzip: true,
      cacheMethod: 'write',
      errorHandler: (err) => {
        console.warn('Yerel OCR işçi uyarısı:', err);
      },
    })
      .then((worker) => {
        activeWorker = worker;
        return worker;
      })
      .catch((err) => {
        workerPromise = null;
        activeWorker = null;
        throw err;
      });
  }
  return workerPromise;
}

/**
 * Runs local client-side Turkish OCR on an already-rendered PDF page canvas.
 * Throws AbortError if cancelled via AbortSignal before/during recognition.
 */
export async function recognizePageCanvasLocally(
  canvas: HTMLCanvasElement,
  signal?: AbortSignal
): Promise<string> {
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const worker = await getLocalTurkishOcrWorker();
  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const result = await worker.recognize(
    canvas,
    {},
    {
      text: true,
      blocks: false,
      layoutBlocks: false,
      hocr: false,
      tsv: false,
      box: false,
      unlv: false,
      osd: false,
      pdf: false,
      imageColor: false,
      imageGrey: false,
      imageBinary: false,
      debug: false,
    }
  );

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  return cleanLocalOcrText(result.data?.text ?? '');
}

export async function terminateLocalTurkishOcrWorker(): Promise<void> {
  const pending = workerPromise;
  const current = activeWorker;
  workerPromise = null;
  activeWorker = null;

  try {
    const worker = current ?? (pending ? await pending.catch(() => null) : null);
    if (worker) {
      await worker.terminate();
    }
  } catch {
    // ignore cleanup errors
  }
}
