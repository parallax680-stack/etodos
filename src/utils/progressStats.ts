import {
  CurriculumData,
  CurriculumTopic,
  TopicProgress,
  TopicReviews,
} from '../types';
import { getTodayISO } from './dateUtils';

export interface ReviewItem {
  topic: CurriculumTopic;
  subjectName: string;
  stageKey: keyof TopicReviews;
  stageLabel: string;
  dueDate: string;
  completedAt: string | null;
  category: 'overdue' | 'today' | 'upcoming' | 'completed';
}

export interface ExamProgressSummary {
  alesPercent: number;
  alesCompleted: number;
  alesTotal: number;
  agsPercent: number;
  agsWeightedPercent: number;
  agsCompleted: number;
  agsTotal: number;
  commonCompleted: number;
  commonTotal: number;
  alesOnlyCompleted: number;
  alesOnlyTotal: number;
  agsOnlyCompleted: number;
  agsOnlyTotal: number;
  totalCompleted: number;
  totalInProgress: number;
  totalNotStarted: number;
  totalPendingReview: number;
  totalAgsWeight: number;
}

export function isTopicCompleted(progress?: TopicProgress): boolean {
  return (
    progress?.status === 'completed_pending_review' ||
    progress?.status === 'mastered'
  );
}

export function calculateExamStats(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  oabtEnabled: boolean
): ExamProgressSummary {
  const visibleSubjects = curriculum.subjects.filter(
    (s) => oabtEnabled || !s.isOabt
  );
  const visibleSubjectIds = new Set(visibleSubjects.map((s) => s.id));
  const visibleTopics = curriculum.topics.filter((t) =>
    visibleSubjectIds.has(t.subjectId)
  );

  const commonTopics = visibleTopics.filter((t) => t.pool === 'common');
  const alesOnlyTopics = visibleTopics.filter((t) => t.pool === 'ales');
  const agsOnlyTopics = visibleTopics.filter((t) => t.pool === 'ags');

  const commonCompleted = commonTopics.filter((t) =>
    isTopicCompleted(progressMap[t.id])
  ).length;
  const alesOnlyCompleted = alesOnlyTopics.filter((t) =>
    isTopicCompleted(progressMap[t.id])
  ).length;
  const agsOnlyCompleted = agsOnlyTopics.filter((t) =>
    isTopicCompleted(progressMap[t.id])
  ).length;

  // ALES = Ortak + ALES Özel (tekil sayım, çift sayım yok)
  const alesTotal = commonTopics.length + alesOnlyTopics.length;
  const alesCompleted = commonCompleted + alesOnlyCompleted;
  const alesPercent = alesTotal > 0 ? Math.round((alesCompleted / alesTotal) * 100) : 0;

  // AGS = Ortak + AGS Özel (tekil sayım)
  const agsTotal = commonTopics.length + agsOnlyTopics.length;
  const agsCompleted = commonCompleted + agsOnlyCompleted;
  const agsPercent = agsTotal > 0 ? Math.round((agsCompleted / agsTotal) * 100) : 0;

  // AGS Ağırlıklı İlerleme (Ortak + AGS özel ders ağırlıkları)
  const agsRelevantSubjects = visibleSubjects.filter(
    (s) => (s.pool === 'common' || s.pool === 'ags') && (s.weightPercent ?? 0) > 0
  );
  const totalAgsWeight = agsRelevantSubjects.reduce(
    (acc, s) => acc + (s.weightPercent ?? 0),
    0
  );

  let agsWeightedPercent = agsPercent;
  if (totalAgsWeight > 0) {
    let weightedSum = 0;
    for (const subj of agsRelevantSubjects) {
      const subjTopics = visibleTopics.filter((t) => t.subjectId === subj.id);
      if (subjTopics.length === 0) continue;
      const done = subjTopics.filter((t) =>
        isTopicCompleted(progressMap[t.id])
      ).length;
      const ratio = done / subjTopics.length;
      weightedSum += ratio * (subj.weightPercent ?? 0);
    }
    agsWeightedPercent = Math.round((weightedSum / totalAgsWeight) * 100);
  }

  let totalCompleted = 0;
  let totalInProgress = 0;
  let totalNotStarted = 0;
  let totalPendingReview = 0;

  for (const t of visibleTopics) {
    const st = progressMap[t.id]?.status ?? 'not_started';
    if (st === 'mastered') totalCompleted++;
    else if (st === 'completed_pending_review') {
      totalCompleted++;
      totalPendingReview++;
    } else if (st === 'in_progress') totalInProgress++;
    else totalNotStarted++;
  }

  return {
    alesPercent,
    alesCompleted,
    alesTotal,
    agsPercent,
    agsWeightedPercent,
    agsCompleted,
    agsTotal,
    commonCompleted,
    commonTotal: commonTopics.length,
    alesOnlyCompleted,
    alesOnlyTotal: alesOnlyTopics.length,
    agsOnlyCompleted,
    agsOnlyTotal: agsOnlyTopics.length,
    totalCompleted,
    totalInProgress,
    totalNotStarted,
    totalPendingReview,
    totalAgsWeight: Math.round(totalAgsWeight * 100) / 100,
  };
}

export function collectReviewItems(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  oabtEnabled: boolean
): ReviewItem[] {
  const today = getTodayISO();
  const subjectMap = new Map(curriculum.subjects.map((s) => [s.id, s]));
  const items: ReviewItem[] = [];

  const stages: Array<{ key: keyof TopicReviews; label: string }> = [
    { key: 'r1', label: '1. Tekrar (+3 gün)' },
    { key: 'r2', label: '2. Tekrar (+7 gün)' },
    { key: 'r3', label: '3. Tekrar (+30 gün)' },
  ];

  for (const topic of curriculum.topics) {
    const subj = subjectMap.get(topic.subjectId);
    if (!subj || (!oabtEnabled && subj.isOabt)) continue;
    const prog = progressMap[topic.id];
    if (!prog) continue;

    for (const st of stages) {
      const rev = prog.reviews[st.key];
      if (!rev.dueDate && !rev.completed) continue;

      if (rev.completed) {
        items.push({
          topic,
          subjectName: subj.name,
          stageKey: st.key,
          stageLabel: st.label,
          dueDate: rev.dueDate ?? rev.completedAt ?? today,
          completedAt: rev.completedAt,
          category: 'completed',
        });
      } else if (rev.dueDate) {
        const category =
          rev.dueDate < today
            ? 'overdue'
            : rev.dueDate === today
            ? 'today'
            : 'upcoming';
        items.push({
          topic,
          subjectName: subj.name,
          stageKey: st.key,
          stageLabel: st.label,
          dueDate: rev.dueDate,
          completedAt: null,
          category,
        });
      }
    }
  }

  return items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}
