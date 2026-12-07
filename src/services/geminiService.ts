export interface GeminiErrorResult {
  ok: false;
  code: string;
  message: string;
}

export interface GeminiSuccessResult<T = string> {
  ok: true;
  data: T;
  usedModel: string;
  thinkingLevel?: string;
  suggestions?: string[];
}

export type GeminiResponse<T = string> = GeminiSuccessResult<T> | GeminiErrorResult;

export interface AiHealthStatus {
  ok: boolean;
  configured: boolean;
  defaultModel: string;
}

export interface AiModelsCheckResult {
  ok: boolean;
  count: number;
  totalFound: number;
  models: string[];
  defaultModel: string;
  message?: string;
}

export interface ImageUploadPayload {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
}

export interface CoachHistoryMessage {
  role: 'user' | 'assistant';
  text: string;
}

const USER_GEMINI_API_KEY_STORAGE = 'ales_ags_kokpit_user_gemini_api_key_v1';
const LEGACY_PDF_API_KEY_STORAGE = 'calisma_defteri_gemini_api_key_v1';
const USER_THINKING_LEVEL_STORAGE = 'ales_ags_kokpit_thinking_level_v1';
const LEGACY_PDF_THINKING_LEVEL_STORAGE = 'calisma_defteri_thinking_level_v1';

export type AiThinkingPreference = 'auto' | 'low' | 'medium' | 'high';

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

export const NO_USER_API_KEY_MESSAGE =
  'Henüz kişisel Gemini API anahtarını girmedin. Ayarlar → Gemini AI & Model Yönlendirici bölümünden kendi API anahtarını girip kaydedebilirsin.';

export function getUserGeminiApiKey(): string {
  if (typeof window === 'undefined') return '';
  try {
    const primary = (window.localStorage.getItem(USER_GEMINI_API_KEY_STORAGE) ?? '').trim();
    if (primary) return primary;
    return (window.localStorage.getItem(LEGACY_PDF_API_KEY_STORAGE) ?? '').trim();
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
      window.localStorage.removeItem(LEGACY_PDF_API_KEY_STORAGE);
    } else {
      window.localStorage.setItem(USER_GEMINI_API_KEY_STORAGE, trimmed);
      window.localStorage.setItem(LEGACY_PDF_API_KEY_STORAGE, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearUserGeminiApiKey(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(USER_GEMINI_API_KEY_STORAGE);
    window.localStorage.removeItem(LEGACY_PDF_API_KEY_STORAGE);
  } catch {
    // ignore storage errors
  }
}

export function hasUserGeminiApiKey(): boolean {
  return getUserGeminiApiKey().length >= 15;
}

async function postAiRoute<T = string>(
  endpoint: string,
  body: Record<string, unknown>
): Promise<GeminiResponse<T>> {
  const apiKey = getUserGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      code: 'NO_API_KEY',
      message: NO_USER_API_KEY_MESSAGE,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      code: 'OFFLINE',
      message: 'İnternet bağlantısı yok. Tüm yerel özellikler çevrimdışı çalışmaya devam eder; AI özellikleri için bağlantı gerekir.',
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-gemini-api-key': apiKey,
      },
      body: JSON.stringify({
        ...body,
        thinkingLevel: getAiThinkingPreference(),
      }),
    });

    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        code: json?.code ?? 'SERVER_ERROR',
        message:
          json?.message ??
          (res.ok
            ? 'AI servisi şu an yanıt veremedi. Lütfen uygulamayı yeniden yükleyip tekrar deneyin.'
            : `AI isteği tamamlanamadı (HTTP ${res.status}). Lütfen tekrar deneyin.`),
      };
    }

    return {
      ok: true,
      data: json.data as T,
      usedModel: json.usedModel ?? 'gemini-3.6-flash',
      ...(typeof json.thinkingLevel === 'string' ? { thinkingLevel: json.thinkingLevel } : {}),
      ...(Array.isArray(json.suggestions) ? { suggestions: json.suggestions as string[] } : {}),
    };
  } catch (err) {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      message: `Sunucuya ulaşılamadı: ${err instanceof Error ? err.message : 'Bağlantı hatası'}`,
    };
  }
}

export async function checkAiHealth(): Promise<AiHealthStatus> {
  const apiKey = getUserGeminiApiKey();
  if (!apiKey) {
    return { ok: true, configured: false, defaultModel: 'gemini-3.6-flash' };
  }
  try {
    const res = await fetch('/api/ai/health', {
      headers: { 'x-gemini-api-key': apiKey },
    });
    if (!res.ok) {
      return { ok: false, configured: false, defaultModel: 'gemini-3.6-flash' };
    }
    return (await res.json()) as AiHealthStatus;
  } catch {
    return { ok: false, configured: false, defaultModel: 'gemini-3.6-flash' };
  }
}

export async function fetchAvailableAiModels(overrideApiKey?: string): Promise<AiModelsCheckResult> {
  const apiKey = (overrideApiKey ?? getUserGeminiApiKey()).trim();
  if (!apiKey) {
    return {
      ok: false,
      count: 0,
      totalFound: 0,
      models: [],
      defaultModel: 'gemini-3.6-flash',
      message: NO_USER_API_KEY_MESSAGE,
    };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      count: 0,
      totalFound: 0,
      models: [],
      defaultModel: 'gemini-3.6-flash',
      message: 'İnternet bağlantısı yok. Model listesini kontrol etmek için çevrimiçi olmalısın.',
    };
  }

  try {
    const res = await fetch('/api/ai/models', {
      headers: { 'x-gemini-api-key': apiKey },
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.ok) {
      return {
        ok: false,
        count: 0,
        totalFound: 0,
        models: [],
        defaultModel: 'gemini-3.6-flash',
        message:
          json?.message ??
          `API anahtarı doğrulanamadı (HTTP ${res.status}). Lütfen girdiğin Gemini API anahtarını kontrol et.`,
      };
    }

    return {
      ok: true,
      count: Number(json.count) || 0,
      totalFound: Number(json.totalFound) || Number(json.count) || 0,
      models: Array.isArray(json.models) ? (json.models as string[]) : [],
      defaultModel: typeof json.defaultModel === 'string' ? json.defaultModel : 'gemini-3.6-flash',
    };
  } catch (err) {
    return {
      ok: false,
      count: 0,
      totalFound: 0,
      models: [],
      defaultModel: 'gemini-3.6-flash',
      message: `Sunucuya ulaşılamadı: ${err instanceof Error ? err.message : 'Bağlantı hatası'}`,
    };
  }
}

export interface ExtractedNoteImageResult {
  suggestedCaption: string;
  extractedText: string;
}

export async function extractNoteFromImage(
  params: {
    image: ImageUploadPayload;
    topicTitle?: string;
    subjectName?: string;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<ExtractedNoteImageResult>> {
  return postAiRoute<ExtractedNoteImageResult>('/api/ai/extract-note-image', {
    ...params,
    model,
  });
}

export async function sendTopicChatMessage(
  params: {
    topicTitle: string;
    subjectName: string;
    subtopics: string[];
    examLabel: string;
    userNote: string;
    notePhotoDigest?: string;
    testSummary: string;
    history: CoachHistoryMessage[];
    message: string;
    image?: ImageUploadPayload | null;
    images?: ImageUploadPayload[];
    fullCockpitContext?: unknown;
    [extra: string]: unknown;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/topic-chat', { ...params, model });
}

export async function analyzeQuestionImage(
  params: {
    image: ImageUploadPayload;
    userQuestion?: string;
    curriculumTopics: string[];
    fullCockpitContext?: unknown;
    [extra: string]: unknown;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/analyze-question', { ...params, model });
}

export async function analyzeTestPerformance(
  params: {
    testSummaries: string[];
    userFocus?: string;
    fullCockpitContext?: unknown;
    [extra: string]: unknown;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/analyze-tests', { ...params, model });
}

export async function generateWeeklyPlanSuggestion(
  params: {
    dailyTargetMinutes: number;
    phase1Topics: string[];
    phase2Topics: string[];
    phase3Topics: string[];
    weakOrReviewTopics: string[];
    inProgressTopics: string[];
    completedCount: number;
    existingPlanSummary: string;
    fullCockpitContext?: unknown;
    [extra: string]: unknown;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/weekly-plan', { ...params, model });
}

export interface DailyBriefingApiResult {
  headline: string;
  summary: string;
  actionItems: string[];
}

export async function summarizeCoachHistory(
  params: {
    previousDigest: string;
    turns: CoachHistoryMessage[];
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/summarize-coach-history', { ...params, model });
}

export async function generateDailyCoachBriefing(
  params: {
    todayISO: string;
    nowTimeHM?: string;
    coachMemories?: string[];
    diagnosticLines?: string[];
    fullCockpitContext?: string;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<DailyBriefingApiResult>> {
  return postAiRoute<DailyBriefingApiResult>('/api/ai/daily-briefing', { ...params, model });
}

export async function askStudyCoach(
  params: {
    question: string;
    images?: ImageUploadPayload[];
    history: CoachHistoryMessage[];
    coachMemories?: string[];
    conversationDigest?: string;
    alesDaysLeft: number;
    agsDaysLeft: number;
    alesPercent: number;
    agsWeightedPercent: number;
    phase1Percent: number;
    dailyTargetMinutes: number;
    subjectBreakdown: string[];
    weakTopics: string[];
    todayPlanTopics: string[];
    tomorrowPlanTopics: string[];
    recentLogsSummary: string[];
    todayISO?: string;
    nowTimeHM?: string;
    fullCockpitContext?: unknown;
    [extra: string]: unknown;
  },
  model = 'gemini-3.6-flash'
): Promise<GeminiResponse<string>> {
  return postAiRoute<string>('/api/ai/coach', { ...params, model });
}
