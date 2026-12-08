import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  CheckCircle2,
  LineChart,
  ListTodo,
  Settings,
  Sparkles,
} from 'lucide-react';
import { NavTab, PdfWorkspaceSnapshot } from './types';
import { useAppStore } from './hooks/useAppStore';
import { loadLocalPdfWorkspaceSnapshot } from './services/pdfSnapshotService';
import { Sidebar } from './components/Sidebar';
import { TopUtilityBar } from './components/TopUtilityBar';
import { FloatingFocusDock } from './components/FloatingFocusDock';
import { FocusStudioModal } from './components/FocusStudioModal';
import { TopicDetailDrawer } from './components/TopicDetailDrawer';
import { AiCoachDrawer } from './components/AiCoachDrawer';
import { AiCoachSurface } from './components/AiCoachSurface';
import { DashboardPage } from './pages/DashboardPage';
import { TopicPoolPage } from './pages/TopicPoolPage';
import { WeeklyPlannerPage } from './pages/WeeklyPlannerPage';
import { JournalAnalyticsPage, type SyncedPdfBridgeData } from './pages/JournalAnalyticsPage';
import { SettingsPage } from './pages/SettingsPage';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PdfWorkspace } from './pdf/PdfWorkspace';
import { db as pdfDb } from './pdf/db/database';
import type { PdfMeta, StudyTest, TestAttempt } from './pdf/types/models';
import { addDaysISO, daysUntil, formatTurkishDateLong, getMondayOfWeekISO, getTodayISO } from './utils/dateUtils';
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
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aiCoachOpen, setAiCoachOpen] = useState(false);
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<string | null>(null);
  const [focusStudioOpen, setFocusStudioOpen] = useState(false);
  const [pdfFullscreen, setPdfFullscreen] = useState(false);
  const [pdfWorkspaceSnapshot, setPdfWorkspaceSnapshot] = useState<PdfWorkspaceSnapshot | null>(null);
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

  const todayStudiedSeconds = useMemo(() => {
    const logged = store.userState.logs
      .filter((l) => l.date === todayISO)
      .reduce((acc, l) => acc + l.durationSeconds, 0);
    return logged + (store.userState.timer.topicId ? store.getElapsedTimerSeconds() : 0);
  }, [store.userState.logs, store.userState.timer.topicId, store, todayISO]);

  const dailyCompletionRatio = Math.min(
    1,
    todayStudiedSeconds / Math.max(1, store.userState.settings.dailyTargetMinutes * 60)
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

  const noteImageCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const img of store.noteImages) {
      counts[img.topicId] = (counts[img.topicId] ?? 0) + 1;
    }
    return counts;
  }, [store.noteImages]);

  const alesDays = daysUntil(store.userState.settings.alesDate);
  const agsDays = daysUntil(store.userState.settings.agsDate);

  const handleLaunchTimer = (topicId: string) => {
    store.startTimer(topicId);
    setSelectedTopicId(null);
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
      void loadLocalPdfWorkspaceSnapshot().then((snap) => {
        if (snap) setPdfWorkspaceSnapshot(snap);
      });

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

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [rawPdfs, allTests, allAttempts, fullSnap] = await Promise.all([
          pdfDb.pdfs.toArray(),
          pdfDb.tests.toArray(),
          pdfDb.attempts.toArray(),
          loadLocalPdfWorkspaceSnapshot(),
        ]);
        if (!cancelled) {
          if (fullSnap) setPdfWorkspaceSnapshot(fullSnap);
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
  }, [handlePdfDataSync, activeTab, aiCoachOpen]);

  const isFullscreenPdfReader = activeTab === 'pdf' && pdfFullscreen;

  const topBarTitle = useMemo(() => {
    switch (activeTab) {
      case 'dashboard':
        return formatTurkishDateLong(todayISO);
      case 'planner':
        return 'Haftalık Akış';
      case 'ai_coach':
        return 'Koçum AI';
      case 'curriculum':
        return 'Yol Haritası';
      case 'pdf':
        return 'Soru & PDF';
      case 'journal':
        return 'Performans Raporları';
      case 'settings':
        return 'Koç Ayarları';
    }
  }, [activeTab, todayISO]);

  return (
    <div className="flex min-h-screen bg-[var(--surface)] text-[var(--ink)]">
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
          todayPendingCount={todayPendingCount}
          weekPlanCount={weekPlanCount}
          completedTopicsCount={stats.totalCompleted}
          totalTopicsCount={totalVisibleTopics}
          testRecordsCount={store.userState.testRecords.length}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={() => setSidebarCollapsed((c) => !c)}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        {!isFullscreenPdfReader && (
          <TopUtilityBar
            activeTab={activeTab}
            title={topBarTitle}
            curriculum={store.curriculum}
            oabtEnabled={store.userState.settings.oabtEnabled}
            alesDays={alesDays}
            agsDays={agsDays}
            activeTimerTitle={activeTimerTopic?.title ?? null}
            activeTimerSeconds={store.getElapsedTimerSeconds()}
            isTimerRunning={store.userState.timer.isRunning}
            onSelectTab={setActiveTab}
            onSelectTopic={(id) => setSelectedTopicId(id)}
            onStartQuickFocus={() => setFocusStudioOpen(true)}
            onOpenAiDrawer={() => setAiCoachOpen(true)}
            onOpenMobileMenu={() => setMobileMenuOpen(true)}
          />
        )}

        <main
          className={
            isFullscreenPdfReader
              ? 'min-w-0 flex-1'
              : 'mx-auto w-full max-w-[1260px] min-w-0 flex-1 px-4 pt-5 pb-36 sm:px-6 lg:px-8 lg:pt-6 lg:pb-24'
          }
        >
          {activeTab === 'dashboard' && (
            <DashboardPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              logs={store.userState.logs}
              testRecords={store.userState.testRecords}
              weeklyPlans={store.userState.weeklyPlans}
              weeklyDayConfigs={store.userState.weeklyDayConfigs}
              recentActivities={store.recentActivities}
              noteImages={store.noteImages}
              pdfWorkspace={pdfWorkspaceSnapshot}
              coachMemories={store.coachMemories}
              settings={store.userState.settings}
              alesDays={alesDays}
              agsDays={agsDays}
              alesPercent={stats.alesPercent}
              agsPercent={stats.agsWeightedPercent}
              timer={store.userState.timer}
              elapsedSeconds={store.getElapsedTimerSeconds()}
              onStartTimer={handleLaunchTimer}
              onAddPlanItem={store.addWeeklyPlanItem}
              onUpdatePlanItem={store.updateWeeklyPlanItem}
              onMovePlanItemNextDay={store.movePlanItemToNextDay}
              onDeletePlanItem={store.deleteWeeklyPlanItem}
              onTogglePlanCompleted={(id, completed) =>
                store.updateWeeklyPlanItem(id, { completed })
              }
              onToggleEndOfDayReview={store.toggleEndOfDayReview}
              onToggleWeeklyReview={store.toggleTopicReview}
              onSelectTopic={(t) => setSelectedTopicId(t.id)}
              onNavigateTab={setActiveTab}
              onLaunchCoachPrompt={(prompt) => {
                setPendingCoachPrompt(prompt);
                setActiveTab('ai_coach');
              }}
              onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
            />
          )}

          {activeTab === 'ai_coach' && (
            <AiCoachSurface
              variant="page"
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              logs={store.userState.logs}
              testRecords={store.userState.testRecords}
              weeklyPlans={store.userState.weeklyPlans}
              onAddPlanBatch={store.addWeeklyPlanBatch}
              weeklyDayConfigs={store.userState.weeklyDayConfigs}
              recentActivities={store.recentActivities}
              noteImages={store.noteImages}
              pdfWorkspace={pdfWorkspaceSnapshot}
              coachMemories={store.coachMemories}
              solvedQuestions={store.solvedQuestions}
              onAddCoachMemory={store.addCoachMemory}
              onRemoveCoachMemory={store.removeCoachMemory}
              onClearCoachMemories={store.clearCoachMemories}
              pendingPrompt={pendingCoachPrompt}
              onConsumePendingPrompt={() => setPendingCoachPrompt(null)}
              timer={store.userState.timer}
              elapsedTimerSeconds={store.getElapsedTimerSeconds()}
              settings={store.userState.settings}
              onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
            />
          )}

          {activeTab === 'curriculum' && (
            <TopicPoolPage
              curriculum={store.curriculum}
              progressMap={store.userState.progress}
              testRecords={store.userState.testRecords}
              noteImageCounts={noteImageCounts}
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
              noteImages={store.noteImages}
              pdfWorkspace={pdfWorkspaceSnapshot}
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
              onStartTimer={handleLaunchTimer}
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

      {/* Meyalab Morphing Floating Bottom Focus Dock */}
      {!isFullscreenPdfReader && activeTab !== 'ai_coach' && (
        <FloatingFocusDock
          curriculum={store.curriculum}
          progressMap={store.userState.progress}
          oabtEnabled={store.userState.settings.oabtEnabled}
          timer={store.userState.timer}
          elapsedSeconds={store.getElapsedTimerSeconds()}
          onSetMode={store.setTimerMode}
          onSetPomodoroPreset={store.setPomodoroPreset}
          onSwitchPomodoroPhase={store.switchPomodoroPhase}
          onStartTimer={store.startTimer}
          onPauseTimer={store.pauseTimer}
          onResumeTimer={store.resumeTimer}
          onAddLap={store.addTimerLap}
          onFinishTimer={store.finishTimer}
          onDiscardTimer={store.discardTimer}
          onOpen3DStudio={() => setFocusStudioOpen(true)}
        />
      )}

      {/* On-Demand 3D Owl Focus Studio Modal */}
      <FocusStudioModal
        open={focusStudioOpen}
        onClose={() => setFocusStudioOpen(false)}
        curriculum={store.curriculum}
        progressMap={store.userState.progress}
        oabtEnabled={store.userState.settings.oabtEnabled}
        timer={store.userState.timer}
        elapsedSeconds={store.getElapsedTimerSeconds()}
        dailyCompletionRatio={dailyCompletionRatio}
        theme={store.userState.settings.theme}
        onSetMode={store.setTimerMode}
        onSetPomodoroPreset={store.setPomodoroPreset}
        onSwitchPomodoroPhase={store.switchPomodoroPhase}
        onStartTimer={store.startTimer}
        onPauseTimer={store.pauseTimer}
        onResumeTimer={store.resumeTimer}
        onAddLap={store.addTimerLap}
        onFinishTimer={store.finishTimer}
        onDiscardTimer={store.discardTimer}
      />

      <TopicDetailDrawer
        topic={selectedTopic}
        subject={selectedSubject}
        progress={selectedProgress}
        testRecords={store.userState.testRecords}
        noteImages={store.noteImages}
        cloudRulesMissing={store.noteImagesCloudBlocked}
        settings={store.userState.settings}
        isTimerActiveHere={store.userState.timer.topicId === selectedTopic?.id}
        onClose={() => setSelectedTopicId(null)}
        onUpdateStatus={store.updateTopicStatus}
        onToggleReview={store.toggleTopicReview}
        onToggleEndOfDayReview={store.toggleEndOfDayReview}
        onUpdateReviewDate={store.updateReviewDueDate}
        onToggleSubtopic={store.toggleSubtopic}
        onUpdateNote={store.updateTopicNote}
        onAddNoteImage={store.addTopicNoteImage}
        onUpdateNoteImage={store.updateTopicNoteImage}
        onDeleteNoteImage={store.deleteTopicNoteImage}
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
        noteImages={store.noteImages}
        pdfWorkspace={pdfWorkspaceSnapshot}
        coachMemories={store.coachMemories}
        solvedQuestions={store.solvedQuestions}
        onAddCoachMemory={store.addCoachMemory}
        onRemoveCoachMemory={store.removeCoachMemory}
        onClearCoachMemories={store.clearCoachMemories}
        timer={store.userState.timer}
        elapsedTimerSeconds={store.getElapsedTimerSeconds()}
        settings={store.userState.settings}
        onApiError={(msg) => store.updateSettings({ lastApiError: msg })}
      />
      <OfflineIndicator />

      {/* Mobile Bottom Navigation Bar */}
      {!isFullscreenPdfReader && (
        <nav
          aria-label="Mobil alt menü"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] bg-[var(--card)]/96 backdrop-blur-md lg:hidden"
          style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto grid max-w-lg grid-cols-6 px-1 pt-1.5">
            {(
              [
                { id: 'dashboard', label: 'Genel', icon: CheckCircle2, badge: todayPendingCount },
                { id: 'planner', label: 'Plan', icon: CalendarDays, badge: 0 },
                { id: 'ai_coach', label: 'Koç AI', icon: Sparkles, badge: 0 },
                { id: 'curriculum', label: 'Yol', icon: ListTodo, badge: 0 },
                { id: 'pdf', label: 'PDF', icon: BookOpen, badge: 0 },
                { id: 'journal', label: 'Analiz', icon: LineChart, badge: 0 },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setActiveTab(item.id)}
                  className={`btn-tactile relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-lg px-0.5 py-1 text-[10px] font-semibold ${
                    active ? 'text-[var(--ink)]' : 'text-[var(--muted)]'
                  }`}
                >
                  <span
                    className={`flex h-7 w-10 items-center justify-center rounded-lg transition-colors duration-150 ${
                      active ? 'bg-[var(--lime)] text-[var(--lime-ink)]' : ''
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.badge > 0 && (
                    <span className="font-mono-tech tabular-nums absolute top-1 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--lime)] px-1 text-[9px] font-bold text-[var(--lime-ink)]">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
            <span className="sr-only">
              <Settings className="h-4 w-4" />
            </span>
          </div>
        </nav>
      )}
    </div>
  );
}

export default App;
