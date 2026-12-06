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
  RotateCcw,
  BookOpen,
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
  getMondayOfWeekISO,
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
  onUpdatePlanItem: (id: string, patch: Partial<WeeklyPlanItem>) => void;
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
  onUpdatePlanItem,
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
  const [overdueExpanded, setOverdueExpanded] = useState(false);

  const todayISO = getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);
  const currentWeekStart = getMondayOfWeekISO();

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

  const overduePlanItems = useMemo(
    () =>
      weeklyPlans
        .filter((p) => !p.completed && addDaysISO(p.weekStart, p.dayIndex) < todayISO)
        .sort((a, b) =>
          addDaysISO(b.weekStart, b.dayIndex).localeCompare(addDaysISO(a.weekStart, a.dayIndex))
        ),
    [weeklyPlans, todayISO]
  );

  const todayPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === todayISO),
    [weeklyPlans, todayISO]
  );

  const tomorrowPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === tomorrowISO),
    [weeklyPlans, tomorrowISO]
  );

  const thisWeekItems = useMemo(
    () => weeklyPlans.filter((p) => p.weekStart === currentWeekStart),
    [weeklyPlans, currentWeekStart]
  );

  const thisWeekCompletedCount = useMemo(
    () => thisWeekItems.filter((p) => p.completed).length,
    [thisWeekItems]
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

  const handleMoveOverdueToToday = (itemId: string) => {
    const todaySlot = getWeekSlotForISO(todayISO);
    onUpdatePlanItem(itemId, {
      weekStart: todaySlot.weekStart,
      dayIndex: todaySlot.dayIndex,
    });
  };

  const handleMoveAllOverdueToToday = () => {
    const todaySlot = getWeekSlotForISO(todayISO);
    for (const item of overduePlanItems) {
      onUpdatePlanItem(item.id, {
        weekStart: todaySlot.weekStart,
        dayIndex: todaySlot.dayIndex,
      });
    }
    setOverdueExpanded(false);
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
    <div className="animate-panel-enter min-w-0 space-y-6">
      {/* Editorial Coach Page Header + Inline Exam Targets */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
            Günlük Program
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)] sm:text-[13px]">
            {formatTurkishDate(todayISO)} ·{' '}
            {todayPendingCount > 0 ? (
              <span>
                Bugün odaklanacağın{' '}
                <strong className="font-mono-tech tabular-nums font-semibold text-[var(--ink)]">
                  {todayPendingCount}
                </strong>{' '}
                aktif görev
                {pendingReviewCount > 0 ? ` ve ${pendingReviewCount} tekrar` : ''} var.
              </span>
            ) : todayPlanItems.length > 0 ? (
              <span className="font-medium text-[var(--sage)]">
                Bugünün tüm planını tamamladın.
              </span>
            ) : (
              <span>Aşağıdan bugünün ilk çalışma görevini ekle.</span>
            )}
          </p>
        </div>

        {/* Compact Inline Exam Countdown Strip */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('curriculum')}
            className="btn-tactile inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs hover:border-[var(--line-strong)]"
            title={`ALES/1 · ${formatTurkishDate(settings.alesDate)}`}
          >
            <span className="font-semibold text-[var(--ink)]">ALES/1</span>
            <span className="font-mono-tech tabular-nums font-semibold text-[var(--accent)]">
              {alesDays >= 0 ? `${alesDays}g` : 'Bitti'}
            </span>
            <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
              %{alesPercent}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('curriculum')}
            className="btn-tactile inline-flex min-h-[36px] items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs hover:border-[var(--line-strong)]"
            title={`MEB-AGS-P1 · ${formatTurkishDate(settings.agsDate)}`}
          >
            <span className="font-semibold text-[var(--ink)]">MEB-AGS</span>
            <span className="font-mono-tech tabular-nums font-semibold text-[var(--sage)]">
              {agsDays >= 0 ? `${agsDays}g` : 'Bitti'}
            </span>
            <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
              %{agsPercent}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('planner')}
            className="btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--line-strong)] whitespace-nowrap"
          >
            <CalendarDays className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
            <span>Haftalık Plan</span>
          </button>
        </div>
      </header>

      {/* Flat 4-Column Hairline Status Strip (Single Card, No Nested Boxes) */}
      <section
        aria-label="Günlük çalışma özeti"
        className="coach-card grid grid-cols-2 divide-x divide-y divide-[var(--line)] overflow-hidden sm:grid-cols-4 sm:divide-y-0"
      >
        <button
          type="button"
          onClick={() => overduePlanItems.length > 0 && setOverdueExpanded((v) => !v)}
          className={`px-4 py-3 text-left transition-colors ${
            overduePlanItems.length > 0 ? 'hover:bg-[var(--hover)] cursor-pointer' : 'cursor-default'
          }`}
        >
          <div className="text-[11px] font-medium text-[var(--muted)]">Geciken</div>
          <div
            className={`font-mono-tech tabular-nums mt-1 text-xl font-semibold ${
              overduePlanItems.length > 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
            }`}
          >
            {overduePlanItems.length}
          </div>
        </button>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">Bugün</div>
          <div className="font-mono-tech tabular-nums mt-1 text-xl font-semibold text-[var(--ink)]">
            {todayCompletedCount}
            <span className="text-sm font-normal text-[var(--muted)]">/{todayPlanItems.length}</span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">Bu Hafta</div>
          <div className="font-mono-tech tabular-nums mt-1 text-xl font-semibold text-[var(--ink)]">
            {thisWeekCompletedCount}
            <span className="text-sm font-normal text-[var(--muted)]">/{thisWeekItems.length}</span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">Bugün Odak</div>
          <div className="font-mono-tech tabular-nums mt-1 text-xl font-semibold text-[var(--sage)]">
            {formatDuration(todayStudiedSeconds)}
          </div>
        </div>
      </section>

      {/* Main 2-Column Coach Workspace: Task Sheet (Left) + Focus Session (Right) */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="min-w-0 space-y-4 lg:col-span-7">
          {/* Overdue Carry-Over Strip (appears only when prior days have unfinished items) */}
          {overduePlanItems.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-[var(--danger)]/25 bg-[var(--danger-soft)]">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => setOverdueExpanded((v) => !v)}
                  className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--danger)]"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Önceki günlerden tamamlanmayan{' '}
                    <strong className="font-mono-tech tabular-nums">{overduePlanItems.length}</strong>{' '}
                    görev var
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMoveAllOverdueToToday}
                    className="btn-tactile rounded-md bg-[var(--danger)] px-2.5 py-1 text-[11px] font-semibold text-white dark:text-[#121110]"
                  >
                    Hepsini Bugüne Al
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverdueExpanded((v) => !v)}
                    className="btn-tactile rounded-md px-2 py-1 text-[11px] font-semibold text-[var(--danger)] hover:bg-black/5 dark:hover:bg-white/5"
                  >
                    {overdueExpanded ? 'Gizle' : 'İncele'}
                  </button>
                </div>
              </div>

              {overdueExpanded && (
                <ul className="divide-y divide-[var(--danger)]/15 border-t border-[var(--danger)]/15 bg-[var(--card)]">
                  {overduePlanItems.map((item) => {
                    const topic = topicMap.get(item.topicId);
                    const itemDate = addDaysISO(item.weekStart, item.dayIndex);
                    return (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold text-[var(--ink)]">
                            {topic?.title ?? 'Konu'}
                          </div>
                          <div className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
                            {formatTurkishDate(itemDate)} · {item.plannedMinutes} dk
                            {item.note ? ` · ${item.note}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleMoveOverdueToToday(item.id)}
                            className="btn-tactile rounded-md border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--ink)]"
                          >
                            Bugüne Al
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePlanItem(item.id)}
                            aria-label="Geciken görevi sil"
                            className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {/* Primary To-Do Sheet */}
          <section className="coach-card min-w-0 overflow-hidden">
            {/* Segmented View Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
              <div
                role="tablist"
                aria-label="Görev görünümleri"
                className="inline-flex max-w-full items-center gap-1 rounded-lg bg-[var(--bg)] p-1"
              >
                {(
                  [
                    { id: 'today', label: 'Bugün', count: todayPendingCount },
                    { id: 'tomorrow', label: 'Yarın', count: tomorrowPlanItems.length },
                    { id: 'reviews', label: 'Tekrarlar', count: pendingReviewCount },
                  ] as const
                ).map((tab) => {
                  const active = activeSmartTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveSmartTab(tab.id)}
                      className={`btn-tactile inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                          : 'border border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`font-mono-tech tabular-nums text-[11px] ${
                          active ? 'text-[var(--accent)]' : 'opacity-75'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onNavigateTab('pdf')}
                className="btn-tactile inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Soru &amp; PDF</span>
              </button>
            </div>

            {/* Inline Quick-Add Bar */}
            {(activeSmartTab === 'today' || activeSmartTab === 'tomorrow') && (
              <form
                onSubmit={handleQuickAdd}
                className="min-w-0 border-b border-[var(--line)] bg-[var(--surface)] px-4 py-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-md border border-[var(--line)] bg-[var(--card)] p-0.5 text-[11px]">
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
                        className={`btn-tactile rounded px-2.5 py-1 font-semibold whitespace-nowrap shrink-0 ${
                          quickPool === opt.id
                            ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="inline-flex items-center gap-1">
                    {DURATION_OPTIONS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setQuickMinutes(mins)}
                        className={`btn-tactile font-mono-tech tabular-nums rounded-md px-2 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          quickMinutes === mins
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--muted)] hover:bg-[var(--hover)]'
                        }`}
                      >
                        {mins}d
                      </button>
                    ))}
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  <select
                    aria-label="Eklenecek konu"
                    value={effectiveQuickTopicId}
                    onChange={(e) => setQuickTopicId(e.target.value)}
                    className="w-full min-w-0 max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2.5 text-xs leading-5 font-medium text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)]"
                  >
                    {quickTopicOptions.map((topic) => {
                      const subj = subjectMap.get(topic.subjectId);
                      const shortSubj = subj ? subj.name.split('(')[0].split('—')[0].trim() : '';
                      return (
                        <option key={topic.id} value={topic.id}>
                          {shortSubj ? `${shortSubj} · ` : ''}
                          {topic.title}
                        </option>
                      );
                    })}
                  </select>

                  <div className="flex min-w-0 items-center gap-2">
                    <input
                      type="text"
                      value={quickNote}
                      onChange={(e) => setQuickNote(e.target.value)}
                      placeholder={
                        activeSmartTab === 'tomorrow'
                          ? 'Yarın için kısa not (isteğe bağlı)...'
                          : 'Kısa görev notu (örn: 2 test çöz, yanlışlara bak)...'
                      }
                      className="block h-10 min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none transition-colors focus:border-[var(--accent)]"
                    />

                    <button
                      type="submit"
                      className="btn-primary inline-flex h-10 items-center justify-center gap-1.5 px-4 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Ekle</span>
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* Open & Completed To-Do Rows */}
            {(activeSmartTab === 'today' || activeSmartTab === 'tomorrow') && (
              <div>
                {activeDayItems.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
                    <p className="text-sm font-semibold text-[var(--ink)]">
                      {activeSmartTab === 'today'
                        ? 'Bugün için görev listen boş'
                        : 'Yarın için henüz görev eklenmemiş'}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-[var(--muted)]">
                      Yukarıdan Ortak, ALES veya AGS konusunu seçip süresini belirleyerek hemen programa ekle.
                    </p>
                  </div>
                ) : (
                  <>
                    {openTasks.length > 0 && (
                      <ul className="divide-y divide-[var(--line)]">
                        {openTasks.map((item) => {
                          const topic = topicMap.get(item.topicId);
                          const subj = topic ? subjectMap.get(topic.subjectId) : null;
                          const prog = progressMap[item.topicId];
                          const totalSub = topic?.subtopics.length ?? 0;
                          const doneSub = prog?.completedSubtopics?.length ?? 0;
                          const isTimerHere = timer.topicId === item.topicId;

                          return (
                            <li
                              key={item.id}
                              className={`group flex items-center justify-between gap-3 px-4 py-3 transition-colors duration-150 hover:bg-[var(--surface)] ${
                                isTimerHere ? 'bg-[var(--accent-soft)]/50' : ''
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
                                  <div className="flex items-center gap-2">
                                    <span className="truncate text-[13.5px] font-semibold text-[var(--ink)]">
                                      {topic?.title ?? 'Konu'}
                                    </span>
                                    {totalSub > 0 && (
                                      <span
                                        className={`font-mono-tech tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                          doneSub === totalSub
                                            ? 'bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                                            : 'bg-[var(--bg)] text-[var(--muted)]'
                                        }`}
                                      >
                                        {doneSub}/{totalSub}
                                      </span>
                                    )}
                                  </div>
                                  <div className="mt-0.5 truncate text-[11.5px] text-[var(--muted)]">
                                    <span className="font-mono-tech tabular-nums font-medium">
                                      {item.plannedMinutes} dk
                                    </span>
                                    {subj ? ` · ${subj.name}` : ''}
                                    {item.note ? ` · ${item.note}` : ''}
                                  </div>
                                </button>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {topic && (
                                  <button
                                    type="button"
                                    onClick={() => onStartTimer(topic.id)}
                                    aria-label={`${topic.title} için odak başlat`}
                                    title="Odak Oturumu Başlat"
                                    className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                  >
                                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                                {activeSmartTab === 'today' && (
                                  <button
                                    type="button"
                                    onClick={() => onMovePlanItemNextDay(item.id)}
                                    aria-label={`${topic?.title ?? 'Görevi'} yarına aktar`}
                                    title="Yarına Aktar"
                                    className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                                  >
                                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeletePlanItem(item.id)}
                                  aria-label={`${topic?.title ?? 'Görevi'} sil`}
                                  title="Sil"
                                  className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {completedTasks.length > 0 && (
                      <div className="border-t border-[var(--line)] bg-[var(--surface)]/75">
                        <div className="px-4 pt-3 pb-1.5 text-[11px] font-semibold text-[var(--muted)]">
                          Tamamlananlar ({completedTasks.length})
                        </div>
                        <ul className="divide-y divide-[var(--line)]">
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
                                    <div className="truncate text-[13px] font-medium text-[var(--muted)] line-through">
                                      {topic?.title ?? 'Konu'}
                                    </div>
                                    <div className="truncate text-[11px] text-[var(--muted)] opacity-80">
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
                                  className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

            {/* Tab 3: Tekrarlar */}
            {activeSmartTab === 'reviews' && (
              <div className="divide-y divide-[var(--line)]">
                <div>
                  <div className="flex items-center justify-between bg-[var(--surface)] px-4 py-2.5">
                    <span className="text-[11px] font-semibold text-[var(--muted)]">
                      Gün Sonu Kısa Tekrarı (Uyumadan Önce)
                    </span>
                    <span className="font-mono-tech tabular-nums text-[11px] font-semibold text-[var(--accent)]">
                      {endOfDayItems.length}
                    </span>
                  </div>
                  {endOfDayItems.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                      Bugün odak oturumu kaydettiğinde veya görev tamamladığında akşam tekrar listen burada oluşur.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)]">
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
                                    ? 'text-[var(--muted)] line-through'
                                    : 'text-[var(--ink)]'
                                }`}
                              >
                                {item.topic.title}
                              </div>
                              <div className="truncate text-[11px] text-[var(--muted)]">
                                {item.subjectName} · Bugün {formatDuration(item.studiedSecondsToday)}
                              </div>
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSelectTopic(item.topic)}
                            className="btn-tactile rounded-md px-2.5 py-1 text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] whitespace-nowrap shrink-0"
                          >
                            Notu Aç
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between bg-[var(--surface)] px-4 py-2.5">
                    <span className="text-[11px] font-semibold text-[var(--muted)]">
                      Haftalık Tekrarlar (+7 Gün)
                    </span>
                    <span className="font-mono-tech tabular-nums text-[11px] font-semibold text-[var(--accent)]">
                      {dueWeeklyReviews.length}
                    </span>
                  </div>
                  {dueWeeklyReviews.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                      Şu an haftalık tekrar zamanı gelmiş konu yok.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--line)]">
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
                            <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
                              {item.topic.title}
                            </div>
                            <div className="truncate text-[11px] text-[var(--muted)]">
                              {item.subjectName} · Tekrar: {formatTurkishDate(item.dueDate)}
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleWeeklyReview(item.topic.id, 'r2')}
                              className="btn-tactile inline-flex min-h-[34px] items-center gap-1 rounded-md border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--sage)]" aria-hidden="true" />
                              Tekrar Ettim
                            </button>
                            <button
                              type="button"
                              onClick={() => onStartTimer(item.topic.id)}
                              className="btn-primary inline-flex min-h-[34px] items-center gap-1 px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                            >
                              <Play className="h-3 w-3" aria-hidden="true" />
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

          {/* Compact Expandable Photo AI Tool */}
          <section className="coach-card overflow-hidden">
            <button
              type="button"
              onClick={() => setPhotoAiOpen((v) => !v)}
              aria-expanded={photoAiOpen}
              className="btn-tactile flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[var(--surface)]"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <ImagePlus className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-[var(--ink)]">
                    Hızlı Soru Fotoğrafı Çözümü (AI)
                  </div>
                  <div className="truncate text-[11px] text-[var(--muted)]">
                    Takıldığın sorunun fotoğrafını ekle · konu ve adım adım çözüm çıkar
                  </div>
                </div>
              </div>
              {photoAiOpen ? (
                <X className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              )}
            </button>

            {photoAiOpen && (
              <div className="border-t border-[var(--line)] p-4">
                <QuestionPhotoAnalyzer
                  curriculumTopics={visibleTopics}
                  model={settings.geminiModels.explain}
                  onApiError={onApiError}
                />
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Focus Timer + 3D Desk */}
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
