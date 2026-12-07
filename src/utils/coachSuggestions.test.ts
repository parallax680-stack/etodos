import test from 'node:test';
import assert from 'node:assert/strict';
import { appendActivityEvent } from './activityTracker';
import {
  buildContextualCoachSuggestions,
  parseCoachReplyWithSuggestions,
} from './coachSuggestions';
import { CurriculumData, TopicProgress } from '../types';

test('parseCoachReplyWithSuggestions extracts JSON array suggestions and strips marker block cleanly', () => {
  const raw = `Harika ilerliyorsun! **Sözcükte Anlam** notların çok temiz.

<<<ONERI_SORULAR>>>
[
  "Yarın için 2 saatlik detaylı plan hazırla",
  "Sözcükte Anlam için 5 maddelik hızlı tekrar çıkar",
  "Not almadığım konuları öncelik sırasına koy"
]
<<<BITIS>>>`;

  const parsed = parseCoachReplyWithSuggestions(raw);
  assert.equal(parsed.replyText, 'Harika ilerliyorsun! **Sözcükte Anlam** notların çok temiz.');
  assert.deepEqual(parsed.suggestions, [
    'Yarın için 2 saatlik detaylı plan hazırla',
    'Sözcükte Anlam için 5 maddelik hızlı tekrar çıkar',
    'Not almadığım konuları öncelik sırasına koy',
  ]);
});

test('parseCoachReplyWithSuggestions handles code-fenced or bullet fallback cleanly', () => {
  const raw = `Planın hazır.
<<<ONERI_SORULAR>>>
\`\`\`json
["Bugünkü görevleri süreye böl", "Zayıf konulardan mini test öner"]
\`\`\`
<<<BITIS>>>`;

  const parsed = parseCoachReplyWithSuggestions(raw);
  assert.equal(parsed.replyText, 'Planın hazır.');
  assert.deepEqual(parsed.suggestions, [
    'Bugünkü görevleri süreye böl',
    'Zayıf konulardan mini test öner',
  ]);
});

test('appendActivityEvent coalesces rapid edits on the same note target and scrubs secrets', () => {
  const t1 = '2026-12-04T10:00:00.000Z';
  const t2 = '2026-12-04T10:00:45.000Z';
  const t3 = '2026-12-04T10:05:00.000Z';

  let list = appendActivityEvent([], {
    category: 'note',
    summary: 'Not güncellendi: Paragraf (AIzaSySecret1234567890)',
    targetKey: 'note:top-1',
    timestamp: t1,
  });
  assert.equal(list.length, 1);
  assert.doesNotMatch(list[0].summary, /AIzaSySecret/);
  assert.match(list[0].summary, /\[GİZLİ\]/);

  // Within 2 min on same target -> coalesces in place
  list = appendActivityEvent(list, {
    category: 'note',
    summary: 'Not güncellendi: Paragraf (120 karakter)',
    targetKey: 'note:top-1',
    timestamp: t2,
  });
  assert.equal(list.length, 1);
  assert.equal(list[0].summary, 'Not güncellendi: Paragraf (120 karakter)');

  // After 2 min -> new entry prepended
  list = appendActivityEvent(list, {
    category: 'note',
    summary: 'Not güncellendi: Paragraf (240 karakter)',
    targetKey: 'note:top-1',
    timestamp: t3,
  });
  assert.equal(list.length, 2);
  assert.equal(list[0].timestamp, t3);
});

test('buildContextualCoachSuggestions personalizes starter questions from real notes and tests', () => {
  const curriculum: CurriculumData = {
    version: '1.0',
    lastUpdated: '2026-12-04',
    sources: [],
    subjects: [
      { id: 's1', pool: 'common', name: 'Sözel Yetenek', isOfficialScope: true, order: 1 },
    ],
    topics: [
      { id: 't1', pool: 'common', subjectId: 's1', title: 'Sözcükte Anlam', subtopics: [], isOfficialScope: true, order: 1 },
      { id: 't2', pool: 'common', subjectId: 's1', title: 'Paragrafta Anlam', subtopics: [], isOfficialScope: true, order: 2 },
    ],
  };

  const progressMap: Record<string, TopicProgress> = {
    t1: {
      topicId: 't1',
      status: 'in_progress',
      completedAt: null,
      completedSubtopics: [],
      reviews: {
        r1: { completed: false, dueDate: null, completedAt: null },
        r2: { completed: false, dueDate: null, completedAt: null },
        r3: { completed: false, dueDate: null, completedAt: null },
      },
      note: 'Mecaz anlam örnekleri',
      aiSummary: null,
      aiSimpleExplanation: null,
      totalStudySeconds: 900,
      updatedAt: '2026-12-04T10:00:00Z',
    },
    t2: {
      topicId: 't2',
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
      totalStudySeconds: 1200,
      updatedAt: '2026-12-04T11:00:00Z',
    },
  };

  const prompts = buildContextualCoachSuggestions({
    curriculum,
    progressMap,
    logs: [],
    testRecords: [],
    weeklyPlans: [],
    oabtEnabled: false,
    todayISO: '2026-12-04',
  });

  assert.ok(prompts.length >= 3 && prompts.length <= 4);
  assert.ok(prompts.some((p) => p.includes('Sözcükte Anlam')));
  assert.ok(prompts.some((p) => p.includes('Paragrafta Anlam')));
});

test('parseCoachReplyWithSuggestions also extracts and strips <<<BELLEK_EKLE>>> memory drafts', () => {
  const raw = `Tamamdır, planını saat 10:00 sonrasına göre kuruyorum.

<<<BELLEK_EKLE>>>
[{"category": "habit", "content": "Sabah 09:00-10:00 arası uyanır; program başlangıcı 10:00 sonrasıdır."}]
<<<BITIS>>>

<<<ONERI_SORULAR>>>
["Bugünkü görevleri sırala", "Tarih testi öner"]
<<<BITIS>>>`;

  const parsed = parseCoachReplyWithSuggestions(raw);
  assert.equal(parsed.replyText, 'Tamamdır, planını saat 10:00 sonrasına göre kuruyorum.');
  assert.equal(parsed.memoryDrafts.length, 1);
  assert.equal(parsed.memoryDrafts[0].category, 'habit');
  assert.match(parsed.memoryDrafts[0].content, /10:00 sonrası/);
  assert.deepEqual(parsed.suggestions, ['Bugünkü görevleri sırala', 'Tarih testi öner']);
});
