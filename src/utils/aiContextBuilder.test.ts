import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFullCockpitContext } from './aiContextBuilder';
import { formatLocalDateTime } from './dateUtils';
import {
  ActiveTimerState,
  AppSettings,
  CurriculumData,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';

const mockCurriculum: CurriculumData = {
  version: '1.0',
  lastUpdated: '2026-12-01',
  sources: [],
  subjects: [
    {
      id: 'subj-sozel',
      pool: 'common',
      name: 'Sözel Yetenek',
      isOfficialScope: true,
      order: 1,
    },
    {
      id: 'subj-sayisal',
      pool: 'common',
      name: 'Sayısal Yetenek',
      isOfficialScope: true,
      order: 2,
    },
  ],
  topics: [
    {
      id: 'top-paragraf',
      pool: 'common',
      subjectId: 'subj-sozel',
      title: 'Paragrafta Anlam',
      subtopics: [
        { id: 's1', title: 'Ana Fikir' },
        { id: 's2', title: 'Yardımcı Düşünce' },
      ],
      isOfficialScope: true,
      order: 1,
    },
    {
      id: 'top-problemler',
      pool: 'common',
      subjectId: 'subj-sayisal',
      title: 'Temel Problemler',
      subtopics: [
        { id: 's3', title: 'Sayı Problemleri' },
        { id: 's4', title: 'Yüzde Problemleri' },
      ],
      isOfficialScope: true,
      order: 2,
    },
  ],
};

const mockSettings: AppSettings = {
  theme: 'light',
  alesDate: '2027-04-18',
  alesDateEstimated: false,
  agsDate: '2027-05-08',
  agsDateEstimated: false,
  dailyTargetMinutes: 120,
  oabtEnabled: false,
  oabtBranchName: '',
  geminiModels: {
    summary: 'gemini-4-hydrogen',
    planner: 'gemini-4-hydrogen',
    explain: 'gemini-4-hydrogen',
  },
  lastApiError: null,
};

test('buildFullCockpitContext includes all topic notes, unnoted gaps, subtopics, tests, logs, plans, and active timer', () => {
  const progressMap: Record<string, TopicProgress> = {
    'top-paragraf': {
      topicId: 'top-paragraf',
      status: 'in_progress',
      completedAt: null,
      completedSubtopics: ['s1'],
      reviews: {
        r1: { completed: false, dueDate: null, completedAt: null },
        r2: { completed: false, dueDate: '2026-12-08', completedAt: null },
        r3: { completed: false, dueDate: null, completedAt: null },
      },
      endOfDayReviewedAt: '2026-12-03',
      note: 'Uzun paragraflarda önce soru kökünü oku; olumsuz köklerde şık ele. Yanlış anahtar AIzaSyFakeSecret1234567890 olmamalı.',
      aiSummary: 'Paragraf taktiği özeti',
      aiSimpleExplanation: null,
      aiChatHistory: [
        {
          id: 'm1',
          role: 'user',
          text: 'Akışı bozan cümlede hep iki şık arasında kalıyorum',
          createdAt: '2026-12-03T10:00:00Z',
        },
      ],
      totalStudySeconds: 3600,
      updatedAt: '2026-12-03T12:00:00Z',
    },
    'top-problemler': {
      topicId: 'top-problemler',
      status: 'in_progress',
      completedAt: null,
      completedSubtopics: [],
      reviews: {
        r1: { completed: false, dueDate: null, completedAt: null },
        r2: { completed: false, dueDate: null, completedAt: null },
        r3: { completed: false, dueDate: null, completedAt: null },
      },
      note: '',
      aiSummary: null,
      aiSimpleExplanation: null,
      totalStudySeconds: 1800,
      updatedAt: '2026-12-03T13:00:00Z',
    },
  };

  const logs: StudyLogEntry[] = [
    {
      id: 'log-1',
      date: '2026-12-04',
      exam: 'ORTAK',
      subjectId: 'subj-sozel',
      subjectName: 'Sözel Yetenek',
      topicId: 'top-paragraf',
      topicTitle: 'Paragrafta Anlam',
      durationSeconds: 2700,
      description: '30 soru zamanlı çözüldü, hız biraz düştü',
      evaluation: 'Orta',
      source: 'timer',
      createdAt: '2026-12-04T09:00:00Z',
    },
  ];

  const testRecords: TopicTestRecord[] = [
    {
      id: 't-1',
      topicId: 'top-paragraf',
      date: '2026-12-04',
      correct: 22,
      wrong: 6,
      blank: 2,
      note: 'Son 10 soruda dikkat dağıldı',
      createdAt: '2026-12-04T10:00:00Z',
    },
  ];

  const weeklyPlans: WeeklyPlanItem[] = [
    {
      id: 'wp-1',
      weekStart: '2026-11-30',
      dayIndex: 4, // 2026-12-04
      topicId: 'top-problemler',
      plannedMinutes: 60,
      completed: false,
      note: 'Denklem kurma pratiği yap',
      createdAt: '2026-12-01T08:00:00Z',
    },
  ];

  const weeklyDayConfigs: Record<string, WeeklyDayConfig> = {
    '2026-11-30:4': {
      weekStart: '2026-11-30',
      dayIndex: 4,
      targetMinutes: 150,
      note: 'Akşam 19:00 sonrası sessiz çalışma',
    },
  };

  const timer: ActiveTimerState = {
    topicId: 'top-problemler',
    mode: 'stopwatch',
    startedAt: Date.now(),
    accumulatedSeconds: 420,
    isRunning: true,
    laps: [
      {
        id: 'lap-1',
        index: 1,
        lapSeconds: 300,
        totalSeconds: 300,
        label: 'İlk 10 soru',
        createdAt: '2026-12-04T10:10:00Z',
      },
    ],
    pomodoroWorkMinutes: 50,
    pomodoroBreakMinutes: 10,
    pomodoroPhase: 'work',
    pomodoroCyclesCompleted: 0,
  };

  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap,
    logs,
    testRecords,
    weeklyPlans,
    weeklyDayConfigs,
    timer,
    elapsedTimerSeconds: 420,
    settings: mockSettings,
    todayISO: '2026-12-04',
  });

  // Check stats
  assert.equal(result.stats.visibleTopicsCount, 2);
  assert.equal(result.stats.notedTopicsCount, 1);
  assert.equal(result.stats.unnotedTopicsCount, 1);
  assert.equal(result.stats.unnotedStudiedTopicsCount, 1);
  assert.equal(result.stats.testRecordsCount, 1);
  assert.equal(result.stats.logsCount, 1);
  assert.equal(result.stats.weeklyPlansCount, 1);
  assert.equal(result.stats.topicChatsCount, 1);
  assert.equal(result.stats.truncated, false);

  // Check serialized content includes every domain detail and surfaces full personal notes right in Section 3
  assert.match(result.contextText, /Uzun paragraflarda önce soru kökünü oku/);
  assert.ok(
    result.contextText.indexOf('Uzun paragraflarda önce soru kökünü oku') <
      result.contextText.indexOf('### 4.'),
    'Full personal notes should appear prominently in Section 3 before Section 4'
  );
  assert.doesNotMatch(result.contextText, /AIzaSyFakeSecret/);
  assert.match(result.contextText, /\[GİZLİ\]/);
  assert.match(result.contextText, /Biten alt başlıklar: Ana Fikir/);
  assert.match(result.contextText, /Kalan alt başlıklar: Yardımcı Düşünce/);
  assert.match(result.contextText, /Çalışılmış Ama Henüz Not Alınmamış Konular \(1\): Temel Problemler/);
  assert.match(result.contextText, /Akışı bozan cümlede hep iki şık arasında kalıyorum/);
  assert.match(result.contextText, /22D 6Y 2B \(Toplam 30, Net 20.5, %73\)/);
  assert.match(result.contextText, /Son 10 soruda dikkat dağıldı/);
  assert.match(result.contextText, /30 soru zamanlı çözüldü, hız biraz düştü/);
  assert.match(result.contextText, /Denklem kurma pratiği yap/);
  assert.match(result.contextText, /Akşam 19:00 sonrası sessiz çalışma/);
  assert.match(result.contextText, /ŞU AN ÇALIŞIYOR/);
  assert.match(result.contextText, /İlk 10 soru/);
});

test('buildFullCockpitContext enforces maxChars cap safely', () => {
  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap: {},
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    settings: mockSettings,
    todayISO: '2026-12-04',
    maxChars: 350,
  });

  assert.equal(result.stats.truncated, true);
  assert.ok(result.contextText.length <= 360);
});

test('buildFullCockpitContext serializes topic note photo transcripts and PDF Çalışma Defteri telemetry', () => {
  const noteImages: TopicNoteImage[] = [
    {
      id: 'img-1',
      topicId: 'top-problemler',
      mimeType: 'image/webp',
      dataBase64: 'AAA',
      width: 1000,
      height: 800,
      caption: 'Kâr-Zarar Formül Tablosu',
      extractedText: 'Maliyet * (1 + k/100) = Satış Fiyatı. İndirim her zaman etiket fiyatından uygulanır.',
      extractionStatus: 'ready',
      createdAt: '2026-12-04T12:00:00Z',
      updatedAt: '2026-12-04T12:01:00Z',
    },
  ];

  const pdfWorkspace: PdfWorkspaceSnapshot = {
    activePdfCount: 2,
    totalAttempts: 3,
    totalPdfSeconds: 5400,
    totalSolvedQuestions: 60,
    unlearnedWrongCount: 4,
    recentAttempts: [
      {
        testTitle: 'ALES Sayısal Deneme 1',
        subject: 'Sayısal Yetenek',
        correct: 16,
        wrong: 3,
        blank: 1,
        net: 15.25,
        completedAt: Date.now(),
      },
    ],
    unlearnedWrongs: [
      {
        subject: 'Tarih',
        questionNumber: 12,
        page: 7,
        correctAnswer: 'C',
        userAnswer: 'A',
        note: 'Karahanlılar ile Gaznelileri karıştırdım',
      },
    ],
    pinnedNotes: [
      {
        pdfTitle: 'Coğrafya Kamp Föyü',
        subject: 'Türkiye Coğrafyası',
        page: 3,
        text: 'Fön rüzgarı Rize ve Artvin kıyılarını ısıtır',
      },
    ],
  };

  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap: {},
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    noteImages,
    pdfWorkspace,
    settings: mockSettings,
    todayISO: '2026-12-04',
  });

  assert.equal(result.stats.noteImagesCount, 1);
  assert.equal(result.stats.pdfUnlearnedWrongCount, 4);
  assert.match(result.contextText, /Kâr-Zarar Formül Tablosu/);
  assert.match(result.contextText, /İndirim her zaman etiket fiyatından uygulanır/);
  assert.match(result.contextText, /ALES Sayısal Deneme 1: 16D 3Y 1B \(Net 15\.25\)/);
  assert.match(result.contextText, /Karahanlılar ile Gaznelileri karıştırdım/);
  assert.match(result.contextText, /Fön rüzgarı Rize ve Artvin kıyılarını ısıtır/);
});

test('buildFullCockpitContext formats activity timestamps in local date/time instead of raw UTC slice', () => {
  const sampleUtcIso = '2026-12-07T21:44:00.000Z';
  const expectedLocal = formatLocalDateTime(sampleUtcIso);
  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap: {},
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    recentActivities: [
      {
        id: 'act-1',
        timestamp: sampleUtcIso,
        category: 'timer',
        summary: 'Odak oturumu tamamlandı: Paragrafta Anlam (10 dk)',
      },
    ],
    settings: mockSettings,
    todayISO: '2026-12-08',
    nowTimeHM: '00:44',
  });

  assert.match(result.contextText, /Yerel Saat: 00:44/);
  assert.ok(result.contextText.includes(expectedLocal));
});

test('buildFullCockpitContext includes persistent coachMemories and rolling conversationDigest near top', () => {
  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap: {},
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    coachMemories: [
      {
        id: 'mem-1',
        category: 'habit',
        content: 'Saat 10:00 öncesi ders planlanmaz.',
        source: 'user',
        createdAt: '2026-12-08T00:00:00Z',
        updatedAt: '2026-12-08T00:00:00Z',
      },
    ],
    conversationDigest: 'Önceki görüşmede video durdur-çöz-izle yöntemine karar verildi.',
    settings: mockSettings,
    todayISO: '2026-12-08',
    nowTimeHM: '01:00',
  });

  assert.equal(result.stats.coachMemoriesCount, 1);
  assert.match(result.contextText, /KALICI KOÇ BELLEĞİ & HAFIZA \(1 kalıcı kural\)/);
  assert.match(result.contextText, /Saat 10:00 öncesi ders planlanmaz/);
  assert.match(result.contextText, /durdur-çöz-izle yöntemine karar verildi/);
});

test('buildFullCockpitContext injects compact solvedQuestions summary without leaking base64 image data', () => {
  const solvedQuestions = Array.from({ length: 16 }, (_, idx) => ({
    id: `sq-${idx}`,
    source: (idx % 2 === 0 ? 'photo' : 'pdf') as 'photo' | 'pdf',
    subject: idx % 2 === 0 ? 'Sözel Yetenek' : 'Sayısal Yetenek',
    topicTitle: `Konu ${idx}`,
    page: idx % 2 === 1 ? idx + 1 : undefined,
    imageDataUrl: `data:image/webp;base64,${'A'.repeat(2000)}`,
    correctAnswer: 'C',
    explanation: `Adım 1: Sorunun kökü analiz edildi (${idx}). ` + 'Detay '.repeat(40),
    createdAt: `2026-12-08T${String(idx).padStart(2, '0')}:10:00Z`,
    updatedAt: `2026-12-08T${String(idx).padStart(2, '0')}:10:00Z`,
  }));

  const result = buildFullCockpitContext({
    curriculum: mockCurriculum,
    progressMap: {},
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    solvedQuestions,
    settings: mockSettings,
    todayISO: '2026-12-08',
    nowTimeHM: '20:30',
  });

  assert.equal(result.stats.solvedQuestionsCount, 16);
  assert.match(result.contextText, /AI İLE ÇÖZÜLEN SORULAR ARŞİVİ \(Toplam 16 soru/);
  assert.match(result.contextText, /Sayısal Yetenek: 8/);
  assert.match(result.contextText, /Sözel Yetenek: 8/);
  assert.doesNotMatch(result.contextText, /data:image\/webp;base64/);
  // Latest items (15 down to 4) should appear, oldest (0) should be capped out of the 12-item preview
  assert.match(result.contextText, /Konu 15/);
  assert.doesNotMatch(result.contextText, /Konu 0\b/);
  assert.equal(result.stats.truncated, false);
});
