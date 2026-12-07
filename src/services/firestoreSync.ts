import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreError';
import {
  ActiveTimerState,
  AppSettings,
  CurriculumData,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  UserAppState,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import {
  hydrateSettings,
  hydrateStudyLog,
  hydrateTestRecord,
  hydrateTimer,
  hydrateTopicNoteImage,
  hydrateTopicProgress,
  hydrateWeeklyPlan,
  sanitizeCurriculumForFirestore,
  sanitizeId,
  sanitizeSettingsForFirestore,
  sanitizeStudyLogForFirestore,
  sanitizeTestRecordForFirestore,
  sanitizeTimerForFirestore,
  sanitizeTopicNoteImageForFirestore,
  sanitizeTopicProgressForFirestore,
  sanitizeWeeklyDayConfigsForFirestore,
  sanitizeWeeklyPlanForFirestore,
} from '../utils/firestoreSanitizers';

export interface WorkspaceCallbacks {
  onMetaUpdate: (data: {
    settings: AppSettings;
    timer: ActiveTimerState;
    weeklyDayConfigs: Record<string, WeeklyDayConfig>;
    curriculum: CurriculumData;
  }) => void;
  onProgressUpdate: (progressMap: Record<string, TopicProgress>, existingIds: Set<string>) => void;
  onLogsUpdate: (logs: StudyLogEntry[]) => void;
  onTestsUpdate: (tests: TopicTestRecord[]) => void;
  onPlansUpdate: (plans: WeeklyPlanItem[]) => void;
  onSynced?: () => void;
}

/**
 * Ensures the root `/users/{uid}` workspace document exists.
 * If this is the user's very first sign-in on any device, migrates their
 * current local study data to Firestore so nothing is lost.
 */
export async function ensureUserWorkspace(
  uid: string,
  displayName: string | null,
  localState: UserAppState,
  localCurriculum: CurriculumData
): Promise<void> {
  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);

  let exists = false;
  try {
    const snap = await getDoc(userRef);
    exists = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (exists) {
    return;
  }

  // 1. Create root workspace document FIRST (satisfies Master Gate `workspaceExists(userId)`).
  try {
    await setDoc(userRef, {
      ownerId: sanitizeId(uid),
      displayName: (displayName || '').slice(0, 120),
      settings: sanitizeSettingsForFirestore(localState.settings),
      timer: sanitizeTimerForFirestore(localState.timer),
      weeklyDayConfigs: sanitizeWeeklyDayConfigsForFirestore(localState.weeklyDayConfigs),
      curriculum: sanitizeCurriculumForFirestore(localCurriculum),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, userPath);
  }

  // 2. Migrate any existing local subcollection data in safe chunks (< 400 writes per batch).
  const writes: Array<() => Promise<void>> = [];

  for (const prog of Object.values(localState.progress)) {
    const hasActivity =
      prog.status !== 'not_started' ||
      prog.totalStudySeconds > 0 ||
      Boolean(prog.note?.trim()) ||
      (prog.completedSubtopics?.length ?? 0) > 0 ||
      (prog.aiChatHistory?.length ?? 0) > 0 ||
      Boolean(prog.endOfDayReviewedAt);
    if (!hasActivity) continue;
    const payload = sanitizeTopicProgressForFirestore(uid, prog);
    const pPath = `users/${uid}/topicProgress/${payload.topicId}`;
    writes.push(async () => {
      try {
        await setDoc(doc(db, 'users', uid, 'topicProgress', payload.topicId), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, pPath);
      }
    });
  }

  for (const log of localState.logs) {
    const payload = sanitizeStudyLogForFirestore(uid, log);
    const lPath = `users/${uid}/studyLogs/${payload.logId}`;
    writes.push(async () => {
      try {
        await setDoc(doc(db, 'users', uid, 'studyLogs', payload.logId), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, lPath);
      }
    });
  }

  for (const rec of localState.testRecords) {
    const payload = sanitizeTestRecordForFirestore(uid, rec);
    const tPath = `users/${uid}/testRecords/${payload.recordId}`;
    writes.push(async () => {
      try {
        await setDoc(doc(db, 'users', uid, 'testRecords', payload.recordId), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, tPath);
      }
    });
  }

  for (const plan of localState.weeklyPlans) {
    const payload = sanitizeWeeklyPlanForFirestore(uid, plan);
    const wPath = `users/${uid}/weeklyPlans/${payload.planId}`;
    writes.push(async () => {
      try {
        await setDoc(doc(db, 'users', uid, 'weeklyPlans', payload.planId), {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, wPath);
      }
    });
  }

  for (const fn of writes) {
    await fn();
  }
}

/**
 * Attaches real-time Firestore `onSnapshot` listeners for all 5 user paths.
 * Uses `where('ownerId', '==', uid)` on every collection query to satisfy `allow list`.
 */
export function subscribeUserWorkspace(uid: string, callbacks: WorkspaceCallbacks): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  const userPath = `users/${uid}`;
  unsubs.push(
    onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data() as Record<string, unknown>;
        callbacks.onMetaUpdate({
          settings: hydrateSettings(data.settings),
          timer: hydrateTimer(data.timer),
          weeklyDayConfigs: (data.weeklyDayConfigs as Record<string, WeeklyDayConfig>) || {},
          curriculum: data.curriculum as CurriculumData,
        });
        callbacks.onSynced?.();
      },
      (error) => handleFirestoreError(error, OperationType.GET, userPath)
    )
  );

  const progressPath = `users/${uid}/topicProgress`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'topicProgress'), where('ownerId', '==', uid)),
      (snap) => {
        const map: Record<string, TopicProgress> = {};
        const ids = new Set<string>();
        snap.forEach((docSnap) => {
          const item = hydrateTopicProgress(docSnap.data() as Record<string, unknown>);
          if (item.topicId) {
            map[item.topicId] = item;
            ids.add(item.topicId);
          }
        });
        callbacks.onProgressUpdate(map, ids);
        callbacks.onSynced?.();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, progressPath)
    )
  );

  const logsPath = `users/${uid}/studyLogs`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'studyLogs'), where('ownerId', '==', uid)),
      (snap) => {
        const logs: StudyLogEntry[] = [];
        snap.forEach((docSnap) => {
          logs.push(hydrateStudyLog(docSnap.data() as Record<string, unknown>));
        });
        logs.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        callbacks.onLogsUpdate(logs);
        callbacks.onSynced?.();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, logsPath)
    )
  );

  const testsPath = `users/${uid}/testRecords`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'testRecords'), where('ownerId', '==', uid)),
      (snap) => {
        const tests: TopicTestRecord[] = [];
        snap.forEach((docSnap) => {
          tests.push(hydrateTestRecord(docSnap.data() as Record<string, unknown>));
        });
        tests.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
        callbacks.onTestsUpdate(tests);
        callbacks.onSynced?.();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, testsPath)
    )
  );

  const plansPath = `users/${uid}/weeklyPlans`;
  unsubs.push(
    onSnapshot(
      query(collection(db, 'users', uid, 'weeklyPlans'), where('ownerId', '==', uid)),
      (snap) => {
        const plans: WeeklyPlanItem[] = [];
        snap.forEach((docSnap) => {
          plans.push(hydrateWeeklyPlan(docSnap.data() as Record<string, unknown>));
        });
        plans.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
        callbacks.onPlansUpdate(plans);
        callbacks.onSynced?.();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, plansPath)
    )
  );

  return () => {
    for (const unsub of unsubs) {
      unsub();
    }
  };
}

// ==================== TARGETED GRANULAR WRITES ====================
export async function syncWorkspaceSettings(uid: string, settings: AppSettings): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      settings: sanitizeSettingsForFirestore(settings),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncWorkspaceTimer(uid: string, timer: ActiveTimerState): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      timer: sanitizeTimerForFirestore(timer),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncWorkspaceDayConfigs(
  uid: string,
  configs: Record<string, WeeklyDayConfig>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      weeklyDayConfigs: sanitizeWeeklyDayConfigsForFirestore(configs),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncWorkspaceCurriculum(uid: string, curriculum: CurriculumData): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      curriculum: sanitizeCurriculumForFirestore(curriculum),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function syncTopicProgress(
  uid: string,
  prog: TopicProgress,
  alreadyExists: boolean
): Promise<void> {
  const sanitized = sanitizeTopicProgressForFirestore(uid, prog);
  const path = `users/${uid}/topicProgress/${sanitized.topicId}`;
  const ref = doc(db, 'users', uid, 'topicProgress', sanitized.topicId);

  if (alreadyExists) {
    try {
      await updateDoc(ref, {
        status: sanitized.status,
        totalStudySeconds: sanitized.totalStudySeconds,
        completedAt: sanitized.completedAt,
        endOfDayReviewedAt: sanitized.endOfDayReviewedAt,
        reviews: sanitized.reviews,
        note: sanitized.note,
        aiSummary: sanitized.aiSummary,
        aiSimpleExplanation: sanitized.aiSimpleExplanation,
        completedSubtopics: sanitized.completedSubtopics,
        aiChatHistory: sanitized.aiChatHistory,
        updatedAt: serverTimestamp(),
      });
      return;
    } catch (error) {
      // Fallback to create if doc was removed from another device
      const msg = error instanceof Error ? error.message : '';
      if (!msg.includes('No document to update') && !msg.includes('not-found')) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }
  }

  try {
    await setDoc(ref, {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function createStudyLogDoc(uid: string, log: StudyLogEntry): Promise<void> {
  const sanitized = sanitizeStudyLogForFirestore(uid, log);
  const path = `users/${uid}/studyLogs/${sanitized.logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'studyLogs', sanitized.logId), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateStudyLogDoc(uid: string, log: StudyLogEntry): Promise<void> {
  const sanitized = sanitizeStudyLogForFirestore(uid, log);
  const path = `users/${uid}/studyLogs/${sanitized.logId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'studyLogs', sanitized.logId), {
      date: sanitized.date,
      durationSeconds: sanitized.durationSeconds,
      description: sanitized.description,
      evaluation: sanitized.evaluation,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteStudyLogDoc(uid: string, logId: string): Promise<void> {
  const cleanId = sanitizeId(logId);
  const path = `users/${uid}/studyLogs/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'studyLogs', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createTestRecordDoc(uid: string, rec: TopicTestRecord): Promise<void> {
  const sanitized = sanitizeTestRecordForFirestore(uid, rec);
  const path = `users/${uid}/testRecords/${sanitized.recordId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'testRecords', sanitized.recordId), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTestRecordDoc(uid: string, recordId: string): Promise<void> {
  const cleanId = sanitizeId(recordId);
  const path = `users/${uid}/testRecords/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'testRecords', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createWeeklyPlanDoc(uid: string, item: WeeklyPlanItem): Promise<void> {
  const sanitized = sanitizeWeeklyPlanForFirestore(uid, item);
  const path = `users/${uid}/weeklyPlans/${sanitized.planId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'weeklyPlans', sanitized.planId), {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateWeeklyPlanDoc(uid: string, item: WeeklyPlanItem): Promise<void> {
  const sanitized = sanitizeWeeklyPlanForFirestore(uid, item);
  const path = `users/${uid}/weeklyPlans/${sanitized.planId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'weeklyPlans', sanitized.planId), {
      weekStart: sanitized.weekStart,
      dayIndex: sanitized.dayIndex,
      plannedMinutes: sanitized.plannedMinutes,
      completed: sanitized.completed,
      note: sanitized.note,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteWeeklyPlanDoc(uid: string, planId: string): Promise<void> {
  const cleanId = sanitizeId(planId);
  const path = `users/${uid}/weeklyPlans/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'weeklyPlans', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function clearCloudSubcollections(uid: string): Promise<void> {
  const subNames = ['topicProgress', 'studyLogs', 'testRecords', 'weeklyPlans'] as const;
  for (const sub of subNames) {
    const subPath = `users/${uid}/${sub}`;
    try {
      const snap = await getDocs(
        query(collection(db, 'users', uid, sub), where('ownerId', '==', uid))
      );
      if (snap.empty) continue;
      const batch = writeBatch(db);
      snap.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, subPath);
    }
  }
}

export async function overwriteCloudBackup(
  uid: string,
  state: UserAppState,
  curriculum: CurriculumData
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      settings: sanitizeSettingsForFirestore(state.settings),
      timer: sanitizeTimerForFirestore(state.timer),
      weeklyDayConfigs: sanitizeWeeklyDayConfigsForFirestore(state.weeklyDayConfigs),
      curriculum: sanitizeCurriculumForFirestore(curriculum),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }

  await clearCloudSubcollections(uid);

  for (const prog of Object.values(state.progress)) {
    await syncTopicProgress(uid, prog, false);
  }
  for (const log of state.logs) {
    await createStudyLogDoc(uid, log);
  }
  for (const rec of state.testRecords) {
    await createTestRecordDoc(uid, rec);
  }
  for (const plan of state.weeklyPlans) {
    await createWeeklyPlanDoc(uid, plan);
  }
}

// ==================== OPTIONAL TOPIC NOTE IMAGES CLOUD SYNC ====================
// Uses graceful permission handling so local IndexedDB images still work cleanly
// even before updated `firestore.rules` (allowing `topicNoteImages`) are published.

function isPermissionDeniedError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes('permission') || msg.includes('missing or insufficient permissions');
}

export function subscribeTopicNoteImages(
  uid: string,
  onImagesUpdate: (images: TopicNoteImage[]) => void,
  onRulesUnavailable?: () => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'users', uid, 'topicNoteImages'), where('ownerId', '==', uid)),
    (snap) => {
      const images: TopicNoteImage[] = [];
      snap.forEach((docSnap) => {
        const parsed = hydrateTopicNoteImage(docSnap.data() as Record<string, unknown>);
        if (parsed.id && parsed.topicId && parsed.dataBase64) {
          images.push(parsed);
        }
      });
      images.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onImagesUpdate(images);
    },
    (error) => {
      if (isPermissionDeniedError(error)) {
        console.warn('[NoteImagesSync] Firestore topicNoteImages rules not published yet; staying local.');
        onRulesUnavailable?.();
        return;
      }
      console.warn('[NoteImagesSync] Snapshot error:', error);
    }
  );
}

export async function upsertTopicNoteImageDoc(
  uid: string,
  image: TopicNoteImage,
  alreadyExists = false
): Promise<'synced' | 'rules_missing' | 'error'> {
  const sanitized = sanitizeTopicNoteImageForFirestore(uid, image);
  const ref = doc(db, 'users', uid, 'topicNoteImages', sanitized.imageId);
  if (alreadyExists) {
    try {
      await updateDoc(ref, {
        caption: sanitized.caption,
        extractedText: sanitized.extractedText,
        extractionStatus: sanitized.extractionStatus,
        extractionError: sanitized.extractionError,
        updatedAt: serverTimestamp(),
      });
      return 'synced';
    } catch (error) {
      if (isPermissionDeniedError(error)) {
        return 'rules_missing';
      }
      const msg = error instanceof Error ? error.message : '';
      if (!msg.includes('No document to update') && !msg.includes('not-found')) {
        console.warn('[NoteImagesSync] Update skipped:', error);
        return 'error';
      }
    }
  }

  try {
    await setDoc(ref, {
      ...sanitized,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return 'synced';
  } catch (error) {
    if (isPermissionDeniedError(error)) {
      return 'rules_missing';
    }
    console.warn('[NoteImagesSync] Upsert skipped:', error);
    return 'error';
  }
}

export async function deleteTopicNoteImageDoc(uid: string, imageId: string): Promise<void> {
  const cleanId = sanitizeId(imageId);
  try {
    await deleteDoc(doc(db, 'users', uid, 'topicNoteImages', cleanId));
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      console.warn('[NoteImagesSync] Delete skipped:', error);
    }
  }
}

export async function clearTopicNoteImagesCloud(uid: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(collection(db, 'users', uid, 'topicNoteImages'), where('ownerId', '==', uid))
    );
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    if (!isPermissionDeniedError(error)) {
      console.warn('[NoteImagesSync] Clear skipped:', error);
    }
  }
}
