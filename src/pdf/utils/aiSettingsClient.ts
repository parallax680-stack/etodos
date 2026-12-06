export type AiThinkingPreference = 'auto' | 'low' | 'medium' | 'high';

export interface AiModelsCheckResult {
  ok: boolean;
  count: number;
  models: string[];
  defaultModel: string;
  message?: string;
}

const USER_GEMINI_API_KEY_STORAGE = 'ales_ags_kokpit_user_gemini_api_key_v1';
const LEGACY_PDF_GEMINI_API_KEY_STORAGE = 'calisma_defteri_gemini_api_key_v1';
const USER_GEMINI_MODEL_STORAGE = 'calisma_defteri_gemini_model_v1';
const USER_THINKING_LEVEL_STORAGE = 'ales_ags_kokpit_thinking_level_v1';
const LEGACY_PDF_THINKING_LEVEL_STORAGE = 'calisma_defteri_thinking_level_v1';

export const DEFAULT_AI_MODEL = 'gemini-3.6-flash';

export const QUICK_AI_MODEL_PRESETS = [
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
];

export const NO_USER_API_KEY_MESSAGE =
  'Henüz kişisel Gemini API anahtarını girmedin. Kendi API anahtarını (AQ... veya AIza...) girdiğinde Yapay Zeka Öğretmen tüm soruları çözer.';

export function getUserGeminiApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const primary = (window.localStorage.getItem(USER_GEMINI_API_KEY_STORAGE) ?? '').trim();
    if (primary) return primary;
    const legacy = (window.localStorage.getItem(LEGACY_PDF_GEMINI_API_KEY_STORAGE) ?? '').trim();
    if (legacy) {
      window.localStorage.setItem(USER_GEMINI_API_KEY_STORAGE, legacy);
    }
    return legacy;
  } catch {
    return '';
  }
}

export function setUserGeminiApiKey(apiKey: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = apiKey.trim();
  try {
    if (!trimmed) {
      window.localStorage.removeItem(USER_GEMINI_API_KEY_STORAGE);
      window.localStorage.removeItem(LEGACY_PDF_GEMINI_API_KEY_STORAGE);
    } else {
      window.localStorage.setItem(USER_GEMINI_API_KEY_STORAGE, trimmed);
      window.localStorage.setItem(LEGACY_PDF_GEMINI_API_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearUserGeminiApiKey(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_GEMINI_API_KEY_STORAGE);
    window.localStorage.removeItem(LEGACY_PDF_GEMINI_API_KEY_STORAGE);
  } catch {
    // ignore storage errors
  }
}

export function hasUserGeminiApiKey(): boolean {
  return getUserGeminiApiKey().length >= 15;
}

export function getPreferredAiModel(): string {
  if (typeof window === 'undefined') return DEFAULT_AI_MODEL;
  try {
    const raw = (window.localStorage.getItem(USER_GEMINI_MODEL_STORAGE) ?? '').trim();
    return raw || DEFAULT_AI_MODEL;
  } catch {
    return DEFAULT_AI_MODEL;
  }
}

export function setPreferredAiModel(model: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = model.trim();
  try {
    if (!trimmed) {
      window.localStorage.removeItem(USER_GEMINI_MODEL_STORAGE);
    } else {
      window.localStorage.setItem(USER_GEMINI_MODEL_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export function getAiThinkingPreference(): AiThinkingPreference {
  if (typeof window === 'undefined') return 'auto';
  try {
    const val = (
      window.localStorage.getItem(USER_THINKING_LEVEL_STORAGE) ??
      window.localStorage.getItem(LEGACY_PDF_THINKING_LEVEL_STORAGE) ??
      'auto'
    )
      .trim()
      .toLowerCase();
    if (val === 'low' || val === 'medium' || val === 'high' || val === 'auto') {
      return val;
    }
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function setAiThinkingPreference(level: AiThinkingPreference): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_THINKING_LEVEL_STORAGE, level);
    window.localStorage.setItem(LEGACY_PDF_THINKING_LEVEL_STORAGE, level);
  } catch {
    // ignore storage errors
  }
}

export function buildAiHeaders(overrideKey?: string, overrideModel?: string): Record<string, string> {
  const apiKey = (overrideKey ?? getUserGeminiApiKey()).trim();
  const model = (overrideModel ?? getPreferredAiModel()).trim() || DEFAULT_AI_MODEL;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-gemini-model': model,
    'x-gemini-thinking': getAiThinkingPreference(),
  };
  if (apiKey) {
    headers['x-gemini-api-key'] = apiKey;
  }
  return headers;
}

export async function copyImageDataUrlToClipboard(dataUrl: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard || typeof ClipboardItem === 'undefined') {
      return false;
    }
    const res = await fetch(dataUrl);
    const rawBlob = await res.blob();
    const pngBlob =
      rawBlob.type === 'image/png'
        ? rawBlob
        : await new Promise<Blob>((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              const canvas = document.createElement('canvas');
              canvas.width = img.width || 1;
              canvas.height = img.height || 1;
              const ctx = canvas.getContext('2d');
              if (!ctx) return reject(new Error('Canvas unavailable'));
              ctx.drawImage(img, 0, 0);
              canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
            };
            img.onerror = () => reject(new Error('Image load failed'));
            img.src = dataUrl;
          });
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    return true;
  } catch {
    return false;
  }
}

export async function openInGoogleAiMode(
  imageDataUrl: string | null | undefined,
  query: string
): Promise<'extension' | 'clipboard' | 'opened'> {
  const hasExt =
    typeof document !== 'undefined' &&
    document.documentElement.dataset.calismadefteriExt === '1';

  if (hasExt && typeof window !== 'undefined') {
    window.postMessage(
      {
        type: 'CALISMADEFTERI_GOOGLE_AI_SEARCH',
        imageDataUrl: imageDataUrl ?? '',
        query,
      },
      window.location.origin
    );
    return 'extension';
  }

  const copied = imageDataUrl ? await copyImageDataUrlToClipboard(imageDataUrl) : false;
  if (typeof window !== 'undefined') {
    window.open(
      `https://www.google.com/search?udm=50&q=${encodeURIComponent(query)}`,
      '_blank',
      'noopener,noreferrer'
    );
  }
  return copied ? 'clipboard' : 'opened';
}

export interface SimilarQuestionOption {
  letter: string;
  text: string;
}

export interface SimilarQuestionData {
  questionText: string;
  diagramSvg?: string;
  options: SimilarQuestionOption[];
  correctLetter: string;
  explanation: string;
}

export function sanitizeInlineSvg(rawSvg: unknown): string {
  if (typeof rawSvg !== 'string') return '';
  const trimmed = rawSvg.trim();
  if (!trimmed.toLowerCase().includes('<svg')) return '';
  const match = trimmed.match(/<svg[\s\S]*<\/svg>/i);
  if (!match) return '';
  return match[0]
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

export async function fetchAvailableAiModels(
  overrideApiKey?: string
): Promise<AiModelsCheckResult> {
  const apiKey = (overrideApiKey ?? getUserGeminiApiKey()).trim();
  if (!apiKey) {
    return {
      ok: false,
      count: 0,
      models: [],
      defaultModel: DEFAULT_AI_MODEL,
      message: NO_USER_API_KEY_MESSAGE,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      count: 0,
      models: [],
      defaultModel: DEFAULT_AI_MODEL,
      message: 'İnternet bağlantısı yok. Bağlantıyı kontrol edip tekrar dene.',
    };
  }

  try {
    const res = await fetch('/api/ai/models', {
      headers: { 'x-gemini-api-key': apiKey },
    });
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean;
      count?: number;
      models?: string[];
      defaultModel?: string;
      message?: string;
    } | null;

    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        count: 0,
        models: [],
        defaultModel: DEFAULT_AI_MODEL,
        message:
          json?.message ??
          `API anahtarı doğrulanamadı (HTTP ${res.status}). Lütfen anahtarını kontrol et.`,
      };
    }

    return {
      ok: true,
      count: Number(json.count) || 0,
      models: Array.isArray(json.models) ? json.models : [],
      defaultModel: typeof json.defaultModel === 'string' ? json.defaultModel : DEFAULT_AI_MODEL,
    };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      models: [],
      defaultModel: DEFAULT_AI_MODEL,
      message: `Sunucuya ulaşılamadı: ${err instanceof Error ? err.message : 'Bağlantı hatası'}`,
    };
  }
}
