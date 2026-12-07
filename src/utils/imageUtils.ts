export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PreparedQuestionImage {
  mimeType: AllowedImageMime;
  data: string; // pure base64 without data: prefix
  previewUrl: string;
  fileName: string;
  width: number;
  height: number;
  approxBytes: number;
}

export interface PrepareImageOptions {
  /** Max longest side in pixels before downscaling (default 1500) */
  maxDimension?: number;
  /** Prefer compact WebP/JPEG encoding for persistent note storage */
  preferCompactWebp?: boolean;
  /** Target max base64 string length (default 430_000 for persistent cloud-safe images) */
  maxBase64Length?: number;
}

const ALLOWED_MIMES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const DEFAULT_MAX_DIMENSION = 1600;
const MAX_RAW_FILE_BYTES = 15 * 1024 * 1024; // 15 MB before client-side resize/compression

export function buildImageDataUrl(mimeType: AllowedImageMime, base64Data: string): string {
  return `data:${mimeType};base64,${base64Data}`;
}

export function extractClipboardImageFiles(
  clipboardData: DataTransfer | null | undefined
): File[] {
  if (!clipboardData) return [];
  const files: File[] = [];
  if (clipboardData.items) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) files.push(file);
      }
    }
  }
  if (files.length === 0 && clipboardData.files) {
    for (const f of Array.from(clipboardData.files)) {
      if (f.type.startsWith('image/')) files.push(f);
    }
  }
  return files;
}

function encodeCanvasBest(
  img: HTMLImageElement,
  targetMaxDim: number,
  mime: AllowedImageMime,
  quality: number
): { mimeType: AllowedImageMime; data: string; width: number; height: number } {
  const scale = Math.min(1, targetMaxDim / Math.max(img.width, img.height, 1));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Görsel işlenemedi.');
  }
  ctx.drawImage(img, 0, 0, width, height);

  let dataUrl = canvas.toDataURL(mime, quality);
  let actualMime: AllowedImageMime = mime;
  // Browsers without WebP encoding support fall back to image/png; switch to JPEG for compact size
  if (mime === 'image/webp' && !dataUrl.startsWith('data:image/webp')) {
    actualMime = 'image/jpeg';
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) {
    throw new Error('Görsel kodlanamadı.');
  }

  return {
    mimeType: actualMime,
    data: dataUrl.slice(commaIdx + 1),
    width,
    height,
  };
}

export async function prepareImageFile(
  file: File,
  options: PrepareImageOptions = {}
): Promise<PreparedQuestionImage> {
  if (!ALLOWED_MIMES.has(file.type)) {
    throw new Error('Yalnızca JPG, PNG veya WEBP formatında görsel yükleyebilirsin.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Görsel boyutu çok büyük (en fazla 15 MB).');
  }

  const maxDimension = options.maxDimension ?? DEFAULT_MAX_DIMENSION;
  const preferCompactWebp = options.preferCompactWebp ?? false;
  const maxBase64Length = options.maxBase64Length ?? (preferCompactWebp ? 420_000 : 1_800_000);

  const previewUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Görsel okunamadı.'));
      el.src = previewUrl;
    });

    const preferredMime: AllowedImageMime = preferCompactWebp
      ? file.type === 'image/png' && file.size < 320_000
        ? 'image/png'
        : 'image/webp'
      : file.type === 'image/png' && file.size < 900_000
      ? 'image/png'
      : 'image/jpeg';

    const attempts: Array<{ dim: number; mime: AllowedImageMime; q: number }> = [
      { dim: maxDimension, mime: preferredMime, q: preferCompactWebp ? 0.82 : 0.85 },
      { dim: Math.min(maxDimension, 1280), mime: 'image/webp', q: 0.74 },
      { dim: Math.min(maxDimension, 1080), mime: 'image/jpeg', q: 0.68 },
      { dim: Math.min(maxDimension, 900), mime: 'image/jpeg', q: 0.58 },
    ];

    let best = encodeCanvasBest(img, attempts[0].dim, attempts[0].mime, attempts[0].q);
    for (let i = 1; i < attempts.length && best.data.length > maxBase64Length; i += 1) {
      best = encodeCanvasBest(img, attempts[i].dim, attempts[i].mime, attempts[i].q);
    }

    return {
      mimeType: best.mimeType,
      data: best.data,
      previewUrl,
      fileName: file.name || `not-${Date.now()}.webp`,
      width: best.width,
      height: best.height,
      approxBytes: Math.round((best.data.length * 3) / 4),
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}

export async function prepareQuestionImage(file: File): Promise<PreparedQuestionImage> {
  return prepareImageFile(file, { maxDimension: 1600, preferCompactWebp: false });
}

export async function prepareNotePhotoImage(file: File): Promise<PreparedQuestionImage> {
  return prepareImageFile(file, {
    maxDimension: 1500,
    preferCompactWebp: true,
    maxBase64Length: 420_000,
  });
}
