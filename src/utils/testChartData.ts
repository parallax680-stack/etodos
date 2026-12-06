import { CurriculumSubject, CurriculumTopic, TopicTestRecord } from '../types';

export interface TestTrendPoint {
  id: string;
  index: number;
  date: string;
  shortDate: string;
  topicId: string;
  topicTitle: string;
  subjectName: string;
  correct: number;
  wrong: number;
  blank: number;
  totalQuestions: number;
  accuracy: number;
  net: number;
  note?: string;
}

export interface TestTrendSummary {
  count: number;
  averageAccuracy: number | null;
  averageNet: number | null;
  latestAccuracy: number | null;
  latestNet: number | null;
  accuracyDelta: number | null;
  netDelta: number | null;
  bestAccuracy: number | null;
}

const TURKISH_SHORT_MONTHS = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

export function formatShortTurkishDate(iso: string): string {
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso;
  const monthIdx = parts[1] - 1;
  const monthLabel = TURKISH_SHORT_MONTHS[monthIdx] ?? String(parts[1]);
  return `${parts[2]} ${monthLabel}`;
}

export function buildTestTrendSeries(
  testRecords: TopicTestRecord[],
  topicMap: Map<string, CurriculumTopic>,
  subjectMap: Map<string, CurriculumSubject>,
  maxPoints = 14
): TestTrendPoint[] {
  if (!testRecords.length) return [];

  const chronological = [...testRecords].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    return String(a.createdAt).localeCompare(String(b.createdAt));
  });

  const sliced = chronological.slice(-Math.max(1, maxPoints));

  return sliced.map((rec, idx) => {
    const correct = Math.max(0, Number(rec.correct) || 0);
    const wrong = Math.max(0, Number(rec.wrong) || 0);
    const blank = Math.max(0, Number(rec.blank) || 0);
    const totalQuestions = correct + wrong + blank;
    const accuracy = totalQuestions > 0 ? Math.round((correct / totalQuestions) * 100) : 0;
    const net = Math.round((correct - wrong / 4) * 100) / 100;

    const topic = topicMap.get(rec.topicId);
    const subject = topic ? subjectMap.get(topic.subjectId) : undefined;

    return {
      id: rec.id,
      index: idx + 1,
      date: rec.date,
      shortDate: formatShortTurkishDate(rec.date),
      topicId: rec.topicId,
      topicTitle: topic?.title ?? 'Konu Testi',
      subjectName: subject?.name ?? 'Genel',
      correct,
      wrong,
      blank,
      totalQuestions,
      accuracy,
      net,
      note: rec.note,
    };
  });
}

export function summarizeTestTrend(points: TestTrendPoint[]): TestTrendSummary {
  if (!points.length) {
    return {
      count: 0,
      averageAccuracy: null,
      averageNet: null,
      latestAccuracy: null,
      latestNet: null,
      accuracyDelta: null,
      netDelta: null,
      bestAccuracy: null,
    };
  }

  const totalAcc = points.reduce((sum, p) => sum + p.accuracy, 0);
  const totalNet = points.reduce((sum, p) => sum + p.net, 0);
  const latest = points[points.length - 1];
  const prev = points.length >= 2 ? points[points.length - 2] : null;
  const bestAccuracy = Math.max(...points.map((p) => p.accuracy));

  return {
    count: points.length,
    averageAccuracy: Math.round(totalAcc / points.length),
    averageNet: Math.round((totalNet / points.length) * 100) / 100,
    latestAccuracy: latest.accuracy,
    latestNet: latest.net,
    accuracyDelta: prev ? latest.accuracy - prev.accuracy : null,
    netDelta: prev ? Math.round((latest.net - prev.net) * 100) / 100 : null,
    bestAccuracy,
  };
}

/**
 * Given any ISO date (YYYY-MM-DD), returns its Monday weekStart and 0-based dayIndex (0=Pzt..6=Paz)
 * so tasks created directly in the ToDo "Bugün / Yarın" view stay 100% synced with WeeklyPlannerPage.
 */
export function getWeekSlotForISO(isoDate: string): { weekStart: string; dayIndex: number } {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const jsDay = dt.getDay(); // 0=Sun, 1=Mon..6=Sat
  const dayIndex = jsDay === 0 ? 6 : jsDay - 1;
  const monday = new Date(y, m - 1, d - dayIndex);
  const my = monday.getFullYear();
  const mm = String(monday.getMonth() + 1).padStart(2, '0');
  const md = String(monday.getDate()).padStart(2, '0');
  return {
    weekStart: `${my}-${mm}-${md}`,
    dayIndex,
  };
}
