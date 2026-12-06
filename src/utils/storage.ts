import {
  ActiveTimerState,
  AppSettings,
  CurriculumData,
  FullBackupPayload,
  TopicProgress,
  UserAppState,
} from '../types';
import { INITIAL_CURRICULUM } from '../data/curriculum';

const CURRICULUM_STORAGE_KEY = 'ales_ags_kokpit_curriculum_v1';
const USER_STATE_STORAGE_KEY = 'ales_ags_kokpit_user_state_v1';

export const DEFAULT_TIMER_STATE: ActiveTimerState = {
  topicId: null,
  mode: 'stopwatch',
  startedAt: null,
  accumulatedSeconds: 0,
  isRunning: false,
  laps: [],
  pomodoroWorkMinutes: 25,
  pomodoroBreakMinutes: 5,
  pomodoroPhase: 'work',
  pomodoroCyclesCompleted: 0,
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'light',
  alesDate: '2027-04-18',
  alesDateEstimated: false,
  agsDate: '2027-05-08',
  agsDateEstimated: false,
  dailyTargetMinutes: 180,
  oabtEnabled: false,
  oabtBranchName: 'Görsel İletişim Tasarımı (MEB-AGS-P1 / ÖABT Yok)',
  geminiModels: {
    summary: 'gemini-3.6-flash',
    planner: 'gemini-3.6-flash',
    explain: 'gemini-3.6-flash',
  },
  lastApiError: null,
};

export const DEFAULT_USER_STATE: UserAppState = {
  progress: {},
  timer: DEFAULT_TIMER_STATE,
  logs: [],
  testRecords: [],
  weeklyPlans: [],
  weeklyDayConfigs: {},
  settings: DEFAULT_SETTINGS,
};

export function createEmptyTopicProgress(topicId: string): TopicProgress {
  return {
    topicId,
    status: 'not_started',
    completedAt: null,
    completedSubtopics: [],
    reviews: {
      r1: { completed: false, dueDate: null, completedAt: null },
      r2: { completed: false, dueDate: null, completedAt: null },
      r3: { completed: false, dueDate: null, completedAt: null },
    },
    endOfDayReviewedAt: null,
    note: '',
    aiSummary: null,
    aiSimpleExplanation: null,
    aiChatHistory: [],
    totalStudySeconds: 0,
    updatedAt: new Date().toISOString(),
  };
}

export function loadCurriculum(): CurriculumData {
  try {
    const raw = localStorage.getItem(CURRICULUM_STORAGE_KEY);
    if (!raw) return INITIAL_CURRICULUM;
    const parsed = JSON.parse(raw) as CurriculumData;
    if (!parsed || !Array.isArray(parsed.subjects) || !Array.isArray(parsed.topics)) {
      return INITIAL_CURRICULUM;
    }
    if (parsed.version !== INITIAL_CURRICULUM.version) {
      const customSubjects = parsed.subjects.filter((s) => s.isCustom);
      const customTopics = parsed.topics.filter((t) => t.isCustom);
      return {
        ...INITIAL_CURRICULUM,
        subjects: [...INITIAL_CURRICULUM.subjects, ...customSubjects],
        topics: [...INITIAL_CURRICULUM.topics, ...customTopics],
      };
    }
    return parsed;
  } catch {
    return INITIAL_CURRICULUM;
  }
}

export function saveCurriculum(data: CurriculumData): void {
  localStorage.setItem(CURRICULUM_STORAGE_KEY, JSON.stringify(data));
}

export function loadUserState(): UserAppState {
  try {
    const raw = localStorage.getItem(USER_STATE_STORAGE_KEY);
    if (!raw) return DEFAULT_USER_STATE;
    const parsed = JSON.parse(raw) as Partial<UserAppState>;
    return {
      progress: parsed.progress ?? {},
      timer: {
        ...DEFAULT_TIMER_STATE,
        ...(parsed.timer ?? {}),
        laps: Array.isArray(parsed.timer?.laps) ? parsed.timer.laps : [],
      },
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      testRecords: Array.isArray(parsed.testRecords) ? parsed.testRecords : [],
      weeklyPlans: Array.isArray(parsed.weeklyPlans) ? parsed.weeklyPlans : [],
      weeklyDayConfigs: parsed.weeklyDayConfigs ?? {},
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings ?? {}),
        geminiModels: {
          ...DEFAULT_SETTINGS.geminiModels,
          ...(parsed.settings?.geminiModels ?? {}),
        },
      },
    };
  } catch {
    return DEFAULT_USER_STATE;
  }
}

export function saveUserState(state: UserAppState): void {
  localStorage.setItem(USER_STATE_STORAGE_KEY, JSON.stringify(state));
}

export function buildBackupPayload(
  curriculum: CurriculumData,
  userState: UserAppState
): FullBackupPayload {
  return {
    appName: 'ales-ags-kokpit',
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    curriculum,
    userState,
  };
}

export function validateBackupPayload(
  raw: unknown
): { valid: true; data: FullBackupPayload } | { valid: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Geçersiz JSON formatı: Kök nesne bulunamadı.' };
  }
  const obj = raw as Record<string, unknown>;
  if (obj.appName !== 'ales-ags-kokpit') {
    return {
      valid: false,
      error: 'Bu JSON dosyası 2027 ALES + MEB-AGS Çalışma Kokpiti yedeği değil.',
    };
  }
  const curr = obj.curriculum as Record<string, unknown> | undefined;
  const user = obj.userState as Record<string, unknown> | undefined;

  if (!curr || !Array.isArray(curr.subjects) || !Array.isArray(curr.topics)) {
    return { valid: false, error: 'Yedek dosyasında müfredat verisi eksik veya bozuk.' };
  }
  if (!user || typeof user.progress !== 'object' || !user.settings) {
    return { valid: false, error: 'Yedek dosyasında kullanıcı ilerleme veya ayar verisi eksik.' };
  }

  return { valid: true, data: raw as FullBackupPayload };
}
