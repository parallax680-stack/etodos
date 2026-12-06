import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  db,
  DEFAULT_SETTINGS,
  enqueueSync,
  getOrInitSettings,
  onLocalMutation,
  requestPersistentStorage,
  seedInitialDemoDataIfEmpty,
  updateSettings,
} from './db/database';
import { auth, signInWithGoogle, signOutUser } from './firebase/firebase';
import {
  formatSyncError,
  pushQueuedChangesToCloud,
  resetSyncSessionCache,
  runFullSync,
  type SyncStateSnapshot,
} from './firebase/syncService';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import type {
  AppRoute,
  PdfMeta,
  StudyDay,
  StudyTest,
  TestAttempt,
  ThemeMode,
  UserSettings,
  WrongQuestion,
} from './types/models';
import { AddPdfModal } from './components/AddPdfModal';
import { AiSearchModeModal } from './components/AiSearchModeModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LibraryView } from './components/LibraryView';
import { NavigationShell } from './components/NavigationShell';
import { PdfReaderView } from './components/PdfReaderView';
import { SettingsView } from './components/SettingsView';
import { StatsView } from './components/StatsView';
import { WrongNotebookView } from './components/WrongNotebookView';

export interface PdfWorkspaceProps {
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
  onReaderFullscreenChange?: (isFullscreen: boolean) => void;
  onPdfDataSync?: (payload: { pdfs: PdfMeta[]; tests: StudyTest[]; attempts: TestAttempt[] }) => void;
  kokpitTodayPlans?: Array<{ title: string; plannedMinutes: number; completed: boolean }>;
  onNavigateToKokpitJournal?: () => void;
}

const PdfWorkspaceInner: React.FC<PdfWorkspaceProps> = ({
  theme,
  onChangeTheme,
  onReaderFullscreenChange,
  onPdfDataSync,
  kokpitTodayPlans,
  onNavigateToKokpitJournal,
}) => {
  const isOnline = useOnlineStatus();

  const [ready, setReady] = useState(false);
  const [route, setRoute] = useState<AppRoute>('home');
  const [user, setUser] = useState<User | null>(null);

  const [pdfs, setPdfs] = useState<PdfMeta[]>([]);
  const [tests, setTests] = useState<StudyTest[]>([]);
  const [attempts, setAttempts] = useState<TestAttempt[]>([]);
  const [wrongQuestions, setWrongQuestions] = useState<WrongQuestion[]>([]);
  const [studyDays, setStudyDays] = useState<StudyDay[]>([]);
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);

  const [activePdfId, setActivePdfId] = useState<string | null>(null);
  const [readerInitialPage, setReaderInitialPage] = useState<number | undefined>(undefined);
  const [readerInitialTestId, setReaderInitialTestId] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isAiModeOpen, setIsAiModeOpen] = useState(false);
  const [targetMissingPdf, setTargetMissingPdf] = useState<PdfMeta | null>(null);

  const [syncState, setSyncState] = useState<SyncStateSnapshot>({
    status: 'idle',
    pendingCount: 0,
    lastSyncedAt: null,
    errorMessage: null,
  });
  const debounceTimerRef = useRef<number | null>(null);
  const onPdfDataSyncRef = useRef(onPdfDataSync);
  onPdfDataSyncRef.current = onPdfDataSync;

  const loadAllLocalData = useCallback(async () => {
    const [rawPdfs, blobs, allTests, allAttempts, allWrongs, allDays, prefs, queueCount] =
      await Promise.all([
        db.pdfs.toArray(),
        db.pdfBlobs.toArray(),
        db.tests.toArray(),
        db.attempts.toArray(),
        db.wrongQuestions.toArray(),
        db.studyDays.toArray(),
        getOrInitSettings(),
        db.syncQueue.count(),
      ]);

    const localShaSet = new Set(blobs.map((b) => b.sha256));
    const enrichedPdfs = rawPdfs.map((p) => ({
      ...p,
      hasLocalFile: localShaSet.has(p.sha256),
    }));

    setPdfs(enrichedPdfs);
    setTests(allTests);
    setAttempts(allAttempts);
    setWrongQuestions(allWrongs);
    setStudyDays(allDays);
    setSettings(prefs);
    setSyncState((prev) => ({ ...prev, pendingCount: queueCount }));
    onPdfDataSyncRef.current?.({
      pdfs: enrichedPdfs,
      tests: allTests,
      attempts: allAttempts,
    });
  }, []);

  useEffect(() => {
    void (async () => {
      await requestPersistentStorage();
      await seedInitialDemoDataIfEmpty();
      await loadAllLocalData();
      setReady(true);
    })();
  }, [loadAllLocalData]);

  const performFullSync = useCallback(async () => {
    if (!auth.currentUser || !navigator.onLine) return;
    setSyncState((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
    try {
      await runFullSync();
      await loadAllLocalData();
      const remaining = await db.syncQueue.count();
      setSyncState({
        status: 'synced',
        pendingCount: remaining,
        lastSyncedAt: Date.now(),
        errorMessage: null,
      });
    } catch (err) {
      const remaining = await db.syncQueue.count();
      setSyncState((prev) => ({
        ...prev,
        status: 'error',
        pendingCount: remaining,
        errorMessage: formatSyncError(err),
      }));
    }
  }, [loadAllLocalData]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (!nextUser) {
        resetSyncSessionCache();
      }
      setUser(nextUser);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = onLocalMutation(() => {
      void db.syncQueue.count().then((count) => {
        setSyncState((prev) => ({ ...prev, pendingCount: count }));
      });
      if (!auth.currentUser || !navigator.onLine) return;
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      debounceTimerRef.current = window.setTimeout(async () => {
        try {
          setSyncState((prev) => ({ ...prev, status: 'syncing', errorMessage: null }));
          await pushQueuedChangesToCloud();
          const remaining = await db.syncQueue.count();
          setSyncState({
            status: 'synced',
            pendingCount: remaining,
            lastSyncedAt: Date.now(),
            errorMessage: null,
          });
        } catch (err) {
          const remaining = await db.syncQueue.count();
          setSyncState((prev) => ({
            ...prev,
            status: 'error',
            pendingCount: remaining,
            errorMessage: formatSyncError(err),
          }));
        }
      }, 4000);
    });
    return () => {
      unsub();
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isOnline && user) {
      void performFullSync();
    }
  }, [isOnline, user, performFullSync]);

  const activePdf = pdfs.find((p) => p.id === activePdfId) ?? null;
  const isReaderFullscreen = route === 'reader' && Boolean(activePdf);

  useEffect(() => {
    onReaderFullscreenChange?.(isReaderFullscreen);
  }, [isReaderFullscreen, onReaderFullscreenChange]);

  useEffect(() => {
    return () => {
      onReaderFullscreenChange?.(false);
    };
  }, [onReaderFullscreenChange]);

  const handleOpenPdf = (pdf: PdfMeta, page?: number, openTestId?: string) => {
    if (!pdf.hasLocalFile) {
      setTargetMissingPdf(pdf);
      setIsAddModalOpen(true);
      return;
    }
    setActivePdfId(pdf.id);
    setReaderInitialPage(page ?? pdf.lastPage ?? 1);
    setReaderInitialTestId(openTestId ?? null);
    setRoute('reader');
  };

  const handleJumpToTopic = (topicPdfId: string, topicPage: number) => {
    const target = pdfs.find((p) => !p.deleted && p.id === topicPdfId);
    if (!target) return;
    handleOpenPdf(target, topicPage);
  };

  const handleDeletePdf = async (pdf: PdfMeta) => {
    const now = Date.now();
    await db.pdfs.put({
      ...pdf,
      deleted: true,
      clientUpdatedAt: now,
    });
    const pdfTests = await db.tests.where('pdfId').equals(pdf.id).toArray();
    for (const t of pdfTests) {
      if (!t.deleted) {
        await db.tests.put({ ...t, deleted: true, clientUpdatedAt: now });
        await enqueueSync('tests', t.id);
      }
    }
    const pdfAttempts = await db.attempts.where('pdfId').equals(pdf.id).toArray();
    for (const att of pdfAttempts) {
      if (!att.deleted) {
        await db.attempts.put({ ...att, deleted: true, clientUpdatedAt: now });
        await enqueueSync('attempts', att.id);
      }
    }
    const remainingSameSha = await db.pdfs
      .where('sha256')
      .equals(pdf.sha256)
      .filter((item) => !item.deleted && item.id !== pdf.id)
      .count();
    if (remainingSameSha === 0) {
      await db.pdfBlobs.delete(pdf.sha256);
    }
    await enqueueSync('pdfs', pdf.id);
    await loadAllLocalData();
  };

  const handleDeleteTest = async (testToDelete: StudyTest) => {
    const now = Date.now();
    await db.tests.put({
      ...testToDelete,
      deleted: true,
      clientUpdatedAt: now,
    });
    await enqueueSync('tests', testToDelete.id);

    const relatedAttempts = await db.attempts.where('testId').equals(testToDelete.id).toArray();
    for (const att of relatedAttempts) {
      if (!att.deleted) {
        await db.attempts.put({ ...att, deleted: true, clientUpdatedAt: now });
        await enqueueSync('attempts', att.id);
      }
    }
    await loadAllLocalData();
  };

  const handleUpdateSettings = async (patch: Partial<Omit<UserSettings, 'id'>>) => {
    const next = await updateSettings(patch);
    setSettings(next);
  };

  const unlearnedWrongCount = wrongQuestions.filter((w) => !w.deleted && !w.learned).length;

  if (!ready) {
    return (
      <div className="flex min-h-[320px] items-center justify-center text-sm text-[#6c6358] dark:text-[#a69b8d]">
        ÇalışmaDefteri hazırlanıyor...
      </div>
    );
  }

  return (
    <>
      {isReaderFullscreen && activePdf ? (
        <PdfReaderView
          key={`${activePdf.id}_${readerInitialPage ?? 1}_${readerInitialTestId ?? ''}`}
          pdf={activePdf}
          allPdfs={pdfs}
          tests={tests}
          attempts={attempts}
          initialPage={readerInitialPage}
          initialTestId={readerInitialTestId}
          wrongPerRight={settings.wrongPerRight}
          onBack={() => {
            setRoute('home');
            void loadAllLocalData();
          }}
          onJumpToTopic={handleJumpToTopic}
          onDataChanged={() => loadAllLocalData()}
        />
      ) : (
        <NavigationShell
          activeRoute={route}
          onNavigate={(next) => setRoute(next)}
          onOpenAddPdf={() => {
            setTargetMissingPdf(null);
            setIsAddModalOpen(true);
          }}
          onOpenAiMode={() => setIsAiModeOpen(true)}
          wrongCount={unlearnedWrongCount}
        >
          {route === 'home' && (
            <LibraryView
              user={user}
              pdfs={pdfs}
              tests={tests}
              attempts={attempts}
              onOpenPdf={handleOpenPdf}
              onAttachMissingFile={(missing) => {
                setTargetMissingPdf(missing);
                setIsAddModalOpen(true);
              }}
              onDeletePdf={(p) => void handleDeletePdf(p)}
              onDeleteTest={(t) => void handleDeleteTest(t)}
              onOpenAddPdf={() => {
                setTargetMissingPdf(null);
                setIsAddModalOpen(true);
              }}
              kokpitTodayPlans={kokpitTodayPlans}
              onOpenKokpitJournal={onNavigateToKokpitJournal}
            />
          )}

          {route === 'wrong-notebook' && (
            <WrongNotebookView
              wrongQuestions={wrongQuestions}
              pdfs={pdfs}
              tests={tests}
              onOpenPdfAtPage={(pdf, page) => handleOpenPdf(pdf, page)}
              onJumpToTopic={handleJumpToTopic}
              onAttachMissingFile={(missing) => {
                setTargetMissingPdf(missing);
                setIsAddModalOpen(true);
              }}
              onDataChanged={() => void loadAllLocalData()}
            />
          )}

          {route === 'stats' && (
            <StatsView
              studyDays={studyDays}
              attempts={attempts}
              pdfs={pdfs}
              dailyGoalMinutes={settings.dailyGoalMinutes}
            />
          )}

          {route === 'settings' && (
            <SettingsView
              user={user}
              settings={settings}
              theme={theme}
              syncState={syncState}
              isOnline={isOnline}
              onSignIn={async () => {
                await signInWithGoogle();
              }}
              onSignOut={async () => {
                await signOutUser();
              }}
              onSyncNow={performFullSync}
              onUpdateSettings={handleUpdateSettings}
              onChangeTheme={onChangeTheme}
            />
          )}
        </NavigationShell>
      )}

      <AddPdfModal
        isOpen={isAddModalOpen}
        targetMissingPdf={targetMissingPdf}
        onClose={() => {
          setIsAddModalOpen(false);
          setTargetMissingPdf(null);
        }}
        onAdded={async () => {
          await loadAllLocalData();
        }}
      />

      <AiSearchModeModal
        isOpen={isAiModeOpen}
        onClose={() => setIsAiModeOpen(false)}
      />
    </>
  );
};

export const PdfWorkspace: React.FC<PdfWorkspaceProps> = (props) => {
  return (
    <ErrorBoundary>
      <PdfWorkspaceInner {...props} />
    </ErrorBoundary>
  );
};
