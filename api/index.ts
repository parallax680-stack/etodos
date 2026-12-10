import express from 'express';
import type { Request, Response } from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

try {
  const loadEnv = (process as NodeJS.Process & { loadEnvFile?: (path?: string) => void }).loadEnvFile;
  loadEnv?.();
} catch {
  // .env is optional; production hosts inject env vars directly
}

const DEFAULT_MODEL = 'gemini-3.6-flash';
const AUTO_FALLBACK_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.7-flash',
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
];
const DEPRECATED_MODEL_PREFIXES = ['gemini-1.0', 'gemini-1.5', 'gemini-2.0', 'gemini-2.5'];
const DEPRECATED_EXACT_MODELS = new Set(['gemini-pro', 'gemini-pro-vision', 'gemini-4-argon']);
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BASE64_LEN = 5_500_000;
const MAX_COMBINED_IMAGES_BASE64_LEN = 3_600_000;
const MAX_IMAGES_PER_REQUEST = 4;

type ThinkingPreference = 'auto' | 'low' | 'medium' | 'high';
type TextPart = { text: string };
type ImagePart = { inlineData: { mimeType: string; data: string } };
type ContentPart = TextPart | ImagePart;
type FlexibleContents =
  | string
  | { parts: ContentPart[] }
  | Array<{ role: 'user' | 'model'; parts: ContentPart[] }>;

interface GroundingSource {
  title: string;
  url: string;
}

const NO_KEY_MESSAGE =
  'Henüz kişisel Gemini API anahtarını girmedin. Ayarlar → Gemini AI bölümünden kendi API anahtarını (AQ... veya AIza...) girip kaydedebilirsin.';

function isAllowedModelName(name: string): boolean {
  const normalized = name.trim().toLowerCase();
  if (!normalized || normalized.length > 80) return false;
  if (!/^(gemini|gemma)-[a-z0-9._-]+$/.test(normalized)) return false;
  if (DEPRECATED_EXACT_MODELS.has(normalized)) return false;
  if (DEPRECATED_MODEL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return false;
  return true;
}

function getModelName(requested?: unknown): string {
  if (typeof requested === 'string' && isAllowedModelName(requested)) {
    return requested.trim();
  }
  return DEFAULT_MODEL;
}

function getRequestedModel(req: Request): string {
  const fromBody = (req.body as { model?: unknown } | undefined)?.model;
  const fromHeader = req.header('x-gemini-model');
  return getModelName(typeof fromBody === 'string' ? fromBody : fromHeader);
}

function normalizeThinkingPreference(raw: unknown): ThinkingPreference {
  if (typeof raw !== 'string') return 'auto';
  const v = raw.trim().toLowerCase();
  if (v === 'low' || v === 'medium' || v === 'high' || v === 'auto') {
    return v;
  }
  return 'auto';
}

function resolveThinkingLevel(pref: ThinkingPreference, defaultLevel: ThinkingLevel): ThinkingLevel {
  if (pref === 'low') return ThinkingLevel.LOW;
  if (pref === 'medium') return ThinkingLevel.MEDIUM;
  if (pref === 'high') return ThinkingLevel.HIGH;
  return defaultLevel;
}

function getResolvedThinkingLevel(req: Request, defaultLevel: ThinkingLevel): ThinkingLevel {
  const fromBody = (req.body as { thinkingLevel?: unknown } | undefined)?.thinkingLevel;
  const fromHeader = req.header('x-gemini-thinking');
  return resolveThinkingLevel(normalizeThinkingPreference(fromBody ?? fromHeader), defaultLevel);
}

function getRequestApiKey(req: Request): string | null {
  const raw = req.header('x-gemini-api-key');
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length < 15 || trimmed.length > 200) return null;
  return trimmed;
}

function getAiClient(req: Request): GoogleGenAI | null {
  const apiKey = getRequestApiKey(req);
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

function clampString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampContextPayload(value: unknown, maxLen = 6000): string {
  if (typeof value === 'string') return value.trim().slice(0, maxLen);
  if (value && typeof value === 'object') {
    try {
      return JSON.stringify(value).slice(0, maxLen);
    } catch {
      return '';
    }
  }
  return '';
}

function clampStringList(value: unknown, maxItems: number, maxItemLen: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim().slice(0, maxItemLen))
    .filter(Boolean)
    .slice(0, maxItems);
}

function extractValidatedImage(raw: unknown): { mimeType: string; data: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
  const data = typeof obj.data === 'string' ? obj.data.trim() : '';

  if (!ALLOWED_IMAGE_MIMES.has(mimeType)) return null;
  if (!data || data.length > MAX_IMAGE_BASE64_LEN) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(data)) return null;

  return { mimeType, data };
}

function extractValidatedImages(
  rawImages: unknown,
  rawSingle?: unknown,
  maxCount = MAX_IMAGES_PER_REQUEST
): Array<{ mimeType: string; data: string }> {
  const candidates: Array<{ mimeType: string; data: string }> = [];
  if (Array.isArray(rawImages)) {
    for (const entry of rawImages) {
      const valid = extractValidatedImage(entry);
      if (valid) candidates.push(valid);
      if (candidates.length >= maxCount) break;
    }
  }
  if (candidates.length === 0 && rawSingle) {
    const single = extractValidatedImage(rawSingle);
    if (single) candidates.push(single);
  }

  // Keep total request payload safely below Vercel serverless limits
  const accepted: Array<{ mimeType: string; data: string }> = [];
  let totalLen = 0;
  for (const img of candidates) {
    if (totalLen + img.data.length > MAX_COMBINED_IMAGES_BASE64_LEN && accepted.length > 0) {
      break;
    }
    accepted.push(img);
    totalLen += img.data.length;
  }
  return accepted;
}

function parseValidatedImageDataUrl(
  rawImage: unknown,
  maxBase64Length = 4_800_000
): { mimeType: string; data: string } | null {
  if (typeof rawImage !== 'string' || !rawImage.trim()) return null;
  const mimeMatch = rawImage.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,/i);
  const mimeType =
    mimeMatch && mimeMatch[1].toLowerCase() !== 'image/jpg'
      ? mimeMatch[1].toLowerCase()
      : mimeMatch
      ? 'image/jpeg'
      : 'image/png';
  const stripped = rawImage.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
  if (!stripped || stripped.length > maxBase64Length || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
    return null;
  }
  return { mimeType, data: stripped };
}

function extractSafeErrorDetail(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  let detail = raw;

  try {
    const jsonStart = raw.indexOf('{');
    if (jsonStart !== -1) {
      const parsed = JSON.parse(raw.slice(jsonStart)) as {
        error?: { message?: string; status?: string; code?: number };
        message?: string;
      };
      const apiMsg = parsed?.error?.message || parsed?.message;
      const apiStatus = parsed?.error?.status;
      if (apiMsg) {
        detail = apiStatus ? `${apiStatus}: ${apiMsg}` : apiMsg;
      }
    }
  } catch {
    // keep raw message
  }

  return detail
    .replace(/(?:AIza[0-9A-Za-z_-]{10,}|AQ\.[0-9A-Za-z._-]{15,})/g, '[GİZLİ]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240);
}

function classifyGeminiError(
  err: unknown,
  model: string
): { status: number; code: string; message: string } {
  const detail = extractSafeErrorDetail(err);
  const lower = detail.toLowerCase();

  console.error(`[AI Error] model=${model} detail=${detail}`);

  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('invalid api key') ||
    lower.includes('permission_denied') ||
    lower.includes('401') ||
    lower.includes('403')
  ) {
    return {
      status: 403,
      code: 'INVALID_KEY',
      message:
        'Girdiğin Gemini API anahtarı doğrulanamadı. Lütfen Ayarlar → Gemini AI bölümünden kendi API anahtarını kontrol et.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      code: 'QUOTA',
      message: `API kota sınırına ulaşıldı (${model}). Kısa bir süre bekleyebilir veya Ayarlar'dan hesabında açık olan farklı bir modeli seçebilirsin.`,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      code: 'MODEL_NOT_FOUND',
      message: `"${model}" modeli bu API anahtarında erişilebilir değil. Ayarlar'dan "Kaydet ve Modelleri Kontrol Et" diyerek farklı bir model seçebilirsin.`,
    };
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('high demand')
  ) {
    return {
      status: 503,
      code: 'OVERLOADED',
      message: `"${model}" modeli şu an yoğun (503). Birkaç saniye sonra tekrar dene veya Ayarlar'dan başka bir model seç.`,
    };
  }
  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    message: `Gemini servisinden yanıt alınamadı (${model}): ${detail || 'Bilinmeyen hata'}`,
  };
}

function prependSystemInstructionToContents(
  contents: FlexibleContents,
  systemInstruction: string
): FlexibleContents {
  const prefix = `[TALİMATLAR]\n${systemInstruction}\n\n`;
  if (typeof contents === 'string') {
    return `${prefix}${contents}`;
  }
  if (Array.isArray(contents)) {
    return [{ role: 'user', parts: [{ text: prefix }] }, ...contents];
  }
  return {
    parts: [{ text: prefix }, ...contents.parts],
  };
}

function isRecoverableModelError(err: unknown): boolean {
  const detail = extractSafeErrorDetail(err).toLowerCase();
  if (
    detail.includes('api_key_invalid') ||
    detail.includes('api key not valid') ||
    detail.includes('invalid api key') ||
    detail.includes('permission_denied') ||
    detail.includes('401') ||
    detail.includes('403')
  ) {
    return false;
  }
  return (
    detail.includes('503') ||
    detail.includes('unavailable') ||
    detail.includes('overloaded') ||
    detail.includes('high demand') ||
    detail.includes('429') ||
    detail.includes('resource_exhausted') ||
    detail.includes('quota') ||
    detail.includes('404') ||
    detail.includes('not_found') ||
    detail.includes('no longer available') ||
    detail.includes('abort') ||
    detail.includes('timeout')
  );
}

function extractGroundingSources(response: unknown): GroundingSource[] {
  try {
    const resp = response as {
      candidates?: Array<{
        groundingMetadata?: {
          groundingChunks?: Array<{
            web?: { uri?: string; title?: string };
          }>;
        };
      }>;
    };
    const chunks = resp?.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const seen = new Set<string>();
    const sources: GroundingSource[] = [];
    for (const chunk of chunks) {
      const url = typeof chunk?.web?.uri === 'string' ? chunk.web.uri.trim() : '';
      if (!url || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const title =
        typeof chunk?.web?.title === 'string' && chunk.web.title.trim()
          ? chunk.web.title.trim()
          : url;
      sources.push({ title, url });
      if (sources.length >= 6) break;
    }
    return sources;
  } catch {
    return [];
  }
}

async function generateWithSingleModel(
  ai: GoogleGenAI,
  model: string,
  contents: FlexibleContents,
  options: {
    systemInstruction?: string;
    thinkingLevel: ThinkingLevel;
    responseSchema?: Record<string, unknown>;
    useGoogleSearch?: boolean;
  }
): Promise<{ text: string; groundingSources: GroundingSource[] }> {
  const isGemma = /^gemma-/i.test(model);
  const tryThinking = /^gemini-[34]/i.test(model);
  const timeoutMs =
    options.thinkingLevel === ThinkingLevel.HIGH
      ? 55_000
      : options.thinkingLevel === ThinkingLevel.MEDIUM
      ? 35_000
      : 25_000;

  const effectiveContents =
    isGemma && options.systemInstruction
      ? prependSystemInstructionToContents(contents, options.systemInstruction)
      : contents;
  const effectiveSystem = isGemma ? undefined : options.systemInstruction;
  const canUseSchema = Boolean(options.responseSchema) && !options.useGoogleSearch && !isGemma;

  const runCall = async (useThinking: boolean) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await ai.models.generateContent({
        model,
        contents: effectiveContents,
        config: {
          abortSignal: controller.signal,
          ...(effectiveSystem ? { systemInstruction: effectiveSystem } : {}),
          ...(useThinking ? { thinkingConfig: { thinkingLevel: options.thinkingLevel } } : {}),
          ...(options.useGoogleSearch ? { tools: [{ googleSearch: {} }] } : {}),
          ...(canUseSchema
            ? {
                responseMimeType: 'application/json',
                responseSchema: options.responseSchema,
              }
            : {}),
        },
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let response;
  try {
    response = await runCall(tryThinking);
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (
      tryThinking &&
      (msg.includes('thinking') || msg.includes('invalid_argument') || msg.includes('400'))
    ) {
      response = await runCall(false);
    } else {
      throw err;
    }
  }

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Model boş yanıt döndürdü.');
  }
  return {
    text,
    groundingSources: extractGroundingSources(response),
  };
}

async function generateWithFallback(
  ai: GoogleGenAI,
  requestedModel: string,
  contents: FlexibleContents,
  options: {
    systemInstruction?: string;
    thinkingLevel: ThinkingLevel;
    responseSchema?: Record<string, unknown>;
    useGoogleSearch?: boolean;
  }
): Promise<{
  text: string;
  usedModel: string;
  groundingSources: GroundingSource[];
  searchFallbackNotice?: string;
}> {
  const candidates = Array.from(new Set([requestedModel, ...AUTO_FALLBACK_MODELS]));

  if (options.useGoogleSearch) {
    let lastSearchError: unknown = null;
    for (const candidate of candidates) {
      if (/^gemma-/i.test(candidate)) continue;
      try {
        const result = await generateWithSingleModel(ai, candidate, contents, {
          ...options,
          useGoogleSearch: true,
        });
        return { ...result, usedModel: candidate };
      } catch (err) {
        lastSearchError = err;
        console.warn(`[AI Search Fallback] model=${candidate} detail=${extractSafeErrorDetail(err)}`);
        if (!isRecoverableModelError(err)) {
          const detail = extractSafeErrorDetail(err).toLowerCase();
          if (!detail.includes('search') && !detail.includes('tool')) {
            throw err;
          }
        }
      }
    }

    const searchNotice =
      'Google Arama aracı bu API anahtarında kota/yetki nedeniyle kapalı olduğu için çözüm doğrudan AI Öğretmen ile hazırlandı.';
    let lastFallbackErr: unknown = lastSearchError;
    for (const candidate of candidates) {
      try {
        const result = await generateWithSingleModel(ai, candidate, contents, {
          ...options,
          useGoogleSearch: false,
        });
        return {
          ...result,
          usedModel: candidate,
          searchFallbackNotice: searchNotice,
        };
      } catch (err) {
        lastFallbackErr = err;
        if (!isRecoverableModelError(err)) throw err;
      }
    }
    throw lastFallbackErr ?? new Error('Hiçbir Gemini modeli yanıt veremedi.');
  }

  let lastError: unknown = null;
  for (const candidate of candidates) {
    try {
      const result = await generateWithSingleModel(ai, candidate, contents, options);
      return { ...result, usedModel: candidate };
    } catch (err) {
      lastError = err;
      console.warn(`[AI Fallback] model=${candidate} detail=${extractSafeErrorDetail(err)}`);
      if (!isRecoverableModelError(err)) {
        throw err;
      }
    }
  }

  throw lastError ?? new Error('Hiçbir Gemini modeli yanıt veremedi.');
}

async function generateTextWithFallback(
  ai: GoogleGenAI,
  requestedModel: string,
  contents: FlexibleContents,
  systemInstruction?: string,
  thinkingLevel: ThinkingLevel = ThinkingLevel.LOW
): Promise<{ text: string; usedModel: string }> {
  const res = await generateWithFallback(ai, requestedModel, contents, {
    systemInstruction,
    thinkingLevel,
  });
  return { text: res.text, usedModel: res.usedModel };
}

const app = express();
app.use(express.json({ limit: '12mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get('/api/ai/health', (req: Request, res: Response) => {
  res.json({
    ok: true,
    mode: 'byok',
    configured: Boolean(getRequestApiKey(req)),
    defaultModel: DEFAULT_MODEL,
  });
});

app.get('/api/ai/models', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(200).json({
      ok: false,
      configured: false,
      code: 'NO_API_KEY',
      message: NO_KEY_MESSAGE,
      models: [],
    });
    return;
  }

  try {
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    const discovered = new Set<string>();
    let totalFound = 0;

    for await (const item of pager) {
      totalFound += 1;
      const rawName = typeof item.name === 'string' ? item.name.replace(/^models\//, '').trim() : '';
      if (!rawName || !isAllowedModelName(rawName)) continue;

      const lower = rawName.toLowerCase();
      if (
        lower.includes('embedding') ||
        lower.includes('imagen') ||
        lower.includes('image') ||
        lower.includes('nano-banana') ||
        lower.includes('veo') ||
        lower.includes('lyria') ||
        lower.includes('aqa') ||
        lower.includes('tts') ||
        lower.includes('transcribe') ||
        lower.includes('live') ||
        lower.includes('robotics') ||
        lower.includes('computer-use')
      ) {
        continue;
      }

      const actions = Array.isArray(item.supportedActions) ? item.supportedActions : null;
      if (actions && actions.length > 0 && !actions.includes('generateContent')) {
        continue;
      }

      discovered.add(rawName);
      if (totalFound >= 150) break;
    }

    const rankModel = (id: string): number => {
      const idx = AUTO_FALLBACK_MODELS.indexOf(id);
      if (idx !== -1) return idx;
      if (id.startsWith('gemini-3')) return 10;
      if (id.startsWith('gemini-4')) return 20;
      if (id.startsWith('gemma-4')) return 30;
      return 40;
    };

    const models = Array.from(discovered).sort((a, b) => {
      const diff = rankModel(a) - rankModel(b);
      return diff !== 0 ? diff : a.localeCompare(b);
    });

    res.json({
      ok: true,
      count: models.length,
      totalFound,
      models,
      defaultModel: DEFAULT_MODEL,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, DEFAULT_MODEL);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

// ==================== KOKPIT AI ROUTES ====================

app.post('/api/ai/extract-note-image', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const image = extractValidatedImage(req.body?.image);
  if (!image) {
    res.status(400).json({
      ok: false,
      code: 'BAD_REQUEST',
      message: 'Okunacak geçerli bir not fotoğrafı (JPG, PNG veya WEBP) gerekli.',
    });
    return;
  }

  const topicTitle = clampString(req.body?.topicTitle, 200);
  const subjectName = clampString(req.body?.subjectName, 200);
  const model = getModelName(req.body?.model);

  const systemInstruction = `Sen ALES ve MEB-AGS hazırlanan öğrencinin el yazısı defter fotoğraflarını, kitap/föy özetlerini, şemaları ve tabloları düzenli çalışma notuna dönüştüren uzman asistansın.
GÖREVİN:
1. Görseldeki el yazısını, başlıkları, oklarla çizilmiş ilişkileri, formülleri, tarihleri, harita/grafik etiketlerini ve önemli vurguları Türkçe olarak eksiksiz ve anlaşılır biçimde Markdown metnine dök.
2. Okunamayan çok silik bir kelime varsa tahmin uydurma; "(silik)" diye belirt.
3. Görseldeki bilgi gerçekten bir harita, şekil veya tablo ise yapısını da kısa maddelerle tarif et ki metni okuyan sınav koçu görseldeki tüm mantığı anlayabilsin.
4. "suggestedCaption" için 3-6 kelimelik kısa Türkçe başlık yaz (ör. "Osmanlı Kültür Medeniyet Tablosu" veya "Üslü Sayılar Formül Özeti").`;

  const promptText = `Ders: ${subjectName || 'Genel'}\nKonu: ${topicTitle || 'Çalışma Notu'}\nBu not fotoğrafını oku ve JSON formatında {"suggestedCaption": "...", "extractedText": "..."} olarak döndür.`;
  const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.MEDIUM);

  try {
    const result = await generateWithFallback(
      ai,
      model,
      {
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
          { text: promptText },
        ],
      },
      {
        systemInstruction,
        thinkingLevel,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            suggestedCaption: { type: Type.STRING },
            extractedText: { type: Type.STRING },
          },
          required: ['suggestedCaption', 'extractedText'],
        },
      }
    );

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    let suggestedCaption = 'Defter Notu';
    let extractedText = result.text.trim();
    try {
      const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as {
        suggestedCaption?: string;
        extractedText?: string;
      };
      if (typeof parsed.suggestedCaption === 'string' && parsed.suggestedCaption.trim()) {
        suggestedCaption = parsed.suggestedCaption.trim().slice(0, 120);
      }
      if (typeof parsed.extractedText === 'string' && parsed.extractedText.trim()) {
        extractedText = parsed.extractedText.trim().slice(0, 14000);
      }
    } catch {
      extractedText = cleaned.slice(0, 14000);
    }

    res.json({
      ok: true,
      data: { suggestedCaption, extractedText },
      usedModel: result.usedModel,
      thinkingLevel,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/topic-chat', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const topicTitle = clampString(req.body?.topicTitle, 200);
  const subjectName = clampString(req.body?.subjectName, 200);
  const examLabel = clampString(req.body?.examLabel, 80);
  const subtopics = clampStringList(req.body?.subtopics, 25, 160);
  const userNote = clampString(req.body?.userNote, 12000);
  const notePhotoDigest = clampString(req.body?.notePhotoDigest, 12000);
  const testSummary = clampString(req.body?.testSummary, 800);
  const message = clampString(req.body?.message, 2500);
  const images = extractValidatedImages(req.body?.images, req.body?.image, 4);
  const model = getModelName(req.body?.model);

  if (!topicTitle) {
    res.status(400).json({ ok: false, code: 'BAD_REQUEST', message: 'Konu başlığı gerekli.' });
    return;
  }
  if (!message && images.length === 0) {
    res.status(400).json({ ok: false, code: 'BAD_REQUEST', message: 'Bir mesaj yaz veya not/soru görseli ekle.' });
    return;
  }

  const systemInstruction = `Sen 2027 ALES/1 ve 2027 MEB-AGS-P1 (ÖABT'siz) sınavlarına hazırlanan adayın bu konu özelindeki kişisel AI çalışma asistanısın.

AKTİF KONU BAĞLAMI:
- Sınav Havuzu: ${examLabel || 'ALES + MEB-AGS'}
- Ders: ${subjectName || 'Genel'}
- Konu: ${topicTitle}
- Alt Başlıklar: ${subtopics.length > 0 ? subtopics.join(', ') : 'Genel kapsam'}
- Adayın Kendi Markdown Notu: ${userNote || 'Henüz kişisel not girilmedi'}
- Adayın Bu Konuya Eklediği Defter Fotoğrafı Notları:
${notePhotoDigest || 'Henüz not fotoğrafı metni eklenmedi'}
- Bu Konudaki Test Kayıtları: ${testSummary || 'Henüz test kaydı yok'}

KURALLAR:
- Adayın bu sohbette paylaştığı kendi bilgilerini, takıldığı yerleri, yüklediği defter/not veya soru görsellerini dikkate alarak yanıt ver.
- Eğer görsel bir ders/defter notuysa eksik/hatalı noktaları nazikçe yakala, özetle veya öğrencinin notundan mini quiz/pekiştirme sorusu üret; eğer soru görseliyse hangi alt başlığa ait olduğunu, çeldiricileri ve adım adım çözüm mantığını anlat.
- Gereksiz kalıp cümleler kullanma; adayın sorduğu şeye doğrudan, anlaşılır, Türkçe Markdown formatında yanıt ver.`;

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-14) : [];
  const contents: Array<{ role: 'user' | 'model'; parts: ContentPart[] }> = [];

  for (const item of rawHistory) {
    if (item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string') {
      const cleaned = item.text.trim().slice(0, 2200);
      if (cleaned) {
        contents.push({
          role: item.role === 'user' ? 'user' : 'model',
          parts: [{ text: cleaned }],
        });
      }
    }
  }

  const userParts: ContentPart[] = images.map((img) => ({
    inlineData: { mimeType: img.mimeType, data: img.data },
  }));
  userParts.push({
    text:
      message ||
      'Eklediğim görsel(ler)i incele: bu konunun neresiyle ilgili, önemli noktalar/hatalar neler ve nasıl pekiştirmeliyim?',
  });

  contents.push({ role: 'user', parts: userParts });

  const thinkingLevel = getResolvedThinkingLevel(
    req,
    images.length === 1 ? ThinkingLevel.HIGH : images.length > 1 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW
  );

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      contents,
      systemInstruction,
      thinkingLevel
    );
    res.json({ ok: true, data: text, usedModel, thinkingLevel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/analyze-question', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const image = extractValidatedImage(req.body?.image);
  if (!image) {
    res.status(400).json({
      ok: false,
      code: 'BAD_REQUEST',
      message: 'Lütfen geçerli bir soru fotoğrafı (JPG, PNG veya WEBP) yükleyin.',
    });
    return;
  }

  const userQuestion = clampString(req.body?.userQuestion, 1000);
  const curriculumTopics = clampStringList(req.body?.curriculumTopics, 45, 120);
  const model = getModelName(req.body?.model);

  const systemInstruction = `Sen 2027 ALES/1 ve 2027 MEB-AGS-P1 sınavları için uzman bir soru analiz asistanısın.
ÖN KONTROL KURALI: Görseldeki tüm metni, sayıları, üs/kök/kesir sembollerini, şekil etiketlerini ve şıkları eksiksiz ve dikkatle oku; hiçbir ayrıntıyı atlama. Çözümü bitirdikten sonra bulduğun sonucu sorudaki koşullarla ve şıklarla yeniden doğrula, çelişki varsa düzelt.

Adayın yüklediği soru fotoğrafını analiz et ve Türkçe, düzenli Markdown ile şu 4 başlıkta yanıt ver:
1. **Konu & Alt Başlık Eşleşmesi:** Sorunun hangi ders ve konuya ait olduğunu belirt (mümkünse verilen müfredat listesinden birebir adıyla eşleştir).
2. **Soru Tarzı ve İstenen Beceri:** ÖSYM'nin bu soruda neyi ölçtüğünü ve varsa çeldirici tuzağını söyle.
3. **Adım Adım Çözüm Mantığı:** Net, takip edilebilir şekilde çözümü ve doğru şıkkı anlat.
4. **Tekrar & Çalışma Notu:** Bu soruyu kaçıran veya takılan adayın hangi noktaya tekrar bakması gerektiğini 2 maddede özetle.`;

  const promptText = `${
    curriculumTopics.length > 0
      ? `Müfredattaki konular: ${curriculumTopics.join(' | ')}\n\n`
      : ''
  }${
    userQuestion
      ? `Adayın sorusu / notu: ${userQuestion}`
      : 'Bu soru hangi konuya ait, soru tarzı nedir ve nasıl çözülür?'
  }`;

  const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.HIGH);

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      {
        parts: [
          { inlineData: { mimeType: image.mimeType, data: image.data } },
          { text: promptText },
        ],
      },
      systemInstruction,
      thinkingLevel
    );
    res.json({ ok: true, data: text, usedModel, thinkingLevel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/analyze-tests', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const testSummaries = clampStringList(req.body?.testSummaries, 50, 220);
  const userFocus = clampString(req.body?.userFocus, 600);
  const model = getModelName(req.body?.model);

  if (testSummaries.length === 0) {
    res.status(400).json({
      ok: false,
      code: 'BAD_REQUEST',
      message: 'Analiz için önce en az bir konu testi sonucu kaydetmelisin.',
    });
    return;
  }

  const systemInstruction = `Sen 2027 ALES/1 ve 2027 MEB-AGS-P1 adayı için test sonuçlarını yorumlayan kişisel analiz koçusun.
Sabit ezbere yüzdeler uydurmak yerine adayın gerçek Doğru/Yanlış/Boş dağılımına, soru sayısına, notlarına ve ders ağırlığına bakarak akıllıca yorum yap.
Türkçe Markdown formatında kısa ve net şu başlıklarla yanıt ver:
1. **Genel Durum:** Hangi konularda oturmuş, hangilerinde yanlış/boş yoğunluğu dikkat çekiyor?
2. **Öncelikli Tekrar Önerileri:** Hangi 2-3 konuya ne şekilde dönülmeli?
3. **Soru Çözüm Stratejisi:** Boş bırakma / yanlış yapma eğilimine göre somut 2 öneri.`;

  const prompt = `Adayın kayıtlı konu testleri:
${testSummaries.map((s) => `- ${s}`).join('\n')}
${userFocus ? `\nAdayın ek notu / sorusu: ${userFocus}` : ''}`;

  const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.MEDIUM);

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      prompt,
      systemInstruction,
      thinkingLevel
    );
    res.json({ ok: true, data: text, usedModel, thinkingLevel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/weekly-plan', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const phase1Topics = clampStringList(req.body?.phase1Topics, 30, 160);
  const phase2Topics = clampStringList(req.body?.phase2Topics, 30, 160);
  const phase3Topics = clampStringList(req.body?.phase3Topics, 30, 160);
  const weakOrReviewTopics = clampStringList(req.body?.weakOrReviewTopics, 20, 160);
  const inProgressTopics = clampStringList(req.body?.inProgressTopics, 15, 160);
  const completedCount = Math.max(0, Number(req.body?.completedCount) || 0);
  const existingPlanSummary = clampString(req.body?.existingPlanSummary, 600);
  const fullCockpitContext = clampContextPayload(req.body?.fullCockpitContext, 250000);
  const model = getModelName(req.body?.model);

  const systemInstruction = `Sen 2027 ALES/1 (18 Nisan 2027) ve 2027 MEB-AGS-P1 (8 Mayıs 2027, ÖABT'siz) sınavlarına hazırlanan bir adayın uzman çalışma planlayıcısısın.

KESİN ÖNCELİK KURALLARI (ASLA İHLAL ETME):
1. AŞAMA 1 (ORTAK KONULAR HAVUZU — Sözel Yetenek & Sayısal Yetenek) her iki sınava birden etki ettiği için EN YÜKSEK ÖNCELİKTİR. Aşama 1'de bitmemiş konular varken rastgele Aşama 2 veya Aşama 3 alan konularını programa doldurma!
2. Aşama 1 konularını çalışırken Sözel ve Sayısal konuları haftanın günlerine dengeli (biri sözel biri sayısal şeklinde) dağıt.
3. Yalnızca Aşama 1 büyük ölçüde tamamlandıysa Aşama 2 (Eğitim Bilimleri ve ALES Özel) ve ardından Aşama 3 (Tarih, Coğrafya, Mevzuat) konularını ekle.
4. Tekrar bekleyen konular her zaman yeni konudan önce programa alınır.
5. JSON dizisinde SADECE verilen listelerdeki birebir konu başlıklarını kullan.`;

  const prompt = `Aşağıdaki gerçek verilere göre Pazartesi–Pazar (7 günlük) dengeli, sırayla ilerleyen bir çalışma programı oluştur (günde 2-3 konu bloğu, sabit dakika baskısı olmadan gerçekçi sürelerle).

Tamamlanan Toplam Konu: ${completedCount}

ÖNCELİK 0 — Tekrar Bekleyen Konular:
${weakOrReviewTopics.length > 0 ? weakOrReviewTopics.map((t) => `- ${t}`).join('\n') : '- Yok'}

Şu An Çalışılmakta Olan Konular:
${inProgressTopics.length > 0 ? inProgressTopics.map((t) => `- ${t}`).join('\n') : '- Yok'}

AŞAMA 1 (EN YÜKSEK ÖNCELİK — ÖNCE BUNLAR BİTECEK: ORTAK SÖZEL & SAYISAL):
${phase1Topics.length > 0 ? phase1Topics.map((t) => `- ${t}`).join('\n') : '- Tamamı bitti'}

AŞAMA 2 (Aşama 1 bittikten sonra — ALES Özel & Eğitim Bilimleri):
${phase2Topics.length > 0 ? phase2Topics.map((t) => `- ${t}`).join('\n') : '- Tamamı bitti'}

AŞAMA 3 (Son aşama — Tarih, Coğrafya, Mevzuat):
${phase3Topics.length > 0 ? phase3Topics.map((t) => `- ${t}`).join('\n') : '- Tamamı bitti'}

Mevcut Hafta Planı: ${existingPlanSummary || 'Boş'}${
    fullCockpitContext ? `\n\nEk Kokpit Bağlamı:\n${fullCockpitContext}` : ''
  }

Lütfen Türkçe Markdown olarak kısa ve net bir 7 günlük özet yaz.
Yanıtının EN SONUNA tek tıkla içe aktarım için geçerli bir \`\`\`json ... \`\`\` dizisi ekle:
[{"dayIndex": 0, "topicTitle": "Birebir Konu Adı", "plannedMinutes": 60, "note": "Örn: Ortak · Konu + test"}]
(dayIndex: 0=Pazartesi ... 6=Pazar; topicTitle yukarıdaki listelerden BİREBİR aynı olmalı).`;

  const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.MEDIUM);

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      prompt,
      systemInstruction,
      thinkingLevel
    );
    res.json({ ok: true, data: text, usedModel, thinkingLevel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/coach', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const question = clampString(req.body?.question, 2500);
  const images = extractValidatedImages(req.body?.images, req.body?.image, 4);
  if (!question && images.length === 0) {
    res.status(400).json({ ok: false, code: 'BAD_REQUEST', message: 'Soru metni veya görsel gerekli.' });
    return;
  }

  const model = getModelName(req.body?.model);
  const alesDaysLeft = Number(req.body?.alesDaysLeft) || 0;
  const agsDaysLeft = Number(req.body?.agsDaysLeft) || 0;
  const alesPercent = Number(req.body?.alesPercent) || 0;
  const agsWeightedPercent = Number(req.body?.agsWeightedPercent) || 0;
  const phase1Percent = Number(req.body?.phase1Percent) || 0;
  const subjectBreakdown = clampStringList(req.body?.subjectBreakdown, 15, 160);
  const weakTopics = clampStringList(req.body?.weakTopics, 12, 160);
  const todayPlanTopics = clampStringList(req.body?.todayPlanTopics, 12, 160);
  const tomorrowPlanTopics = clampStringList(req.body?.tomorrowPlanTopics, 12, 160);
  const recentLogsSummary = clampStringList(req.body?.recentLogsSummary, 8, 180);
  const curriculumTopics = clampStringList(req.body?.curriculumTopics, 80, 140);
  const todayISO =
    clampString(req.body?.todayISO, 20) ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const nowTimeHM = clampString(req.body?.nowTimeHM, 10);
  const coachMemories = clampStringList(req.body?.coachMemories, 60, 260);
  const conversationDigest = clampString(req.body?.conversationDigest, 3200);
  const fullCockpitContext = clampContextPayload(req.body?.fullCockpitContext, 250000);

  const rawHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-16) : [];
  const contents: Array<{ role: 'user' | 'model'; parts: ContentPart[] }> = [];

  for (const item of rawHistory) {
    if (item && (item.role === 'user' || item.role === 'assistant') && typeof item.text === 'string') {
      const cleaned = item.text.trim().slice(0, 2200);
      if (cleaned) {
        contents.push({
          role: item.role === 'user' ? 'user' : 'model',
          parts: [{ text: cleaned }],
        });
      }
    }
  }

  const weekdayNames = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const parsedToday = new Date(`${todayISO}T12:00:00`);
  const todayWeekday = Number.isNaN(parsedToday.getTime())
    ? ''
    : weekdayNames[parsedToday.getDay()];

  const systemInstruction = `Sen 2027 ALES/1 (18 Nisan 2027) ve 2027 MEB-AGS-P1 (8 Mayıs 2027 — ÖABT yok) sınavlarına hazırlanan Görsel İletişim Tasarımı mezunu adayın TÜM ÇALIŞMA ALANLARINA hakim kişisel AI Sınav Koçusun.

TEMEL KOÇLUK & TEŞHİS PRENSİPLERİN:
1. Ortak Sözel & Ortak Sayısal konuları her iki sınava birden etki eder (%40 AGS-P1 + ALES temeli). Önce ortak temeli sağlamlaştır, sonra alan derslerine geç.
2. Ardından ALES Özel & Eğitim Bilimleri (%25) ve Tarih (%15), Coğrafya (%10), Mevzuat (%10) sırasını gözet.
3. PROAKTİF HATA & EKSİK DEDEKTÖRÜ OL: Aşağıdaki [DETAYLI KOKPİT BAĞLAMI] içindeki yazılı notları, defter fotoğrafı metinlerini, konu testlerini, PDF Çalışma Defteri netlerini, öğrenilmemiş yanlış soruları, odak oturumlarını ve haftalık planları BİRLİKTE çapraz analiz et:
   - Çalışılmış ama test çözülmemiş veya not/fotoğraf eklenmemiş kör noktaları yakala.
   - Yanlış Defterinde veya test notlarında biriken zayıf dersleri ve yanlış sebeplerini açıkça tespit et.
   - Kullanıcının aldığı defter/yazılı notlarda kavramsal eksik, kafa karışıklığı veya unutulan alt başlık varsa hemen uyar.
4. Aday senden durum özeti / brifing istediğinde: net rakamlar ve somut konu isimleriyle **Kısa Koç Brifingi → Tespit Edilen Hata/Kör Noktalar → Bugün/Yarın Somut Aksiyon** düzeninde cevap ver.
5. Sabit günlük dakika zorunluluğu dayatma; geceleri 10-15 dakikalık hızlı tekrarı destekle; net, kompakt, uygulanabilir ve Türkçe yanıt ver.

GÖRSELLER:
- Kullanıcı sohbete defter notu, tablo, şema veya soru fotoğrafı iliştirdiyse içeriğini doğrudan okuyup adayın diğer çalışma verileriyle ilişkilendir.

KALICI ÖĞRENCİ BELLEĞİ (CHATGPT MEMORY MANTIĞI):
- Sana iletilen [KALICI ÖĞRENCİ BELLEĞİ] ve [ÖNCEKİ KONUŞMALARIN ÖZETİ] kısımlarını HER ZAMAN dikkate al ve önceki tercihleri/kuralları asla unutma.
- Eğer aday BU MESAJDA ileriki planlamalar ve koçluk için kalıcı olarak hatırlanması gereken yeni bir kişisel kural, uyanma/çalışma saati alışkanlığı, çalışma stratejisi, kronik zayıflık veya hedef paylaştıysa (ve [KALICI ÖĞRENCİ BELLEĞİ] listesinde zaten yoksa), cevabının EN SONUNA şu bloğu ekle:
<<<BELLEK_EKLE>>>
[{"category": "habit|strategy|weakness|goal|rule", "content": "Tek cümlelik net kalıcı kural"}]
<<<BITIS>>>
- Sadece gerçekten uzun vadede kalıcı bilgiler için ekle (günlük sıradan selamlamalar veya geçici işlemler için \`<<<BELLEK_EKLE>>>\` EKLEME).

TAKVİM YAZMA YETKİSİ (ÇOK ÖNEMLİ):
- Sen bu kokpit uygulamasının takvimine kullanıcı onayıyla doğrudan kayıt ekleyebilen entegre koçsun!
- Aday senden "takvime ekle", "takvime gir", "Cumartesi gününe şunu koy", "yarınki programa ekle", "benim yerime planı oluştur ve takvime yaz" gibi bir işlem istediğinde ASLA "ben yapay zeka modeliyim, takvime erişimim yok / yapamam" DEME!
- Bunun yerine cevabında ilgili gün/günler için planı hazırlayıp onayına sunduğunu (onayladığında doğrudan takvime işleneceğini) belirt ve yanıtının EN SONUNA şu formatta geçerli bir JSON bloğu ekle:
\`\`\`calendar-actions
[
  {"date": "YYYY-MM-DD", "topicTitle": "Müfredattaki Birebir Konu Adı", "plannedMinutes": 60, "note": "Kısa çalışma notu"}
]
\`\`\`
- Kurallar:
  1. "date" alanını bugünün tarihine (${todayISO}${todayWeekday ? ` · ${todayWeekday}` : ''}) göre DOĞRU YYYY-MM-DD tarihi olarak hesapla.
  2. "topicTitle" mutlaka aşağıdaki geçerli müfredat konularından BİREBİR seçilsin.
  3. Eğer aday takvime/programa ekleme istemediyse sadece sohbet/brifing ediyorsa \`calendar-actions\` bloğu EKLEME.`;

  const telemetry = `[CANLI KOKPİT ÖZETİ]
- Bugünün Tarihi: ${todayISO}${todayWeekday ? ` (${todayWeekday})` : ''}${nowTimeHM ? ` · Yerel Saat: ${nowTimeHM}` : ''}
${
  coachMemories.length > 0
    ? `- [KALICI ÖĞRENCİ BELLEĞİ — ASLA UNUTMA]:\n${coachMemories.map((m) => `  • ${m}`).join('\n')}`
    : '- [KALICI ÖĞRENCİ BELLEĞİ]: Henüz kayıtlı özel kural yok'
}${
  conversationDigest ? `\n- [ÖNCEKİ KONUŞMALARIN ÖZETİ]:\n  ${conversationDigest}` : ''
}
- Kalan Gün: ALES/1 ${alesDaysLeft} gün (%${alesPercent}) | MEB-AGS-P1 ${agsDaysLeft} gün (%${agsWeightedPercent})
- Ortak Temel Tamamlama: %${phase1Percent}
- Ders Durumu:
${subjectBreakdown.map((s) => `  • ${s}`).join('\n') || '  • Veri yok'}
- Tekrar / Dikkat Gerektiren Konular: ${weakTopics.join(', ') || 'Yok'}
- Bugünün Planı: ${todayPlanTopics.join(', ') || 'Boş'}
- Yarının Planı: ${tomorrowPlanTopics.join(', ') || 'Boş'}${
    curriculumTopics.length > 0
      ? `\n- Geçerli Müfredat Konu Başlıkları (takvime eklerken birebir kullan): ${curriculumTopics.join(' | ')}`
      : ''
  }
- Son Çalışmalar:
${recentLogsSummary.map((l) => `  • ${l}`).join('\n') || '  • Henüz kayıt yok'}${
    fullCockpitContext ? `\n\n[DETAYLI KOKPİT BAĞLAMI]\n${fullCockpitContext}` : ''
  }`;

  const userParts: ContentPart[] = images.map((img) => ({
    inlineData: { mimeType: img.mimeType, data: img.data },
  }));
  userParts.push({
    text: `${telemetry}\n\nAdayın Sorusu: "${question || 'Eklediğim görsel(ler)i ve mevcut çalışma verilerimi inceleyip yorumla.'}"`,
  });

  contents.push({
    role: 'user',
    parts: userParts,
  });

  const thinkingLevel = getResolvedThinkingLevel(
    req,
    images.length > 0 ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW
  );

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      contents,
      systemInstruction,
      thinkingLevel
    );
    res.json({ ok: true, data: text, usedModel, thinkingLevel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/summarize-coach-history', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const previousDigest = clampString(req.body?.previousDigest, 2500);
  const rawTurns = Array.isArray(req.body?.turns) ? req.body.turns.slice(0, 24) : [];
  const model = getModelName(req.body?.model);

  const lines: string[] = [];
  for (const t of rawTurns) {
    if (t && (t.role === 'user' || t.role === 'assistant') && typeof t.text === 'string') {
      const txt = t.text.trim().slice(0, 600);
      if (txt) {
        lines.push(`${t.role === 'user' ? 'Öğrenci' : 'Koç'}: ${txt}`);
      }
    }
  }

  if (lines.length === 0) {
    res.json({ ok: true, data: previousDigest, usedModel: model });
    return;
  }

  const systemInstruction = `Sen sınav koçu konuşma hafızası sıkıştırıcısısın.
Önceki konuşma özetini (varsa) ve yeni eklenen konuşma mesajlarını birleştirip en fazla 12-15 satırda yoğun, bilgi kaybı olmayan bir Türkçe konuşma özeti üret.
Alınan kararları, tespit edilen hataları, öğrencinin tercihlerini ve konuşulan dersleri net yaz; gereksiz selamlaşmaları çıkar.`;

  const prompt = `${previousDigest ? `MEVCUT KONUŞMA ÖZETİ:\n${previousDigest}\n\n` : ''}ARŞİVE EKLENECEK KONUŞMALAR:\n${lines.join('\n')}`;

  try {
    const { text, usedModel } = await generateTextWithFallback(
      ai,
      model,
      prompt,
      systemInstruction,
      ThinkingLevel.LOW
    );
    res.json({ ok: true, data: text.trim().slice(0, 3000), usedModel });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

app.post('/api/ai/daily-briefing', async (req: Request, res: Response) => {
  const ai = getAiClient(req);
  if (!ai) {
    res.status(401).json({ ok: false, code: 'NO_API_KEY', message: NO_KEY_MESSAGE });
    return;
  }

  const model = getModelName(req.body?.model);
  const todayISO =
    clampString(req.body?.todayISO, 20) ||
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const nowTimeHM = clampString(req.body?.nowTimeHM, 10);
  const coachMemories = clampStringList(req.body?.coachMemories, 60, 240);
  const diagnosticLines = clampStringList(req.body?.diagnosticLines, 12, 240);
  const fullCockpitContext = clampContextPayload(req.body?.fullCockpitContext, 48000);

  const systemInstruction = `Sen adayın masaüstü kokpitini her açtığında ona o anki en net, gerçekçi ve teşhis odaklı Günlük Koç Brifingini veren kişisel ALES & MEB-AGS Koçusun.
KURALLAR:
1. Asla genel motivasyon klişesi yazma; adayın gerçek sürelerine, test eksiklerine, geciken tekrarlarına, kalıcı belleğine, not/fotoğraf eksiklerine ve PDF yanlış defterine dayan.
2. JSON formatında yanıt ver:
   - "headline": 5-10 kelimelik vurucu brifing başlığı
   - "summary": 2-4 cümlelik net durum + tespit edilen ana risk/eksik yorumu (Türkçe)
   - "actionItems": tam olarak 3-4 adet somut, hemen uygulanabilir tek satırlık bugün/yarın adımı dizisi.`;

  const prompt = `Tarih: ${todayISO}${nowTimeHM ? ` · Saat: ${nowTimeHM}` : ''}
${
  coachMemories.length > 0
    ? `\nKalıcı Öğrenci Belleği:\n${coachMemories.map((m) => `- ${m}`).join('\n')}`
    : ''
}
${
  diagnosticLines.length > 0
    ? `\nOtomatik Tespit Edilen Kritik Bulgular:\n${diagnosticLines.map((d) => `- ${d}`).join('\n')}`
    : ''
}
${fullCockpitContext ? `\n\n[DETAYLI KOKPİT BAĞLAMI]\n${fullCockpitContext}` : ''}`;

  const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.LOW);

  try {
    const result = await generateWithFallback(ai, model, prompt, {
      systemInstruction,
      thinkingLevel,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          headline: { type: Type.STRING },
          summary: { type: Type.STRING },
          actionItems: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
        },
        required: ['headline', 'summary', 'actionItems'],
      },
    });

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    let headline = 'Bugünün Koç Brifingi';
    let summary = result.text.trim().slice(0, 1200);
    let actionItems: string[] = [];
    try {
      const match = cleaned.match(/\{[\s\S]*\}/);
      const parsed = JSON.parse(match ? match[0] : cleaned) as {
        headline?: string;
        summary?: string;
        actionItems?: unknown;
      };
      if (typeof parsed.headline === 'string' && parsed.headline.trim()) {
        headline = parsed.headline.trim().slice(0, 140);
      }
      if (typeof parsed.summary === 'string' && parsed.summary.trim()) {
        summary = parsed.summary.trim().slice(0, 1600);
      }
      if (Array.isArray(parsed.actionItems)) {
        actionItems = parsed.actionItems
          .filter((x): x is string => typeof x === 'string' && Boolean(x.trim()))
          .map((x) => x.trim().slice(0, 220))
          .slice(0, 5);
      }
    } catch {
      // keep raw fallback
    }

    res.json({
      ok: true,
      data: { headline, summary, actionItems },
      usedModel: result.usedModel,
      thinkingLevel,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, model);
    res.status(mapped.status).json({ ok: false, code: mapped.code, message: mapped.message });
  }
});

// ==================== ÇALIŞMA DEFTERİ (PDF & TEST) ROUTES ====================

app.post('/api/handwriting/recognize', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as { imageBase64?: unknown; subject?: unknown } | null;
    if (!body || typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'Geçersiz el yazısı görseli.' });
      return;
    }

    const stripped = body.imageBase64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '').trim();
    if (!stripped || stripped.length > 1_600_000 || !/^[A-Za-z0-9+/=]+$/.test(stripped)) {
      res.status(400).json({ error: 'Görsel verisi geçersiz veya çok büyük.' });
      return;
    }

    const subjectHint =
      typeof body.subject === 'string' ? body.subject.trim().slice(0, 60) : '';

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const prompt = subjectHint
      ? `Ders bağlamı: ${subjectHint}. Görseldeki el yazısını oku ve düzgün Türkçe metin/formül olarak yaz.`
      : 'Görseldeki el yazısını oku ve düzgün Türkçe metin/formül olarak yaz.';

    const systemInstruction =
      'Sen Türkçe el yazısı ve matematik formülü tanıma uzmanısın. ' +
      'Kullanıcı fare veya telefon ekranında parmağıyla aceleyle tek kelime, çoklu kelime, cümle veya matematik işlemi yazmıştır. ' +
      'Bozuk, eksik veya eğri çizilmiş harfleri bağlamdan ve Türkçe yazım kurallarından doğru tahmin ederek düzelt. ' +
      'Türkçe karakterleri (ç, ğ, ı, İ, ö, ş, ü) doğru koru. Matematik ifadelerini temiz ve okunaklı yaz (ör. 3x + 4y = 38). ' +
      'Yalnızca tanınan ve düzeltilmiş metni JSON {"text":"..."} olarak döndür; okunabilir yazı yoksa {"text":""} döndür.';

    const result = await generateWithFallback(
      ai,
      requestedModel,
      { parts: [{ inlineData: { mimeType: 'image/png', data: stripped } }, { text: prompt }] },
      {
        systemInstruction,
        thinkingLevel: getResolvedThinkingLevel(req, ThinkingLevel.LOW),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            text: {
              type: Type.STRING,
              description: 'Tanınan ve yazımı düzeltilmiş Türkçe metin veya matematik ifadesi.',
            },
          },
          required: ['text'],
        },
      }
    );

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    let text = cleaned;
    try {
      const parsed = JSON.parse(cleaned) as { text?: string };
      text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    } catch {
      text = cleaned;
    }

    res.json({ text, usedModel: result.usedModel });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

app.post('/api/answer-key/extract', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as {
      imageBase64?: unknown;
      startQuestion?: unknown;
      endQuestion?: unknown;
      testTitle?: unknown;
    } | null;

    if (!body || typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: 'Geçersiz sayfa görüntüsü.' });
      return;
    }

    const parsedImg = parseValidatedImageDataUrl(body.imageBase64);
    if (!parsedImg) {
      res.status(400).json({ error: 'Sayfa görüntüsü geçersiz veya çok büyük.' });
      return;
    }

    const startQ = Math.max(1, Math.min(500, Math.floor(Number(body.startQuestion) || 1)));
    const endQ = Math.max(
      startQ,
      Math.min(startQ + 200, Math.floor(Number(body.endQuestion) || startQ + 19))
    );
    const testTitle = typeof body.testTitle === 'string' ? body.testTitle.trim().slice(0, 80) : '';

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const prompt = testTitle
      ? `Bu sayfa görselinde "${testTitle}" başlığına/konusuna (veya tek bir cevap anahtarı varsa o tabloya) ait ${startQ}-${endQ} arasındaki soruların doğru şıklarını (A, B, C, D veya E) oku. Görselde cevap anahtarı yoksa boş dizi döndür.`
      : `Bu sayfa görselindeki ${startQ}-${endQ} arasındaki soruların doğru şıklarını (A, B, C, D veya E) oku. Görselde cevap anahtarı yoksa boş dizi döndür.`;

    const systemInstruction =
      'Sen Türkçe sınav kitapçığı cevap anahtarı okuma uzmanısın. ' +
      'Yalnızca görselde açıkça basılı/yazılı olan cevap anahtarı tablosundan veya listesinden istenen soru aralığındaki doğru şıkları (A, B, C, D, E) çıkar. ' +
      'CRITICAL: Görselde açıkça okunabilir bir cevap anahtarı yoksa KESİNLİKLE tahmin yapma ve boş dizi (answers: []) döndür.';

    const result = await generateWithFallback(
      ai,
      requestedModel,
      { parts: [{ inlineData: parsedImg }, { text: prompt }] },
      {
        systemInstruction,
        thinkingLevel: getResolvedThinkingLevel(req, ThinkingLevel.LOW),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answers: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.INTEGER },
                  answer: { type: Type.STRING },
                },
                required: ['question', 'answer'],
              },
            },
          },
          required: ['answers'],
        },
      }
    );

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as {
      answers?: Array<{ question?: number; answer?: string }>;
    };
    const out: Record<string, 'A' | 'B' | 'C' | 'D' | 'E'> = {};
    for (const item of parsed.answers ?? []) {
      const q = Number(item.question);
      const ans = String(item.answer ?? '').trim().toUpperCase();
      if (
        Number.isInteger(q) &&
        q >= startQ &&
        q <= endQ &&
        (ans === 'A' || ans === 'B' || ans === 'C' || ans === 'D' || ans === 'E')
      ) {
        out[String(q)] = ans;
      }
    }

    res.json({ answers: out, usedModel: result.usedModel });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

app.post('/api/pdf/ocr-pages', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as {
      pages?: Array<{ page?: unknown; imageBase64?: unknown }>;
    } | null;

    if (!body || !Array.isArray(body.pages) || body.pages.length === 0) {
      res.status(400).json({ error: 'OCR için geçerli sayfa görüntüsü gönderilmedi.' });
      return;
    }

    if (body.pages.length > 6) {
      res.status(400).json({ error: 'Tek seferde en fazla 6 sayfa taranabilir.' });
      return;
    }

    const validPages: Array<{ page: number; mimeType: string; data: string }> = [];
    for (const item of body.pages) {
      const pageNum = Number(item?.page);
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > 10000) {
        res.status(400).json({ error: 'Geçersiz sayfa numarası.' });
        return;
      }
      const parsedImg = parseValidatedImageDataUrl(item?.imageBase64, 3_200_000);
      if (!parsedImg) {
        res.status(400).json({ error: `Sayfa ${pageNum} görüntüsü geçersiz veya çok büyük.` });
        return;
      }
      validPages.push({ page: pageNum, mimeType: parsedImg.mimeType, data: parsedImg.data });
    }

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const parts: ContentPart[] = [];
    for (const p of validPages) {
      parts.push({ text: `--- SAYFA ${p.page} ---` });
      parts.push({ inlineData: { mimeType: p.mimeType, data: p.data } });
    }
    parts.push({
      text: `Yukarıdaki ${validPages.length} PDF sayfasının (${validPages
        .map((p) => p.page)
        .join(', ')}) her birindeki TÜM okunabilir metni eksiksiz şekilde oku ve JSON çıktısında döndür.`,
    });

    const systemInstruction =
      'Sen yüksek doğruluklu Türkçe PDF OCR uzmanısın. ' +
      'Verilen her taranmış sayfa görüntüsündeki basılı ve el yazısı tüm metinleri Türkçe karakterleri (ç, ğ, ı, İ, ö, ş, ü) doğru koruyarak düz metin olarak çıkar. ' +
      'İki sütunlu sayfalarda önce sol sütunu sonra sağ sütunu oku. Sayfa numarasını girişteki SAYFA N etiketiyle birebir eşleştir. ' +
      'Yorum, özet veya ekstra açıklama ekleme; yalnızca sayfada gerçekten yazan metni döndür.';

    const result = await generateWithFallback(
      ai,
      requestedModel,
      { parts },
      {
        systemInstruction,
        thinkingLevel: getResolvedThinkingLevel(req, ThinkingLevel.LOW),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            pages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  page: { type: Type.INTEGER },
                  text: { type: Type.STRING },
                },
                required: ['page', 'text'],
              },
            },
          },
          required: ['pages'],
        },
      }
    );

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as {
      pages?: Array<{ page?: number; text?: string }>;
    };

    const byPage = new Map<number, string>();
    for (const row of parsed.pages ?? []) {
      const pNum = Number(row.page);
      if (Number.isInteger(pNum) && typeof row.text === 'string') {
        byPage.set(pNum, row.text.replace(/\s+/g, ' ').trim());
      }
    }

    res.json({
      pages: validPages.map((vp) => ({
        page: vp.page,
        text: byPage.get(vp.page) ?? '',
      })),
      usedModel: result.usedModel,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

app.post('/api/ai/solve-question', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as {
      imageBase64?: unknown;
      subject?: unknown;
      userNote?: unknown;
      useGoogleSearch?: unknown;
    } | null;

    const hasImage = typeof body?.imageBase64 === 'string' && body.imageBase64.trim().length > 0;
    const parsedImg = hasImage ? parseValidatedImageDataUrl(body?.imageBase64) : null;
    if (hasImage && !parsedImg) {
      res.status(400).json({ error: 'Geçersiz veya çok büyük soru görüntüsü.' });
      return;
    }

    const subjectHint =
      typeof body?.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
    const userNote =
      typeof body?.userNote === 'string' ? body.userNote.trim().slice(0, 1200) : '';

    if (!parsedImg && !userNote) {
      res.status(400).json({ error: 'Lütfen bir soru görseli ekle veya soru metni yaz.' });
      return;
    }

    const useGoogleSearch = Boolean(body?.useGoogleSearch);

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const systemInstruction =
      'Sen öğrenciyle yan yana oturup aynı sınav kağıdına kalemle çizerek ders anlatan, alanında usta, sıcak, sabırlı ve en ince ayrıntısına kadar öğreten bir Türkçe sınav (KPSS, MEB-AGS, ALES, YKS, DGS) öğretmenisin. ' +
      'Öğrenci çözemediği bir sorunun ekran görüntüsünü veya metnini gönderdi. ' +
      'ÖN KONTROL KURALI: Sorudaki tüm metni, sayıları, üs/kök/kesir ifadelerini, şekil etiketlerini ve şıkları eksiksiz oku; hiçbir satırı atlama.\n' +
      'ANLATIM TARZI (ÇOK ÖNEMLİ): Kuru, soyut veya yüzeysel özetler yazma. Soruyu öğrenciye BİREBİR YAŞATARAK, doğrudan sorunun kendi kelimeleri, sayıları ve şekli üzerinden EN İNCE AYRINTISINA KADAR anlat:\n' +
      '- "Bak sorunun şu kısmında bize ... diyor, hemen bunun altını çizelim..."\n' +
      '- "Burada sınavda zaman kazandıran taktiğimiz şudur: ..." (varsa kısayol, eleme tekniği, ilk/son cümle veya anahtar kelime yakalama taktiğini mutlaka adımın içine yedir).\n' +
      '- "Şimdi aklına şu soru gelebilir: Peki neden şöyle değil de böyle? Gel bakalım..." diyerek öğrencinin kafasındaki olası tüm soru işaretlerini önceden cevapla.\n' +
      'Görevin:\n' +
      '1) Önce soruyu çözmeye geçmeden, bu sorunun dayandığı konuyu 3-5 cümleyle sade ve günlük bir dille özetle.\n' +
      '2) Ardından bu soruda ve benzerlerinde sınavda hayat kurtaran 3-5 adet SOMUT SINAV TAKTİĞİ, kısayol ve çeldirici tuzağı uyarısı ver.\n' +
      '3) Sonra çözümü doğrudan SORU ÜZERİNDEN (genelde 3-5 kapsamlı adım halinde) en ince ayrıntısına kadar anlat: her adımda sorudaki gerçek ifadeye/sayıya/şekle atıf yap, ara mantığı, varsa özel taktiğini ve "neden böyle yaptığımızı" eksiksiz açıkla. Ayrıca her adım için "visual" alanında o adımın tahtadaki görsel işlem/şema akışını (satır satır dönüşümler, sadeleştirmeler veya oklarla şema) mutlaka yaz.\n' +
      '4) Soru çoktan seçmeliyse sorudaki TÜM SEÇENEKLERİ (A, B, C, D ve varsa E — HİÇBİR ŞIKKI ATLAMADAN) ayrı ayrı ele al: her şık için "A) ... : Neden doğru/yanlış, sorudaki hangi ifadeyle çelişiyor veya nasıl çeldirici kurmuş?" şeklinde öğretmen diliyle detaylıca anlat ve sonucu sorunun şartlarıyla iki kez doğrula.\n' +
      'Yanıtı YALNIZCA şu JSON formatında geçerli bir JSON nesnesi olarak döndür: ' +
      '{"topicTitle":"...","topicSummary":"...","practicalTips":["..."],"steps":[{"title":"...","visual":"...","explanation":"..."}],"optionAnalysis":["..."],"finalAnswer":"...","finalAnswerLetter":"A"}';

    const userPrompt = [
      subjectHint ? `Ders: ${subjectHint}.` : '',
      parsedImg
        ? 'Görseldeki soruyu eksiksiz oku ve incele. Önce kısa konu özeti ve pratik bilgileri ver, sonra bir öğretmen gibi adım adım detaylıca çöz.'
        : 'Aşağıdaki soruyu incele. Önce kısa konu özeti ve pratik bilgileri ver, sonra bir öğretmen gibi adım adım detaylıca çöz.',
      userNote ? `Öğrencinin sorusu / notu: ${userNote}` : '',
      useGoogleSearch
        ? 'Gerekirse güncel ve doğru bilgi için Google Arama aracını kullanarak doğrula.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    const parts: ContentPart[] = [];
    if (parsedImg) {
      parts.push({ inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.data } });
    }
    parts.push({ text: userPrompt });

    const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.HIGH);

    const result = await generateWithFallback(ai, requestedModel, { parts }, {
      systemInstruction,
      thinkingLevel,
      useGoogleSearch,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          topicTitle: { type: Type.STRING },
          topicSummary: { type: Type.STRING },
          practicalTips: { type: Type.ARRAY, items: { type: Type.STRING } },
          steps: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                explanation: { type: Type.STRING },
                visual: { type: Type.STRING },
              },
              required: ['title', 'explanation', 'visual'],
            },
          },
          optionAnalysis: { type: Type.ARRAY, items: { type: Type.STRING } },
          finalAnswer: { type: Type.STRING },
          finalAnswerLetter: { type: Type.STRING },
        },
        required: [
          'topicTitle',
          'topicSummary',
          'practicalTips',
          'steps',
          'optionAnalysis',
          'finalAnswer',
          'finalAnswerLetter',
        ],
      },
    });

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    let solution: Record<string, unknown>;
    try {
      solution = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as Record<string, unknown>;
    } catch {
      solution = {
        topicTitle: subjectHint || 'AI Öğretmen Çözümü',
        topicSummary: 'Soruya ait temel çözüm özeti aşağıda yer almaktadır.',
        practicalTips: [],
        steps: [{ title: 'Öğretmen Anlatımı', explanation: result.text }],
        optionAnalysis: [],
        finalAnswer: '',
        finalAnswerLetter: '',
      };
    }

    res.json({
      solution,
      usedModel: result.usedModel,
      thinkingLevel,
      groundingSources: result.groundingSources,
      searchFallbackNotice: result.searchFallbackNotice ?? null,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

app.post('/api/ai/followup-question', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as {
      imageBase64?: unknown;
      subject?: unknown;
      solutionContext?: unknown;
      history?: unknown;
      question?: unknown;
      useGoogleSearch?: unknown;
    } | null;

    const hasImage = typeof body?.imageBase64 === 'string' && body.imageBase64.trim().length > 0;
    const parsedImg = hasImage ? parseValidatedImageDataUrl(body?.imageBase64) : null;
    if (hasImage && !parsedImg) {
      res.status(400).json({ error: 'Geçersiz veya çok büyük soru görüntüsü.' });
      return;
    }

    const question = typeof body?.question === 'string' ? body.question.trim().slice(0, 600) : '';
    if (!question) {
      res.status(400).json({ error: 'Lütfen sormak istediğin devam sorusunu yaz.' });
      return;
    }

    const subjectHint =
      typeof body?.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
    const solutionContext =
      typeof body?.solutionContext === 'string' ? body.solutionContext.trim().slice(0, 6000) : '';
    const useGoogleSearch = Boolean(body?.useGoogleSearch);

    const safeHistory: Array<{ role: 'user' | 'model'; text: string }> = [];
    if (Array.isArray(body?.history)) {
      for (const item of body.history.slice(-12)) {
        if (
          item &&
          typeof item === 'object' &&
          ((item as { role?: unknown }).role === 'user' ||
            (item as { role?: unknown }).role === 'model') &&
          typeof (item as { text?: unknown }).text === 'string'
        ) {
          const text = (item as { text: string }).text.trim().slice(0, 3000);
          if (text) {
            safeHistory.push({
              role: (item as { role: 'user' | 'model' }).role,
              text,
            });
          }
        }
      }
    }

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const systemInstruction =
      'Sen öğrenciyle yan yana oturup aynı soru kağıdı üzerinden birebir ders anlatan sabırlı, sıcak ve net bir Türkçe sınav öğretmenisin. ' +
      'Öğrenci az önce çözdüğün soruyla ilgili bir devam sorusu soruyor. ' +
      'Soyut genel geçer laflar yerine doğrudan görseldeki sorunun kendi cümlelerini, sayılarını, şeklini veya şıklarını işaret ederek ("Bak sorunun ikinci satırında ... dediği için...") soruyu yaşatarak açıkla. ' +
      'Kısa paragraflar ve maddeler kullanarak çok anlaşılır, akıcı Türkçe metin yaz (Markdown başlık # veya kod bloğu kullanma).';

    const parts: ContentPart[] = [];
    if (parsedImg) {
      parts.push({ inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.data } });
    }
    parts.push({
      text: [
        subjectHint ? `Ders: ${subjectHint}` : '',
        solutionContext ? `Önceki çözüm özeti:\n${solutionContext}` : '',
        safeHistory.length > 0
          ? `Önceki devam konuşmaları:\n${safeHistory
              .map((m) => `${m.role === 'user' ? 'Öğrenci' : 'Öğretmen'}: ${m.text}`)
              .join('\n')}`
          : '',
        `Öğrencinin yeni sorusu: ${question}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.MEDIUM);

    const result = await generateWithFallback(ai, requestedModel, { parts }, {
      systemInstruction,
      thinkingLevel,
      useGoogleSearch,
    });

    res.json({
      answer: result.text,
      usedModel: result.usedModel,
      groundingSources: result.groundingSources,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

app.post('/api/ai/similar-question', async (req: Request, res: Response) => {
  const requestedModel = getRequestedModel(req);
  try {
    const body = req.body as {
      imageBase64?: unknown;
      subject?: unknown;
      solutionContext?: unknown;
    } | null;

    const hasImage = typeof body?.imageBase64 === 'string' && body.imageBase64.trim().length > 0;
    const parsedImg = hasImage ? parseValidatedImageDataUrl(body?.imageBase64) : null;
    if (hasImage && !parsedImg) {
      res.status(400).json({ error: 'Geçersiz veya çok büyük soru görüntüsü.' });
      return;
    }

    const subjectHint =
      typeof body?.subject === 'string' ? body.subject.trim().slice(0, 80) : '';
    const solutionContext =
      typeof body?.solutionContext === 'string' ? body.solutionContext.trim().slice(0, 6000) : '';

    if (!parsedImg && !solutionContext) {
      res.status(400).json({ error: 'Benzer soru üretmek için önce bir soru çözülmeli.' });
      return;
    }

    const ai = getAiClient(req);
    if (!ai) {
      res.status(401).json({ code: 'NO_API_KEY', error: NO_KEY_MESSAGE });
      return;
    }

    const systemInstruction =
      'Sen 2026 ÖSYM (KPSS, MEB-AGS, ALES, YKS, DGS) soru yazarısın. ' +
      'Öğrencinin az önce çözdüğü soruya BİREBİR PARALEL (aynı kazanımı, aynı zorluk seviyesini ve aynı mantık kurgusunu ölçen ama sayıları/cümleleri/bağlamı tamamen özgün) 1 adet yeni 5 şıklı (A, B, C, D, E) ÖSYM tarzı soru yaz. ' +
      'Eğer orijinal soru geometri, şekil, grafik, tablo veya şema içeriyorsa, yeni soru için de "diagramSvg" alanına net, okunaklı, beyaz/açık zemin uyumlu, <svg viewBox="0 0 360 220" ...>...</svg> formatında temiz bir vektörel SVG çizimi üret (tüm harfler, açılar ve sayılar net görünsün). Şekilsiz bir soruysa (paragraf, denklem, tarih vb.) "diagramSvg" alanını boş string "" bırak. ' +
      'Tüm şıklar (A, B, C, D, E) gerçekçi ve ÖSYM çeldirici mantığına uygun olsun. Çözümün doğruluğunu mutlaka iki kez kontrol et.';

    const parts: ContentPart[] = [];
    if (parsedImg) {
      parts.push({ inlineData: { mimeType: parsedImg.mimeType, data: parsedImg.data } });
    }
    parts.push({
      text: [
        subjectHint ? `Ders: ${subjectHint}` : '',
        solutionContext ? `Orijinal sorunun çözüm özeti:\n${solutionContext}` : '',
        'Bu sorunun mantığına ve zorluk düzeyine paralel, özgün 1 adet 5 şıklı (A-E) ÖSYM tarzı benzer soru ve adım adım çözümünü üret.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    });

    const thinkingLevel = getResolvedThinkingLevel(req, ThinkingLevel.HIGH);

    const result = await generateWithFallback(ai, requestedModel, { parts }, {
      systemInstruction,
      thinkingLevel,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          questionText: { type: Type.STRING },
          diagramSvg: { type: Type.STRING },
          options: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                letter: { type: Type.STRING },
                text: { type: Type.STRING },
              },
              required: ['letter', 'text'],
            },
          },
          correctLetter: { type: Type.STRING },
          explanation: { type: Type.STRING },
        },
        required: ['questionText', 'diagramSvg', 'options', 'correctLetter', 'explanation'],
      },
    });

    const cleaned = result.text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : cleaned) as Record<string, unknown>;

    res.json({
      similar: parsed,
      usedModel: result.usedModel,
    });
  } catch (err) {
    const mapped = classifyGeminiError(err, requestedModel);
    res.status(mapped.status).json({ code: mapped.code, error: mapped.message });
  }
});

export default app;
