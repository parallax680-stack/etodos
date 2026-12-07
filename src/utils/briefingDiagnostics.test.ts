import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDashboardDiagnostics } from './briefingDiagnostics';
import type {
  CurriculumData,
  PdfWorkspaceSnapshot,
  TopicProgress,
} from '../types';

const mockCurriculum: CurriculumData = {
  version: '1.0',
  lastUpdated: '2026-12-08',
  sources: [],
  subjects: [
    { id: 'subj-1', pool: 'common', name: 'Sözel Yetenek', isOfficialScope: true, order: 1 },
    { id: 'subj-2', pool: 'ags', name: 'Tarih', isOfficialScope: true, order: 2 },
  ],
  topics: [
    {
      id: 'top-sozel',
      pool: 'common',
      subjectId: 'subj-1',
      title: 'Paragrafta Anlam',
      subtopics: [
        { id: 'st-1', title: 'Ana Fikir' },
        { id: 'st-2', title: 'Yardımcı Düşünce' },
      ],
      isOfficialScope: true,
      order: 1,
    },
    {
      id: 'top-tarih',
      pool: 'ags',
      subjectId: 'subj-2',
      title: 'Osmanlı Tarihi',
      subtopics: [{ id: 'st-3', title: 'Kuruluş' }],
      isOfficialScope: true,
      order: 2,
    },
  ],
};

test('buildDashboardDiagnostics detects overdue reviews, un-tested study hours, full-subtopic in_progress topics, missing notes, PDF wrongs, and empty tomorrow plan', () => {
  const progressMap: Record<string, TopicProgress> = {
    'top-sozel': {
      topicId: 'top-sozel',
      status: 'in_progress',
      completedAt: null,
      completedSubtopics: ['st-1', 'st-2'],
      reviews: {
        r1: { completed: false, dueDate: null, completedAt: null },
        r2: { completed: false, dueDate: '2026-12-06', completedAt: null },
        r3: { completed: false, dueDate: null, completedAt: null },
      },
      note: '',
      aiSummary: null,
      aiSimpleExplanation: null,
      totalStudySeconds: 7200,
      updatedAt: '2026-12-07T20:00:00Z',
    },
  };

  const pdfWorkspace: PdfWorkspaceSnapshot = {
    activePdfCount: 1,
    totalAttempts: 1,
    totalPdfSeconds: 1800,
    totalSolvedQuestions: 20,
    unlearnedWrongCount: 5,
    recentAttempts: [],
    unlearnedWrongs: [],
    pinnedNotes: [],
  };

  const findings = buildDashboardDiagnostics({
    curriculum: mockCurriculum,
    progressMap,
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    noteImages: [],
    pdfWorkspace,
    oabtEnabled: false,
    todayISO: '2026-12-08',
  });

  const ids = findings.map((f) => f.id);
  assert.ok(ids.includes('diag-overdue-reviews'));
  assert.ok(ids.includes('diag-no-test'));
  assert.ok(ids.includes('diag-pdf-wrongs'));
  assert.ok(ids.includes('diag-all-subs-done'));
  assert.ok(ids.includes('diag-unnoted-studied'));
  assert.ok(ids.includes('diag-empty-tomorrow'));
});
