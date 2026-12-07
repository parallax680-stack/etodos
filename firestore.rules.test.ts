import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  ID_REGEX,
  ISO_DATE_REGEX,
  LIMITS,
  sanitizeId,
  sanitizeSettingsForFirestore,
  sanitizeStudyLogForFirestore,
  sanitizeTestRecordForFirestore,
  sanitizeTopicNoteImageForFirestore,
  sanitizeTopicProgressForFirestore,
  sanitizeWeeklyPlanForFirestore,
} from './src/utils/firestoreSanitizers';
import { DEFAULT_SETTINGS, createEmptyTopicProgress } from './src/utils/storage';

const rulesText = fs.readFileSync('firestore.rules', 'utf8');

test('Dirty Dozen #1–#3: Rules enforce default-deny, email_verified, and strict owner isolation with zero blanket reads', () => {
  assert.match(rulesText, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
  assert.match(rulesText, /request\.auth\.token\.email_verified == true/);
  assert.match(rulesText, /allow list: if false;/);
  assert.match(rulesText, /allow list: if isOwner\(userId\) && existing\(\)\.ownerId == request\.auth\.uid;/);
  assert.doesNotMatch(rulesText, /allow read:\s*if isSignedIn\(\);/);
  assert.doesNotMatch(rulesText, /allow list:\s*if isSignedIn\(\);/);
});

test('Dirty Dozen #4–#7: Rules enforce identity integrity, hasOnly shadow-field rejection, and immutable ownerId/createdAt', () => {
  assert.match(rulesText, /data\.ownerId == request\.auth\.uid/);
  assert.match(rulesText, /incoming\(\)\.ownerId == existing\(\)\.ownerId/);
  assert.match(rulesText, /incoming\(\)\.createdAt == existing\(\)\.createdAt/);
  assert.match(rulesText, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rulesText, /data\.keys\(\)\.hasOnly\(/);
});

test('Dirty Dozen #8–#12: Rules enforce server timestamps, ID regex, size bounds, and Master Gate workspaceExists', () => {
  assert.match(rulesText, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rulesText, /incoming\(\)\.updatedAt == request\.time/);
  assert.match(rulesText, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
  assert.match(rulesText, /data\.note\.size\(\) <= 40000/);
  assert.match(rulesText, /exists\(\/databases\/\$\(database\)\/documents\/users\/\$\(userId\)\)/);
  assert.match(rulesText, /&& workspaceExists\(userId\)/);
});

test('Sanitizers defensively clamp malicious or oversized payloads to blueprint/rules boundaries', () => {
  const poisonedId = sanitizeId('bad..id$with!spaces/' + 'a'.repeat(200));
  assert.ok(ID_REGEX.test(poisonedId));
  assert.ok(poisonedId.length <= LIMITS.ID_MAX);

  const prog = createEmptyTopicProgress('top_soz_1');
  prog.note = 'x'.repeat(55000);
  prog.completedSubtopics = Array.from({ length: 100 }, (_, i) => `st-${i}`);
  const cleanProg = sanitizeTopicProgressForFirestore('uid-123', prog);
  assert.equal(cleanProg.note.length, LIMITS.NOTE_MAX);
  assert.equal(cleanProg.completedSubtopics.length, LIMITS.SUBTOPICS_MAX);
  assert.equal(cleanProg.ownerId, 'uid-123');

  const cleanSettings = sanitizeSettingsForFirestore({
    ...DEFAULT_SETTINGS,
    alesDate: 'invalid-date',
    dailyTargetMinutes: 99999,
    lastApiError: 'should-be-stripped',
  });
  assert.ok(ISO_DATE_REGEX.test(cleanSettings.alesDate));
  assert.equal(cleanSettings.dailyTargetMinutes, 720);
  assert.equal('lastApiError' in cleanSettings, false);

  const cleanPlan = sanitizeWeeklyPlanForFirestore('uid-123', {
    id: 'plan-1',
    weekStart: '2026-11-30',
    dayIndex: 99,
    topicId: 'top_soz_1',
    plannedMinutes: 1,
    completed: true,
    note: 'z'.repeat(2500),
    createdAt: new Date().toISOString(),
  });
  assert.equal(cleanPlan.dayIndex, 6);
  assert.equal(cleanPlan.plannedMinutes, 5);
  assert.equal(cleanPlan.note.length, LIMITS.PLAN_NOTE_MAX);

  const cleanTest = sanitizeTestRecordForFirestore('uid-123', {
    id: 'test-1',
    topicId: 'top_soz_1',
    date: '2026-11-29',
    correct: 0,
    wrong: 0,
    blank: 0,
    note: 'n'.repeat(5000),
    createdAt: new Date().toISOString(),
  });
  assert.ok(cleanTest.correct + cleanTest.wrong + cleanTest.blank > 0);
  assert.equal(cleanTest.note.length, LIMITS.TEST_NOTE_MAX);

  const cleanLog = sanitizeStudyLogForFirestore('uid-123', {
    id: 'log-1',
    date: '2026-11-29',
    exam: 'ORTAK',
    subjectId: 'subj-1',
    subjectName: 'Sözel',
    topicId: 'top_soz_1',
    topicTitle: 'Sözcükte Anlam',
    durationSeconds: 0,
    description: 'd'.repeat(1000),
    evaluation: 'Verimli',
    source: 'timer',
    createdAt: new Date().toISOString(),
  });
  assert.equal(cleanLog.durationSeconds, 1);
  assert.equal(cleanLog.description.length, LIMITS.LOG_DESC_MAX);

  const cleanNoteImg = sanitizeTopicNoteImageForFirestore('uid-123', {
    id: 'img..bad$id',
    topicId: 'top_soz_1',
    mimeType: 'image/webp',
    dataBase64: 'A'.repeat(LIMITS.NOTE_IMAGE_DATA_MAX + 5000),
    width: 1200,
    height: 900,
    caption: 'c'.repeat(500),
    extractedText: 'e'.repeat(20000),
    extractionStatus: 'ready',
    extractionError: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  assert.ok(ID_REGEX.test(cleanNoteImg.imageId));
  assert.equal(cleanNoteImg.dataBase64.length, LIMITS.NOTE_IMAGE_DATA_MAX);
  assert.equal(cleanNoteImg.caption.length, LIMITS.NOTE_IMAGE_CAPTION_MAX);
  assert.equal(cleanNoteImg.extractedText.length, LIMITS.NOTE_IMAGE_EXTRACTED_MAX);
  assert.match(rulesText, /match \/topicNoteImages\/\{imageId\}/);
});
