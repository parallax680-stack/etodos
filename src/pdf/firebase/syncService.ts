import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '../db/database';
import type {
  PageAnnotation,
  PdfMeta,
  StudyDay,
  StudyTest,
  SyncEntityCollection,
  TestAttempt,
  UserSettings,
  WrongQuestion,
} from '../types/models';
import { clamp01, mergeByUpdatedAt } from '../utils/studyLogic';
import { auth, firestoreDb, handleFirestoreError, OperationType } from './firebase';

export interface SyncStateSnapshot {
  status: 'idle' | 'syncing' | 'synced' | 'offline' | 'error';
  pendingCount: number;
  lastSyncedAt: number | null;
  errorMessage: string | null;
}

function sanitizeId(raw: string, fallback: string): string {
  const cleaned = (raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || fallback;
}

function clampString(val: string | undefined, max: number): string {
  return (val ?? '').slice(0, max);
}

function sanitizeSha256(raw: string | undefined): string {
  const cleaned = (raw ?? '').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 128);
  return cleaned.length >= 16 ? cleaned : '0'.repeat(64);
}

function clampRecord<T>(obj: Record<string, T> | undefined, maxEntries: number): Record<string, T> {
  if (!obj || typeof obj !== 'object') return {};
  const entries = Object.entries(obj).slice(0, maxEntries);
  const out: Record<string, T> = {};
  for (const [k, v] of entries) {
    if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Recursively strips `undefined` properties (which Firestore rejects) while preserving
 * primitives, arrays, plain objects, and Firestore FieldValue/Timestamp sentinels.
 */
function stripUndefined<T>(value: T): T {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.filter((item) => item !== undefined).map((item) => stripUndefined(item)) as unknown as T;
  }
  // Preserve non-plain objects such as Firestore Timestamp or FieldValue sentinels
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    return value;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = stripUndefined(v);
    }
  }
  return out as T;
}

function sanitizeDateKey(raw: string | undefined, fallbackId: string): string {
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const fromId = fallbackId.replace(/^day_/, '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(fromId)) return fromId;
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Singleton serialization mutex prevents parallel syncs from racing on create vs update timestamps
let activeSyncChain: Promise<void> = Promise.resolve();
let ensuredRootUid: string | null = null;

function runSerialized<T>(task: () => Promise<T>): Promise<T> {
  const result = activeSyncChain.then(task, task);
  activeSyncChain = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

async function ensureUserRootDocument(uid: string): Promise<void> {
  if (ensuredRootUid === uid) return;
  const rootPath = `users/${uid}`;
  const ref = doc(firestoreDb, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        displayName: clampString(auth.currentUser?.displayName ?? '', 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    ensuredRootUid = uid;
  } catch (error) {
    ensuredRootUid = null;
    handleFirestoreError(error, OperationType.WRITE, rootPath);
  }
}

async function buildPayloadForItem(
  uid: string,
  col: SyncEntityCollection,
  docId: string
): Promise<{ safeDocId: string; payload: DocumentData } | null> {
  if (col === 'settings') {
    const s = await db.settings.get('preferences');
    if (!s) return null;
    return {
      safeDocId: 'preferences',
      payload: {
        id: 'preferences',
        ownerId: uid,
        wrongPerRight: s.wrongPerRight === 0 || s.wrongPerRight === 3 || s.wrongPerRight === 4 ? s.wrongPerRight : 4,
        theme: s.theme === 'dark' ? 'dark' : 'light',
        dailyGoalMinutes: Math.max(5, Math.min(1440, Math.round(s.dailyGoalMinutes || 120))),
        clientUpdatedAt: Math.max(0, Math.round(s.clientUpdatedAt || Date.now())),
      },
    };
  }
  if (col === 'pdfs') {
    const p = await db.pdfs.get(docId);
    if (!p) return null;
    const safeDocId = sanitizeId(p.id, sanitizeId(docId, 'pdf'));
    return {
      safeDocId,
      payload: {
        id: safeDocId,
        ownerId: uid,
        sha256: sanitizeSha256(p.sha256),
        title: clampString((p.title || '').trim() || 'Adsız PDF', 200),
        subject: clampString((p.subject || '').trim() || 'Genel', 80),
        pdfType: p.pdfType === 'konu' ? 'konu' : 'soru',
        pageCount: Math.max(1, Math.min(10000, Math.round(p.pageCount || 1))),
        lastPage: Math.max(1, Math.min(10000, Math.round(p.lastPage || 1))),
        answerKeyPage: Math.max(0, Math.min(10000, Math.round(p.answerKeyPage || 0))),
        deleted: Boolean(p.deleted),
        clientUpdatedAt: Math.max(0, Math.round(p.clientUpdatedAt || Date.now())),
      },
    };
  }
  if (col === 'pageAnnotations') {
    const a = await db.pageAnnotations.get(docId);
    if (!a) return null;
    const safeDocId = sanitizeId(a.id, sanitizeId(docId, 'ann'));
    return {
      safeDocId,
      payload: stripUndefined({
        id: safeDocId,
        ownerId: uid,
        pdfId: sanitizeId(a.pdfId, 'pdf'),
        page: Math.max(1, Math.min(10000, Math.round(a.page || 1))),
        strokes: (a.strokes || []).slice(0, 300),
        bands: (a.bands || []).slice(0, 100),
        shapes: (a.shapes || []).slice(0, 150),
        notes: (a.notes || []).slice(0, 100),
        stamps: (a.stamps || []).slice(0, 150),
        note: clampString(a.note, 4000),
        bookmarked: Boolean(a.bookmarked),
        deleted: Boolean(a.deleted),
        clientUpdatedAt: Math.max(0, Math.round(a.clientUpdatedAt || Date.now())),
      }),
    };
  }
  if (col === 'tests') {
    const t = await db.tests.get(docId);
    if (!t) return null;
    const safeDocId = sanitizeId(t.id, sanitizeId(docId, 'test'));
    const startPage = Math.max(1, Math.min(10000, Math.round(t.startPage || 1)));
    const endPage = Math.max(startPage, Math.min(10000, Math.round(t.endPage || startPage)));
    const startQuestion = Math.max(1, Math.min(1000, Math.round(t.startQuestion || 1)));
    const endQuestion = Math.max(startQuestion, Math.min(1000, Math.round(t.endQuestion || startQuestion)));
    return {
      safeDocId,
      payload: {
        id: safeDocId,
        ownerId: uid,
        pdfId: sanitizeId(t.pdfId, 'pdf'),
        title: clampString((t.title || '').trim() || 'Test', 160),
        subject: clampString((t.subject || '').trim() || 'Genel', 80),
        startPage,
        endPage,
        startQuestion,
        endQuestion,
        answerKey: clampRecord(t.answerKey, 300),
        topicPdfId: clampString(t.topicPdfId, 128),
        topicPage: Math.max(0, Math.min(10000, Math.round(t.topicPage || 0))),
        deleted: Boolean(t.deleted),
        clientUpdatedAt: Math.max(0, Math.round(t.clientUpdatedAt || Date.now())),
      },
    };
  }
  if (col === 'attempts') {
    const att = await db.attempts.get(docId);
    if (!att) return null;
    const safeDocId = sanitizeId(att.id, sanitizeId(docId, 'att'));
    const netRaw = Number(att.netScore);
    return {
      safeDocId,
      payload: {
        id: safeDocId,
        ownerId: uid,
        testId: sanitizeId(att.testId, 'test'),
        pdfId: sanitizeId(att.pdfId, 'pdf'),
        subject: clampString((att.subject || '').trim() || 'Genel', 80),
        answers: clampRecord(att.answers, 300),
        correctCount: Math.max(0, Math.min(1000, Math.round(att.correctCount || 0))),
        wrongCount: Math.max(0, Math.min(1000, Math.round(att.wrongCount || 0))),
        blankCount: Math.max(0, Math.min(1000, Math.round(att.blankCount || 0))),
        netScore: Math.max(-1000, Math.min(1000, Number.isFinite(netRaw) ? netRaw : 0)),
        wrongPerRight: att.wrongPerRight === 0 || att.wrongPerRight === 3 || att.wrongPerRight === 4 ? att.wrongPerRight : 4,
        completedAt: Math.max(0, Math.round(att.completedAt || Date.now())),
        deleted: Boolean(att.deleted),
        clientUpdatedAt: Math.max(0, Math.round(att.clientUpdatedAt || Date.now())),
      },
    };
  }
  if (col === 'wrongQuestions') {
    const w = await db.wrongQuestions.get(docId);
    if (!w) return null;
    const safeDocId = sanitizeId(w.id, sanitizeId(docId, 'wq'));
    return {
      safeDocId,
      payload: {
        id: safeDocId,
        ownerId: uid,
        pdfId: sanitizeId(w.pdfId, 'pdf'),
        testId: clampString(w.testId, 128),
        subject: clampString((w.subject || '').trim() || 'Genel', 80),
        questionNumber: Math.max(0, Math.min(1000, Math.round(w.questionNumber || 0))),
        page: Math.max(1, Math.min(10000, Math.round(w.page || 1))),
        rectX: clamp01(w.rectX),
        rectY: clamp01(w.rectY),
        rectW: clamp01(w.rectW),
        rectH: clamp01(w.rectH),
        correctAnswer: /^[ABCDE]?$/.test(w.correctAnswer) ? w.correctAnswer : '',
        userAnswer: /^[ABCDE]?$/.test(w.userAnswer) ? w.userAnswer : '',
        note: clampString(w.note, 2000),
        learned: Boolean(w.learned),
        topicPdfId: clampString(w.topicPdfId, 128),
        topicPage: Math.max(0, Math.min(10000, Math.round(w.topicPage || 0))),
        deleted: Boolean(w.deleted),
        clientUpdatedAt: Math.max(0, Math.round(w.clientUpdatedAt || Date.now())),
      },
    };
  }
  if (col === 'studyDays') {
    const d = await db.studyDays.get(docId);
    if (!d) return null;
    const safeDocId = sanitizeId(d.id, sanitizeId(docId, 'day')).slice(0, 32);
    return {
      safeDocId,
      payload: {
        id: safeDocId,
        ownerId: uid,
        dateKey: sanitizeDateKey(d.dateKey, safeDocId),
        totalSeconds: Math.max(0, Math.min(86400, Math.round(d.totalSeconds || 0))),
        byPdf: clampRecord(d.byPdf, 100),
        bySubject: clampRecord(d.bySubject, 50),
        questionsSolved: Math.max(0, Math.min(5000, Math.round(d.questionsSolved || 0))),
        deleted: Boolean(d.deleted),
        clientUpdatedAt: Math.max(0, Math.round(d.clientUpdatedAt || Date.now())),
      },
    };
  }
  return null;
}

/**
 * Merges immutable fields from an existing Firestore document so security rules
 * (immutable sha256, pdfId, page, testId, dateKey, createdAt, attempt metrics)
 * always remain satisfied even across schema or demo-file upgrades.
 */
function buildUpdatePayload(
  col: SyncEntityCollection,
  payload: DocumentData,
  existingData: DocumentData
): DocumentData {
  const base: DocumentData = {
    ...payload,
    id: existingData.id ?? payload.id,
    ownerId: existingData.ownerId ?? payload.ownerId,
    createdAt: existingData.createdAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (col === 'pdfs' && typeof existingData.sha256 === 'string' && existingData.sha256.length >= 16) {
    base.sha256 = existingData.sha256;
  } else if (col === 'pageAnnotations') {
    if (typeof existingData.pdfId === 'string') base.pdfId = existingData.pdfId;
    if (typeof existingData.page === 'number') base.page = existingData.page;
  } else if (col === 'tests') {
    if (typeof existingData.pdfId === 'string') base.pdfId = existingData.pdfId;
  } else if (col === 'attempts') {
    // Only `deleted`, `clientUpdatedAt`, and `updatedAt` are mutable on attempts
    return {
      ...existingData,
      deleted: payload.deleted,
      clientUpdatedAt: payload.clientUpdatedAt,
      updatedAt: serverTimestamp(),
    };
  } else if (col === 'wrongQuestions') {
    if (typeof existingData.pdfId === 'string') base.pdfId = existingData.pdfId;
    if (typeof existingData.testId === 'string') base.testId = existingData.testId;
    if (typeof existingData.subject === 'string') base.subject = existingData.subject;
    if (typeof existingData.questionNumber === 'number') base.questionNumber = existingData.questionNumber;
    if (typeof existingData.page === 'number') base.page = existingData.page;
    if (typeof existingData.rectX === 'number') base.rectX = existingData.rectX;
    if (typeof existingData.rectY === 'number') base.rectY = existingData.rectY;
    if (typeof existingData.rectW === 'number') base.rectW = existingData.rectW;
    if (typeof existingData.rectH === 'number') base.rectH = existingData.rectH;
  } else if (col === 'studyDays') {
    if (typeof existingData.dateKey === 'string') base.dateKey = existingData.dateKey;
  }

  return base;
}

async function pushQueuedChangesInternal(): Promise<number> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !navigator.onLine) return 0;

  const queueItems = await db.syncQueue.toArray();
  if (queueItems.length === 0) return 0;

  await ensureUserRootDocument(user.uid);

  let totalProcessed = 0;
  const BATCH_SIZE = 40;

  for (let offset = 0; offset < queueItems.length; offset += BATCH_SIZE) {
    const slice = queueItems.slice(offset, offset + BATCH_SIZE);
    const batch = writeBatch(firestoreDb);
    const prepared: Array<{
      key: string;
      docPath: string;
      docRef: ReturnType<typeof doc>;
      data: DocumentData;
      operation: OperationType;
    }> = [];
    const emptyKeys: string[] = [];

    for (const item of slice) {
      const built = await buildPayloadForItem(user.uid, item.collection, item.docId);
      if (!built) {
        emptyKeys.push(item.key);
        continue;
      }

      const docPath = `users/${user.uid}/${item.collection}/${built.safeDocId}`;
      const docRef = doc(firestoreDb, 'users', user.uid, item.collection, built.safeDocId);
      try {
        const existingSnap = await getDoc(docRef);
        const isUpdate = existingSnap.exists();
        const data = isUpdate
          ? buildUpdatePayload(item.collection, built.payload, existingSnap.data())
          : {
              ...built.payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
        batch.set(docRef, data);
        prepared.push({
          key: item.key,
          docPath,
          docRef,
          data,
          operation: isUpdate ? OperationType.UPDATE : OperationType.CREATE,
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, docPath);
      }
    }

    if (emptyKeys.length > 0) {
      await db.syncQueue.bulkDelete(emptyKeys);
      totalProcessed += emptyKeys.length;
    }

    if (prepared.length === 0) continue;

    try {
      await batch.commit();
      await db.syncQueue.bulkDelete(prepared.map((p) => p.key));
      totalProcessed += prepared.length;
    } catch {
      // Fallback: commit individually so one rejected doc never blocks the entire queue
      let firstFailure: { error: unknown; operation: OperationType; docPath: string } | null = null;
      for (const entry of prepared) {
        try {
          await setDoc(entry.docRef, entry.data);
          await db.syncQueue.delete(entry.key);
          totalProcessed += 1;
        } catch (itemErr) {
          if (!firstFailure) {
            firstFailure = {
              error: itemErr,
              operation: entry.operation,
              docPath: entry.docPath,
            };
          }
        }
      }
      if (firstFailure) {
        handleFirestoreError(firstFailure.error, firstFailure.operation, firstFailure.docPath);
      }
    }
  }

  return totalProcessed;
}

/**
 * Flushes locally queued mutations in batches to Firestore, preserving Spark free-tier limits.
 */
export function pushQueuedChangesToCloud(): Promise<number> {
  return runSerialized(() => pushQueuedChangesInternal());
}

async function pullCloudAndMergeInternal(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !navigator.onLine) return;

  await ensureUserRootDocument(user.uid);

  const fetchCollection = async <T extends { id: string; clientUpdatedAt: number }>(
    colName: SyncEntityCollection
  ): Promise<T[]> => {
    const path = `users/${user.uid}/${colName}`;
    try {
      const q = query(collection(firestoreDb, 'users', user.uid, colName), where('ownerId', '==', user.uid));
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data() as T);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  };

  const [remoteSettings, remotePdfs, remoteAnns, remoteTests, remoteAttempts, remoteWrongs, remoteDays] =
    await Promise.all([
      fetchCollection<UserSettings>('settings'),
      fetchCollection<PdfMeta>('pdfs'),
      fetchCollection<PageAnnotation>('pageAnnotations'),
      fetchCollection<StudyTest>('tests'),
      fetchCollection<TestAttempt>('attempts'),
      fetchCollection<WrongQuestion>('wrongQuestions'),
      fetchCollection<StudyDay>('studyDays'),
    ]);

  await db.transaction(
    'rw',
    [db.settings, db.pdfs, db.pageAnnotations, db.tests, db.attempts, db.wrongQuestions, db.studyDays],
    async () => {
      if (remoteSettings.length > 0) {
        const localSettings = await db.settings.toArray();
        const mergedSettings = mergeByUpdatedAt(localSettings, remoteSettings);
        await db.settings.bulkPut(mergedSettings);
      }

      const localPdfs = await db.pdfs.toArray();
      const mergedPdfs = mergeByUpdatedAt(localPdfs, remotePdfs).map((p) => {
        const local = localPdfs.find((lp) => lp.id === p.id);
        return {
          ...p,
          lastOpenedAt: local?.lastOpenedAt ?? p.clientUpdatedAt,
        };
      });
      await db.pdfs.bulkPut(mergedPdfs);

      const localAnns = await db.pageAnnotations.toArray();
      await db.pageAnnotations.bulkPut(mergeByUpdatedAt(localAnns, remoteAnns));

      const localTests = await db.tests.toArray();
      await db.tests.bulkPut(mergeByUpdatedAt(localTests, remoteTests));

      const localAttempts = await db.attempts.toArray();
      await db.attempts.bulkPut(mergeByUpdatedAt(localAttempts, remoteAttempts));

      const localWrongs = await db.wrongQuestions.toArray();
      await db.wrongQuestions.bulkPut(mergeByUpdatedAt(localWrongs, remoteWrongs));

      const localDays = await db.studyDays.toArray();
      await db.studyDays.bulkPut(mergeByUpdatedAt(localDays, remoteDays));
    }
  );
}

/**
 * Pulls user collections from Firestore (filtered by ownerId to satisfy Query Enforcer rule)
 * and merges with local Dexie data by newest clientUpdatedAt.
 */
export function pullCloudAndMerge(): Promise<void> {
  return runSerialized(() => pullCloudAndMergeInternal());
}

/**
 * Full bidirectional sync: push pending local changes first, then pull remote updates.
 * Serialized through the mutex so overlapping auth/online/manual triggers never race.
 */
export function runFullSync(): Promise<void> {
  return runSerialized(async () => {
    if (!auth.currentUser || !auth.currentUser.emailVerified || !navigator.onLine) return;
    await pushQueuedChangesInternal();
    await pullCloudAndMergeInternal();
  });
}

/**
 * Resets cached root-document state on sign-out.
 */
export function resetSyncSessionCache(): void {
  ensuredRootUid = null;
}

/**
 * Formats structured FirestoreErrorInfo JSON into a concise Turkish user message.
 */
export function formatSyncError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      const target = parsed.path ? ` (${parsed.path})` : '';
      return `${parsed.error}${target}`;
    }
  } catch {
    // Plain error message
  }
  return raw || 'Senkronizasyon hatası';
}
