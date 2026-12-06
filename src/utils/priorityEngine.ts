import {
  CurriculumData,
  CurriculumSubject,
  CurriculumTopic,
  StudyLogEntry,
  StudyPhase,
  TopicProgress,
  TopicTestRecord,
  WeeklyPlanItem,
} from '../types';
import { addDaysISO, getMondayOfWeekISO } from './dateUtils';
import { isTopicCompleted } from './progressStats';

export type MasteryLevel = 'untested' | 'weak' | 'developing' | 'strong';

export interface TopicTestStats {
  attempts: number;
  totalQuestions: number;
  totalCorrect: number;
  totalWrong: number;
  totalBlank: number;
  latestAccuracy: number | null;
  avgAccuracy: number | null;
  latestNet: number | null;
  latestDate: string | null;
  masteryLevel: MasteryLevel;
}

export interface PhaseProgressSummary {
  phase: StudyPhase;
  label: string;
  shortLabel: string;
  subtitle: string;
  completed: number;
  total: number;
  percent: number;
}

export interface RecommendedTopic {
  topic: CurriculumTopic;
  subject: CurriculumSubject;
  phase: StudyPhase;
  priorityKind: 'weak_test' | 'weekly_review' | 'in_progress' | 'phase_next';
  reasonLabel: string;
  testAccuracy: number | null;
}

export interface EndOfDayReviewItem {
  topic: CurriculumTopic;
  subjectName: string;
  studiedSecondsToday: number;
  reviewedTonight: boolean;
}

export interface WeaknessReviewItem {
  topic: CurriculumTopic;
  subjectName: string;
  phase: StudyPhase;
  reason: 'weak_test' | 'developing_test' | 'weekly_overdue' | 'weekly_due';
  reasonLabel: string;
  accuracy: number | null;
  dueDate: string | null;
  attempts: number;
  urgencyScore: number;
}

export function getSubjectPhase(subject: CurriculumSubject): StudyPhase {
  if (subject.pool === 'common') return 1;
  if (subject.pool === 'ales' || subject.id === 'subj-ags-egitim') return 2;
  return 3;
}

export function getPhaseMeta(phase: StudyPhase): {
  label: string;
  shortLabel: string;
  subtitle: string;
} {
  if (phase === 1) {
    return {
      label: 'Aşama 1 · Ortak Temel',
      shortLabel: 'Aşama 1 · Ortak',
      subtitle: 'ALES + MEB-AGS ortak konuları (önce bunlar beraber bitirilir)',
    };
  }
  if (phase === 2) {
    return {
      label: 'Aşama 2 · Ana Alan Dersleri',
      shortLabel: 'Aşama 2 · Ana Alan',
      subtitle: 'ALES Özel (18 Nisan) ve Eğitim Bilimleri (%25 AGS-P1)',
    };
  }
  return {
    label: 'Aşama 3 · Puan Tamamlayıcılar',
    shortLabel: 'Aşama 3 · Tamamlayıcı',
    subtitle: 'Tarih (%15), Türkiye Coğrafyası (%10) ve Mevzuat (%10)',
  };
}

export function computeTopicTestStats(
  topicId: string,
  testRecords: TopicTestRecord[]
): TopicTestStats {
  const relevant = testRecords
    .filter((r) => r.topicId === topicId)
    .sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date);
      if (dateCmp !== 0) return dateCmp;
      return b.createdAt.localeCompare(a.createdAt);
    });

  if (relevant.length === 0) {
    return {
      attempts: 0,
      totalQuestions: 0,
      totalCorrect: 0,
      totalWrong: 0,
      totalBlank: 0,
      latestAccuracy: null,
      avgAccuracy: null,
      latestNet: null,
      latestDate: null,
      masteryLevel: 'untested',
    };
  }

  let totalCorrect = 0;
  let totalWrong = 0;
  let totalBlank = 0;
  for (const r of relevant) {
    totalCorrect += Math.max(0, r.correct);
    totalWrong += Math.max(0, r.wrong);
    totalBlank += Math.max(0, r.blank);
  }
  const totalQuestions = totalCorrect + totalWrong + totalBlank;
  const avgAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;

  const latest = relevant[0];
  const latestTotal = Math.max(0, latest.correct) + Math.max(0, latest.wrong) + Math.max(0, latest.blank);
  const latestAccuracy = latestTotal > 0 ? Math.round((Math.max(0, latest.correct) / latestTotal) * 100) : 0;
  const latestNet = Math.round((Math.max(0, latest.correct) - Math.max(0, latest.wrong) / 4) * 100) / 100;

  let masteryLevel: MasteryLevel = 'strong';
  if (latestAccuracy < 65) masteryLevel = 'weak';
  else if (latestAccuracy < 85) masteryLevel = 'developing';

  return {
    attempts: relevant.length,
    totalQuestions,
    totalCorrect,
    totalWrong,
    totalBlank,
    latestAccuracy,
    avgAccuracy,
    latestNet,
    latestDate: latest.date,
    masteryLevel,
  };
}

export function getPhaseProgressList(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  oabtEnabled: boolean
): PhaseProgressSummary[] {
  const visibleSubjects = curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt);
  const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));

  return ([1, 2, 3] as StudyPhase[]).map((phase) => {
    const meta = getPhaseMeta(phase);
    const phaseTopics = curriculum.topics.filter((t) => {
      const subj = subjectMap.get(t.subjectId);
      return subj && getSubjectPhase(subj) === phase;
    });
    const completed = phaseTopics.filter((t) => isTopicCompleted(progressMap[t.id])).length;
    const total = phaseTopics.length;
    return {
      phase,
      ...meta,
      completed,
      total,
      percent: total > 0 ? Math.round((completed / total) * 100) : 0,
    };
  });
}

/**
 * Interleaves topics across subjects within the same phase so Sözel and Sayısal
 * alternate naturally rather than dumping all Sözel before any Sayısal.
 */
function interleaveBySubject(
  topics: CurriculumTopic[],
  subjects: CurriculumSubject[]
): CurriculumTopic[] {
  const sortedSubjects = [...subjects].sort((a, b) => a.order - b.order);
  const queues = sortedSubjects
    .map((s) =>
      topics
        .filter((t) => t.subjectId === s.id)
        .sort((a, b) => a.order - b.order)
    )
    .filter((q) => q.length > 0);

  const result: CurriculumTopic[] = [];
  let idx = 0;
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const q of queues) {
      if (idx < q.length) {
        result.push(q[idx]);
        remaining = true;
      }
    }
    idx++;
  }
  return result;
}

export function getWeakAndWeeklyReviewQueue(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  testRecords: TopicTestRecord[],
  todayISO: string,
  oabtEnabled: boolean
): WeaknessReviewItem[] {
  const visibleSubjects = curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt);
  const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));
  const items: WeaknessReviewItem[] = [];

  for (const topic of curriculum.topics) {
    const subj = subjectMap.get(topic.subjectId);
    if (!subj) continue;
    const phase = getSubjectPhase(subj);
    const prog = progressMap[topic.id];
    const testStats = computeTopicTestStats(topic.id, testRecords);

    if (testStats.masteryLevel === 'weak') {
      items.push({
        topic,
        subjectName: subj.name,
        phase,
        reason: 'weak_test',
        reasonLabel: `Test %${testStats.latestAccuracy} · Tekrar Gerekli`,
        accuracy: testStats.latestAccuracy,
        dueDate: prog?.reviews.r2.dueDate ?? null,
        attempts: testStats.attempts,
        urgencyScore: 100 - (testStats.latestAccuracy ?? 0) + (phase === 1 ? 20 : 0),
      });
      continue;
    }

    const weeklyRev = prog?.reviews.r2;
    if (weeklyRev && !weeklyRev.completed && weeklyRev.dueDate && weeklyRev.dueDate <= todayISO) {
      const isOverdue = weeklyRev.dueDate < todayISO;
      items.push({
        topic,
        subjectName: subj.name,
        phase,
        reason: isOverdue ? 'weekly_overdue' : 'weekly_due',
        reasonLabel: isOverdue ? 'Haftalık Tekrar Gecikti' : 'Haftalık Tekrar Bugün',
        accuracy: testStats.latestAccuracy,
        dueDate: weeklyRev.dueDate,
        attempts: testStats.attempts,
        urgencyScore: (isOverdue ? 70 : 55) + (phase === 1 ? 15 : 0),
      });
      continue;
    }

    if (testStats.masteryLevel === 'developing') {
      items.push({
        topic,
        subjectName: subj.name,
        phase,
        reason: 'developing_test',
        reasonLabel: `Test %${testStats.latestAccuracy} · Geliştirilmeli`,
        accuracy: testStats.latestAccuracy,
        dueDate: prog?.reviews.r2.dueDate ?? null,
        attempts: testStats.attempts,
        urgencyScore: 45 - Math.floor((testStats.latestAccuracy ?? 70) / 5) + (phase === 1 ? 10 : 0),
      });
    }
  }

  return items.sort((a, b) => b.urgencyScore - a.urgencyScore);
}

export function getRecommendedNextTopics(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  testRecords: TopicTestRecord[],
  todayISO: string,
  oabtEnabled: boolean,
  limit = 4
): RecommendedTopic[] {
  const visibleSubjects = curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt);
  const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));
  const pickedIds = new Set<string>();
  const results: RecommendedTopic[] = [];

  const pushUnique = (item: RecommendedTopic) => {
    if (pickedIds.has(item.topic.id) || results.length >= limit) return;
    pickedIds.add(item.topic.id);
    results.push(item);
  };

  // 1. Weak test topics or due weekly reviews first
  const reviewQueue = getWeakAndWeeklyReviewQueue(
    curriculum,
    progressMap,
    testRecords,
    todayISO,
    oabtEnabled
  );
  for (const rev of reviewQueue) {
    if (rev.reason === 'weak_test' || rev.reason === 'weekly_overdue' || rev.reason === 'weekly_due') {
      const subj = subjectMap.get(rev.topic.subjectId);
      if (!subj) continue;
      pushUnique({
        topic: rev.topic,
        subject: subj,
        phase: rev.phase,
        priorityKind: rev.reason === 'weak_test' ? 'weak_test' : 'weekly_review',
        reasonLabel: rev.reasonLabel,
        testAccuracy: rev.accuracy,
      });
      if (results.length >= Math.min(2, limit)) break;
    }
  }

  // 2. Phase-ordered study progression: Phase 1 (Ortak) -> Phase 2 -> Phase 3
  for (const phase of [1, 2, 3] as StudyPhase[]) {
    const phaseSubjects = visibleSubjects.filter((s) => getSubjectPhase(s) === phase);
    const phaseTopics = curriculum.topics.filter((t) =>
      phaseSubjects.some((s) => s.id === t.subjectId)
    );

    const inProgress = interleaveBySubject(
      phaseTopics.filter((t) => progressMap[t.id]?.status === 'in_progress'),
      phaseSubjects
    );
    for (const t of inProgress) {
      const subj = subjectMap.get(t.subjectId);
      if (!subj) continue;
      const stats = computeTopicTestStats(t.id, testRecords);
      pushUnique({
        topic: t,
        subject: subj,
        phase,
        priorityKind: 'in_progress',
        reasonLabel: `${getPhaseMeta(phase).shortLabel} · Devam Ediyor`,
        testAccuracy: stats.latestAccuracy,
      });
    }

    const notStarted = interleaveBySubject(
      phaseTopics.filter((t) => (progressMap[t.id]?.status ?? 'not_started') === 'not_started'),
      phaseSubjects
    );
    for (const t of notStarted) {
      const subj = subjectMap.get(t.subjectId);
      if (!subj) continue;
      const stats = computeTopicTestStats(t.id, testRecords);
      pushUnique({
        topic: t,
        subject: subj,
        phase,
        priorityKind: 'phase_next',
        reasonLabel:
          phase === 1
            ? 'Aşama 1 · Öncelikli Ortak'
            : phase === 2
            ? 'Aşama 2 · Alan Dersi'
            : 'Aşama 3 · Puan Tamamlayıcı',
        testAccuracy: stats.latestAccuracy,
      });
    }
  }

  return results;
}

export function getEndOfDayReviewItems(
  curriculum: CurriculumData,
  progressMap: Record<string, TopicProgress>,
  logs: StudyLogEntry[],
  weeklyPlans: WeeklyPlanItem[],
  todayISO: string,
  oabtEnabled: boolean
): EndOfDayReviewItem[] {
  const visibleSubjects = curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt);
  const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));
  const topicMap = new Map(curriculum.topics.map((t) => [t.id, t]));

  const secondsByTopic = new Map<string, number>();

  for (const log of logs) {
    if (log.date === todayISO && topicMap.has(log.topicId)) {
      secondsByTopic.set(log.topicId, (secondsByTopic.get(log.topicId) ?? 0) + log.durationSeconds);
    }
  }

  // Also include topics completed in today's weekly plan
  const weekStart = getMondayOfWeekISO(new Date(`${todayISO}T12:00:00`));
  for (const item of weeklyPlans) {
    if (!item.completed) continue;
    const itemDate = addDaysISO(item.weekStart, item.dayIndex);
    if (itemDate === todayISO || (item.weekStart === weekStart && itemDate === todayISO)) {
      if (!secondsByTopic.has(item.topicId) && topicMap.has(item.topicId)) {
        secondsByTopic.set(item.topicId, item.plannedMinutes * 60);
      }
    }
  }

  const items: EndOfDayReviewItem[] = [];
  for (const [topicId, studiedSecondsToday] of secondsByTopic.entries()) {
    const topic = topicMap.get(topicId);
    if (!topic) continue;
    const subj = subjectMap.get(topic.subjectId);
    if (!subj) continue;
    const prog = progressMap[topicId];
    items.push({
      topic,
      subjectName: subj.name,
      studiedSecondsToday,
      reviewedTonight: prog?.endOfDayReviewedAt === todayISO,
    });
  }

  return items.sort((a, b) => Number(a.reviewedTonight) - Number(b.reviewedTonight));
}

export function buildPriorityWeeklyPlan(params: {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  testRecords: TopicTestRecord[];
  existingWeekPlans: WeeklyPlanItem[];
  weekStart: string;
  todayISO: string;
  dailyTargetMinutes: number;
  oabtEnabled: boolean;
}): Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>> {
  const {
    curriculum,
    progressMap,
    testRecords,
    existingWeekPlans,
    weekStart,
    todayISO,
    dailyTargetMinutes,
    oabtEnabled,
  } = params;

  const visibleSubjects = curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt);
  const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));

  // Build strict priority queue: weak/review -> Phase 1 (Ortak Sözel/Sayısal interleaved) -> Phase 2 -> Phase 3
  const queue: Array<{ topicId: string; minutes: number; note: string }> = [];
  const queuedIds = new Set(existingWeekPlans.map((p) => p.topicId));

  const weakQueue = getWeakAndWeeklyReviewQueue(
    curriculum,
    progressMap,
    testRecords,
    todayISO,
    oabtEnabled
  );
  for (const rev of weakQueue.slice(0, 4)) {
    if (queuedIds.has(rev.topic.id)) continue;
    queuedIds.add(rev.topic.id);
    queue.push({
      topicId: rev.topic.id,
      minutes: 45,
      note: rev.reasonLabel,
    });
  }

  for (const phase of [1, 2, 3] as StudyPhase[]) {
    const phaseSubjects = visibleSubjects.filter((s) => getSubjectPhase(s) === phase);
    const uncompleted = curriculum.topics.filter((t) => {
      if (!phaseSubjects.some((s) => s.id === t.subjectId)) return false;
      return !isTopicCompleted(progressMap[t.id]);
    });
    const ordered = interleaveBySubject(uncompleted, phaseSubjects);
    for (const topic of ordered) {
      if (queuedIds.has(topic.id)) continue;
      queuedIds.add(topic.id);
      const subj = subjectMap.get(topic.subjectId);
      const phaseLabel = phase === 1 ? 'Aşama 1 · Ortak' : phase === 2 ? 'Aşama 2 · Alan' : 'Aşama 3 · Alan';
      queue.push({
        topicId: topic.id,
        minutes: 60,
        note: `${phaseLabel}${subj ? ` · ${subj.name.split(' ')[0]}` : ''}`,
      });
    }
  }

  const created: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>> = [];
  const slotsPerDay = Math.max(1, Math.min(3, Math.floor(dailyTargetMinutes / 60)));

  let cursor = 0;
  for (let dayIndex = 0; dayIndex < 7 && cursor < queue.length; dayIndex++) {
    const dayISO = addDaysISO(weekStart, dayIndex);
    // Do not schedule new tasks into days that have already passed
    if (dayISO < todayISO) continue;

    const dayExisting = existingWeekPlans.filter((p) => p.dayIndex === dayIndex);
    const existingMinutes = dayExisting.reduce((sum, p) => sum + p.plannedMinutes, 0);
    // Keep Sunday lighter for weekly wrap-up/review
    const dayCap = dayIndex === 6 ? Math.min(dailyTargetMinutes, 120) : dailyTargetMinutes;
    let remainingMinutes = dayCap - existingMinutes;
    let addedToday = 0;

    while (remainingMinutes >= 45 && addedToday < slotsPerDay && cursor < queue.length) {
      const next = queue[cursor++];
      const alloc = Math.min(next.minutes, remainingMinutes);
      created.push({
        weekStart,
        dayIndex,
        topicId: next.topicId,
        plannedMinutes: alloc,
        completed: false,
        note: next.note,
      });
      remainingMinutes -= alloc;
      addedToday++;
    }
  }

  return created;
}

export function computeNextDaySlot(
  weekStart: string,
  dayIndex: number
): { weekStart: string; dayIndex: number } {
  if (dayIndex >= 6) {
    return {
      weekStart: addDaysISO(weekStart, 7),
      dayIndex: 0,
    };
  }
  return {
    weekStart,
    dayIndex: dayIndex + 1,
  };
}

export function recomputeTopicStudySeconds(
  topicId: string,
  logs: StudyLogEntry[]
): number {
  return logs
    .filter((l) => l.topicId === topicId)
    .reduce((acc, l) => acc + Math.max(0, l.durationSeconds), 0);
}
