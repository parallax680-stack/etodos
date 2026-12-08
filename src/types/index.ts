export type ExamPool = 'common' | 'ales' | 'ags';

export type StudyPhase = 1 | 2 | 3;

export type TopicStatus =
  | 'not_started'
  | 'in_progress'
  | 'completed_pending_review'
  | 'mastered';

export type ThemeMode = 'light' | 'dark';

export type NavTab =
  | 'dashboard'
  | 'planner'
  | 'curriculum'
  | 'pdf'
  | 'journal'
  | 'ai_coach'
  | 'settings';

export type TimerMode = 'stopwatch' | 'pomodoro';
export type PomodoroPhase = 'work' | 'break';

export interface CurriculumSource {
  id: string;
  title: string;
  organization: string;
  year: string;
  url: string;
  isOfficial: boolean;
  note: string;
}

export interface CurriculumSubtopic {
  id: string;
  title: string;
}

export interface CurriculumSubject {
  id: string;
  pool: ExamPool;
  name: string;
  description?: string;
  weightPercent?: number;
  questionCount?: number;
  isOabt?: boolean;
  isOfficialScope: boolean;
  isCustom?: boolean;
  order: number;
}

export interface CurriculumTopic {
  id: string;
  pool: ExamPool;
  subjectId: string;
  title: string;
  subtopics: CurriculumSubtopic[];
  isOfficialScope: boolean;
  scopeNote?: string;
  isCustom?: boolean;
  order: number;
}

export interface CurriculumData {
  version: string;
  lastUpdated: string;
  sources: CurriculumSource[];
  subjects: CurriculumSubject[];
  topics: CurriculumTopic[];
}

export interface ReviewStage {
  completed: boolean;
  dueDate: string | null; // YYYY-MM-DD
  completedAt: string | null; // YYYY-MM-DD
}

export interface TopicReviews {
  r1: ReviewStage; // +3 gün (eski uyumluluk)
  r2: ReviewStage; // +7 gün (Haftalık tekrar)
  r3: ReviewStage; // +30 gün (Aylık pekiştirme)
}

export interface TopicAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  hasImage?: boolean;
  attachedImageIds?: string[];
  createdAt: string;
}

export type NoteImageMimeType = 'image/webp' | 'image/jpeg' | 'image/png';

export type NoteImageExtractionStatus = 'pending' | 'ready' | 'error' | 'skipped';

export interface TopicNoteImage {
  id: string;
  topicId: string;
  mimeType: NoteImageMimeType;
  dataBase64: string; // Pure compressed base64 without data: prefix
  width: number;
  height: number;
  caption: string;
  extractedText: string;
  extractionStatus: NoteImageExtractionStatus;
  extractionError?: string;
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export interface PdfWorkspaceSnapshot {
  activePdfCount: number;
  totalAttempts: number;
  totalPdfSeconds: number;
  totalSolvedQuestions: number;
  unlearnedWrongCount: number;
  recentAttempts: Array<{
    testTitle: string;
    subject: string;
    correct: number;
    wrong: number;
    blank: number;
    net: number;
    completedAt: number;
  }>;
  unlearnedWrongs: Array<{
    subject: string;
    questionNumber: number;
    page: number;
    correctAnswer: string;
    userAnswer: string;
    note: string;
  }>;
  pinnedNotes: Array<{
    pdfTitle: string;
    subject: string;
    page: number;
    text: string;
  }>;
}

export interface TopicProgress {
  topicId: string;
  status: TopicStatus;
  completedAt: string | null; // YYYY-MM-DD
  completedSubtopics?: string[];
  reviews: TopicReviews;
  /** Gün sonu (uyumadan önce) hızlı tekrarın yapıldığı son tarih YYYY-MM-DD */
  endOfDayReviewedAt?: string | null;
  note: string;
  aiSummary: string | null;
  aiSimpleExplanation: string | null;
  aiChatHistory?: TopicAiMessage[];
  totalStudySeconds: number;
  updatedAt: string; // ISO
}

export interface TopicTestRecord {
  id: string;
  topicId: string;
  date: string; // YYYY-MM-DD
  correct: number;
  wrong: number;
  blank: number;
  note?: string;
  createdAt: string; // ISO
}

export interface TimerLap {
  id: string;
  index: number;
  lapSeconds: number;
  totalSeconds: number;
  label: string;
  createdAt: string;
}

export interface ActiveTimerState {
  topicId: string | null;
  mode: TimerMode;
  startedAt: number | null; // epoch ms while running
  accumulatedSeconds: number;
  isRunning: boolean;
  laps: TimerLap[];
  pomodoroWorkMinutes: number;
  pomodoroBreakMinutes: number;
  pomodoroPhase: PomodoroPhase;
  pomodoroCyclesCompleted: number;
}

export interface StudyLogEntry {
  id: string;
  date: string; // YYYY-MM-DD
  exam: 'ALES' | 'AGS' | 'ORTAK';
  subjectId: string;
  subjectName: string;
  topicId: string;
  topicTitle: string;
  durationSeconds: number;
  description: string;
  evaluation: 'Verimli' | 'Orta' | 'Zorlayıcı';
  source: 'timer' | 'manual';
  createdAt: string; // ISO
}

export interface WeeklyPlanItem {
  id: string;
  weekStart: string; // YYYY-MM-DD (Pazartesi)
  dayIndex: number; // 0 (Pzt) - 6 (Paz)
  topicId: string;
  plannedMinutes: number;
  completed: boolean;
  note: string;
  createdAt: string;
}

export interface WeeklyDayConfig {
  weekStart: string;
  dayIndex: number;
  targetMinutes: number;
  note: string;
}

export interface GeminiModelConfig {
  summary: string;
  planner: string;
  explain: string;
}

export interface AppSettings {
  theme: ThemeMode;
  alesDate: string; // YYYY-MM-DD
  alesDateEstimated: boolean;
  agsDate: string; // YYYY-MM-DD
  agsDateEstimated: boolean;
  dailyTargetMinutes: number;
  oabtEnabled: boolean;
  oabtBranchName: string;
  geminiModels: GeminiModelConfig;
  lastApiError: string | null;
}

export interface UserAppState {
  progress: Record<string, TopicProgress>;
  timer: ActiveTimerState;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs: Record<string, WeeklyDayConfig>;
  settings: AppSettings;
}

export type ActivityCategory =
  | 'topic'
  | 'note'
  | 'test'
  | 'timer'
  | 'plan'
  | 'log'
  | 'curriculum'
  | 'settings';

export interface ActivityEvent {
  id: string;
  timestamp: string; // ISO
  category: ActivityCategory;
  summary: string;
  targetKey?: string; // used to coalesce rapid edits like typing a note
}

export interface FullBackupPayload {
  appName: 'ales-ags-kokpit';
  schemaVersion: number;
  exportedAt: string;
  curriculum: CurriculumData;
  userState: UserAppState;
}

export type CoachMemoryCategory = 'habit' | 'strategy' | 'weakness' | 'goal' | 'rule';

export interface CoachMemoryItem {
  id: string;
  category: CoachMemoryCategory;
  content: string;
  source: 'ai' | 'user';
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

export interface CoachChatMessageRecord {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageCount?: number;
  attachedNoteIds?: string[];
  addedMemoryItems?: Array<{ id: string; content: string; category: CoachMemoryCategory }>;
  suggestions?: string[];
  pendingPlanBatch?: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>;
  pendingPlanLabels?: string[];
  calendarStatus?: 'pending' | 'approved' | 'dismissed';
  calendarWarning?: string;
  createdAt: string; // ISO
}

export interface CoachDigestMeta {
  key: 'digest';
  summary: string;
  summarizedCount: number;
  updatedAt: string;
}

export interface DailyBriefingCache {
  key: 'dailyBriefing';
  dateISO: string;
  headline: string;
  summary: string;
  actionItems: string[];
  usedModel: string;
  generatedAt: string; // ISO
}

export type SolvedQuestionSource = 'photo' | 'pdf';

export interface SolvedQuestionFollowUp {
  role: 'user' | 'model';
  text: string;
}

export interface SolvedQuestionRecord {
  id: string;
  source: SolvedQuestionSource;
  subject: string;
  topicTitle?: string;
  pdfTitle?: string;
  page?: number;
  userQuestion?: string;
  imageDataUrl?: string;
  correctAnswer?: string;
  explanation: string;
  followUps?: SolvedQuestionFollowUp[];
  createdAt: string; // ISO
  updatedAt: string; // ISO
}
