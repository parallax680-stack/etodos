import Dexie, { type Table } from 'dexie';
import type {
  OcrPageTextRecord,
  PageAnnotation,
  PdfBlobRecord,
  PdfMeta,
  StudyDay,
  StudyTest,
  SyncEntityCollection,
  SyncQueueItem,
  TestAttempt,
  UserSettings,
  WrongQuestion,
} from '../types/models';
import { computeBlobSha256 } from '../utils/hash';
import { generateSampleQuestionPdf } from '../utils/samplePdfGenerator';

export class StudyDatabase extends Dexie {
  pdfs!: Table<PdfMeta, string>;
  pdfBlobs!: Table<PdfBlobRecord, string>;
  ocrPageTexts!: Table<OcrPageTextRecord, string>;
  pageAnnotations!: Table<PageAnnotation, string>;
  tests!: Table<StudyTest, string>;
  attempts!: Table<TestAttempt, string>;
  wrongQuestions!: Table<WrongQuestion, string>;
  studyDays!: Table<StudyDay, string>;
  settings!: Table<UserSettings, string>;
  syncQueue!: Table<SyncQueueItem, string>;

  constructor() {
    super('CalismaDefteriDB');
    this.version(1).stores({
      pdfs: 'id, sha256, subject, pdfType, deleted, lastOpenedAt',
      pdfBlobs: 'sha256, addedAt',
      pageAnnotations: 'id, pdfId, [pdfId+page], deleted',
      tests: 'id, pdfId, subject, deleted',
      attempts: 'id, testId, pdfId, completedAt, deleted',
      wrongQuestions: 'id, pdfId, testId, subject, learned, deleted',
      studyDays: 'id, dateKey, deleted',
      settings: 'id',
      syncQueue: 'key, collection, queuedAt',
    });
    this.version(2).stores({
      pdfs: 'id, sha256, subject, pdfType, deleted, lastOpenedAt',
      pdfBlobs: 'sha256, addedAt',
      ocrPageTexts: 'id, sha256, [sha256+page]',
      pageAnnotations: 'id, pdfId, [pdfId+page], deleted',
      tests: 'id, pdfId, subject, deleted',
      attempts: 'id, testId, pdfId, completedAt, deleted',
      wrongQuestions: 'id, pdfId, testId, subject, learned, deleted',
      studyDays: 'id, dateKey, deleted',
      settings: 'id',
      syncQueue: 'key, collection, queuedAt',
    });
  }
}

export const db = new StudyDatabase();

export const DEFAULT_SETTINGS: UserSettings = {
  id: 'preferences',
  wrongPerRight: 4,
  theme: 'light',
  dailyGoalMinutes: 120,
  clientUpdatedAt: 1,
};

let syncListeners: Array<() => void> = [];

export function onLocalMutation(listener: () => void): () => void {
  syncListeners.push(listener);
  return () => {
    syncListeners = syncListeners.filter((l) => l !== listener);
  };
}

export async function enqueueSync(collection: SyncEntityCollection, docId: string): Promise<void> {
  await db.syncQueue.put({
    key: `${collection}:${docId}`,
    collection,
    docId,
    queuedAt: Date.now(),
  });
  for (const fn of syncListeners) {
    fn();
  }
}

export async function getOrInitSettings(): Promise<UserSettings> {
  const existing = await db.settings.get('preferences');
  if (existing) return existing;
  await db.settings.put(DEFAULT_SETTINGS);
  return DEFAULT_SETTINGS;
}

export async function updateSettings(patch: Partial<Omit<UserSettings, 'id'>>): Promise<UserSettings> {
  const current = await getOrInitSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
    id: 'preferences',
    clientUpdatedAt: Date.now(),
  };
  await db.settings.put(next);
  await enqueueSync('settings', 'preferences');
  return next;
}

export async function requestPersistentStorage(): Promise<{ persisted: boolean; supported: boolean }> {
  if (typeof navigator === 'undefined' || !navigator.storage || !navigator.storage.persist) {
    return { persisted: false, supported: false };
  }
  try {
    const already = await navigator.storage.persisted();
    if (already) return { persisted: true, supported: true };
    const granted = await navigator.storage.persist();
    return { persisted: granted, supported: true };
  } catch {
    return { persisted: false, supported: true };
  }
}

export async function getStorageUsageSummary(): Promise<{
  localPdfCount: number;
  localPdfBytes: number;
  quotaBytes: number;
  usageBytes: number;
}> {
  const blobs = await db.pdfBlobs.toArray();
  const localPdfBytes = blobs.reduce((sum, b) => sum + (b.fileSize || b.blob.size || 0), 0);
  let quotaBytes = 0;
  let usageBytes = 0;
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      quotaBytes = est.quota || 0;
      usageBytes = est.usage || 0;
    } catch {
      // ignore
    }
  }
  return {
    localPdfCount: blobs.length,
    localPdfBytes,
    quotaBytes,
    usageBytes,
  };
}

const CLEAN_SEED_MARKER = 'calisma_defteri_clean_seed_v2';
let seedPromise: Promise<void> | null = null;

/**
 * Keeps ONLY 1 clean, deletable sample PDF on first run (zero fake stats, zero fake attempts,
 * zero fake wrong questions, zero extra demo PDFs). Also removes legacy v1 demo clutter once
 * without touching any user-uploaded PDFs.
 */
export function seedInitialDemoDataIfEmpty(): Promise<void> {
  if (!seedPromise) {
    seedPromise = (async () => {
      const cleanedV2 = typeof window !== 'undefined' && window.localStorage.getItem(CLEAN_SEED_MARKER) === '1';

      if (!cleanedV2) {
        // Remove legacy v1 demo clutter if present (never deletes user's own PDFs)
        const legacyPdfIds = ['pdf_tyt_mat_konu', 'pdf_ayt_fizik_soru'];
        const legacyPdfs = await db.pdfs.where('id').anyOf(legacyPdfIds).toArray();
        const legacyShas = legacyPdfs.map((p) => p.sha256);

        await db.transaction(
          'rw',
          [db.pdfs, db.pdfBlobs, db.pageAnnotations, db.attempts, db.wrongQuestions, db.studyDays],
          async () => {
            await db.pdfs.bulkDelete(legacyPdfIds);
            if (legacyShas.length > 0) {
              await db.pdfBlobs.bulkDelete(legacyShas);
            }
            await db.pageAnnotations.delete('pdf_tyt_mat_konu_p1');
            await db.attempts.delete('att_demo_1');
            await db.wrongQuestions.delete('wq_demo_q2');

            // Clear only old seeded studyDays that exclusively referenced demo PDFs
            const allDays = await db.studyDays.toArray();
            const demoOnlyDayIds = allDays
              .filter((d) => {
                const keys = Object.keys(d.byPdf || {});
                return (
                  keys.length > 0 &&
                  keys.every((k) => k === 'pdf_tyt_mat_soru' || k === 'pdf_tyt_mat_konu')
                );
              })
              .map((d) => d.id);
            if (demoOnlyDayIds.length > 0) {
              await db.studyDays.bulkDelete(demoOnlyDayIds);
            }
          }
        );

        // Rename remaining sample PDF cleanly if it exists
        const existingSample = await db.pdfs.get('pdf_tyt_mat_soru');
        if (existingSample) {
          await db.pdfs.put({
            ...existingSample,
            title: 'Örnek Çalışma Kitabı (Silinebilir)',
          });
        }

        if (typeof window !== 'undefined') {
          window.localStorage.setItem(CLEAN_SEED_MARKER, '1');
        }
      }

      // One-time upgrade of the sample PDF blob (ONLY if still present) to include clickable text layer
      const upgradedTextLayer =
        typeof window !== 'undefined' &&
        window.localStorage.getItem('calisma_defteri_sample_textlayer_v3') === '1';
      if (!upgradedTextLayer) {
        const existingSample = await db.pdfs.get('pdf_tyt_mat_soru');
        if (existingSample && !existingSample.deleted) {
          const freshBlob = generateSampleQuestionPdf();
          const freshSha = await computeBlobSha256(freshBlob);
          const now = Date.now();
          await db.transaction('rw', [db.pdfs, db.pdfBlobs], async () => {
            if (existingSample.sha256 !== freshSha) {
              await db.pdfBlobs.delete(existingSample.sha256);
            }
            await db.pdfBlobs.put({
              sha256: freshSha,
              blob: freshBlob,
              fileName: 'Ornek_Calisma_Kitabi.pdf',
              fileSize: freshBlob.size,
              addedAt: now,
            });
            await db.pdfs.put({
              ...existingSample,
              sha256: freshSha,
            });
          });
        }
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('calisma_defteri_sample_textlayer_v3', '1');
        }
      }

      const existingCount = await db.pdfs.count();
      if (existingCount > 0) return;

      const now = Date.now();
      const questionBlob = generateSampleQuestionPdf();
      const questionSha = await computeBlobSha256(questionBlob);
      const samplePdfId = 'pdf_tyt_mat_soru';
      const sampleTestId = 'test_tyt_mat_01';

      await db.transaction('rw', [db.pdfs, db.pdfBlobs, db.tests, db.settings], async () => {
        await db.settings.put(DEFAULT_SETTINGS);

        await db.pdfBlobs.put({
          sha256: questionSha,
          blob: questionBlob,
          fileName: 'Ornek_Calisma_Kitabi.pdf',
          fileSize: questionBlob.size,
          addedAt: now,
        });

        await db.pdfs.put({
          id: samplePdfId,
          sha256: questionSha,
          title: 'Örnek Çalışma Kitabı (Silinebilir)',
          subject: 'Matematik',
          pdfType: 'soru',
          pageCount: 3,
          lastPage: 1,
          answerKeyPage: 3,
          lastOpenedAt: now,
          deleted: false,
          clientUpdatedAt: now,
        });

        await db.tests.put({
          id: sampleTestId,
          pdfId: samplePdfId,
          title: 'Örnek Test 01',
          subject: 'Matematik',
          startPage: 1,
          endPage: 2,
          startQuestion: 1,
          endQuestion: 10,
          answerKey: {
            '1': 'C',
            '2': 'A',
            '3': 'C',
            '4': 'C',
            '5': 'C',
            '6': 'B',
            '7': 'C',
            '8': 'C',
            '9': 'B',
            '10': 'B',
          },
          topicPdfId: '',
          topicPage: 0,
          deleted: false,
          clientUpdatedAt: now,
        });
      });
    })();
  }
  return seedPromise;
}
