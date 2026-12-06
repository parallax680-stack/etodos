import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_CURRICULUM } from '../data/curriculum';
import { StudyLogEntry, TopicProgress, TopicTestRecord, WeeklyPlanItem } from '../types';
import {
  buildPriorityWeeklyPlan,
  computeNextDaySlot,
  computeTopicTestStats,
  getEndOfDayReviewItems,
  getRecommendedNextTopics,
  getWeakAndWeeklyReviewQueue,
  recomputeTopicStudySeconds,
} from './priorityEngine';

function makeProgress(topicId: string, patch: Partial<TopicProgress> = {}): TopicProgress {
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
    totalStudySeconds: 0,
    updatedAt: '2026-11-29T00:00:00.000Z',
    ...patch,
  };
}

test('Phase 1 (Ortak) topics are recommended first before ALES or AGS area topics', () => {
  const recs = getRecommendedNextTopics(INITIAL_CURRICULUM, {}, [], '2026-11-29', false, 4);
  assert.equal(recs.length, 4);
  assert.ok(recs.every((r) => r.phase === 1), 'All initial recommendations should be Phase 1 Ortak');
  // Interleaving Sözel and Sayısal
  assert.equal(recs[0].subject.id, 'subj-common-sozel');
  assert.equal(recs[1].subject.id, 'subj-common-sayisal');
});

test('Test accuracy & net calculation accurately classifies weak, developing, and strong', () => {
  const records: TopicTestRecord[] = [
    {
      id: 't1',
      topicId: 'top-com-say-1',
      date: '2026-11-28',
      correct: 10,
      wrong: 8,
      blank: 2,
      createdAt: '2026-11-28T10:00:00.000Z',
    },
    {
      id: 't2',
      topicId: 'top-com-soz-1',
      date: '2026-11-29',
      correct: 18,
      wrong: 2,
      blank: 0,
      createdAt: '2026-11-29T10:00:00.000Z',
    },
  ];

  const weakStats = computeTopicTestStats('top-com-say-1', records);
  assert.equal(weakStats.latestAccuracy, 50);
  assert.equal(weakStats.latestNet, 8);
  assert.equal(weakStats.masteryLevel, 'weak');

  const strongStats = computeTopicTestStats('top-com-soz-1', records);
  assert.equal(strongStats.latestAccuracy, 90);
  assert.equal(strongStats.latestNet, 17.5);
  assert.equal(strongStats.masteryLevel, 'strong');
});

test('Weak test topics surface at the top of review queue and recommendations', () => {
  const testRecords: TopicTestRecord[] = [
    {
      id: 't-weak',
      topicId: 'top-ags-eg-2',
      date: '2026-11-29',
      correct: 4,
      wrong: 6,
      blank: 0,
      createdAt: '2026-11-29T12:00:00.000Z',
    },
  ];
  const queue = getWeakAndWeeklyReviewQueue(INITIAL_CURRICULUM, {}, testRecords, '2026-11-29', false);
  assert.equal(queue.length, 1);
  assert.equal(queue[0].topic.id, 'top-ags-eg-2');
  assert.equal(queue[0].reason, 'weak_test');

  const recs = getRecommendedNextTopics(INITIAL_CURRICULUM, {}, testRecords, '2026-11-29', false, 3);
  assert.equal(recs[0].topic.id, 'top-ags-eg-2');
  assert.equal(recs[0].priorityKind, 'weak_test');
});

test('End-of-day review lists today studied topics and tracks tonight completion', () => {
  const logs: StudyLogEntry[] = [
    {
      id: 'l1',
      date: '2026-11-29',
      exam: 'ORTAK',
      subjectId: 'subj-common-sozel',
      subjectName: 'Sözel Yetenek',
      topicId: 'top-com-soz-1',
      topicTitle: 'Sözcükte Anlam ve Söz Öbekleri',
      durationSeconds: 1800,
      description: 'Konu okuma',
      evaluation: 'Verimli',
      source: 'timer',
      createdAt: '2026-11-29T09:00:00.000Z',
    },
  ];
  const progMap = {
    'top-com-soz-1': makeProgress('top-com-soz-1', { endOfDayReviewedAt: '2026-11-29' }),
  };

  const items = getEndOfDayReviewItems(INITIAL_CURRICULUM, progMap, logs, [], '2026-11-29', false);
  assert.equal(items.length, 1);
  assert.equal(items[0].reviewedTonight, true);
  assert.equal(items[0].studiedSecondsToday, 1800);
});

test('computeNextDaySlot advances Sunday to next Monday correctly', () => {
  const midWeek = computeNextDaySlot('2026-11-23', 2);
  assert.deepEqual(midWeek, { weekStart: '2026-11-23', dayIndex: 3 });

  const sundayRollover = computeNextDaySlot('2026-11-23', 6);
  assert.deepEqual(sundayRollover, { weekStart: '2026-11-30', dayIndex: 0 });
});

test('buildPriorityWeeklyPlan populates Phase 1 Ortak topics before Phase 2/3', () => {
  const plan = buildPriorityWeeklyPlan({
    curriculum: INITIAL_CURRICULUM,
    progressMap: {},
    testRecords: [],
    existingWeekPlans: [],
    weekStart: '2026-11-30',
    todayISO: '2026-11-29',
    dailyTargetMinutes: 180,
    oabtEnabled: false,
  });

  assert.ok(plan.length >= 13, 'Should schedule multiple topics across the week');
  const firstTenTopics = plan.slice(0, 10).map((p) =>
    INITIAL_CURRICULUM.topics.find((t) => t.id === p.topicId)
  );
  assert.ok(
    firstTenTopics.every((t) => t?.pool === 'common'),
    'First 10 scheduled topics must be from Ortak Havuz (Phase 1)'
  );
});

test('buildPriorityWeeklyPlan skips past days so today receives Phase 1 Ortak topics', () => {
  // 2026-11-29 is Sunday (dayIndex 6) of week starting 2026-11-23
  const plan = buildPriorityWeeklyPlan({
    curriculum: INITIAL_CURRICULUM,
    progressMap: {},
    testRecords: [],
    existingWeekPlans: [],
    weekStart: '2026-11-23',
    todayISO: '2026-11-29',
    dailyTargetMinutes: 180,
    oabtEnabled: false,
  });

  assert.ok(plan.length >= 2, 'Should schedule topics for Sunday');
  assert.ok(plan.every((p) => p.dayIndex === 6), 'Should skip Mon-Sat past days');
  const scheduledTopics = plan.map((p) => INITIAL_CURRICULUM.topics.find((t) => t.id === p.topicId));
  assert.ok(
    scheduledTopics.every((t) => t?.pool === 'common'),
    'Today must receive Phase 1 Ortak topics, not Phase 2'
  );
});

test('recomputeTopicStudySeconds sums accurately after edits or deletions', () => {
  const logs: StudyLogEntry[] = [
    {
      id: '1',
      date: '2026-11-29',
      exam: 'ORTAK',
      subjectId: 'subj-common-sozel',
      subjectName: 'Sözel',
      topicId: 'top-com-soz-1',
      topicTitle: 'Sözcükte Anlam',
      durationSeconds: 1200,
      description: 'a',
      evaluation: 'Verimli',
      source: 'manual',
      createdAt: '2026-11-29T10:00:00.000Z',
    },
    {
      id: '2',
      date: '2026-11-29',
      exam: 'ORTAK',
      subjectId: 'subj-common-sozel',
      subjectName: 'Sözel',
      topicId: 'top-com-soz-1',
      topicTitle: 'Sözcükte Anlam',
      durationSeconds: 900,
      description: 'b',
      evaluation: 'Orta',
      source: 'timer',
      createdAt: '2026-11-29T11:00:00.000Z',
    },
  ];
  assert.equal(recomputeTopicStudySeconds('top-com-soz-1', logs), 2100);
  assert.equal(recomputeTopicStudySeconds('top-com-soz-1', logs.slice(1)), 900);
});

test('Weekly plan completed item today also appears in end-of-day review', () => {
  const plans: WeeklyPlanItem[] = [
    {
      id: 'p1',
      weekStart: '2026-11-23',
      dayIndex: 6, // 2026-11-29
      topicId: 'top-com-say-2',
      plannedMinutes: 45,
      completed: true,
      note: 'Ortak',
      createdAt: '2026-11-29T08:00:00.000Z',
    },
  ];
  const items = getEndOfDayReviewItems(INITIAL_CURRICULUM, {}, [], plans, '2026-11-29', false);
  assert.equal(items.length, 1);
  assert.equal(items[0].topic.id, 'top-com-say-2');
  assert.equal(items[0].reviewedTonight, false);
});
