export type PdfType = 'konu' | 'soru';
export type AnswerOption = 'A' | 'B' | 'C' | 'D' | 'E';
export type OptionalAnswer = AnswerOption | '';
export type ThemeMode = 'light' | 'dark';
export type WrongPenaltyRule = 0 | 3 | 4;
export type ReaderViewMode = 'single' | 'continuous' | 'double';
export type PageColorFilter = 'normal' | 'sepia' | 'night';

export interface SyncBase {
  id: string;
  deleted: boolean;
  clientUpdatedAt: number;
}

export interface PdfMeta extends SyncBase {
  sha256: string;
  title: string;
  subject: string;
  pdfType: PdfType;
  pageCount: number;
  lastPage: number;
  answerKeyPage: number; // 0 = not set
  lastOpenedAt: number;
  hasLocalFile?: boolean; // local-only UI helper, never written to Firestore
}

export interface PdfBlobRecord {
  sha256: string;
  blob: Blob;
  fileName: string;
  fileSize: number;
  addedAt: number;
}

export interface OcrPageTextRecord {
  id: string; // `${sha256}:${page}`
  sha256: string;
  page: number;
  text: string;
  updatedAt: number;
}

export interface NormalizedPoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface NormalizedRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

export interface StrokeAnnotation {
  id: string;
  tool: 'highlighter' | 'pen';
  color: string;
  width: number; // relative to page width
  opacity: number;
  points: NormalizedPoint[];
}

export interface OcclusionBand {
  id: string;
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
  color: string;
  label?: string;
}

export type ShapeKind =
  | 'line'
  | 'dashed'
  | 'arrow'
  | 'double-arrow'
  | 'rect'
  | 'circle'
  | 'triangle'
  | 'diamond'
  | 'star';

export interface ShapeAnnotation {
  id: string;
  kind: ShapeKind;
  x1: number; // 0..1
  y1: number; // 0..1
  x2: number; // 0..1
  y2: number; // 0..1
  color: string;
  width: number; // relative to page width
}

export interface PinnedNote {
  id: string;
  kind: 'pin' | 'textbox';
  x: number; // 0..1
  y: number; // 0..1
  text: string;
  color: string;
}

export type StampKind = 'check' | 'cross' | 'question' | 'star' | 'alert' | 'heart' | 'choice';

export interface StampAnnotation {
  id: string;
  kind: StampKind;
  x: number; // 0..1
  y: number; // 0..1
  size?: number; // scale multiplier 0.6..3.0 (default 1)
  color?: string;
  label?: string; // used for standalone choice marks e.g. "C" or "12·C"
}

export interface PageAnnotation extends SyncBase {
  pdfId: string;
  page: number;
  strokes: StrokeAnnotation[];
  bands: OcclusionBand[];
  shapes: ShapeAnnotation[];
  notes: PinnedNote[];
  stamps: StampAnnotation[];
  note: string;
  bookmarked: boolean;
}

export interface StudyTest extends SyncBase {
  pdfId: string;
  title: string;
  subject: string;
  startPage: number;
  endPage: number;
  startQuestion: number;
  endQuestion: number;
  answerKey: Record<string, AnswerOption>;
  topicPdfId: string; // "" if none
  topicPage: number; // 0 if none
}

export interface TestAttempt extends SyncBase {
  testId: string;
  pdfId: string;
  subject: string;
  answers: Record<string, AnswerOption>;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  netScore: number;
  wrongPerRight: WrongPenaltyRule;
  completedAt: number;
}

export interface WrongQuestion extends SyncBase {
  pdfId: string;
  testId: string;
  subject: string;
  questionNumber: number;
  page: number;
  rectX: number; // 0..1
  rectY: number; // 0..1
  rectW: number; // 0..1
  rectH: number; // 0..1
  correctAnswer: OptionalAnswer;
  userAnswer: OptionalAnswer;
  note: string;
  learned: boolean;
  topicPdfId: string;
  topicPage: number;
}

export interface StudyDay extends SyncBase {
  dateKey: string; // YYYY-MM-DD
  totalSeconds: number;
  byPdf: Record<string, number>;
  bySubject: Record<string, number>;
  questionsSolved: number;
}

export interface UserSettings {
  id: 'preferences';
  wrongPerRight: WrongPenaltyRule;
  theme: ThemeMode;
  dailyGoalMinutes: number;
  clientUpdatedAt: number;
}

export type SyncEntityCollection =
  | 'settings'
  | 'pdfs'
  | 'pageAnnotations'
  | 'tests'
  | 'attempts'
  | 'wrongQuestions'
  | 'studyDays';

export interface SyncQueueItem {
  key: string; // `${collection}:${docId}`
  collection: SyncEntityCollection;
  docId: string;
  queuedAt: number;
}

export type AppRoute = 'home' | 'reader' | 'wrong-notebook' | 'stats' | 'settings';
