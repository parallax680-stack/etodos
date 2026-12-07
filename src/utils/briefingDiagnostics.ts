import type {
  CurriculumData,
  CurriculumTopic,
  NavTab,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyPlanItem,
} from '../types';
import { addDaysISO, formatDuration, getTodayISO } from './dateUtils';
import { isTopicCompleted } from './progressStats';
import { computeTopicTestStats, getWeakAndWeeklyReviewQueue } from './priorityEngine';

export type DiagnosticSeverity = 'high' | 'medium' | 'info';

export type DiagnosticAction =
  | { kind: 'topic'; topic: CurriculumTopic; label: string }
  | { kind: 'tab'; tab: NavTab; label: string }
  | { kind: 'coach_prompt'; prompt: string; label: string };

export interface DiagnosticFinding {
  id: string;
  severity: DiagnosticSeverity;
  title: string;
  detail: string;
  action: DiagnosticAction;
}

export interface DashboardDiagnosticsInput {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  oabtEnabled: boolean;
  todayISO?: string;
}

export function buildDashboardDiagnostics(
  input: DashboardDiagnosticsInput
): DiagnosticFinding[] {
  const todayISO = input.todayISO ?? getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);

  const visibleSubjectIds = new Set(
    input.curriculum.subjects
      .filter((s) => input.oabtEnabled || !s.isOabt)
      .map((s) => s.id)
  );
  const subjectById = new Map(input.curriculum.subjects.map((s) => [s.id, s]));
  const visibleTopics = input.curriculum.topics
    .filter((t) => visibleSubjectIds.has(t.subjectId))
    .sort((a, b) => a.order - b.order);

  const imagesByTopic = new Set((input.noteImages ?? []).map((img) => img.topicId));
  const findings: DiagnosticFinding[] = [];

  // 1. Overdue weekly reviews or weak test topics
  const weakQueue = getWeakAndWeeklyReviewQueue(
    input.curriculum,
    input.progressMap,
    input.testRecords,
    todayISO,
    input.oabtEnabled
  );
  const overdueReviews = weakQueue.filter((w) => w.dueDate && w.dueDate < todayISO);
  if (overdueReviews.length > 0) {
    const first = overdueReviews[0];
    findings.push({
      id: 'diag-overdue-reviews',
      severity: 'high',
      title: `${overdueReviews.length} konunun haftalık tekrarı gecikti`,
      detail: `En acil: ${first.topic.title} (hedef ${first.dueDate})`,
      action: { kind: 'topic', topic: first.topic, label: 'Konuyu Aç' },
    });
  }

  // 2. Studied topics with ZERO test records (e.g. 13+ hours without a test check)
  const studiedNoTest = visibleTopics
    .filter((t) => {
      const p = input.progressMap[t.id];
      const hasStudy = (p?.totalStudySeconds ?? 0) >= 600 || p?.status === 'in_progress' || isTopicCompleted(p);
      if (!hasStudy) return false;
      const stats = computeTopicTestStats(t.id, input.testRecords);
      return stats.attempts === 0;
    })
    .sort(
      (a, b) =>
        (input.progressMap[b.id]?.totalStudySeconds ?? 0) -
        (input.progressMap[a.id]?.totalStudySeconds ?? 0)
    );

  if (studiedNoTest.length > 0) {
    const totalStudiedSecNoTest = studiedNoTest.reduce(
      (acc, t) => acc + (input.progressMap[t.id]?.totalStudySeconds ?? 0),
      0
    );
    const top = studiedNoTest[0];
    findings.push({
      id: 'diag-no-test',
      severity: 'high',
      title: `${studiedNoTest.length} çalışılan konuda hiç test sonucu girilmedi`,
      detail: `${formatDuration(totalStudiedSecNoTest)} odaklanılmış · En yoğun: ${top.title} (${formatDuration(input.progressMap[top.id]?.totalStudySeconds ?? 0)})`,
      action: { kind: 'topic', topic: top, label: 'Test Gir' },
    });
  }

  // 3. Unlearned PDF wrong questions
  if (input.pdfWorkspace && input.pdfWorkspace.unlearnedWrongCount > 0) {
    findings.push({
      id: 'diag-pdf-wrongs',
      severity: 'high',
      title: `PDF Yanlış Defterinde ${input.pdfWorkspace.unlearnedWrongCount} öğrenilmemiş soru var`,
      detail: 'Çözdüğün testlerdeki hataları tekrar etmeden yeni konuya geçme.',
      action: { kind: 'tab', tab: 'pdf', label: 'Yanlış Defterini Aç' },
    });
  }

  // 4. All subtopics ticked yet topic status still left as in_progress
  const readyToFinish = visibleTopics.filter((t) => {
    const p = input.progressMap[t.id];
    if (!p || isTopicCompleted(p)) return false;
    return t.subtopics.length > 0 && (p.completedSubtopics?.length ?? 0) >= t.subtopics.length;
  });
  if (readyToFinish.length > 0) {
    findings.push({
      id: 'diag-all-subs-done',
      severity: 'medium',
      title: `${readyToFinish.length} konuda tüm alt başlıklar bitti ama durum "Çalışıyorum" kaldı`,
      detail: readyToFinish
        .slice(0, 2)
        .map((t) => t.title)
        .join(', '),
      action: { kind: 'topic', topic: readyToFinish[0], label: 'Tamamlandı Yap' },
    });
  }

  // 5. Studied topics lacking both written note AND photo note
  const unnotedStudied = visibleTopics.filter((t) => {
    const p = input.progressMap[t.id];
    if (!p) return false;
    const studied =
      p.totalStudySeconds > 0 ||
      p.status === 'in_progress' ||
      isTopicCompleted(p) ||
      (p.completedSubtopics?.length ?? 0) > 0;
    const hasWrittenOrPhoto = Boolean(p.note?.trim()) || imagesByTopic.has(t.id);
    return studied && !hasWrittenOrPhoto;
  });
  if (unnotedStudied.length > 0) {
    const subj = subjectById.get(unnotedStudied[0].subjectId)?.name ?? '';
    findings.push({
      id: 'diag-unnoted-studied',
      severity: 'medium',
      title: `${unnotedStudied.length} çalışılmış konuda not veya defter fotoğrafı yok`,
      detail: `${unnotedStudied[0].title}${subj ? ` (${subj.split('(')[0].trim()})` : ''} için not/ekran görüntüsü ekle.`,
      action: { kind: 'topic', topic: unnotedStudied[0], label: 'Not / Görsel Ekle' },
    });
  }

  // 6. Tomorrow plan empty check
  const tomorrowCount = input.weeklyPlans.filter(
    (p) => addDaysISO(p.weekStart, p.dayIndex) === tomorrowISO
  ).length;
  if (tomorrowCount === 0) {
    findings.push({
      id: 'diag-empty-tomorrow',
      severity: 'info',
      title: 'Yarının çalışma planı henüz boş',
      detail: 'Uyumadan veya planlarken yarın için en az 1-2 odak bloğu yerleştir.',
      action: {
        kind: 'coach_prompt',
        prompt: 'Mevcut durumuma, hafızandaki alışkanlıklarıma ve geciken tekrarlarıma göre yarın için uygulanabilir bir plan hazırlayıp takvime ekle.',
        label: 'Koça Planlat',
      },
    });
  }

  return findings;
}
