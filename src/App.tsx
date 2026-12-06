import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Bot,
  Cloud,
  CloudOff,
  CheckCircle2,
  CalendarDays,
  ListTodo,
  LineChart,
  Settings,
  BookOpen,
} from 'lucide-react';
import { NavTab } from './types';
import { useAppStore } from './hooks/useAppStore';
import { useFirebaseAuth } from './contexts/FirebaseContext';
import { Sidebar } from './components/Sidebar';
import { TopicDetailDrawer } from './components/TopicDetailDrawer';
import { AiCoachDrawer } from './components/AiCoachDrawer';
import { DashboardPage } from './pages/DashboardPage';
import { TopicPoolPage } from './pages/TopicPoolPage';
import { WeeklyPlannerPage } from './pages/WeeklyPlannerPage';
import { JournalAnalyticsPage, type SyncedPdfBridgeData } from './pages/JournalAnalyticsPage';
import { SettingsPage } from './pages/SettingsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PdfWorkspace } from './pdf/PdfWorkspace';
import { db as pdfDb } from './pdf/db/database';
import type { PdfMeta, StudyTest, TestAttempt } from './pdf/types/models';
import { addDaysISO, daysUntil, getMondayOfWeekISO, getTodayISO } from './utils/dateUtils';
import { calculateExamStats } from './utils/progressStats';

const UNIFIED_SYNCED_ATTEMPTS_KEY = 'etodos_unified_synced_attempts_v1';
const PDF_BRIDGE_STORAGE_KEY = 'ales_ags_pdf_bridge_v1';

function normalizeTurkishText(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

export function App() {
  const store = useAppStore();
  const { user, signInWithGoogle } = useFirebaseAuth();
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [aiCoachOpen, setAiCoachOpen] = useState(false);
  const [pdfFullscreen, setPdfFullscreen] = useState(false);
  const [pdfLiveSummary, setPdfLiveSummary] = useState<SyncedPdfBridgeData | null>(() => {
    try {
      const raw = localStorage.getItem(PDF_BRIDGE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SyncedPdfBridgeData) : null;
    } catch {
      return null;
    }
  });

  const storeRef = useRef(store);
  storeRef.current = store;

  const selectedTopic = selectedTopicId
    ? store.curriculum.topics.find((t) => t.id === selectedTopicId) ?? null
    : null;
  const selectedSubject = selectedTopic
    ? store.curriculum.subjects.find((s) => s.id === selectedTopic.subjectId) ?? null
    : null;
  const selectedProgress = selectedTopic ? store.getTopicProgress(selectedTopic.id) : null;

  const activeTimerTopic = store.userState.timer.topicId
    ? store.curriculum.topics.find((t) => t.id === store.userState.timer.topicId)
    : null;

  const todayISO = getTodayISO();
  const currentWeekStart = getMondayOfWeekISO();

  const stats = useMemo(
    () =>
      calculateExamStats(
        store.curriculum,
        store.userState.progress,
        store.userState.settings.oabtEnabled
      ),
    [store.curriculum, store.userState.progress, store.userState.settings.oabtEnabled]
  );

  const todayPendingCount = useMemo(
    () =>
      store.userState.weeklyPlans.filter(
        (p) => !p.completed && addDaysISO(p.weekStart, p.dayIndex) === todayISO
      ).length,
    [store.userState.weeklyPlans, todayISO]
  );

  const todayPlansForPdf = useMemo(() => {
    const topicById = new Map(store.curriculum.topics.map((t) => [t.id, t]));
    return store.userState.weeklyPlans
      .filter((p) => addDaysISO(p.weekStart, p.dayIndex) === todayISO)
      .map((p) => ({
        title: topicById.get(p.topicId)?.title ?? p.topicId,
        plannedMinutes: p.plannedMinutes,
        completed: p.completed,
      }));
  }, [store.curriculum.topics, store.userState.weeklyPlans, todayISO]);

  const weekPlanCount = useMemo(
    () => store.userState.weeklyPlans.filter((p) => p.weekStart === currentWeekStart).length,
    [store.userState.weeklyPlans, currentWeekStart]
  );

  const totalVisibleTopics = useMemo(() => {
    const visibleSubjectIds = new Set(
      store.curriculum.subjects
        .filter((s) => store.userState.settings.oabtEnabled || !s.isOabt)
        .map((s) => s.id)
    );
    return store.curriculum.topics.filter((t) => visibleSubjectIds.has(t.subjectId)).length;
  }, [store.curriculum, store.userState.settings.oabtEnabled]);

  const alesDays = daysUntil(store.userState.settings.alesDate);
  const agsDays = daysUntil(store.userState.settings.agsDate);

  const handleLaunchTimer = (topicId: string) => {
    store.startTimer(topicId);
    setSelectedTopicId(null);
    setActiveTab('dashboard');
  };

  const handlePdfDataSync = useCallback(
    ({ pdfs, tests, attempts }: { pdfs: PdfMeta[]; tests: StudyTest[]; attempts: TestAttempt[] }) => {
      const currentStore = storeRef.current;
      const activePdfs = pdfs.filter((p) => !p.deleted);
      const activeAttempts = attempts
        .filter((a) => !a.deleted)
        .sort((a, b) => b.completedAt - a.completedAt);

      const summary: SyncedPdfBridgeData = {
        activePdfCount: activePdfs.length,
        totalAttempts: activeAttempts.length,
        recentAttempts: activeAttempts.slice(0, 5).map((a) => {
          const test = tests.find((t) => t.id === a.testId);
          return {
            id: a.id,
            testTitle: test?.title || 'PDF Testi',
            subject: a.subject || test?.subject || 'Genel',
            correct: a.correctCount,
            wrong: a.wrongCount,
            blank: a.blankCount,
            net: a.netScore,
          };
        }),
        syncedAt: new Date().toISOString(),
      };

      setPdfLiveSummary(summary);
      try {
        localStorage.setItem(PDF_BRIDGE_STORAGE_KEY, JSON.stringify(summary));
      } catch {
        // ignore storage quota errors
      }

      if (activeAttempts.length === 0) return;

      const visibleSubjects = currentStore.curriculum.subjects.filter(
        (s) => currentStore.userState.settings.oabtEnabled || !s.isOabt
      );
      const visibleSubjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));
      const visibleTopics = currentStore.curriculum.topics.filter((t) =>
        visibleSubjectMap.has(t.subjectId)
      );
      if (visibleTopics.length === 0) return;

      let syncedIds: string[] = [];
      try {
        syncedIds = JSON.parse(localStorage.getItem(UNIFIED_SYNCED_ATTEMPTS_KEY) ?? '[]') as string[];
      } catch {
        syncedIds = [];
      }
      const syncedSet = new Set(syncedIds);
      const existingNotes = new Set(currentStore.userState.testRecords.map((r) => r.note));

      const branchKeywords: Array<[RegExp, string]> = [
        [/turkce|sozel|paragraf|dil bilgisi|anlam/, 'sozel'],
        [/matematik|sayisal|geometri|problem|temel kavram/, 'sayisal'],
        [/tarih|inkilap|ataturk/, 'tarih'],
        [/cografya/, 'cografya'],
        [/mevzuat|anayasa|vatandaslik|kanun/, 'mevzuat'],
        [/egitim|ogretim|gelisim|rehberlik/, 'egitim'],
      ];

      let addedAny = false;
      for (const att of [...activeAttempts].reverse()) {
        if (!att.id || syncedSet.has(att.id)) continue;

        const test = tests.find((t) => t.id === att.testId);
        const testTitle = test?.title || 'PDF Testi';
        const subjectLabel = att.subject || test?.subject || 'Genel';
        const noteText = `[PDF] ${subjectLabel} · ${testTitle} (${att.netScore} net) #${att.id.slice(0, 6)}`;
        const legacyNoteText = `[PDF] ${subjectLabel} · ${testTitle} (${att.netScore} net)`;

        if (existingNotes.has(noteText) || existingNotes.has(legacyNoteText)) {
          syncedSet.add(att.id);
          addedAny = true;
          continue;
        }

        const normText = normalizeTurkishText(`${subjectLabel} ${testTitle}`);
        const branchHint = branchKeywords.find(([re]) => re.test(normText))?.[1] ?? '';

        const matchedTopic =
          visibleTopics.find((t) => {
            const nt = normalizeTurkishText(t.title);
            const ns = normalizeTurkishText(visibleSubjectMap.get(t.subjectId)?.name ?? '');
            return (
              normText.includes(nt) ||
              (testTitle && nt.includes(normalizeTurkishText(testTitle))) ||
              (branchHint ? ns.includes(branchHint) : false)
            );
          }) ?? visibleTopics[0];

        if (matchedTopic) {
          const completedDate = new Date(att.completedAt || Date.now());
          const dateISO = Number.isNaN(completedDate.getTime())
            ? getTodayISO()
            : `${completedDate.getFullYear()}-${String(completedDate.getMonth() + 1).padStart(2, '0')}-${String(
                completedDate.getDate()
              ).padStart(2, '0')}`;

          currentStore.addTopicTestRecord({
            topicId: matchedTopic.id,
            date: dateISO,
            correct: Math.max(0, Number(att.correctCount) || 0),
            wrong: Math.max(0, Number(att.wrongCount) || 0),
            blank: Math.max(0, Number(att.blankCount) || 0),
            note: noteText,
          });
          syncedSet.add(att.id);
          addedAny = true;
        }
      }

      if (addedAny) {
        try {
          localStorage.setItem(
            UNIFIED_SYNCED_ATTEMPTS_KEY,
            JSON.stringify(Array.from(syncedSet).slice(-200))
          );
        } catch {
          // ignore
        }
      }
    },
    []
  );

  // Sync Dexie PDF stats once at boot so Gelişim & Testler reflects live counts immediately
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [rawPdfs, allTests, allAttempts] = await Promise.all([
          pdfDb.pdfs.toArray(),
          pdfDb.tests.toArray(),
          pdfDb.attempts.toArray(),
        ]);
        if (!cancelled) {
          handlePdfDataSync({
            pdfs: rawPdfs,
            tests: allTests,
            attempts: allAttempts,
          });
        }
      } catch {
        // Dexie may be unavailable in restricted contexts
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [handlePdfDataSync]);

  const isFullscreenPdfReader = activeTab === 'pdf' && pdfFullscreen;

  return (
    <div className="flex min-h-screen bg-[#f6f1e7] text-[#231f1b] dark:bg-[#151210] dark:text-[#f4ede3]">
      {!isFullscreenPdfReader && (
        <Sidebar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          theme={store.userState.settings.theme}
          onToggleTheme={() =>
            store.updateSettings({
              theme: store.userState.settings.theme === 'dark' ? 'light' : 'dark',
            })
          }
          onOpenAiCoach={() => setAiCoachOpen(true)}
          activeTimerTitle={activeTimerTopic?.title ?? null}
          activeTimerSeconds={store.getElapsedTimerSeconds()}
          isTimerRunning={store.userState.timer.isRunning}
          todayPendingCount={todayPendingCount}
          weekPlanCount={weekPlanCount}
          completedTopicsCount={stats.totalCompleted}
          totalTopicsCount={totalVisibleTopics}
          testRecordsCount={store.userState.testRecords.length}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Mobile App Header */}
        {!isFullscreenPdfReader && (
          <header
            className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-[#e4dac8] bg-[#f0e8d9]/95 px-3.5 py-2.5 backdrop-blur-sm lg:hidden dark:border-[#302923] dark:bg-[#191512]/95"
            style={{ paddingTop: 'max(0.625rem, env(safe-area-inset-top))' }}
          >
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl text-[#5a5147] active:bg-[#e5d9c4] dark:text-[#b5a99a] dark:active:bg-[#29231e]"
              aria-label="Menüyü aç"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="font-editorial truncate text-base font-bold tracking-tight">
              ALES + MEB-AGS
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <PWAInstallButton compact />
              <button
                type="button"
                onClick={() => (user ? setActiveTab('settings') : void signInWithGoogle())}
                aria-label={user ? 'Bulut senkronizasyonu aktif' : 'Google ile bulut senkronizasyonu başlat'}
                title={user ? 'Bulut Senkron Aktif' : 'Google ile Giriş Yap'}
                className={`flex h-9 w-9 items-center justify-center rounded-xl transition ${
                  user
                    ? 'bg-[#2d6a4f]/12 text-[#2d6a4f] dark:bg-[#52b788]/15 dark:text-[#52b788]'
                    : 'text-[#5a5147] active:bg-[#e5d9c4] dark:text-[#b5a99a] dark:active:bg-[#29231e]'
                }`}
              >
                {user ? <Cloud className="h-4 w-4" /> : <CloudOff className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setAiCoachOpen(true)}
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-[#b84a27] px-2.5 text-xs font-semibold text-[#fffdf8] transition active:scale-[0.98] dark:bg-[#e07a52] dark:text-[#151210] whitespace-nowrap shrink-0"
              >
                <Bot className="h-3.5 w-3.5" /> Koç
              </button>
            </div>
          </header>
        )}

        <main
          className={
            isFullscreenPdfReader
              ? 'min-w-0 flex-1'
              : 'mx-auto w-full max-w-6xl min-w-0 flex-1 px-3.5 pt-4 pb-24 sm:p-6 lg:p-8'
          }
        >
          {activeTab === 'dashboard' && (
            <DashboardPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              logs={store.userState.logs}
              testRecords={store.userState.testRecords}
              weeklyPlans={store.userState.weeklyPlans}
              settings={store.userState.settings}
              alesDays={alesDays}
              agsDays={agsDays}
              alesPercent={stats.alesPercent}
              agsPercent={stats.agsWeightedPercent}
              timer={store.userState.timer}
              elapsedSeconds={store.getElapsedTimerSeconds()}
              onSetTimerMode={store.setTimerMode}
              onSetPomodoroPreset={store.setPomodoroPreset}
              onSwitchPomodoroPhase={store.switchPomodoroPhase}
              onStartTimer={store.startTimer}
              onPauseTimer={store.pauseTimer}
              onResumeTimer={store.resumeTimer}
              onAddTimerLap={store.addTimerLap}
              onFinishTimer={store.finishTimer}
              onDiscardTimer={store.discardTimer}
              onAddPlanItem={store.addWeeklyPlanItem}
              onMovePlanItemNextDay={store.movePlanItemToNextDay}
              onDeletePlanItem={store.deleteWeeklyPlanItem}
              onTogglePlanCompleted={(id, completed) =>
                store.updateWeeklyPlanItem(id, { completed })
              }
              onToggleEndOfDayReview={store.toggleEndOfDayReview}
              onToggleWeeklyReview={store.toggleTopicReview}
              onSelectTopic={(t) => setSelectedTopicId(t.id)}
              onNavigateTab={setActiveTab}
              onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
            />
          )}

          {activeTab === 'curriculum' && (
            <TopicPoolPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              testRecords={store.userState.testRecords}
              settings={store.userState.settings}
              onSelectTopic={(t) => setSelectedTopicId(t.id)}
              onCycleTopicStatus={store.cycleTopicStatus}
              onStartTimer={handleLaunchTimer}
              onUpdateSettings={store.updateSettings}
              onAddSubject={store.addSubject}
              onUpdateSubject={store.updateSubject}
              onDeleteSubject={store.deleteSubject}
              onAddTopic={store.addTopic}
              onUpdateTopic={store.updateTopic}
              onMoveTopic={store.moveTopic}
              onDeleteTopic={store.deleteTopic}
            />
          )}

          {activeTab === 'planner' && (
            <WeeklyPlannerPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              logs={store.userState.logs}
              testRecords={store.userState.testRecords}
              weeklyPlans={store.userState.weeklyPlans}
              weeklyDayConfigs={store.userState.weeklyDayConfigs}
              recentActivities={store.recentActivities}
              timer={store.userState.timer}
              elapsedTimerSeconds={store.getElapsedTimerSeconds()}
              settings={store.userState.settings}
              onAddPlanItem={store.addWeeklyPlanItem}
              onAddPlanBatch={store.addWeeklyPlanBatch}
              onUpdatePlanItem={store.updateWeeklyPlanItem}
              onMovePlanItemNextDay={store.movePlanItemToNextDay}
              onDeletePlanItem={store.deleteWeeklyPlanItem}
              onSetDayConfig={store.setWeeklyDayConfig}
              onStartTimer={handleLaunchTimer}
              onSelectTopic={(t) => setSelectedTopicId(t.id)}
              onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
            />
          )}

          {activeTab === 'pdf' && (
            <PdfWorkspace
              theme={store.userState.settings.theme}
              onChangeTheme={(nextTheme) => store.updateSettings({ theme: nextTheme })}
              onReaderFullscreenChange={setPdfFullscreen}
              onPdfDataSync={handlePdfDataSync}
              kokpitTodayPlans={todayPlansForPdf}
              onNavigateToKokpitJournal={() => setActiveTab('journal')}
            />
          )}

          {activeTab === 'journal' && (
            <JournalAnalyticsPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              logs={store.userState.logs}
              testRecords={store.userState.testRecords}
              settings={store.userState.settings}
              onAddLog={store.addStudyLog}
              onUpdateLog={store.updateStudyLog}
              onDeleteLog={store.deleteStudyLog}
              onAddTestRecord={store.addTopicTestRecord}
              onDeleteTestRecord={store.deleteTopicTestRecord}
              onSelectTopic={(t) => setSelectedTopicId(t.id)}
              onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
              pdfStats={pdfLiveSummary}
              onOpenPdfTab={() => setActiveTab('pdf')}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsPage
              curriculum={store.curriculum}
              userState={store.userState}
              onUpdateSettings={store.updateSettings}
              onRestoreBackup={store.restoreBackup}
              onResetCurriculum={store.resetCurriculumToDefault}
              onClearUserData={store.clearAllUserData}
            />
          )}
        </main>
      </div>

      <TopicDetailDrawer
        topic={selectedTopic}
        subject={selectedSubject}
        progress={selectedProgress}
        testRecords={store.userState.testRecords}
        settings={store.userState.settings}
        isTimerActiveHere={store.userState.timer.topicId === selectedTopic?.id}
        onClose={() => setSelectedTopicId(null)}
        onUpdateStatus={store.updateTopicStatus}
        onToggleReview={store.toggleTopicReview}
        onToggleEndOfDayReview={store.toggleEndOfDayReview}
        onUpdateReviewDate={store.updateReviewDueDate}
        onToggleSubtopic={store.toggleSubtopic}
        onUpdateNote={store.updateTopicNote}
        onAppendChatMessages={store.appendTopicChatMessages}
        onClearChatHistory={store.clearTopicChatHistory}
        onAddTestRecord={store.addTopicTestRecord}
        onDeleteTestRecord={store.deleteTopicTestRecord}
        onStartTimer={handleLaunchTimer}
        onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
      />

      <AiCoachDrawer
        open={aiCoachOpen}
        onClose={() => setAiCoachOpen(false)}
        curriculum={store.curriculum}
        progressMap={store.userState.progress}
        logs={store.userState.logs}
        testRecords={store.userState.testRecords}
        weeklyPlans={store.userState.weeklyPlans}
        onAddPlanBatch={store.addWeeklyPlanBatch}
        weeklyDayConfigs={store.userState.weeklyDayConfigs}
        recentActivities={store.recentActivities}
        timer={store.userState.timer}
        elapsedTimerSeconds={store.getElapsedTimerSeconds()}
        settings={store.userState.settings}
        onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
      />
      <OfflineIndicator />

      {/* Native Android / Mobile Bottom Navigation Bar */}
      {!isFullscreenPdfReader && (
        <nav
          aria-label="Mobil alt menü"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e4dac8] bg-[#f0e8d9]/96 backdrop-blur-sm lg:hidden dark:border-[#302923] dark:bg-[#191512]/96"
          style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto grid max-w-lg grid-cols-6 px-1 pt-1.5">
            {(
              [
                { id: 'dashboard', label: 'Bugün', icon: CheckCircle2, badge: todayPendingCount },
                { id: 'planner', label: 'Takvim', icon: CalendarDays, badge: 0 },
                { id: 'curriculum', label: 'Müfredat', icon: ListTodo, badge: 0 },
                { id: 'pdf', label: 'PDF', icon: BookOpen, badge: 0 },
                { id: 'journal', label: 'Gelişim', icon: LineChart, badge: 0 },
                { id: 'settings', label: 'Ayarlar', icon: Settings, badge: 0 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative flex min-h-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 text-[10px] font-semibold transition active:scale-95 ${
                    active
                      ? 'text-[#b84a27] dark:text-[#e07a52]'
                      : 'text-[#6c6358] dark:text-[#a69b8d]'
                  }`}
                >
                  <span
                    className={`flex h-7 w-10 items-center justify-center rounded-full transition-colors ${
                      active ? 'bg-[#b84a27]/12 dark:bg-[#e07a52]/16' : ''
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="font-mono-tech tabular-nums absolute top-1 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#b84a27] px-1 text-[9px] font-bold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
}

export default App;
