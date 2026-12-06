import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTestTrendSeries,
  formatShortTurkishDate,
  getWeekSlotForISO,
  summarizeTestTrend,
} from './testChartData';
import { CurriculumSubject, CurriculumTopic, TopicTestRecord } from '../types';

const sampleSubject: CurriculumSubject = {
  id: 'subj-1',
  pool: 'common',
  name: 'Sözel Yetenek',
  order: 1,
  isOfficialScope: true,
};

const sampleTopic: CurriculumTopic = {
  id: 'topic-1',
  pool: 'common',
  subjectId: 'subj-1',
  title: 'Paragrafta Anlam',
  subtopics: [],
  order: 1,
  isOfficialScope: true,
};

const subjectMap = new Map([[sampleSubject.id, sampleSubject]]);
const topicMap = new Map([[sampleTopic.id, sampleTopic]]);

test('formatShortTurkishDate formats valid ISO dates cleanly', () => {
  assert.equal(formatShortTurkishDate('2026-11-29'), '29 Kas');
  assert.equal(formatShortTurkishDate('2027-04-18'), '18 Nis');
});

test('buildTestTrendSeries sorts chronologically, computes net & accuracy, and caps maxPoints', () => {
  const records: TopicTestRecord[] = [
    { id: 'r3', topicId: 'topic-1', date: '2026-11-29', correct: 18, wrong: 2, blank: 0, createdAt: '2026-11-29T10:00:00Z' },
    { id: 'r1', topicId: 'topic-1', date: '2026-11-20', correct: 12, wrong: 4, blank: 4, createdAt: '2026-11-20T10:00:00Z' },
    { id: 'r2', topicId: 'topic-1', date: '2026-11-25', correct: 16, wrong: 4, blank: 0, createdAt: '2026-11-25T10:00:00Z' },
  ];

  const series = buildTestTrendSeries(records, topicMap, subjectMap, 2);
  assert.equal(series.length, 2);
  assert.equal(series[0].id, 'r2');
  assert.equal(series[0].accuracy, 80);
  assert.equal(series[0].net, 15);
  assert.equal(series[1].id, 'r3');
  assert.equal(series[1].accuracy, 90);
  assert.equal(series[1].net, 17.5);
  assert.equal(series[1].topicTitle, 'Paragrafta Anlam');
  assert.equal(series[1].subjectName, 'Sözel Yetenek');
});

test('summarizeTestTrend returns null metrics when empty and accurate deltas when populated', () => {
  const emptySummary = summarizeTestTrend([]);
  assert.equal(emptySummary.count, 0);
  assert.equal(emptySummary.averageAccuracy, null);
  assert.equal(emptySummary.accuracyDelta, null);

  const records: TopicTestRecord[] = [
    { id: 'r1', topicId: 'topic-1', date: '2026-11-20', correct: 14, wrong: 4, blank: 2, createdAt: '2026-11-20T10:00:00Z' },
    { id: 'r2', topicId: 'topic-1', date: '2026-11-29', correct: 17, wrong: 2, blank: 1, createdAt: '2026-11-29T10:00:00Z' },
  ];
  const series = buildTestTrendSeries(records, topicMap, subjectMap);
  const summary = summarizeTestTrend(series);

  assert.equal(summary.count, 2);
  assert.equal(summary.latestAccuracy, 85);
  assert.equal(summary.accuracyDelta, 15);
  assert.equal(summary.latestNet, 16.5);
  assert.equal(summary.netDelta, 3.5);
  assert.equal(summary.bestAccuracy, 85);
});

test('getWeekSlotForISO maps Sunday and Monday into exact Monday-based weekStart and dayIndex', () => {
  // 2026-11-29 is a Sunday -> Monday of that week is 2026-11-23, dayIndex = 6
  assert.deepEqual(getWeekSlotForISO('2026-11-29'), {
    weekStart: '2026-11-23',
    dayIndex: 6,
  });
  // 2026-11-30 is Monday -> weekStart is 2026-11-30, dayIndex = 0
  assert.deepEqual(getWeekSlotForISO('2026-11-30'), {
    weekStart: '2026-11-30',
    dayIndex: 0,
  });
});
