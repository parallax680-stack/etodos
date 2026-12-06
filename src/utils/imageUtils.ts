export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export interface PreparedQuestionImage {
  mimeType: AllowedImageMime;
  data: string; // pure base64 without data: prefix
  previewUrl: string;
  fileName: string;
}

const ALLOWED_MIMES: ReadonlySet<string> = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const MAX_DIMENSION = 1600;
const MAX_RAW_FILE_BYTES = 12 * 1024 * 1024; // 12 MB before resize

export async function prepareQuestionImage(file: File): Promise<PreparedQuestionImage> {
  if (!ALLOWED_MIMES.has(file.type)) {
    throw new Error('Yalnızca JPG, PNG veya WEBP formatında soru fotoğrafı yükleyebilirsin.');
  }
  if (file.size > MAX_RAW_FILE_BYTES) {
    throw new Error('Görsel boyutu çok büyük (en fazla 12 MB).');
  }

  const previewUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Görsel okunamadı.'));
      el.src = previewUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height, 1));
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

    const outMime: AllowedImageMime = file.type === 'image/png' && file.size < 900_000 ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMime, 0.85);
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) {
      throw new Error('Görsel kodlanamadı.');
    }

    return {
      mimeType: outMime,
      data: dataUrl.slice(commaIdx + 1),
      previewUrl,
      fileName: file.name,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}
