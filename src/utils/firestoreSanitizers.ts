import {
  ActiveTimerState,
  AppSettings,
  CurriculumData,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import { DEFAULT_SETTINGS, DEFAULT_TIMER_STATE, createEmptyTopicProgress } from './storage';
import { INITIAL_CURRICULUM } from '../data/curriculum';

export const ID_REGEX = /^[a-zA-Z0-9_-]+$/;
export const ISO_DATE_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export const LIMITS = {
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  NOTE_MAX: 40000,
  AI_SUMMARY_MAX: 20000,
  SUBTOPICS_MAX: 60,
  AI_CHAT_MAX: 40,
  AI_CHAT_MSG_MAX: 6000,
  LOG_DESC_MAX: 500,
  LOG_EVAL_MAX: 60,
  SUBJECT_NAME_MAX: 160,
  TOPIC_TITLE_MAX: 200,
  TEST_NOTE_MAX: 2000,
  PLAN_NOTE_MAX: 1000,
  LAPS_MAX: 100,
  DAY_CONFIGS_MAX: 200,
  SUBJECTS_MAX: 40,
  TOPICS_MAX: 250,
  NOTE_IMAGE_DATA_MAX: 450000,
  NOTE_IMAGE_CAPTION_MAX: 300,
  NOTE_IMAGE_EXTRACTED_MAX: 15000,
} as const;

export function sanitizeId(raw: string, fallback = 'id-item'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, LIMITS.ID_MAX);
  return cleaned.length > 0 ? cleaned : fallback;
}

export function sanitizeIsoDate(raw: string | null | undefined, fallback: string): string {
  if (typeof raw === 'string' && ISO_DATE_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

export function sanitizeOptionalIsoDate(raw: string | null | undefined): string {
  if (typeof raw === 'string' && ISO_DATE_REGEX.test(raw.trim())) {
    return raw.trim();
  }
  return '';
}

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' && Number.isFinite(val) ? val : fallback;
  return Math.max(min, Math.min(max, n));
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.slice(0, maxLen);
}

export function sanitizeSettingsForFirestore(settings: AppSettings) {
  return {
    alesDate: sanitizeIsoDate(settings.alesDate, DEFAULT_SETTINGS.alesDate),
    agsDate: sanitizeIsoDate(settings.agsDate, DEFAULT_SETTINGS.agsDate),
    alesDateEstimated: Boolean(settings.alesDateEstimated),
    agsDateEstimated: Boolean(settings.agsDateEstimated),
    dailyTargetMinutes: clampNum(settings.dailyTargetMinutes, 15, 720, DEFAULT_SETTINGS.dailyTargetMinutes),
    oabtEnabled: Boolean(settings.oabtEnabled),
    oabtBranchName: clampStr(settings.oabtBranchName, 120, DEFAULT_SETTINGS.oabtBranchName),
    theme: settings.theme === 'light' ? 'light' : 'dark',
    geminiModels: {
      summary: clampStr(settings.geminiModels?.summary, 80, DEFAULT_SETTINGS.geminiModels.summary),
      planner: clampStr(settings.geminiModels?.planner, 80, DEFAULT_SETTINGS.geminiModels.planner),
      explain: clampStr(settings.geminiModels?.explain, 80, DEFAULT_SETTINGS.geminiModels.explain),
    },
  };
}

export function sanitizeTimerForFirestore(timer: ActiveTimerState) {
  return {
    topicId: timer.topicId ? sanitizeId(timer.topicId) : null,
    mode: timer.mode === 'pomodoro' ? 'pomodoro' : 'stopwatch',
    startedAt: typeof timer.startedAt === 'number' && Number.isFinite(timer.startedAt) ? timer.startedAt : null,
    accumulatedSeconds: clampNum(timer.accumulatedSeconds, 0, 864000, 0),
    isRunning: Boolean(timer.isRunning),
    laps: Array.isArray(timer.laps)
      ? timer.laps.slice(0, LIMITS.LAPS_MAX).map((lap, idx) => ({
          id: sanitizeId(lap.id || `lap-${idx}`),
          index: clampNum(lap.index, 1, 1000, idx + 1),
          lapSeconds: clampNum(lap.lapSeconds, 0, 864000, 1),
          totalSeconds: clampNum(lap.totalSeconds, 0, 864000, 1),
          label: clampStr(lap.label, 80, `Tur ${idx + 1}`),
          createdAt: clampStr(lap.createdAt, 40),
        }))
      : [],
    pomodoroPhase: timer.pomodoroPhase === 'break' ? 'break' : 'work',
    pomodoroWorkMinutes: clampNum(timer.pomodoroWorkMinutes, 5, 180, 25),
    pomodoroBreakMinutes: clampNum(timer.pomodoroBreakMinutes, 1, 60, 5),
    pomodoroCyclesCompleted: clampNum(timer.pomodoroCyclesCompleted, 0, 1000, 0),
  };
}

export function sanitizeWeeklyDayConfigsForFirestore(
  configs: Record<string, WeeklyDayConfig>
): Record<string, WeeklyDayConfig> {
  const entries = Object.entries(configs || {}).slice(0, LIMITS.DAY_CONFIGS_MAX);
  const out: Record<string, WeeklyDayConfig> = {};
  for (const [key, cfg] of entries) {
    if (!cfg || typeof cfg !== 'object') continue;
    out[key.slice(0, 40)] = {
      weekStart: sanitizeIsoDate(cfg.weekStart, '2026-01-01'),
      dayIndex: Math.round(clampNum(cfg.dayIndex, 0, 6, 0)),
      targetMinutes: clampNum(cfg.targetMinutes, 0, 720, 180),
      note: clampStr(cfg.note, 500),
    };
  }
  return out;
}

export function sanitizeCurriculumForFirestore(curriculum: CurriculumData) {
  return {
    version: clampStr(curriculum.version, 60, INITIAL_CURRICULUM.version),
    lastUpdated: clampStr(curriculum.lastUpdated, 32, INITIAL_CURRICULUM.lastUpdated),
    subjects: (curriculum.subjects || []).slice(0, LIMITS.SUBJECTS_MAX).map((s, idx) => ({
      id: sanitizeId(s.id, `subj-${idx}`),
      pool: s.pool === 'ales' || s.pool === 'ags' ? s.pool : 'common',
      name: clampStr(s.name, LIMITS.SUBJECT_NAME_MAX, 'Ders'),
      description: clampStr(s.description, 400),
      weightPercent: typeof s.weightPercent === 'number' ? clampNum(s.weightPercent, 0, 100, 0) : 0,
      isOfficialScope: Boolean(s.isOfficialScope),
      isOabt: Boolean(s.isOabt),
      isCustom: Boolean(s.isCustom),
      order: clampNum(s.order, 0, 500, idx + 1),
    })),
    topics: (curriculum.topics || []).slice(0, LIMITS.TOPICS_MAX).map((t, idx) => ({
      id: sanitizeId(t.id, `topic-${idx}`),
      pool: t.pool === 'ales' || t.pool === 'ags' ? t.pool : 'common',
      subjectId: sanitizeId(t.subjectId, 'subj-0'),
      title: clampStr(t.title, LIMITS.TOPIC_TITLE_MAX, 'Konu'),
      subtopics: Array.isArray(t.subtopics)
        ? t.subtopics.slice(0, LIMITS.SUBTOPICS_MAX).map((st, sIdx) => ({
            id: sanitizeId(st.id, `st-${sIdx}`),
            title: clampStr(st.title, 200, 'Alt Başlık'),
          }))
        : [],
      isOfficialScope: Boolean(t.isOfficialScope),
      isCustom: Boolean(t.isCustom),
      order: clampNum(t.order, 0, 1000, idx + 1),
    })),
  };
}

export function sanitizeTopicProgressForFirestore(ownerId: string, prog: TopicProgress) {
  const validStatuses = new Set(['not_started', 'in_progress', 'completed_pending_review', 'mastered']);
  const status = validStatuses.has(prog.status) ? prog.status : 'not_started';
  const sanitizeStage = (s: TopicProgress['reviews']['r1'] | undefined) => ({
    completed: Boolean(s?.completed),
    dueDate: s?.dueDate && ISO_DATE_REGEX.test(s.dueDate) ? s.dueDate : null,
    completedAt: s?.completedAt && ISO_DATE_REGEX.test(s.completedAt) ? s.completedAt : null,
  });

  return {
    ownerId: sanitizeId(ownerId),
    topicId: sanitizeId(prog.topicId),
    status,
    totalStudySeconds: clampNum(prog.totalStudySeconds, 0, 36000000, 0),
    completedAt: sanitizeOptionalIsoDate(prog.completedAt),
    endOfDayReviewedAt: sanitizeOptionalIsoDate(prog.endOfDayReviewedAt),
    reviews: {
      r1: sanitizeStage(prog.reviews?.r1),
      r2: sanitizeStage(prog.reviews?.r2),
      r3: sanitizeStage(prog.reviews?.r3),
    },
    note: clampStr(prog.note, LIMITS.NOTE_MAX),
    aiSummary: clampStr(prog.aiSummary ?? '', LIMITS.AI_SUMMARY_MAX),
    aiSimpleExplanation: clampStr(prog.aiSimpleExplanation ?? '', LIMITS.AI_SUMMARY_MAX),
    completedSubtopics: Array.isArray(prog.completedSubtopics)
      ? prog.completedSubtopics
          .filter((x): x is string => typeof x === 'string' && x.length > 0)
          .slice(0, LIMITS.SUBTOPICS_MAX)
          .map((x) => x.slice(0, 128))
      : [],
    aiChatHistory: Array.isArray(prog.aiChatHistory)
      ? prog.aiChatHistory.slice(-LIMITS.AI_CHAT_MAX).map((m, idx) => ({
          id: sanitizeId(m.id || `msg-${idx}`),
          role: m.role === 'assistant' ? 'assistant' : 'user',
          text: clampStr(m.text, LIMITS.AI_CHAT_MSG_MAX),
          hasImage: Boolean(m.hasImage),
          createdAt: clampStr(m.createdAt, 40),
        }))
      : [],
  };
}

export function sanitizeStudyLogForFirestore(ownerId: string, log: StudyLogEntry) {
  const exam = log.exam === 'ALES' || log.exam === 'AGS' ? log.exam : 'ORTAK';
  return {
    ownerId: sanitizeId(ownerId),
    logId: sanitizeId(log.id),
    date: sanitizeIsoDate(log.date, '2026-01-01'),
    exam,
    subjectId: clampStr(log.subjectId, LIMITS.ID_MAX),
    subjectName: clampStr(log.subjectName, LIMITS.SUBJECT_NAME_MAX, 'Genel'),
    topicId: clampStr(log.topicId, LIMITS.ID_MAX),
    topicTitle: clampStr(log.topicTitle, LIMITS.TOPIC_TITLE_MAX, 'Konu'),
    durationSeconds: Math.round(clampNum(log.durationSeconds, 1, 86400, 60)),
    description: clampStr(log.description, LIMITS.LOG_DESC_MAX),
    evaluation: clampStr(log.evaluation, LIMITS.LOG_EVAL_MAX, 'Verimli'),
    source: log.source === 'manual' ? 'manual' : 'timer',
  };
}

export function sanitizeTestRecordForFirestore(ownerId: string, rec: TopicTestRecord) {
  let correct = Math.round(clampNum(rec.correct, 0, 500, 0));
  const wrong = Math.round(clampNum(rec.wrong, 0, 500, 0));
  const blank = Math.round(clampNum(rec.blank, 0, 500, 0));
  if (correct + wrong + blank === 0) {
    correct = 1;
  }
  return {
    ownerId: sanitizeId(ownerId),
    recordId: sanitizeId(rec.id),
    topicId: sanitizeId(rec.topicId),
    date: sanitizeIsoDate(rec.date, '2026-01-01'),
    correct,
    wrong,
    blank,
    note: clampStr(rec.note ?? '', LIMITS.TEST_NOTE_MAX),
  };
}

export function sanitizeWeeklyPlanForFirestore(ownerId: string, item: WeeklyPlanItem) {
  return {
    ownerId: sanitizeId(ownerId),
    planId: sanitizeId(item.id),
    weekStart: sanitizeIsoDate(item.weekStart, '2026-01-01'),
    dayIndex: Math.round(clampNum(item.dayIndex, 0, 6, 0)),
    topicId: sanitizeId(item.topicId),
    plannedMinutes: Math.round(clampNum(item.plannedMinutes, 5, 720, 45)),
    completed: Boolean(item.completed),
    note: clampStr(item.note ?? '', LIMITS.PLAN_NOTE_MAX),
  };
}

export function sanitizeTopicNoteImageForFirestore(ownerId: string, item: TopicNoteImage) {
  const validMimes = new Set(['image/webp', 'image/jpeg', 'image/png']);
  const mimeType = validMimes.has(item.mimeType) ? item.mimeType : 'image/jpeg';
  const validStatuses = new Set(['pending', 'ready', 'error', 'skipped']);
  const extractionStatus = validStatuses.has(item.extractionStatus)
    ? item.extractionStatus
    : 'skipped';

  return {
    ownerId: sanitizeId(ownerId),
    imageId: sanitizeId(item.id),
    topicId: sanitizeId(item.topicId),
    mimeType,
    dataBase64: clampStr(item.dataBase64, LIMITS.NOTE_IMAGE_DATA_MAX),
    width: Math.round(clampNum(item.width, 1, 8000, 800)),
    height: Math.round(clampNum(item.height, 1, 8000, 600)),
    caption: clampStr(item.caption ?? '', LIMITS.NOTE_IMAGE_CAPTION_MAX),
    extractedText: clampStr(item.extractedText ?? '', LIMITS.NOTE_IMAGE_EXTRACTED_MAX),
    extractionStatus,
    extractionError: clampStr(item.extractionError ?? '', 300),
  };
}

// ==================== FIRESTORE -> APP HYDRATION HELPERS ====================
function tsToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

export function hydrateTopicProgress(docData: Record<string, unknown>): TopicProgress {
  const topicId = String(docData.topicId || '');
  const base = createEmptyTopicProgress(topicId);
  return {
    ...base,
    status: (docData.status as TopicProgress['status']) || base.status,
    totalStudySeconds: typeof docData.totalStudySeconds === 'number' ? docData.totalStudySeconds : 0,
    completedAt: typeof docData.completedAt === 'string' && docData.completedAt ? docData.completedAt : null,
    endOfDayReviewedAt:
      typeof docData.endOfDayReviewedAt === 'string' && docData.endOfDayReviewedAt
        ? docData.endOfDayReviewedAt
        : null,
    reviews: (docData.reviews as TopicProgress['reviews']) || base.reviews,
    note: typeof docData.note === 'string' ? docData.note : '',
    aiSummary: typeof docData.aiSummary === 'string' && docData.aiSummary ? docData.aiSummary : null,
    aiSimpleExplanation:
      typeof docData.aiSimpleExplanation === 'string' && docData.aiSimpleExplanation
        ? docData.aiSimpleExplanation
        : null,
    completedSubtopics: Array.isArray(docData.completedSubtopics)
      ? (docData.completedSubtopics as string[])
      : [],
    aiChatHistory: Array.isArray(docData.aiChatHistory)
      ? (docData.aiChatHistory as TopicProgress['aiChatHistory'])
      : [],
    updatedAt: tsToIso(docData.updatedAt),
  };
}

export function hydrateStudyLog(docData: Record<string, unknown>): StudyLogEntry {
  return {
    id: String(docData.logId || ''),
    date: String(docData.date || ''),
    exam: (docData.exam as StudyLogEntry['exam']) || 'ORTAK',
    subjectId: String(docData.subjectId || ''),
    subjectName: String(docData.subjectName || ''),
    topicId: String(docData.topicId || ''),
    topicTitle: String(docData.topicTitle || ''),
    durationSeconds: typeof docData.durationSeconds === 'number' ? docData.durationSeconds : 0,
    description: String(docData.description || ''),
    evaluation: (docData.evaluation as StudyLogEntry['evaluation']) || 'Verimli',
    source: docData.source === 'manual' ? 'manual' : 'timer',
    createdAt: tsToIso(docData.createdAt),
  };
}

export function hydrateTestRecord(docData: Record<string, unknown>): TopicTestRecord {
  return {
    id: String(docData.recordId || ''),
    topicId: String(docData.topicId || ''),
    date: String(docData.date || ''),
    correct: typeof docData.correct === 'number' ? docData.correct : 0,
    wrong: typeof docData.wrong === 'number' ? docData.wrong : 0,
    blank: typeof docData.blank === 'number' ? docData.blank : 0,
    note: typeof docData.note === 'string' && docData.note ? docData.note : undefined,
    createdAt: tsToIso(docData.createdAt),
  };
}

export function hydrateWeeklyPlan(docData: Record<string, unknown>): WeeklyPlanItem {
  return {
    id: String(docData.planId || ''),
    weekStart: String(docData.weekStart || ''),
    dayIndex: typeof docData.dayIndex === 'number' ? docData.dayIndex : 0,
    topicId: String(docData.topicId || ''),
    plannedMinutes: typeof docData.plannedMinutes === 'number' ? docData.plannedMinutes : 45,
    completed: Boolean(docData.completed),
    note: typeof docData.note === 'string' ? docData.note : '',
    createdAt: tsToIso(docData.createdAt),
  };
}

export function hydrateTopicNoteImage(docData: Record<string, unknown>): TopicNoteImage {
  const mime = docData.mimeType;
  const status = docData.extractionStatus;
  return {
    id: String(docData.imageId || ''),
    topicId: String(docData.topicId || ''),
    mimeType:
      mime === 'image/webp' || mime === 'image/png' || mime === 'image/jpeg'
        ? mime
        : 'image/jpeg',
    dataBase64: typeof docData.dataBase64 === 'string' ? docData.dataBase64 : '',
    width: typeof docData.width === 'number' ? docData.width : 800,
    height: typeof docData.height === 'number' ? docData.height : 600,
    caption: typeof docData.caption === 'string' ? docData.caption : '',
    extractedText: typeof docData.extractedText === 'string' ? docData.extractedText : '',
    extractionStatus:
      status === 'pending' || status === 'ready' || status === 'error' || status === 'skipped'
        ? status
        : 'skipped',
    extractionError:
      typeof docData.extractionError === 'string' && docData.extractionError
        ? docData.extractionError
        : undefined,
    createdAt: tsToIso(docData.createdAt),
    updatedAt: tsToIso(docData.updatedAt),
  };
}

export function hydrateSettings(raw: unknown): AppSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<AppSettings>;
  return {
    ...DEFAULT_SETTINGS,
    ...s,
    geminiModels: {
      ...DEFAULT_SETTINGS.geminiModels,
      ...(s.geminiModels ?? {}),
    },
    lastApiError: null,
  };
}

export function hydrateTimer(raw: unknown): ActiveTimerState {
  const t = (raw && typeof raw === 'object' ? raw : {}) as Partial<ActiveTimerState>;
  return {
    ...DEFAULT_TIMER_STATE,
    ...t,
    laps: Array.isArray(t.laps) ? t.laps : [],
  };
}
