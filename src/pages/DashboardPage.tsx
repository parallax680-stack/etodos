import React, { useMemo, useState } from 'react';
import {
  Play,
  ArrowRight,
  Plus,
  Trash2,
  CalendarDays,
  CheckCircle2,
  ImagePlus,
  X,
  ChevronRight,
} from 'lucide-react';
import {
  ActiveTimerState,
  AppSettings,
  CurriculumData,
  CurriculumTopic,
  ExamPool,
  NavTab,
  PomodoroPhase,
  StudyLogEntry,
  TimerMode,
  TopicProgress,
  TopicReviews,
  TopicTestRecord,
  WeeklyPlanItem,
} from '../types';
import {
  addDaysISO,
  formatDuration,
  formatTurkishDate,
  getTodayISO,
} from '../utils/dateUtils';
import { getEndOfDayReviewItems } from '../utils/priorityEngine';
import { getWeekSlotForISO } from '../utils/testChartData';
import { FocusTimerCard } from '../components/FocusTimerCard';
import { AnimatedTaskCheck } from '../components/AnimatedTaskCheck';
import { QuestionPhotoAnalyzer } from '../components/QuestionPhotoAnalyzer';

interface DashboardPageProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  settings: AppSettings;
  alesDays: number;
  agsDays: number;
  alesPercent: number;
  agsPercent: number;
  timer: ActiveTimerState;
  elapsedSeconds: number;
  onSetTimerMode: (mode: TimerMode) => void;
  onSetPomodoroPreset: (workMinutes: number, breakMinutes: number) => void;
  onSwitchPomodoroPhase: (nextPhase: PomodoroPhase, incrementCycle?: boolean) => void;
  onStartTimer: (topicId: string, mode?: TimerMode) => void;
  onPauseTimer: () => void;
  onResumeTimer: () => void;
  onAddTimerLap: (label?: string) => void;
  onFinishTimer: (desc: string, evaluation: StudyLogEntry['evaluation']) => void;
  onDiscardTimer: () => void;
  onAddPlanItem: (item: Omit<WeeklyPlanItem, 'id' | 'createdAt'>) => void;
  onMovePlanItemNextDay: (id: string) => void;
  onDeletePlanItem: (id: string) => void;
  onTogglePlanCompleted: (id: string, completed: boolean) => void;
  onToggleEndOfDayReview: (topicId: string) => void;
  onToggleWeeklyReview: (topicId: string, stageKey: keyof TopicReviews) => void;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onNavigateTab: (tab: NavTab) => void;
  onApiError: (msg: string | null) => void;
}

type TodoSmartTab = 'today' | 'tomorrow' | 'reviews';

const DURATION_OPTIONS = [30, 45, 60, 90];

export const DashboardPage: React.FC<DashboardPageProps> = ({
  curriculum,
  progressMap,
  logs,
  weeklyPlans,
  settings,
  alesDays,
  agsDays,
  alesPercent,
  agsPercent,
  timer,
  elapsedSeconds,
  onSetTimerMode,
  onSetPomodoroPreset,
  onSwitchPomodoroPhase,
  onStartTimer,
  onPauseTimer,
  onResumeTimer,
  onAddTimerLap,
  onFinishTimer,
  onDiscardTimer,
  onAddPlanItem,
  onMovePlanItemNextDay,
  onDeletePlanItem,
  onTogglePlanCompleted,
  onToggleEndOfDayReview,
  onToggleWeeklyReview,
  onSelectTopic,
  onNavigateTab,
  onApiError,
}) => {
  const [activeSmartTab, setActiveSmartTab] = useState<TodoSmartTab>('today');
  const [quickPool, setQuickPool] = useState<ExamPool>('common');
  const [quickTopicId, setQuickTopicId] = useState<string>('');
  const [quickMinutes, setQuickMinutes] = useState<number>(45);
  const [quickNote, setQuickNote] = useState<string>('');
  const [photoAiOpen, setPhotoAiOpen] = useState(false);

  const todayISO = getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => settings.oabtEnabled || !s.isOabt),
    [curriculum.subjects, settings.oabtEnabled]
  );

  const visibleTopics = useMemo(
    () => curriculum.topics.filter((t) => visibleSubjects.some((s) => s.id === t.subjectId)),
    [curriculum.topics, visibleSubjects]
  );

  const subjectMap = useMemo(
    () => new Map(visibleSubjects.map((s) => [s.id, s])),
    [visibleSubjects]
  );

  const topicMap = useMemo(
    () => new Map(curriculum.topics.map((t) => [t.id, t])),
    [curriculum.topics]
  );

  const endOfDayItems = useMemo(
    () =>
      getEndOfDayReviewItems(
        curriculum,
        progressMap,
        logs,
        weeklyPlans,
        todayISO,
        settings.oabtEnabled
      ),
    [curriculum, progressMap, logs, weeklyPlans, todayISO, settings.oabtEnabled]
  );

  const dueWeeklyReviews = useMemo(() => {
    return visibleTopics
      .filter((t) => {
        const rev = progressMap[t.id]?.reviews.r2;
        return Boolean(rev && !rev.completed && rev.dueDate && rev.dueDate <= todayISO);
      })
      .map((t) => ({
        topic: t,
        subjectName: subjectMap.get(t.subjectId)?.name ?? '',
        dueDate: progressMap[t.id]?.reviews.r2.dueDate ?? todayISO,
      }));
  }, [visibleTopics, progressMap, subjectMap, todayISO]);

  const todayPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === todayISO),
    [weeklyPlans, todayISO]
  );

  const tomorrowPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === tomorrowISO),
    [weeklyPlans, tomorrowISO]
  );

  const todayCompletedCount = useMemo(
    () => todayPlanItems.filter((p) => p.completed).length,
    [todayPlanItems]
  );

  const todayPendingCount = todayPlanItems.length - todayCompletedCount;

  const dailyCompletionRatio =
    todayPlanItems.length > 0 ? todayCompletedCount / todayPlanItems.length : 0;

  const pendingReviewCount = useMemo(() => {
    const unreviewedTonight = endOfDayItems.filter((i) => !i.reviewedTonight).length;
    return unreviewedTonight + dueWeeklyReviews.length;
  }, [endOfDayItems, dueWeeklyReviews]);

  const todayStudiedSeconds = useMemo(
    () => logs.filter((l) => l.date === todayISO).reduce((acc, l) => acc + l.durationSeconds, 0),
    [logs, todayISO]
  );

  // Quick-add topic options based on selected pool (Ortak / ALES / AGS)
  const quickTopicOptions = useMemo(() => {
    return visibleTopics.filter((t) => t.pool === quickPool);
  }, [quickPool, visibleTopics]);

  const effectiveQuickTopicId = useMemo(() => {
    if (quickTopicOptions.some((t) => t.id === quickTopicId)) return quickTopicId;
    return quickTopicOptions[0]?.id ?? visibleTopics[0]?.id ?? '';
  }, [quickTopicOptions, quickTopicId, visibleTopics]);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveQuickTopicId) return;
    const targetISO = activeSmartTab === 'tomorrow' ? tomorrowISO : todayISO;
    const { weekStart, dayIndex } = getWeekSlotForISO(targetISO);
    onAddPlanItem({
      weekStart,
      dayIndex,
      topicId: effectiveQuickTopicId,
      plannedMinutes: quickMinutes,
      note: quickNote.trim(),
      completed: false,
    });
    setQuickNote('');
  };

  const activeDayItems = activeSmartTab === 'tomorrow' ? tomorrowPlanItems : todayPlanItems;
  const openTasks = useMemo(
    () => activeDayItems.filter((item) => !item.completed),
    [activeDayItems]
  );
  const completedTasks = useMemo(
    () => activeDayItems.filter((item) => item.completed),
    [activeDayItems]
  );

  return (
    <div className="min-w-0 space-y-4 sm:space-y-6">
      {/* Top Exam Countdown Strip (ALES/1 & MEB-AGS-P1) — compact 2-col even on 360px phones */}
      <section aria-label="Sınav geri sayımı" className="grid grid-cols-2 gap-2.5 sm:gap-3.5">
        <div className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] px-3.5 py-3 shadow-[0_1px_2px_rgba(35,31,27,0.03)] sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-4 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5">
              <span className="font-editorial text-sm font-bold text-[#231f1b] sm:text-base dark:text-[#f4ede3]">
                ALES/1
              </span>
              <span className="font-mono-tech text-[10px] text-[#6c6358] sm:text-[11px] dark:text-[#a69b8d]">
                {formatTurkishDate(settings.alesDate)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#ebe2d2] dark:bg-[#2d2620]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#b84a27] transition-transform duration-300 dark:bg-[#e07a52]"
                  style={{ transform: `scaleX(${alesPercent / 100})` }}
                />
              </div>
              <span className="font-mono-tech tabular-nums text-[10px] font-semibold text-[#6c6358] sm:text-[11px] dark:text-[#a69b8d]">
                %{alesPercent}
              </span>
            </div>
          </div>

          <div className="flex items-baseline gap-1 sm:block sm:shrink-0 sm:text-right">
            <div className="font-mono-tech tabular-nums text-xl leading-none font-bold text-[#b84a27] sm:text-2xl dark:text-[#e07a52]">
              {alesDays >= 0 ? alesDays : 0}
            </div>
            <div className="text-[10px] font-medium text-[#6c6358] sm:mt-1 sm:text-[11px] dark:text-[#a69b8d]">
              {alesDays >= 0 ? 'gün kaldı' : 'geçti'}
            </div>
          </div>
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-2 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] px-3.5 py-3 shadow-[0_1px_2px_rgba(35,31,27,0.03)] sm:flex-row sm:items-center sm:gap-4 sm:px-5 sm:py-4 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-col gap-0.5 sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-1.5">
              <span className="font-editorial text-sm font-bold text-[#231f1b] sm:text-base dark:text-[#f4ede3]">
                MEB-AGS-P1
              </span>
              <span className="font-mono-tech text-[10px] text-[#6c6358] sm:text-[11px] dark:text-[#a69b8d]">
                {formatTurkishDate(settings.agsDate)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#ebe2d2] dark:bg-[#2d2620]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#2d6a4f] transition-transform duration-300 dark:bg-[#52b788]"
                  style={{ transform: `scaleX(${agsPercent / 100})` }}
                />
              </div>
              <span className="font-mono-tech tabular-nums text-[10px] font-semibold text-[#6c6358] sm:text-[11px] dark:text-[#a69b8d]">
                %{agsPercent}
              </span>
            </div>
          </div>

          <div className="flex items-baseline gap-1 sm:block sm:shrink-0 sm:text-right">
            <div className="font-mono-tech tabular-nums text-xl leading-none font-bold text-[#2d6a4f] sm:text-2xl dark:text-[#52b788]">
              {agsDays >= 0 ? agsDays : 0}
            </div>
            <div className="text-[10px] font-medium text-[#6c6358] sm:mt-1 sm:text-[11px] dark:text-[#a69b8d]">
              {agsDays >= 0 ? 'gün kaldı' : 'geçti'}
            </div>
          </div>
        </div>
      </section>

      {/* Editorial Warm Paper ToDo Header */}
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-2xl leading-tight font-bold tracking-tight text-[#231f1b] sm:text-[28px] dark:text-[#f4ede3]">
            Bugün
          </h2>
          <p className="mt-0.5 text-[11px] text-[#6c6358] sm:mt-1 sm:text-xs dark:text-[#a69b8d]">
            {formatTurkishDate(todayISO)} ·{' '}
            <span className="font-mono-tech tabular-nums font-semibold text-[#231f1b] dark:text-[#f4ede3]">
              {todayCompletedCount}/{todayPlanItems.length}
            </span>{' '}
            görev · Odak:{' '}
            <span className="font-mono-tech tabular-nums font-semibold text-[#231f1b] dark:text-[#f4ede3]">
              {formatDuration(todayStudiedSeconds)}
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('planner')}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-2.5 py-1.5 text-[11px] font-semibold text-[#231f1b] transition hover:border-[#b84a27]/50 hover:text-[#b84a27] sm:px-3 sm:text-xs dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:border-[#e07a52]/50 dark:hover:text-[#e07a52] whitespace-nowrap shrink-0"
        >
          <CalendarDays className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Haftalık</span> Takvim
        </button>
      </header>

      {/* Main 2-Column ToDo Workspace: Clean ToDo Sheet (Left) + 3D Focus Chronometer & Owl Mascot (Right) */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12 lg:items-start lg:gap-6">
        {/* Left Column: Primary ToDo Sheet */}
        <div className="min-w-0 space-y-4 lg:col-span-7">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-[#e4dac8] bg-[#fffdf8] shadow-[0_1px_2px_rgba(35,31,27,0.03)] dark:border-[#302923] dark:bg-[#1f1a17]">
            {/* Smart List Segmented Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ece3d3] px-3.5 py-2.5 sm:px-4 sm:py-3 dark:border-[#2d2620]">
              <div
                role="tablist"
                aria-label="Görev görünümleri"
                className="inline-flex max-w-full items-center gap-1 rounded-xl bg-[#f3ecdf] p-1 dark:bg-[#171310]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSmartTab === 'today'}
                  onClick={() => setActiveSmartTab('today')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    activeSmartTab === 'today'
                      ? 'bg-[#b84a27] text-[#fffdf8] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                      : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
                  }`}
                >
                  Bugün
                  <span className="font-mono-tech tabular-nums text-[11px] opacity-85">
                    {todayPendingCount}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSmartTab === 'tomorrow'}
                  onClick={() => setActiveSmartTab('tomorrow')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    activeSmartTab === 'tomorrow'
                      ? 'bg-[#b84a27] text-[#fffdf8] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                      : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
                  }`}
                >
                  Yarın
                  <span className="font-mono-tech tabular-nums text-[11px] opacity-85">
                    {tomorrowPlanItems.length}
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeSmartTab === 'reviews'}
                  onClick={() => setActiveSmartTab('reviews')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                    activeSmartTab === 'reviews'
                      ? 'bg-[#b84a27] text-[#fffdf8] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                      : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
                  }`}
                >
                  Tekrarlar
                  <span className="font-mono-tech tabular-nums text-[11px] opacity-85">
                    {pendingReviewCount}
                  </span>
                </button>
              </div>
            </div>

            {/* Inline Quick-Add Composer (for Bugün and Yarın) */}
            {(activeSmartTab === 'today' || activeSmartTab === 'tomorrow') && (
              <form
                onSubmit={handleQuickAdd}
                className="min-w-0 border-b border-[#ece3d3] bg-[#f8f3e9] px-3.5 py-3 sm:px-4 dark:border-[#2d2620] dark:bg-[#181411]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {/* Pool selector */}
                  <div className="inline-flex rounded-lg bg-[#ebe2d2] p-0.5 text-[11px] dark:bg-[#231e19]">
                    {(
                      [
                        { id: 'common', label: 'Ortak' },
                        { id: 'ales', label: 'ALES' },
                        { id: 'ags', label: 'AGS' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setQuickPool(opt.id)}
                        className={`rounded-md px-2.5 py-1 font-semibold transition whitespace-nowrap shrink-0 ${
                          quickPool === opt.id
                            ? 'bg-[#fffdf8] text-[#231f1b] shadow-2xs dark:bg-[#322b25] dark:text-[#f4ede3]'
                            : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {/* Duration presets */}
                  <div className="inline-flex items-center gap-0.5 sm:gap-1">
                    {DURATION_OPTIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setQuickMinutes(mins)}
                        className={`font-mono-tech tabular-nums rounded-md px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                          quickMinutes === mins
                            ? 'bg-[#b84a27]/12 text-[#b84a27] dark:bg-[#e07a52]/20 dark:text-[#e07a52]'
                            : 'text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]'
                        }`}
                      >
                        {mins}d
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-12">
                  <select
                    aria-label="Eklenecek konu"
                    value={effectiveQuickTopicId}
                    onChange={(e) => setQuickTopicId(e.target.value)}
                    className="sm:col-span-6 block w-full min-w-0 max-w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3 py-2.5 text-xs font-medium text-[#231f1b] outline-none transition focus:border-[#b84a27] sm:py-2 dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
                  >
                    {quickTopicOptions.map((topic) => {
                      const subj = subjectMap.get(topic.subjectId);
                      return (
                        <option key={topic.id} value={topic.id}>
                          {subj ? `${subj.name} — ` : ''}
                          {topic.title}
                        </option>
                      );
                    })}
                  </select>

                  <input
                    type="text"
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                    placeholder={
                      activeSmartTab === 'tomorrow'
                        ? 'Yarın için kısa görev notu (isteğe bağlı)...'
                        : 'Kısa görev notu (örn: 2 test çöz)...'
                    }
                    className="sm:col-span-4 block w-full min-w-0 rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3 py-2.5 text-xs text-[#231f1b] placeholder-[#8b7f72] outline-none transition focus:border-[#b84a27] sm:py-2 dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder-[#7d7266] dark:focus:border-[#e07a52]"
                  />

                  <button
                    type="submit"
                    className="sm:col-span-2 inline-flex min-h-[40px] w-full items-center justify-center gap-1 rounded-xl bg-[#b84a27] px-3 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] active:scale-[0.99] sm:min-h-0 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ekle
                  </button>
                </div>
              </form>
            )}

            {/* Tab 1 & 2: Bugün / Yarın Hairline ToDo List */}
            {(activeSmartTab === 'today' || activeSmartTab === 'tomorrow') && (
              <div>
                {activeDayItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <p className="text-sm font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                      {activeSmartTab === 'today'
                        ? 'Bugün için görev listen boş'
                        : 'Yarın için henüz görev eklenmemiş'}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-[#6c6358] dark:text-[#a69b8d]">
                      Yukarıdan Ortak, ALES veya AGS havuzundan konu seçip tek tıkla ekleyebilirsin.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Open Tasks */}
                    {openTasks.length > 0 && (
                      <ul className="divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
                        {openTasks.map((item) => {
                          const topic = topicMap.get(item.topicId);
                          const subj = topic ? subjectMap.get(topic.subjectId) : null;
                          const isTimerHere = timer.topicId === item.topicId;
                          return (
                            <li
                              key={item.id}
                              className={`group flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#faf5ec] dark:hover:bg-[#26201c]/70 ${
                                isTimerHere ? 'bg-[#b84a27]/[0.06] dark:bg-[#e07a52]/[0.08]' : ''
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <AnimatedTaskCheck
                                  size="sm"
                                  checked={item.completed}
                                  onToggle={() => onTogglePlanCompleted(item.id, !item.completed)}
                                  ariaLabel={`${topic?.title ?? 'Konu'} tamamlandı olarak işaretle`}
                                />
                                <button
                                  type="button"
                                  onClick={() => topic && onSelectTopic(topic)}
                                  className="min-w-0 flex-1 text-left"
                                >
                                  <div className="truncate text-[13px] font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                                    {topic?.title ?? 'Konu'}
                                  </div>
                                  <div className="mt-0.5 truncate text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                                    <span className="font-mono-tech tabular-nums">
                                      {item.plannedMinutes} dk
                                    </span>
                                    {subj ? ` · ${subj.name}` : ''}
                                    {item.note ? ` · ${item.note}` : ''}
                                  </div>
                                </button>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                {topic && (
                                  <button
                                    type="button"
                                    onClick={() => onStartTimer(topic.id)}
                                    aria-label={`${topic.title} için odak başlat`}
                                    title="Odaklan"
                                    className="rounded-lg p-1.5 text-[#b84a27] transition hover:bg-[#b84a27]/12 dark:text-[#e07a52] dark:hover:bg-[#e07a52]/15"
                                  >
                                    <Play className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                {activeSmartTab === 'today' && (
                                  <button
                                    type="button"
                                    onClick={() => onMovePlanItemNextDay(item.id)}
                                    aria-label={`${topic?.title ?? 'Görevi'} yarına aktar`}
                                    title="Yarına Aktar"
                                    className="rounded-lg p-1.5 text-[#6c6358] transition hover:bg-[#ebe2d2] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:bg-[#2d2620] dark:hover:text-[#f4ede3]"
                                  >
                                    <ArrowRight className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeletePlanItem(item.id)}
                                  aria-label={`${topic?.title ?? 'Görevi'} sil`}
                                  title="Sil"
                                  className="rounded-lg p-1.5 text-[#8b7f72] transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {/* Completed Tasks Section */}
                    {completedTasks.length > 0 && (
                      <div className="border-t border-[#ece3d3] bg-[#f8f3e9]/80 dark:border-[#2d2620] dark:bg-[#191512]">
                        <div className="px-4 pt-3 pb-1.5 text-[11px] font-semibold text-[#6c6358] dark:text-[#9c9082]">
                          Tamamlananlar ({completedTasks.length})
                        </div>
                        <ul className="divide-y divide-[#efe7d8] dark:divide-[#27211c]">
                          {completedTasks.map((item) => {
                            const topic = topicMap.get(item.topicId);
                            const subj = topic ? subjectMap.get(topic.subjectId) : null;
                            return (
                              <li
                                key={item.id}
                                className="flex items-center justify-between gap-3 px-4 py-2.5"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-3">
                                  <AnimatedTaskCheck
                                    size="sm"
                                    checked={item.completed}
                                    onToggle={() => onTogglePlanCompleted(item.id, !item.completed)}
                                    ariaLabel={`${topic?.title ?? 'Konu'} tamamlandı işaretini kaldır`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => topic && onSelectTopic(topic)}
                                    className="min-w-0 flex-1 text-left"
                                  >
                                    <div className="truncate text-[13px] font-medium text-[#8b7f72] line-through dark:text-[#7e7367]">
                                      {topic?.title ?? 'Konu'}
                                    </div>
                                    <div className="truncate text-[11px] text-[#9b8e7f] dark:text-[#70665b]">
                                      <span className="font-mono-tech tabular-nums">
                                        {item.plannedMinutes} dk
                                      </span>
                                      {subj ? ` · ${subj.name}` : ''}
                                    </div>
                                  </button>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => onDeletePlanItem(item.id)}
                                  aria-label={`${topic?.title ?? 'Görevi'} sil`}
                                  title="Sil"
                                  className="rounded-lg p-1.5 text-[#8b7f72] transition hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {/* Tab 3: Tekrarlar (End-of-Day + Weekly +7 Day Reviews) */}
            {activeSmartTab === 'reviews' && (
              <div className="divide-y divide-[#ece3d3] dark:divide-[#2d2620]">
                {/* End-of-day quick review */}
                <div>
                  <div className="flex items-center justify-between bg-[#f8f3e9] px-4 py-2.5 dark:bg-[#181411]">
                    <span className="text-[11px] font-bold text-[#5a5147] dark:text-[#b5a99a]">
                      Gün Sonu Hızlı Tekrarı (Uyumadan Önce)
                    </span>
                    <span className="font-mono-tech tabular-nums text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                      {endOfDayItems.length}
                    </span>
                  </div>
                  {endOfDayItems.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
                      Bugün odak oturumu kaydettiğinde veya görev tamamladığında akşam tekrar listen burada oluşur.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
                      {endOfDayItems.map((item) => (
                        <li
                          key={item.topic.id}
                          className="flex items-center justify-between gap-3 px-4 py-3"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-3">
                            <AnimatedTaskCheck
                              size="sm"
                              checked={item.reviewedTonight}
                              onToggle={() => onToggleEndOfDayReview(item.topic.id)}
                              ariaLabel={`${item.topic.title} gün sonu tekrarı`}
                            />
                            <button
                              type="button"
                              onClick={() => onSelectTopic(item.topic)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div
                                className={`truncate text-[13px] font-semibold ${
                                  item.reviewedTonight
                                    ? 'text-[#8b7f72] line-through dark:text-[#7e7367]'
                                    : 'text-[#231f1b] dark:text-[#f4ede3]'
                                }`}
                              >
                                {item.topic.title}
                              </div>
                              <div className="truncate text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                                {item.subjectName} · Bugün {formatDuration(item.studiedSecondsToday)}
                              </div>
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectTopic(item.topic)}
                            className="text-xs font-semibold text-[#b84a27] hover:underline dark:text-[#e07a52] whitespace-nowrap shrink-0"
                          >
                            Notu Aç
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Weekly +7 day reviews */}
                <div>
                  <div className="flex items-center justify-between bg-[#f8f3e9] px-4 py-2.5 dark:bg-[#181411]">
                    <span className="text-[11px] font-bold text-[#5a5147] dark:text-[#b5a99a]">
                      Haftalık Tekrarlar (+7 Gün)
                    </span>
                    <span className="font-mono-tech tabular-nums text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                      {dueWeeklyReviews.length}
                    </span>
                  </div>
                  {dueWeeklyReviews.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
                      Şu an haftalık tekrar zamanı gelmiş konu yok.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
                      {dueWeeklyReviews.map((item) => (
                        <li
                          key={item.topic.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTopic(item.topic)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate text-[13px] font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                              {item.topic.title}
                            </div>
                            <div className="truncate text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                              {item.subjectName} · Tekrar: {formatTurkishDate(item.dueDate)}
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleWeeklyReview(item.topic.id, 'r2')}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1 text-[11px] font-semibold text-[#231f1b] transition hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:bg-[#29231e] whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="h-3 w-3 text-[#2d6a4f] dark:text-[#52b788]" />
                              Tekrar Ettim
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartTimer(item.topic.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#b84a27] px-2.5 py-1 text-[11px] font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
                            >
                              <Play className="h-3 w-3" />
                              Çalış
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Compact Expandable Photo AI Strip */}
          <section className="overflow-hidden rounded-2xl border border-[#e4dac8] bg-[#fffdf8] dark:border-[#302923] dark:bg-[#1f1a17]">
            <button
              type="button"
              onClick={() => setPhotoAiOpen((v) => !v)}
              aria-expanded={photoAiOpen}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition hover:bg-[#f8f3e9] dark:hover:bg-[#26201c]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ImagePlus className="h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    Soru Fotoğrafı Analizi (AI)
                  </div>
                  <div className="truncate text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                    Takıldığın sorunun fotoğrafını ekle · konu ve çözüm mantığı çıkar
                  </div>
                </div>
              </div>
              {photoAiOpen ? (
                <X className="h-4 w-4 shrink-0 text-[#6c6358] dark:text-[#a69b8d]" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[#6c6358] dark:text-[#a69b8d]" />
              )}
            </button>

            {photoAiOpen && (
              <div className="border-t border-[#ece3d3] p-4 dark:border-[#2d2620]">
                <QuestionPhotoAnalyzer
                  curriculumTopics={visibleTopics}
                  model={settings.geminiModels.explain}
                  onApiError={onApiError}
                />
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Interactive 3D Focus Chronometer + Timer */}
        <div className="min-w-0 lg:col-span-5">
          <FocusTimerCard
            curriculum={curriculum}
            progressMap={progressMap}
            oabtEnabled={settings.oabtEnabled}
            timer={timer}
            elapsedSeconds={elapsedSeconds}
            dailyCompletionRatio={dailyCompletionRatio}
            theme={settings.theme}
            onSetMode={onSetTimerMode}
            onSetPomodoroPreset={onSetPomodoroPreset}
            onSwitchPomodoroPhase={onSwitchPomodoroPhase}
            onStartTimer={onStartTimer}
            onPauseTimer={onPauseTimer}
            onResumeTimer={onResumeTimer}
            onAddLap={onAddTimerLap}
            onFinishTimer={onFinishTimer}
            onDiscardTimer={onDiscardTimer}
          />
        </div>
      </div>
    </div>
  );
};
