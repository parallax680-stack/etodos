import { useEffect, useState, useCallback, useRef } from 'react';
import {
  ActivityCategory,
  ActivityEvent,
  AppSettings,
  CoachMemoryCategory,
  CoachMemoryItem,
  CurriculumData,
  CurriculumSubject,
  CurriculumTopic,
  ExamPool,
  FullBackupPayload,
  PomodoroPhase,
  SolvedQuestionRecord,
  StudyLogEntry,
  TimerMode,
  TopicAiMessage,
  TopicNoteImage,
  TopicProgress,
  TopicReviews,
  TopicStatus,
  TopicTestRecord,
  UserAppState,
  WeeklyPlanItem,
} from '../types';
import {
  createEmptyTopicProgress,
  DEFAULT_TIMER_STATE,
  loadCurriculum,
  loadUserState,
  saveCurriculum,
  saveUserState,
} from '../utils/storage';
import {
  appendActivityEvent,
  clearActivityLogStorage,
  loadActivityLog,
  saveActivityLog,
} from '../utils/activityTracker';
import { addDaysISO, formatDuration, getTodayISO } from '../utils/dateUtils';
import { INITIAL_CURRICULUM } from '../data/curriculum';
import { computeNextDaySlot, recomputeTopicStudySeconds } from '../utils/priorityEngine';
import { useFirebaseAuth } from '../contexts/FirebaseContext';
import {
  clearCloudSubcollections,
  clearTopicNoteImagesCloud,
  createStudyLogDoc,
  createTestRecordDoc,
  createWeeklyPlanDoc,
  deleteStudyLogDoc,
  deleteTestRecordDoc,
  deleteTopicNoteImageDoc,
  deleteWeeklyPlanDoc,
  ensureUserWorkspace,
  overwriteCloudBackup,
  subscribeTopicNoteImages,
  subscribeUserWorkspace,
  syncTopicProgress,
  syncWorkspaceCurriculum,
  syncWorkspaceDayConfigs,
  syncWorkspaceSettings,
  syncWorkspaceTimer,
  updateStudyLogDoc,
  updateWeeklyPlanDoc,
  upsertTopicNoteImageDoc,
} from '../services/firestoreSync';
import {
  bulkPutLocalNoteImages,
  clearAllLocalNoteImages,
  deleteLocalNoteImage,
  listAllLocalNoteImages,
  saveLocalNoteImage,
} from '../services/noteImageStore';
import {
  clearAllCoachMemories,
  clearAllCoachMessagesAndDigest,
  deleteCoachMemory as deleteLocalCoachMemory,
  listCoachMemories,
  saveCoachMemory as saveLocalCoachMemory,
} from '../services/coachMemoryStore';
import {
  clearAllSolvedQuestions,
  deleteSolvedQuestion as deleteLocalSolvedQuestion,
  listSolvedQuestions,
  saveSolvedQuestion as saveLocalSolvedQuestion,
  subscribeSolvedQuestionsChanged,
} from '../services/solvedQuestionStore';

export function useAppStore() {
  const { user, authReady, setSyncStatus, markSynced } = useFirebaseAuth();

  const [curriculum, setCurriculum] = useState<CurriculumData>(() => loadCurriculum());
  const [userState, setUserState] = useState<UserAppState>(() => loadUserState());
  const [recentActivities, setRecentActivities] = useState<ActivityEvent[]>(() => loadActivityLog());
  const [noteImages, setNoteImages] = useState<TopicNoteImage[]>([]);
  const [noteImagesCloudBlocked, setNoteImagesCloudBlocked] = useState(false);
  const [coachMemories, setCoachMemories] = useState<CoachMemoryItem[]>([]);
  const [solvedQuestions, setSolvedQuestions] = useState<SolvedQuestionRecord[]>([]);
  const [tickNow, setTickNow] = useState<number>(() => Date.now());
  const [cloudError, setCloudError] = useState<Error | null>(null);

  // Throw async Firestore errors into ErrorBoundary if a permission/quota failure happens
  if (cloudError) {
    throw cloudError;
  }

  // Latest state refs so cloud writes happen cleanly outside React StrictMode updaters
  const stateRef = useRef({ userState, curriculum });
  stateRef.current = { userState, curriculum };
  const noteImagesRef = useRef<TopicNoteImage[]>([]);
  noteImagesRef.current = noteImages;
  const coachMemoriesRef = useRef<CoachMemoryItem[]>([]);
  coachMemoriesRef.current = coachMemories;

  const workspaceReadyRef = useRef(false);
  const syncedProgressIdsRef = useRef<Set<string>>(new Set());
  const syncedNoteImageIdsRef = useRef<Set<string>>(new Set());
  const noteDebounceRef = useRef<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;
    void listAllLocalNoteImages().then((rows) => {
      if (!cancelled && rows.length > 0) {
        setNoteImages(rows);
      }
    });
    void listCoachMemories().then((rows) => {
      if (!cancelled && rows.length > 0) {
        setCoachMemories(rows);
      }
    });
    const refreshSolved = () => {
      void listSolvedQuestions().then((rows) => {
        if (!cancelled) {
          setSolvedQuestions(rows);
        }
      });
    };
    refreshSolved();
    const unsubscribeSolved = subscribeSolvedQuestionsChanged(refreshSolved);
    return () => {
      cancelled = true;
      unsubscribeSolved();
    };
  }, []);

  const activeUid = authReady && user?.uid ? user.uid : null;

  const getTopicTitle = useCallback((topicId: string): string => {
    return stateRef.current.curriculum.topics.find((t) => t.id === topicId)?.title ?? topicId;
  }, []);

  const recordActivity = useCallback(
    (category: ActivityCategory, summary: string, targetKey?: string) => {
      setRecentActivities((prev) => appendActivityEvent(prev, { category, summary, targetKey }));
    },
    []
  );

  const runCloudTask = useCallback(
    (task: () => Promise<void>) => {
      if (!activeUid || !workspaceReadyRef.current) return;
      setSyncStatus('syncing');
      void task()
        .then(() => {
          markSynced();
        })
        .catch((err) => {
          setSyncStatus('error');
          setCloudError(err instanceof Error ? err : new Error(String(err)));
        });
    },
    [activeUid, markSynced, setSyncStatus]
  );

  // Local mirror persistence (instant offline cache)
  useEffect(() => {
    saveCurriculum(curriculum);
  }, [curriculum]);

  useEffect(() => {
    saveUserState(userState);
  }, [userState]);

  useEffect(() => {
    saveActivityLog(recentActivities);
  }, [recentActivities]);

  // Real-time Firebase Cloud Sync lifecycle
  useEffect(() => {
    if (!authReady || !user?.uid) {
      workspaceReadyRef.current = false;
      syncedProgressIdsRef.current = new Set();
      syncedNoteImageIdsRef.current = new Set();
      setNoteImagesCloudBlocked(false);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    let unsubscribeImages: (() => void) | null = null;
    const uid = user.uid;

    setSyncStatus('syncing');

    void (async () => {
      try {
        await ensureUserWorkspace(
          uid,
          user.displayName,
          stateRef.current.userState,
          stateRef.current.curriculum
        );
        if (cancelled) return;

        workspaceReadyRef.current = true;

        unsubscribeImages = subscribeTopicNoteImages(
          uid,
          (cloudImages) => {
            if (cancelled) return;
            setNoteImagesCloudBlocked(false);
            syncedNoteImageIdsRef.current = new Set(cloudImages.map((img) => img.id));
            setNoteImages((prevLocal) => {
              const mergedMap = new Map<string, TopicNoteImage>();
              for (const localImg of prevLocal) {
                mergedMap.set(localImg.id, localImg);
              }
              for (const cloudImg of cloudImages) {
                const existingLocal = mergedMap.get(cloudImg.id);
                if (!existingLocal || (cloudImg.updatedAt || '') >= (existingLocal.updatedAt || '')) {
                  mergedMap.set(cloudImg.id, cloudImg);
                }
              }
              const merged = Array.from(mergedMap.values()).sort((a, b) =>
                (b.createdAt || '').localeCompare(a.createdAt || '')
              );
              void bulkPutLocalNoteImages(cloudImages);
              return merged;
            });
          },
          () => {
            if (!cancelled) setNoteImagesCloudBlocked(true);
          }
        );

        unsubscribe = subscribeUserWorkspace(uid, {
          onMetaUpdate: (meta) => {
            if (cancelled) return;
            if (meta.curriculum && Array.isArray(meta.curriculum.subjects) && Array.isArray(meta.curriculum.topics)) {
              setCurriculum((prev) => ({
                ...prev,
                version: meta.curriculum.version || prev.version,
                lastUpdated: meta.curriculum.lastUpdated || prev.lastUpdated,
                subjects: meta.curriculum.subjects,
                topics: meta.curriculum.topics,
              }));
            }
            setUserState((prev) => ({
              ...prev,
              settings: {
                ...meta.settings,
                lastApiError: prev.settings.lastApiError,
              },
              timer: meta.timer,
              weeklyDayConfigs: meta.weeklyDayConfigs,
            }));
          },
          onProgressUpdate: (progressMap, existingIds) => {
            if (cancelled) return;
            syncedProgressIdsRef.current = existingIds;
            setUserState((prev) => ({
              ...prev,
              progress: progressMap,
            }));
          },
          onLogsUpdate: (logs) => {
            if (cancelled) return;
            setUserState((prev) => ({
              ...prev,
              logs,
            }));
          },
          onTestsUpdate: (testRecords) => {
            if (cancelled) return;
            setUserState((prev) => ({
              ...prev,
              testRecords,
            }));
          },
          onPlansUpdate: (weeklyPlans) => {
            if (cancelled) return;
            setUserState((prev) => ({
              ...prev,
              weeklyPlans,
            }));
          },
          onSynced: markSynced,
        });
      } catch (err) {
        if (!cancelled) {
          setSyncStatus('error');
          setCloudError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    })();

    return () => {
      cancelled = true;
      workspaceReadyRef.current = false;
      if (unsubscribe) unsubscribe();
      if (unsubscribeImages) unsubscribeImages();
      Object.values(noteDebounceRef.current).forEach((timerId) => window.clearTimeout(timerId));
      noteDebounceRef.current = {};
    };
  }, [authReady, user?.uid, user?.displayName, markSynced, setSyncStatus]);

  useEffect(() => {
    const root = document.documentElement;
    if (userState.settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [userState.settings.theme]);

  useEffect(() => {
    if (!userState.timer.isRunning) return;
    const id = window.setInterval(() => {
      setTickNow(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [userState.timer.isRunning]);

  const getElapsedTimerSeconds = useCallback((): number => {
    const t = userState.timer;
    if (!t.topicId) return 0;
    if (t.isRunning && t.startedAt) {
      return t.accumulatedSeconds + Math.max(0, Math.floor((tickNow - t.startedAt) / 1000));
    }
    return t.accumulatedSeconds;
  }, [userState.timer, tickNow]);

  const persistProgressToCloud = useCallback(
    (nextProg: TopicProgress) => {
      if (!activeUid || !workspaceReadyRef.current) return;
      const existed = syncedProgressIdsRef.current.has(nextProg.topicId);
      syncedProgressIdsRef.current.add(nextProg.topicId);
      runCloudTask(() => syncTopicProgress(activeUid, nextProg, existed));
    },
    [activeUid, runCloudTask]
  );

  const updateSettings = useCallback(
    (patch: Partial<AppSettings>) => {
      const prev = stateRef.current.userState.settings;
      const nextSettings: AppSettings = {
        ...prev,
        ...patch,
        geminiModels: {
          ...prev.geminiModels,
          ...(patch.geminiModels ?? {}),
        },
      };
      setUserState((curr) => ({ ...curr, settings: nextSettings }));

      // Do not write transient lastApiError-only updates to Firestore
      const keys = Object.keys(patch);
      if (keys.length === 1 && keys[0] === 'lastApiError') return;
      if (activeUid) {
        runCloudTask(() => syncWorkspaceSettings(activeUid, nextSettings));
      }
    },
    [activeUid, runCloudTask]
  );

  const getTopicProgress = useCallback(
    (topicId: string): TopicProgress => {
      return userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
    },
    [userState.progress]
  );

  const updateTopicStatus = useCallback(
    (topicId: string, status: TopicStatus) => {
      const today = getTodayISO();
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      let completedAt = existing.completedAt;
      let reviews = { ...existing.reviews };

      if (status === 'completed_pending_review' || status === 'mastered') {
        if (!completedAt) completedAt = today;
        if (!reviews.r2.dueDate && !reviews.r2.completed) {
          reviews = {
            r1: { completed: false, dueDate: addDaysISO(completedAt, 3), completedAt: null },
            r2: { completed: false, dueDate: addDaysISO(completedAt, 7), completedAt: null },
            r3: { completed: false, dueDate: addDaysISO(completedAt, 30), completedAt: null },
          };
        }
      } else if (status === 'not_started') {
        completedAt = null;
      }

      const nextProg: TopicProgress = {
        ...existing,
        status,
        completedAt,
        reviews,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      recordActivity('topic', `Konu durumu güncellendi: ${getTopicTitle(topicId)} → ${status}`, `status:${topicId}`);
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const cycleTopicStatus = useCallback(
    (topicId: string) => {
      const today = getTodayISO();
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      let nextStatus: TopicStatus = 'in_progress';
      if (existing.status === 'not_started') nextStatus = 'in_progress';
      else if (existing.status === 'in_progress') nextStatus = 'completed_pending_review';
      else nextStatus = 'not_started';

      let completedAt = existing.completedAt;
      let reviews = { ...existing.reviews };

      if (nextStatus === 'completed_pending_review') {
        completedAt = today;
        if (!reviews.r2.dueDate) {
          reviews = {
            r1: { completed: false, dueDate: addDaysISO(today, 3), completedAt: null },
            r2: { completed: false, dueDate: addDaysISO(today, 7), completedAt: null },
            r3: { completed: false, dueDate: addDaysISO(today, 30), completedAt: null },
          };
        }
      } else if (nextStatus === 'not_started') {
        completedAt = null;
      }

      const nextProg: TopicProgress = {
        ...existing,
        status: nextStatus,
        completedAt,
        reviews,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      recordActivity('topic', `Konu durumu değiştirildi: ${getTopicTitle(topicId)} → ${nextStatus}`, `status:${topicId}`);
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const toggleTopicReview = useCallback(
    (topicId: string, stageKey: keyof TopicReviews, completed?: boolean) => {
      const today = getTodayISO();
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const currentStage = existing.reviews[stageKey];
      const nextCompleted = completed !== undefined ? completed : !currentStage.completed;

      const updatedReviews: TopicReviews = {
        ...existing.reviews,
        [stageKey]: {
          ...currentStage,
          completed: nextCompleted,
          completedAt: nextCompleted ? today : null,
          dueDate: nextCompleted
            ? currentStage.dueDate ?? today
            : stageKey === 'r2'
            ? addDaysISO(today, 7)
            : currentStage.dueDate ?? today,
        },
      };

      let nextStatus = existing.status;
      if (stageKey === 'r2' && nextCompleted && existing.status === 'completed_pending_review') {
        nextStatus = 'mastered';
      }

      const nextProg: TopicProgress = {
        ...existing,
        status: nextStatus,
        reviews: updatedReviews,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      recordActivity(
        'topic',
        `${stageKey === 'r2' ? 'Haftalık' : stageKey === 'r3' ? 'Aylık' : 'Kısa'} tekrar ${nextCompleted ? 'tamamlandı' : 'geri alındı'}: ${getTopicTitle(topicId)}`
      );
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const toggleEndOfDayReview = useCallback(
    (topicId: string) => {
      const today = getTodayISO();
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const alreadyDone = existing.endOfDayReviewedAt === today;

      const nextProg: TopicProgress = {
        ...existing,
        endOfDayReviewedAt: alreadyDone ? null : today,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      recordActivity(
        'topic',
        `Gün sonu tekrarı ${alreadyDone ? 'kaldırıldı' : 'tamamlandı'}: ${getTopicTitle(topicId)}`
      );
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const updateReviewDueDate = useCallback(
    (topicId: string, stageKey: keyof TopicReviews, dueDate: string) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const nextProg: TopicProgress = {
        ...existing,
        reviews: {
          ...existing.reviews,
          [stageKey]: {
            ...existing.reviews[stageKey],
            dueDate,
            completed: false,
            completedAt: null,
          },
        },
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
    },
    [persistProgressToCloud]
  );

  const updateTopicNote = useCallback(
    (topicId: string, note: string) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const nextProg: TopicProgress = {
        ...existing,
        note,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      const trimmedLen = note.trim().length;
      recordActivity(
        'note',
        trimmedLen > 0
          ? `Kişisel not yazıldı/güncellendi: ${getTopicTitle(topicId)} (${trimmedLen} karakter)`
          : `Kişisel not temizlendi: ${getTopicTitle(topicId)}`,
        `note:${topicId}`
      );

      // Debounce note cloud writes by 600ms so typing stays smooth
      if (noteDebounceRef.current[topicId]) {
        window.clearTimeout(noteDebounceRef.current[topicId]);
      }
      noteDebounceRef.current[topicId] = window.setTimeout(() => {
        const latest = stateRef.current.userState.progress[topicId] ?? nextProg;
        persistProgressToCloud(latest);
        delete noteDebounceRef.current[topicId];
      }, 600);
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const updateTopicAiContent = useCallback(
    (topicId: string, field: 'aiSummary' | 'aiSimpleExplanation', content: string | null) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const nextProg: TopicProgress = {
        ...existing,
        [field]: content,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      recordActivity(
        'note',
        `${field === 'aiSummary' ? 'AI konu özeti' : 'AI sade anlatım'} kaydedildi: ${getTopicTitle(topicId)}`
      );
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const toggleSubtopic = useCallback(
    (topicId: string, subtopicId: string) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const current = existing.completedSubtopics ?? [];
      const exists = current.includes(subtopicId);
      const next = exists ? current.filter((id) => id !== subtopicId) : [...current, subtopicId];
      const nextStatus: TopicStatus =
        next.length > 0 && existing.status === 'not_started' ? 'in_progress' : existing.status;

      const nextProg: TopicProgress = {
        ...existing,
        status: nextStatus,
        completedSubtopics: next,
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      const topicObj = stateRef.current.curriculum.topics.find((t) => t.id === topicId);
      const subTitle = topicObj?.subtopics.find((s) => s.id === subtopicId)?.title ?? subtopicId;
      recordActivity(
        'topic',
        `Alt başlık ${exists ? 'işareti kaldırıldı' : 'tamamlandı'}: ${topicObj?.title ?? topicId} / ${subTitle}`
      );
    },
    [persistProgressToCloud, recordActivity]
  );

  const appendTopicChatMessages = useCallback(
    (topicId: string, messages: TopicAiMessage[]) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const currentHistory = existing.aiChatHistory ?? [];
      const nextProg: TopicProgress = {
        ...existing,
        aiChatHistory: [...currentHistory, ...messages].slice(-40),
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
      const userQuestion = messages.find((m) => m.role === 'user')?.text?.trim();
      if (userQuestion) {
        recordActivity(
          'topic',
          `Konu içi AI sorusu soruldu (${getTopicTitle(topicId)}): "${userQuestion.slice(0, 70)}"`
        );
      }
    },
    [getTopicTitle, persistProgressToCloud, recordActivity]
  );

  const clearTopicChatHistory = useCallback(
    (topicId: string) => {
      const existing = stateRef.current.userState.progress[topicId] ?? createEmptyTopicProgress(topicId);
      const nextProg: TopicProgress = {
        ...existing,
        aiChatHistory: [],
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [topicId]: nextProg },
      }));
      persistProgressToCloud(nextProg);
    },
    [persistProgressToCloud]
  );

  // ================= KONU TEST KAYITLARI =================
  const addTopicTestRecord = useCallback(
    (entry: Omit<TopicTestRecord, 'id' | 'createdAt'>) => {
      const today = getTodayISO();
      const created: TopicTestRecord = {
        ...entry,
        correct: Math.max(0, entry.correct),
        wrong: Math.max(0, entry.wrong),
        blank: Math.max(0, entry.blank),
        id: `test-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };

      const existing = stateRef.current.userState.progress[entry.topicId] ?? createEmptyTopicProgress(entry.topicId);
      const nextStatus: TopicStatus =
        existing.status === 'not_started' ? 'in_progress' : existing.status;

      const nextProg: TopicProgress = {
        ...existing,
        status: nextStatus,
        reviews: {
          ...existing.reviews,
          r2: existing.reviews.r2.dueDate
            ? existing.reviews.r2
            : {
                completed: false,
                dueDate: addDaysISO(today, 7),
                completedAt: null,
              },
        },
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        testRecords: [created, ...prev.testRecords],
        progress: { ...prev.progress, [entry.topicId]: nextProg },
      }));

      if (activeUid) {
        runCloudTask(() => createTestRecordDoc(activeUid, created));
      }
      persistProgressToCloud(nextProg);
      recordActivity(
        'test',
        `Konu testi kaydedildi: ${getTopicTitle(entry.topicId)} (${created.correct}D ${created.wrong}Y ${created.blank}B)`
      );
    },
    [activeUid, getTopicTitle, persistProgressToCloud, recordActivity, runCloudTask]
  );

  const deleteTopicTestRecord = useCallback(
    (id: string) => {
      const target = stateRef.current.userState.testRecords.find((t) => t.id === id);
      setUserState((prev) => ({
        ...prev,
        testRecords: prev.testRecords.filter((t) => t.id !== id),
      }));
      if (activeUid) {
        runCloudTask(() => deleteTestRecordDoc(activeUid, id));
      }
      if (target) {
        recordActivity('test', `Konu testi silindi: ${getTopicTitle(target.topicId)}`);
      }
    },
    [activeUid, getTopicTitle, recordActivity, runCloudTask]
  );

  // ================= KRONOMETRE + TUR + POMODORO =================
  const persistTimer = useCallback(
    (nextTimer: UserAppState['timer']) => {
      if (activeUid) {
        runCloudTask(() => syncWorkspaceTimer(activeUid, nextTimer));
      }
    },
    [activeUid, runCloudTask]
  );

  const setTimerMode = useCallback(
    (mode: TimerMode) => {
      const t = stateRef.current.userState.timer;
      if (t.topicId) return;
      const nextTimer = {
        ...t,
        mode,
        pomodoroPhase: 'work' as PomodoroPhase,
      };
      setUserState((prev) => ({ ...prev, timer: nextTimer }));
      persistTimer(nextTimer);
    },
    [persistTimer]
  );

  const setPomodoroPreset = useCallback(
    (workMinutes: number, breakMinutes: number) => {
      const nextTimer = {
        ...stateRef.current.userState.timer,
        pomodoroWorkMinutes: workMinutes,
        pomodoroBreakMinutes: breakMinutes,
      };
      setUserState((prev) => ({ ...prev, timer: nextTimer }));
      persistTimer(nextTimer);
    },
    [persistTimer]
  );

  const switchPomodoroPhase = useCallback(
    (nextPhase: PomodoroPhase, incrementCycle = false) => {
      const now = Date.now();
      setTickNow(now);
      const t = stateRef.current.userState.timer;
      const nextTimer = {
        ...t,
        pomodoroPhase: nextPhase,
        accumulatedSeconds: 0,
        startedAt: t.isRunning ? now : null,
        pomodoroCyclesCompleted: t.pomodoroCyclesCompleted + (incrementCycle ? 1 : 0),
      };
      setUserState((prev) => ({ ...prev, timer: nextTimer }));
      persistTimer(nextTimer);
    },
    [persistTimer]
  );

  const startTimer = useCallback(
    (topicId: string, mode?: TimerMode) => {
      const now = Date.now();
      setTickNow(now);
      const t = stateRef.current.userState.timer;
      const nextMode = mode ?? t.mode;
      const sameSession = t.topicId === topicId && t.mode === nextMode;
      const nextTimer = {
        ...t,
        topicId,
        mode: nextMode,
        startedAt: now,
        accumulatedSeconds: sameSession ? t.accumulatedSeconds : 0,
        laps: sameSession ? t.laps : [],
        pomodoroPhase: sameSession ? t.pomodoroPhase : ('work' as PomodoroPhase),
        isRunning: true,
      };
      setUserState((prev) => ({ ...prev, timer: nextTimer }));
      persistTimer(nextTimer);
      recordActivity(
        'timer',
        `${nextMode === 'pomodoro' ? 'Pomodoro' : 'Kronometre'} başlatıldı: ${getTopicTitle(topicId)}`
      );
    },
    [getTopicTitle, persistTimer, recordActivity]
  );

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    const t = stateRef.current.userState.timer;
    if (!t.isRunning || !t.startedAt) return;
    const delta = Math.max(0, Math.floor((now - t.startedAt) / 1000));
    const nextTimer = {
      ...t,
      startedAt: null,
      accumulatedSeconds: t.accumulatedSeconds + delta,
      isRunning: false,
    };
    setUserState((prev) => ({ ...prev, timer: nextTimer }));
    persistTimer(nextTimer);
    if (t.topicId) {
      recordActivity('timer', `Sayaç duraklatıldı: ${getTopicTitle(t.topicId)} (${formatDuration(nextTimer.accumulatedSeconds)})`);
    }
  }, [getTopicTitle, persistTimer, recordActivity]);

  const resumeTimer = useCallback(() => {
    const now = Date.now();
    setTickNow(now);
    const t = stateRef.current.userState.timer;
    if (!t.topicId || t.isRunning) return;
    const nextTimer = {
      ...t,
      startedAt: now,
      isRunning: true,
    };
    setUserState((prev) => ({ ...prev, timer: nextTimer }));
    persistTimer(nextTimer);
    recordActivity('timer', `Sayaç devam ettirildi: ${getTopicTitle(t.topicId)}`);
  }, [getTopicTitle, persistTimer, recordActivity]);

  const addTimerLap = useCallback(
    (label?: string) => {
      const now = Date.now();
      const t = stateRef.current.userState.timer;
      if (!t.topicId) return;
      const extra =
        t.isRunning && t.startedAt ? Math.max(0, Math.floor((now - t.startedAt) / 1000)) : 0;
      const totalSeconds = t.accumulatedSeconds + extra;
      const prevLapTotal = t.laps.length > 0 ? t.laps[0].totalSeconds : 0;
      const lapSeconds = Math.max(1, totalSeconds - prevLapTotal);
      const nextIndex = t.laps.length + 1;

      const newLap = {
        id: `lap-${now}`,
        index: nextIndex,
        lapSeconds,
        totalSeconds,
        label: label?.trim() || `Tur ${nextIndex}`,
        createdAt: new Date(now).toISOString(),
      };

      const nextTimer = { ...t, laps: [newLap, ...t.laps] };
      setUserState((prev) => ({ ...prev, timer: nextTimer }));
      persistTimer(nextTimer);
      recordActivity('timer', `Tur kaydedildi (${getTopicTitle(t.topicId)}): ${newLap.label} (+${formatDuration(lapSeconds)})`);
    },
    [getTopicTitle, persistTimer, recordActivity]
  );

  const finishTimer = useCallback(
    (description = 'Odak oturumu', evaluation: StudyLogEntry['evaluation'] = 'Verimli') => {
      const now = Date.now();
      const today = getTodayISO();
      const currState = stateRef.current.userState;
      const currCurriculum = stateRef.current.curriculum;
      const t = currState.timer;
      if (!t.topicId) return;

      const extra =
        t.isRunning && t.startedAt ? Math.max(0, Math.floor((now - t.startedAt) / 1000)) : 0;
      const totalSec = t.accumulatedSeconds + extra;

      const topic = currCurriculum.topics.find((x) => x.id === t.topicId);
      const subject = currCurriculum.subjects.find((s) => s.id === topic?.subjectId);
      const exam: StudyLogEntry['exam'] =
        topic?.pool === 'ales' ? 'ALES' : topic?.pool === 'ags' ? 'AGS' : 'ORTAK';

      const existingProg = currState.progress[t.topicId] ?? createEmptyTopicProgress(t.topicId);
      const nextStatus: TopicStatus =
        existingProg.status === 'not_started' ? 'in_progress' : existingProg.status;

      const lapSummary =
        t.laps.length > 0 ? ` (${t.laps.length} tur)` : t.mode === 'pomodoro' ? ' (Pomodoro)' : '';

      const newLog: StudyLogEntry | null =
        totalSec >= 1
          ? {
              id: `log-${now}`,
              date: today,
              exam,
              subjectId: subject?.id ?? '',
              subjectName: subject?.name ?? 'Genel',
              topicId: t.topicId,
              topicTitle: topic?.title ?? 'Konu',
              durationSeconds: totalSec,
              description: `${description}${lapSummary}`,
              evaluation,
              source: 'timer',
              createdAt: new Date().toISOString(),
            }
          : null;

      const nextLogs = newLog ? [newLog, ...currState.logs] : currState.logs;
      const nextProg: TopicProgress = {
        ...existingProg,
        status: nextStatus,
        totalStudySeconds: recomputeTopicStudySeconds(t.topicId, nextLogs),
        updatedAt: new Date().toISOString(),
      };
      const resetTimer = {
        ...DEFAULT_TIMER_STATE,
        mode: t.mode,
        pomodoroWorkMinutes: t.pomodoroWorkMinutes,
        pomodoroBreakMinutes: t.pomodoroBreakMinutes,
      };

      setUserState((prev) => ({
        ...prev,
        progress: { ...prev.progress, [t.topicId!]: nextProg },
        logs: nextLogs,
        timer: resetTimer,
      }));

      if (activeUid && newLog) {
        runCloudTask(() => createStudyLogDoc(activeUid, newLog));
      }
      persistProgressToCloud(nextProg);
      persistTimer(resetTimer);
      recordActivity(
        'timer',
        `Odak oturumu tamamlandı: ${topic?.title ?? t.topicId} (${formatDuration(totalSec)}, ${evaluation})`
      );
    },
    [activeUid, persistProgressToCloud, persistTimer, recordActivity, runCloudTask]
  );

  const discardTimer = useCallback(() => {
    const t = stateRef.current.userState.timer;
    const resetTimer = {
      ...DEFAULT_TIMER_STATE,
      mode: t.mode,
      pomodoroWorkMinutes: t.pomodoroWorkMinutes,
      pomodoroBreakMinutes: t.pomodoroBreakMinutes,
    };
    setUserState((prev) => ({ ...prev, timer: resetTimer }));
    persistTimer(resetTimer);
    if (t.topicId) {
      recordActivity('timer', `Sayaç iptal edildi: ${getTopicTitle(t.topicId)}`);
    }
  }, [getTopicTitle, persistTimer, recordActivity]);

  // ================= ÇALIŞMA GÜNLÜĞÜ =================
  const addStudyLog = useCallback(
    (entry: Omit<StudyLogEntry, 'id' | 'createdAt'>) => {
      const newEntry: StudyLogEntry = {
        ...entry,
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      const currState = stateRef.current.userState;
      const nextLogs = [newEntry, ...currState.logs];
      const existingProg = currState.progress[entry.topicId] ?? createEmptyTopicProgress(entry.topicId);
      const nextStatus: TopicStatus =
        existingProg.status === 'not_started' ? 'in_progress' : existingProg.status;
      const nextProg: TopicProgress = {
        ...existingProg,
        status: nextStatus,
        totalStudySeconds: recomputeTopicStudySeconds(entry.topicId, nextLogs),
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        logs: nextLogs,
        progress: { ...prev.progress, [entry.topicId]: nextProg },
      }));

      if (activeUid) {
        runCloudTask(() => createStudyLogDoc(activeUid, newEntry));
      }
      persistProgressToCloud(nextProg);
      recordActivity(
        'log',
        `Çalışma kaydı eklendi: ${entry.topicTitle} (${formatDuration(entry.durationSeconds)}, ${entry.evaluation})`
      );
    },
    [activeUid, persistProgressToCloud, recordActivity, runCloudTask]
  );

  const updateStudyLog = useCallback(
    (id: string, patch: Partial<StudyLogEntry>) => {
      const currState = stateRef.current.userState;
      const target = currState.logs.find((l) => l.id === id);
      if (!target) return;
      const updatedLog: StudyLogEntry = { ...target, ...patch };
      const nextLogs = currState.logs.map((l) => (l.id === id ? updatedLog : l));
      const existingProg = currState.progress[target.topicId] ?? createEmptyTopicProgress(target.topicId);
      const nextProg: TopicProgress = {
        ...existingProg,
        totalStudySeconds: recomputeTopicStudySeconds(target.topicId, nextLogs),
        updatedAt: new Date().toISOString(),
      };

      setUserState((prev) => ({
        ...prev,
        logs: nextLogs,
        progress: { ...prev.progress, [target.topicId]: nextProg },
      }));

      if (activeUid) {
        runCloudTask(() => updateStudyLogDoc(activeUid, updatedLog));
      }
      persistProgressToCloud(nextProg);
    },
    [activeUid, persistProgressToCloud, runCloudTask]
  );

  const deleteStudyLog = useCallback(
    (id: string) => {
      const currState = stateRef.current.userState;
      const target = currState.logs.find((l) => l.id === id);
      const nextLogs = currState.logs.filter((l) => l.id !== id);
      let nextProg: TopicProgress | null = null;
      if (target && currState.progress[target.topicId]) {
        nextProg = {
          ...currState.progress[target.topicId],
          totalStudySeconds: recomputeTopicStudySeconds(target.topicId, nextLogs),
          updatedAt: new Date().toISOString(),
        };
      }

      setUserState((prev) => ({
        ...prev,
        logs: nextLogs,
        progress:
          target && nextProg ? { ...prev.progress, [target.topicId]: nextProg } : prev.progress,
      }));

      if (activeUid) {
        runCloudTask(() => deleteStudyLogDoc(activeUid, id));
      }
      if (nextProg) {
        persistProgressToCloud(nextProg);
      }
    },
    [activeUid, persistProgressToCloud, runCloudTask]
  );

  // ================= HAFTALIK PLAN =================
  const addWeeklyPlanItem = useCallback(
    (item: Omit<WeeklyPlanItem, 'id' | 'createdAt'>) => {
      const created: WeeklyPlanItem = {
        ...item,
        id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
      };
      setUserState((prev) => ({
        ...prev,
        weeklyPlans: [...prev.weeklyPlans, created],
      }));
      if (activeUid) {
        runCloudTask(() => createWeeklyPlanDoc(activeUid, created));
      }
      recordActivity('plan', `Plana görev eklendi: ${getTopicTitle(item.topicId)} (${item.plannedMinutes} dk)`);
    },
    [activeUid, getTopicTitle, recordActivity, runCloudTask]
  );

  const addWeeklyPlanBatch = useCallback(
    (items: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>) => {
      const now = Date.now();
      const created: WeeklyPlanItem[] = items.map((item, idx) => ({
        ...item,
        id: `plan-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
        createdAt: new Date().toISOString(),
      }));
      setUserState((prev) => ({
        ...prev,
        weeklyPlans: [...prev.weeklyPlans, ...created],
      }));
      if (activeUid && created.length > 0) {
        runCloudTask(async () => {
          for (const plan of created) {
            await createWeeklyPlanDoc(activeUid, plan);
          }
        });
      }
      if (created.length > 0) {
        recordActivity('plan', `Haftalık plana toplu ${created.length} görev eklendi`);
      }
    },
    [activeUid, recordActivity, runCloudTask]
  );

  const updateWeeklyPlanItem = useCallback(
    (id: string, patch: Partial<WeeklyPlanItem>) => {
      const currState = stateRef.current.userState;
      const target = currState.weeklyPlans.find((p) => p.id === id);
      if (!target) return;
      const updatedItem: WeeklyPlanItem = { ...target, ...patch };
      const nextPlans = currState.weeklyPlans.map((p) => (p.id === id ? updatedItem : p));

      let nextProg: TopicProgress | null = null;
      if (patch.completed === true) {
        const existing = currState.progress[target.topicId] ?? createEmptyTopicProgress(target.topicId);
        if (existing.status === 'not_started') {
          nextProg = {
            ...existing,
            status: 'in_progress',
            updatedAt: new Date().toISOString(),
          };
        }
      }

      setUserState((prev) => ({
        ...prev,
        weeklyPlans: nextPlans,
        progress: nextProg ? { ...prev.progress, [target.topicId]: nextProg } : prev.progress,
      }));

      if (activeUid) {
        runCloudTask(() => updateWeeklyPlanDoc(activeUid, updatedItem));
      }
      if (nextProg) {
        persistProgressToCloud(nextProg);
      }
      if (typeof patch.completed === 'boolean') {
        recordActivity(
          'plan',
          `Plan görevi ${patch.completed ? 'tamamlandı' : 'beklemeye alındı'}: ${getTopicTitle(target.topicId)}`
        );
      }
    },
    [activeUid, getTopicTitle, persistProgressToCloud, recordActivity, runCloudTask]
  );

  const movePlanItemToNextDay = useCallback(
    (id: string) => {
      const currState = stateRef.current.userState;
      const target = currState.weeklyPlans.find((p) => p.id === id);
      if (!target) return;
      const nextSlot = computeNextDaySlot(target.weekStart, target.dayIndex);
      const updatedItem: WeeklyPlanItem = {
        ...target,
        weekStart: nextSlot.weekStart,
        dayIndex: nextSlot.dayIndex,
      };
      setUserState((prev) => ({
        ...prev,
        weeklyPlans: prev.weeklyPlans.map((p) => (p.id === id ? updatedItem : p)),
      }));
      if (activeUid) {
        runCloudTask(() => updateWeeklyPlanDoc(activeUid, updatedItem));
      }
      recordActivity('plan', `Plan görevi sonraki güne ertelendi: ${getTopicTitle(target.topicId)}`);
    },
    [activeUid, getTopicTitle, recordActivity, runCloudTask]
  );

  const deleteWeeklyPlanItem = useCallback(
    (id: string) => {
      const target = stateRef.current.userState.weeklyPlans.find((p) => p.id === id);
      setUserState((prev) => ({
        ...prev,
        weeklyPlans: prev.weeklyPlans.filter((p) => p.id !== id),
      }));
      if (activeUid) {
        runCloudTask(() => deleteWeeklyPlanDoc(activeUid, id));
      }
      if (target) {
        recordActivity('plan', `Plan görevi silindi: ${getTopicTitle(target.topicId)}`);
      }
    },
    [activeUid, getTopicTitle, recordActivity, runCloudTask]
  );

  const setWeeklyDayConfig = useCallback(
    (weekStart: string, dayIndex: number, targetMinutes: number, note: string) => {
      const key = `${weekStart}_${dayIndex}`;
      const nextConfigs = {
        ...stateRef.current.userState.weeklyDayConfigs,
        [key]: { weekStart, dayIndex, targetMinutes, note },
      };
      setUserState((prev) => ({
        ...prev,
        weeklyDayConfigs: nextConfigs,
      }));
      if (activeUid) {
        runCloudTask(() => syncWorkspaceDayConfigs(activeUid, nextConfigs));
      }
      recordActivity('plan', `Gün notu/hedefi güncellendi (${addDaysISO(weekStart, dayIndex)}, ${targetMinutes} dk)`, `day:${key}`);
    },
    [activeUid, recordActivity, runCloudTask]
  );

  // ================= MÜFREDAT YÖNETİMİ =================
  const persistCurriculum = useCallback(
    (nextCurriculum: CurriculumData) => {
      if (activeUid) {
        runCloudTask(() => syncWorkspaceCurriculum(activeUid, nextCurriculum));
      }
    },
    [activeUid, runCloudTask]
  );

  const addSubject = useCallback(
    (pool: ExamPool, name: string, weightPercent?: number, description?: string) => {
      const curr = stateRef.current.curriculum;
      const newSubj: CurriculumSubject = {
        id: `subj-custom-${Date.now()}`,
        pool,
        name,
        description,
        weightPercent,
        isOfficialScope: false,
        isCustom: true,
        order: curr.subjects.filter((s) => s.pool === pool).length + 1,
      };
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        subjects: [...curr.subjects, newSubj],
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const updateSubject = useCallback(
    (subjectId: string, patch: Partial<CurriculumSubject>) => {
      const curr = stateRef.current.curriculum;
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        subjects: curr.subjects.map((s) => (s.id === subjectId ? { ...s, ...patch } : s)),
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const deleteSubject = useCallback(
    (subjectId: string) => {
      const curr = stateRef.current.curriculum;
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        subjects: curr.subjects.filter((s) => s.id !== subjectId),
        topics: curr.topics.filter((t) => t.subjectId !== subjectId),
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const addTopic = useCallback(
    (pool: ExamPool, subjectId: string, title: string, subtopicTitles: string[] = []) => {
      const curr = stateRef.current.curriculum;
      const newTopic: CurriculumTopic = {
        id: `top-custom-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        pool,
        subjectId,
        title,
        subtopics: subtopicTitles
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t, idx) => ({ id: `st-${Date.now()}-${idx}`, title: t })),
        isOfficialScope: false,
        isCustom: true,
        order: curr.topics.filter((t) => t.subjectId === subjectId).length + 1,
      };
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        topics: [...curr.topics, newTopic],
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const updateTopic = useCallback(
    (topicId: string, patch: Partial<CurriculumTopic>) => {
      const curr = stateRef.current.curriculum;
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        topics: curr.topics.map((t) => (t.id === topicId ? { ...t, ...patch } : t)),
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const moveTopic = useCallback(
    (topicId: string, targetPool: ExamPool, targetSubjectId: string) => {
      const curr = stateRef.current.curriculum;
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        topics: curr.topics.map((t) =>
          t.id === topicId ? { ...t, pool: targetPool, subjectId: targetSubjectId } : t
        ),
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const deleteTopic = useCallback(
    (topicId: string) => {
      const curr = stateRef.current.curriculum;
      const nextCurriculum: CurriculumData = {
        ...curr,
        lastUpdated: getTodayISO(),
        topics: curr.topics.filter((t) => t.id !== topicId),
      };
      setCurriculum(nextCurriculum);
      persistCurriculum(nextCurriculum);
    },
    [persistCurriculum]
  );

  const resetCurriculumToDefault = useCallback(() => {
    setCurriculum(INITIAL_CURRICULUM);
    persistCurriculum(INITIAL_CURRICULUM);
  }, [persistCurriculum]);

  // ================= YEDEKLEME =================
  const restoreBackup = useCallback(
    (payload: FullBackupPayload) => {
      const restoredState: UserAppState = {
        ...payload.userState,
        testRecords: Array.isArray(payload.userState.testRecords) ? payload.userState.testRecords : [],
        timer: {
          ...DEFAULT_TIMER_STATE,
          ...(payload.userState.timer ?? {}),
        },
      };
      setCurriculum(payload.curriculum);
      setUserState(restoredState);
      if (activeUid) {
        runCloudTask(() => overwriteCloudBackup(activeUid, restoredState, payload.curriculum));
      }
    },
    [activeUid, runCloudTask]
  );

  const addTopicNoteImage = useCallback(
    (item: TopicNoteImage) => {
      const next = [item, ...noteImagesRef.current.filter((x) => x.id !== item.id)];
      noteImagesRef.current = next;
      setNoteImages(next);
      void saveLocalNoteImage(item);
      if (activeUid && workspaceReadyRef.current && !noteImagesCloudBlocked) {
        void upsertTopicNoteImageDoc(activeUid, item, false).then((st) => {
          if (st === 'synced') syncedNoteImageIdsRef.current.add(item.id);
          else if (st === 'rules_missing') setNoteImagesCloudBlocked(true);
        });
      }
      recordActivity('note', `Not fotoğrafı eklendi: ${getTopicTitle(item.topicId)}`);
    },
    [activeUid, getTopicTitle, noteImagesCloudBlocked, recordActivity]
  );

  const updateTopicNoteImage = useCallback(
    (id: string, patch: Partial<TopicNoteImage>) => {
      const existing = noteImagesRef.current.find((img) => img.id === id);
      if (!existing) return;
      const updated: TopicNoteImage = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString(),
      };
      const next = noteImagesRef.current.map((img) => (img.id === id ? updated : img));
      noteImagesRef.current = next;
      setNoteImages(next);
      void saveLocalNoteImage(updated);
      if (activeUid && workspaceReadyRef.current && !noteImagesCloudBlocked) {
        const existsInCloud = syncedNoteImageIdsRef.current.has(id);
        void upsertTopicNoteImageDoc(activeUid, updated, existsInCloud).then((st) => {
          if (st === 'synced') syncedNoteImageIdsRef.current.add(id);
          else if (st === 'rules_missing') setNoteImagesCloudBlocked(true);
        });
      }
    },
    [activeUid, noteImagesCloudBlocked]
  );

  const deleteTopicNoteImage = useCallback(
    (id: string) => {
      const existing = noteImagesRef.current.find((img) => img.id === id);
      const next = noteImagesRef.current.filter((img) => img.id !== id);
      noteImagesRef.current = next;
      setNoteImages(next);
      void deleteLocalNoteImage(id);
      if (activeUid && workspaceReadyRef.current && !noteImagesCloudBlocked) {
        void deleteTopicNoteImageDoc(activeUid, id);
      }
      syncedNoteImageIdsRef.current.delete(id);
      if (existing) {
        recordActivity('note', `Not fotoğrafı silindi: ${getTopicTitle(existing.topicId)}`);
      }
    },
    [activeUid, getTopicTitle, noteImagesCloudBlocked, recordActivity]
  );

  const addCoachMemory = useCallback(
    (category: CoachMemoryCategory, content: string, source: 'ai' | 'user' = 'user'): CoachMemoryItem | null => {
      const clean = content.trim().slice(0, 240);
      if (!clean) return null;
      const normNew = clean.toLocaleLowerCase('tr-TR');
      const duplicate = coachMemoriesRef.current.find(
        (m) => m.content.trim().toLocaleLowerCase('tr-TR') === normNew
      );
      if (duplicate) return duplicate;

      const now = new Date().toISOString();
      const item: CoachMemoryItem = {
        id: `mem-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        category,
        content: clean,
        source,
        createdAt: now,
        updatedAt: now,
      };
      const next = [item, ...coachMemoriesRef.current].slice(0, 60);
      coachMemoriesRef.current = next;
      setCoachMemories(next);
      void saveLocalCoachMemory(item);
      return item;
    },
    []
  );

  const removeCoachMemory = useCallback((id: string) => {
    const next = coachMemoriesRef.current.filter((m) => m.id !== id);
    coachMemoriesRef.current = next;
    setCoachMemories(next);
    void deleteLocalCoachMemory(id);
  }, []);

  const clearCoachMemories = useCallback(() => {
    coachMemoriesRef.current = [];
    setCoachMemories([]);
    void clearAllCoachMemories();
  }, []);

  const addSolvedQuestion = useCallback((record: SolvedQuestionRecord) => {
    setSolvedQuestions((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);
    void saveLocalSolvedQuestion(record);
  }, []);

  const removeSolvedQuestion = useCallback((id: string) => {
    setSolvedQuestions((prev) => prev.filter((r) => r.id !== id));
    void deleteLocalSolvedQuestion(id);
  }, []);

  const clearSolvedQuestions = useCallback(() => {
    setSolvedQuestions([]);
    void clearAllSolvedQuestions();
  }, []);

  const clearAllUserData = useCallback(() => {
    const nextTimer = DEFAULT_TIMER_STATE;
    setUserState((prev) => ({
      ...prev,
      progress: {},
      logs: [],
      testRecords: [],
      weeklyPlans: [],
      weeklyDayConfigs: {},
      timer: nextTimer,
    }));
    setNoteImages([]);
    void clearAllLocalNoteImages();
    coachMemoriesRef.current = [];
    setCoachMemories([]);
    void clearAllCoachMemories();
    void clearAllCoachMessagesAndDigest();
    setSolvedQuestions([]);
    void clearAllSolvedQuestions();
    setRecentActivities([]);
    clearActivityLogStorage();
    if (activeUid) {
      runCloudTask(async () => {
        await clearCloudSubcollections(activeUid);
        await clearTopicNoteImagesCloud(activeUid);
        await syncWorkspaceDayConfigs(activeUid, {});
        await syncWorkspaceTimer(activeUid, nextTimer);
      });
    }
  }, [activeUid, runCloudTask]);

  return {
    curriculum,
    userState,
    recentActivities,
    noteImages,
    noteImagesCloudBlocked,
    coachMemories,
    solvedQuestions,
    recordActivity,
    getElapsedTimerSeconds,
    updateSettings,
    getTopicProgress,
    updateTopicStatus,
    cycleTopicStatus,
    toggleTopicReview,
    toggleEndOfDayReview,
    updateReviewDueDate,
    updateTopicNote,
    updateTopicAiContent,
    addTopicNoteImage,
    updateTopicNoteImage,
    deleteTopicNoteImage,
    addCoachMemory,
    removeCoachMemory,
    clearCoachMemories,
    addSolvedQuestion,
    removeSolvedQuestion,
    clearSolvedQuestions,
    appendTopicChatMessages,
    clearTopicChatHistory,
    toggleSubtopic,
    addTopicTestRecord,
    deleteTopicTestRecord,
    setTimerMode,
    setPomodoroPreset,
    switchPomodoroPhase,
    startTimer,
    pauseTimer,
    resumeTimer,
    addTimerLap,
    finishTimer,
    discardTimer,
    addStudyLog,
    updateStudyLog,
    deleteStudyLog,
    addWeeklyPlanItem,
    addWeeklyPlanBatch,
    updateWeeklyPlanItem,
    movePlanItemToNextDay,
    deleteWeeklyPlanItem,
    setWeeklyDayConfig,
    addSubject,
    updateSubject,
    deleteSubject,
    addTopic,
    updateTopic,
    moveTopic,
    deleteTopic,
    resetCurriculumToDefault,
    restoreBackup,
    clearAllUserData,
  };
}
