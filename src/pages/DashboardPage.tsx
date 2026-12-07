import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CalendarDays,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ImagePlus,
  MoreHorizontal,
  PieChart,
  Play,
  Plus,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CoachMemoryItem,
  CurriculumData,
  CurriculumTopic,
  ExamPool,
  NavTab,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicReviews,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import {
  addDaysISO,
  formatDuration,
  formatTurkishDate,
  getDayIndexFromMonday,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import { computeTopicTestStats, getEndOfDayReviewItems, getRecommendedNextTopics } from '../utils/priorityEngine';
import { calculateExamStats } from '../utils/progressStats';
import { AnimatedTaskCheck } from '../components/AnimatedTaskCheck';
import { QuestionPhotoAnalyzer } from '../components/QuestionPhotoAnalyzer';
import { DailyCoachBriefingCard } from '../components/DailyCoachBriefingCard';

interface DashboardPageProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs?: Record<string, WeeklyDayConfig>;
  recentActivities?: ActivityEvent[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  coachMemories?: CoachMemoryItem[];
  settings: AppSettings;
  alesDays: number;
  agsDays: number;
  alesPercent: number;
  agsPercent: number;
  timer: ActiveTimerState;
  elapsedSeconds: number;
  onStartTimer: (topicId: string) => void;
  onAddPlanItem: (item: Omit<WeeklyPlanItem, 'id' | 'createdAt'>) => void;
  onUpdatePlanItem: (id: string, patch: Partial<WeeklyPlanItem>) => void;
  onMovePlanItemNextDay: (id: string) => void;
  onDeletePlanItem: (id: string) => void;
  onTogglePlanCompleted: (id: string, completed: boolean) => void;
  onToggleEndOfDayReview: (topicId: string) => void;
  onToggleWeeklyReview: (topicId: string, stage: keyof TopicReviews) => void;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onNavigateTab: (tab: NavTab) => void;
  onLaunchCoachPrompt: (prompt: string) => void;
  onApiError: (msg: string | null) => void;
}

const DURATION_OPTIONS = [30, 45, 60, 90] as const;

const AVATAR_TONES = [
  'bg-emerald-500 text-white',
  'bg-teal-500 text-white',
  'bg-sky-500 text-white',
  'bg-indigo-500 text-white',
  'bg-amber-500 text-white',
  'bg-rose-500 text-white',
];

function hashColorIndex(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
  }
  return hash % AVATAR_TONES.length;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  curriculum,
  progressMap,
  logs,
  testRecords,
  weeklyPlans,
  weeklyDayConfigs = {},
  recentActivities = [],
  noteImages = [],
  pdfWorkspace = null,
  coachMemories = [],
  settings,
  alesPercent,
  agsPercent,
  timer,
  elapsedSeconds,
  onStartTimer,
  onAddPlanItem,
  onUpdatePlanItem,
  onMovePlanItemNextDay,
  onDeletePlanItem,
  onTogglePlanCompleted,
  onToggleEndOfDayReview,
  onToggleWeeklyReview,
  onSelectTopic,
  onNavigateTab,
  onLaunchCoachPrompt,
  onApiError,
}) => {
  const todayISO = getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);
  const currentWeekStart = getMondayOfWeekISO();
  const todayDayIndex = getDayIndexFromMonday(todayISO);

  const [listMode, setListMode] = useState<'today' | 'reviews'>('today');
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickPool, setQuickPool] = useState<ExamPool>('common');
  const [quickTopicId, setQuickTopicId] = useState<string>('');
  const [quickMinutes, setQuickMinutes] = useState<number>(45);
  const [quickNote, setQuickNote] = useState<string>('');
  const [photoAiOpen, setPhotoAiOpen] = useState<boolean>(false);

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => settings.oabtEnabled || !s.isOabt),
    [curriculum.subjects, settings.oabtEnabled]
  );

  const subjectMap = useMemo(
    () => new Map(visibleSubjects.map((s) => [s.id, s])),
    [visibleSubjects]
  );

  const visibleTopics = useMemo(
    () => curriculum.topics.filter((t) => subjectMap.has(t.subjectId)),
    [curriculum.topics, subjectMap]
  );

  const topicMap = useMemo(
    () => new Map(curriculum.topics.map((t) => [t.id, t])),
    [curriculum.topics]
  );

  const quickTopicOptions = useMemo(
    () => visibleTopics.filter((t) => t.pool === quickPool),
    [visibleTopics, quickPool]
  );

  const effectiveQuickTopicId = useMemo(() => {
    if (quickTopicOptions.some((t) => t.id === quickTopicId)) return quickTopicId;
    return quickTopicOptions[0]?.id ?? '';
  }, [quickTopicOptions, quickTopicId]);

  const overduePlanItems = useMemo(
    () =>
      weeklyPlans
        .filter((p) => !p.completed && addDaysISO(p.weekStart, p.dayIndex) < todayISO)
        .sort((a, b) =>
          addDaysISO(a.weekStart, a.dayIndex).localeCompare(addDaysISO(b.weekStart, b.dayIndex))
        ),
    [weeklyPlans, todayISO]
  );

  const todayPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === todayISO),
    [weeklyPlans, todayISO]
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

  const priorityQueue = useMemo(
    () =>
      getRecommendedNextTopics(curriculum, progressMap, testRecords, todayISO, settings.oabtEnabled, 4),
    [curriculum, progressMap, testRecords, todayISO, settings.oabtEnabled]
  );

  const examStats = useMemo(
    () => calculateExamStats(curriculum, progressMap, settings.oabtEnabled),
    [curriculum, progressMap, settings.oabtEnabled]
  );

  const todayStudiedSeconds = useMemo(() => {
    const logged = logs
      .filter((l) => l.date === todayISO)
      .reduce((acc, l) => acc + l.durationSeconds, 0);
    return logged + (timer.topicId ? elapsedSeconds : 0);
  }, [logs, todayISO, timer.topicId, elapsedSeconds]);

  const dailyTargetPct = Math.round(
    (todayStudiedSeconds / Math.max(1, settings.dailyTargetMinutes * 60)) * 100
  );

  // Readiness composite 0-100
  const readinessScore = useMemo(() => {
    const topicScore = visibleTopics.length > 0 ? (examStats.totalCompleted / visibleTopics.length) * 60 : 0;
    const avgTest =
      testRecords.length > 0
        ? testRecords.reduce((acc, r) => {
            const tot = r.correct + r.wrong + r.blank;
            return acc + (tot > 0 ? (r.correct / tot) * 100 : 0);
          }, 0) / testRecords.length
        : 65;
    const accScore = (avgTest / 100) * 40;
    return Math.min(100, Math.round(topicScore + (testRecords.length > 0 ? accScore : Math.min(20, topicScore * 0.5))));
  }, [examStats.totalCompleted, visibleTopics.length, testRecords]);

  // Weekly 7-day bar chart (Elera "Peak Activity Times Today")
  const weekBarData = useMemo(() => {
    const labels = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    const days = labels.map((label, idx) => {
      const iso = addDaysISO(currentWeekStart, idx);
      const sec =
        logs.filter((l) => l.date === iso).reduce((a, b) => a + b.durationSeconds, 0) +
        (iso === todayISO && timer.topicId ? elapsedSeconds : 0);
      return {
        label,
        iso,
        minutes: Math.round(sec / 60),
        isToday: iso === todayISO,
      };
    });
    const totalWeekMin = days.reduce((a, b) => a + b.minutes, 0);
    const avgMin = Math.round(totalWeekMin / 7);
    const maxMin = Math.max(settings.dailyTargetMinutes, ...days.map((d) => d.minutes), 30);
    return { days, totalWeekMin, avgMin, maxMin };
  }, [currentWeekStart, logs, todayISO, timer.topicId, elapsedSeconds, settings.dailyTargetMinutes]);

  // Elera Dark Calendar Grid (Current Month)
  const monthCalendar = useMemo(() => {
    const [year, month] = todayISO.split('-').map(Number);
    const monthName = new Date(year, month - 1, 1).toLocaleDateString('tr-TR', {
      month: 'long',
    });
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekdayJs = new Date(year, month - 1, 1).getDay(); // 0=Sun
    const leadingBlanks = firstWeekdayJs === 0 ? 6 : firstWeekdayJs - 1;

    const minutesByDate = new Map<string, number>();
    for (const l of logs) {
      minutesByDate.set(l.date, (minutesByDate.get(l.date) ?? 0) + Math.round(l.durationSeconds / 60));
    }
    if (timer.topicId) {
      minutesByDate.set(
        todayISO,
        (minutesByDate.get(todayISO) ?? 0) + Math.round(elapsedSeconds / 60)
      );
    }

    const cells: Array<{
      key: string;
      day: number | null;
      iso?: string;
      minutes?: number;
      isToday?: boolean;
      isFuture?: boolean;
    }> = [];
    for (let i = 0; i < leadingBlanks; i++) {
      cells.push({ key: `blank-${i}`, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({
        key: iso,
        day: d,
        iso,
        minutes: minutesByDate.get(iso) ?? 0,
        isToday: iso === todayISO,
        isFuture: iso > todayISO,
      });
    }
    return {
      title: `${monthName.charAt(0).toUpperCase() + monthName.slice(1)} Odak Hacmi`,
      cells,
    };
  }, [todayISO, logs, timer.topicId, elapsedSeconds]);

  // Elera Daily Caseload Proportional Pastel Bubble Data (Ortak / ALES / AGS pool breakdown)
  const poolShareData = useMemo(() => {
    const counts: Record<ExamPool, number> = { common: 0, ales: 0, ags: 0 };
    for (const l of logs) {
      if (l.exam === 'ORTAK') counts.common += l.durationSeconds;
      else if (l.exam === 'ALES') counts.ales += l.durationSeconds;
      else counts.ags += l.durationSeconds;
    }
    const totalLogSec = counts.common + counts.ales + counts.ags;
    if (totalLogSec === 0) {
      // Fallback to topic weights in curriculum so chart stays meaningful on Day 1
      const c = visibleTopics.filter((t) => t.pool === 'common').length;
      const al = visibleTopics.filter((t) => t.pool === 'ales').length;
      const ag = visibleTopics.filter((t) => t.pool === 'ags').length;
      const tot = Math.max(1, c + al + ag);
      return {
        commonPct: Math.round((c / tot) * 100),
        alesPct: Math.round((al / tot) * 100),
        agsPct: Math.max(0, 100 - Math.round((c / tot) * 100) - Math.round((al / tot) * 100)),
        sourceLabel: 'Müfredat dağılımı',
      };
    }
    const commonPct = Math.round((counts.common / totalLogSec) * 100);
    const alesPct = Math.round((counts.ales / totalLogSec) * 100);
    const agsPct = Math.max(0, 100 - commonPct - alesPct);
    return {
      commonPct,
      alesPct,
      agsPct,
      sourceLabel: 'Gerçek odak dağılımı',
    };
  }, [logs, visibleTopics]);

  const todayPendingCount = todayPlanItems.filter((i) => !i.completed).length;
  const todayCompletedCount = todayPlanItems.length - todayPendingCount;
  const pendingReviewCount =
    endOfDayItems.filter((i) => !i.reviewedTonight).length + dueWeeklyReviews.length;

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveQuickTopicId) return;
    onAddPlanItem({
      weekStart: currentWeekStart,
      dayIndex: todayDayIndex,
      topicId: effectiveQuickTopicId,
      plannedMinutes: quickMinutes,
      completed: false,
      note: quickNote.trim(),
    });
    setQuickNote('');
    setShowQuickAdd(false);
  };

  const handleMoveAllOverdueToToday = () => {
    for (const item of overduePlanItems) {
      onUpdatePlanItem(item.id, {
        weekStart: currentWeekStart,
        dayIndex: todayDayIndex,
      });
    }
  };

  return (
    <div className="animate-panel-enter min-w-0 space-y-5">
      {/* 1. ELERA 4-COLUMN TOP KPI BAR */}
      <section
        aria-label="Günlük koç özet metrikleri"
        className="coach-card grid grid-cols-2 divide-x divide-y divide-[var(--line)] overflow-hidden lg:grid-cols-4 lg:divide-y-0"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg)] text-[var(--ink)]">
              <Clock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-[var(--muted)]">Bugün Odak</div>
              <div className="font-mono-tech tabular-nums text-lg font-bold text-[var(--ink)]">
                {formatDuration(todayStudiedSeconds)}
              </div>
            </div>
          </div>
          <span className="font-mono-tech tabular-nums shrink-0 rounded-full bg-[var(--lime-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sage-ink)]">
            %{dailyTargetPct}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg)] text-[var(--ink)]">
              <Target className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-[var(--muted)]">Müfredat</div>
              <div className="font-mono-tech tabular-nums text-lg font-bold text-[var(--ink)]">
                {examStats.totalCompleted}
                <span className="text-xs font-medium text-[var(--muted)]">/{visibleTopics.length}</span>
              </div>
            </div>
          </div>
          <span className="font-mono-tech tabular-nums shrink-0 rounded-full bg-[var(--info-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--info)]">
            ALES %{alesPercent}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg)] text-[var(--ink)]">
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-[var(--muted)]">Bugün Plan</div>
              <div className="font-mono-tech tabular-nums text-lg font-bold text-[var(--ink)]">
                {todayCompletedCount}
                <span className="text-xs font-medium text-[var(--muted)]">/{todayPlanItems.length}</span>
              </div>
            </div>
          </div>
          {overduePlanItems.length > 0 ? (
            <button
              type="button"
              onClick={handleMoveAllOverdueToToday}
              className="font-mono-tech shrink-0 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--danger)] hover:opacity-85"
              title="Gecikenleri bugüne aktar"
            >
              +{overduePlanItems.length} geciken
            </button>
          ) : (
            <span className="font-mono-tech shrink-0 rounded-full bg-[var(--lime-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sage-ink)]">
              Temiz
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--bg)] text-[var(--ink)]">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="truncate text-[11px] font-medium text-[var(--muted)]">Hazırlık Skoru</div>
              <div className="font-mono-tech tabular-nums text-lg font-bold text-[var(--ink)]">
                {readinessScore}
                <span className="text-xs font-medium text-[var(--muted)]">/100</span>
              </div>
            </div>
          </div>
          <span className="font-mono-tech tabular-nums shrink-0 rounded-full bg-[var(--amber-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--amber)]">
            AGS %{agsPercent}
          </span>
        </div>
      </section>

      {/* 1.5. PROACTIVE DESKTOP COACH BRIEFING & ERROR DETECTOR */}
      <DailyCoachBriefingCard
        curriculum={curriculum}
        progressMap={progressMap}
        logs={logs}
        testRecords={testRecords}
        weeklyPlans={weeklyPlans}
        weeklyDayConfigs={weeklyDayConfigs}
        recentActivities={recentActivities}
        noteImages={noteImages}
        pdfWorkspace={pdfWorkspace}
        coachMemories={coachMemories}
        timer={timer}
        elapsedSeconds={elapsedSeconds}
        settings={settings}
        onSelectTopic={onSelectTopic}
        onNavigateTab={onNavigateTab}
        onLaunchCoachPrompt={onLaunchCoachPrompt}
        onApiError={onApiError}
      />

      {/* 2. ELERA MIDDLE BENTO: Live Today Table (7) + Weekly Bar Chart (5) */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        {/* LEFT: Live Occupancy Style Today Table */}
        <section className="coach-card flex min-w-0 flex-col justify-between overflow-hidden p-4 sm:p-5 lg:col-span-7">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg)] text-[var(--ink)]">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[var(--ink)]">
                      Bugünün Akışı
                    </h2>
                    <span className="font-mono-tech tabular-nums rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                      {todayPlanItems.length}
                    </span>
                    <span className="hidden text-[11px] text-[var(--muted)] sm:inline">
                      {todayPendingCount} bekliyor, {todayCompletedCount} tamamlandı
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="inline-flex rounded-full bg-[var(--bg)] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setListMode('today')}
                    className={`btn-tactile rounded-full px-2.5 py-1 font-semibold ${
                      listMode === 'today'
                        ? 'bg-[var(--card)] text-[var(--ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Bugün
                  </button>
                  <button
                    type="button"
                    onClick={() => setListMode('reviews')}
                    className={`btn-tactile inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
                      listMode === 'reviews'
                        ? 'bg-[var(--card)] text-[var(--ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Tekrar
                    {pendingReviewCount > 0 && (
                      <span className="font-mono-tech text-[10px] text-[var(--sage)]">
                        {pendingReviewCount}
                      </span>
                    )}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setListMode('today');
                    setShowQuickAdd((v) => !v);
                  }}
                  className="btn-lime inline-flex h-8 items-center gap-1 px-3 text-xs whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Görev Ekle
                </button>
              </div>
            </div>

            {/* Inline Quick-Add Strip */}
            {(showQuickAdd || (listMode === 'today' && todayPlanItems.length === 0)) && (
              <form
                onSubmit={handleQuickAdd}
                className="mt-3.5 space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex rounded-full bg-[var(--card)] p-0.5 text-[11px] border border-[var(--line)]">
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
                        className={`btn-tactile rounded-full px-2.5 py-0.5 font-semibold ${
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
                        className={`btn-tactile font-mono-tech tabular-nums rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                          quickMinutes === mins
                            ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                            : 'bg-[var(--card)] text-[var(--muted)]'
                        }`}
                      >
                        {mins}d
                      </button>
                    ))}
                  </div>
                </div>

                <select
                  aria-label="Bugüne eklenecek konu"
                  value={effectiveQuickTopicId}
                  onChange={(e) => setQuickTopicId(e.target.value)}
                  className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--field)] px-3 py-2 text-xs leading-5 font-medium text-[var(--ink)] outline-none focus:border-[var(--sel)]"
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

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={quickNote}
                    onChange={(e) => setQuickNote(e.target.value)}
                    placeholder="Kısa odak notu (örn: 2 test çöz)..."
                    className="h-9 min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--field)] px-3 text-xs text-[var(--ink)] placeholder-[var(--subtle)] outline-none focus:border-[var(--sel)]"
                  />
                  <button
                    type="submit"
                    className="btn-primary inline-flex h-9 items-center gap-1 px-4 text-xs font-semibold whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Ekle
                  </button>
                </div>
              </form>
            )}

            {/* Table Column Headings (Elera Style) */}
            {listMode === 'today' ? (
              todayPlanItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-[var(--muted)]">
                  Bugün için henüz görev eklenmedi. Yukarıdan 1 konu seçip hemen başlayabilirsin.
                </p>
              ) : (
                <div className="mt-3.5">
                  <div className="grid grid-cols-12 gap-2 border-b border-[var(--line)] pb-2 text-[11px] font-medium text-[var(--subtle)]">
                    <span className="col-span-6">Konu</span>
                    <span className="col-span-3 hidden sm:block">Durum</span>
                    <span className="col-span-6 sm:col-span-3 text-right">Süre / İşlem</span>
                  </div>

                  <ul className="divide-y divide-[var(--line)]">
                    {todayPlanItems.map((item) => {
                      const topic = topicMap.get(item.topicId);
                      const subj = topic ? subjectMap.get(topic.subjectId) : null;
                      const shortSubj = subj ? subj.name.split('(')[0].split('—')[0].trim() : 'Ders';
                      const initial = shortSubj.charAt(0).toUpperCase();
                      const tone = AVATAR_TONES[hashColorIndex(shortSubj)];
                      const isActiveHere = timer.topicId === item.topicId;

                      return (
                        <li
                          key={item.id}
                          className="group grid grid-cols-12 items-center gap-2 py-2.5 transition-colors hover:bg-[var(--hover)]/50"
                        >
                          <div className="col-span-7 sm:col-span-6 flex min-w-0 items-center gap-2.5">
                            <AnimatedTaskCheck
                              size="sm"
                              checked={item.completed}
                              onToggle={() => onTogglePlanCompleted(item.id, !item.completed)}
                              ariaLabel={`${topic?.title ?? 'Konu'} tamamlandı`}
                            />
                            <span
                              className={`hidden sm:flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${tone}`}
                              aria-hidden="true"
                            >
                              {initial}
                            </span>
                            <button
                              type="button"
                              onClick={() => topic && onSelectTopic(topic)}
                              className="min-w-0 flex-1 text-left"
                            >
                              <div
                                className={`truncate text-[13px] font-semibold ${
                                  item.completed
                                    ? 'text-[var(--muted)] line-through'
                                    : 'text-[var(--ink)]'
                                }`}
                              >
                                {topic?.title ?? 'Konu'}
                              </div>
                              <div className="truncate text-[11px] text-[var(--muted)]">
                                {shortSubj}
                                {item.note ? ` · ${item.note}` : ''}
                              </div>
                            </button>
                          </div>

                          <div className="col-span-3 hidden sm:flex items-center">
                            {item.completed ? (
                              <span className="rounded-md bg-[var(--bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--muted)]">
                                Tamamlandı
                              </span>
                            ) : isActiveHere ? (
                              <span className="rounded-md bg-[var(--info-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--info)]">
                                Odakta
                              </span>
                            ) : (
                              <span className="rounded-md bg-[var(--amber-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--amber)]">
                                Bekliyor
                              </span>
                            )}
                          </div>

                          <div className="col-span-5 sm:col-span-3 flex items-center justify-end gap-1">
                            <span className="font-mono-tech tabular-nums mr-1 text-xs font-medium text-[var(--ink)]">
                              {item.plannedMinutes} dk
                            </span>
                            {!item.completed && topic && (
                              <button
                                type="button"
                                onClick={() => onStartTimer(topic.id)}
                                aria-label={`${topic.title} odak başlat`}
                                title="Odak Başlat"
                                className="btn-tactile flex h-7 w-7 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--lime-ink)]"
                              >
                                <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                              </button>
                            )}
                            {!item.completed && (
                              <button
                                type="button"
                                onClick={() => onMovePlanItemNextDay(item.id)}
                                aria-label="Yarına aktar"
                                title="Yarına Aktar"
                                className="btn-tactile flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--ink)]"
                              >
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeletePlanItem(item.id)}
                              aria-label="Sil"
                              title="Sil"
                              className="btn-tactile flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )
            ) : (
              /* Reviews Tab inside Flow Card */
              <div className="mt-3.5 divide-y divide-[var(--line)]">
                {endOfDayItems.length === 0 && dueWeeklyReviews.length === 0 ? (
                  <p className="py-8 text-center text-xs text-[var(--muted)]">
                    Şu an bekleyen gün sonu veya +7 gün tekrarı yok.
                  </p>
                ) : (
                  <>
                    {endOfDayItems.map((item) => (
                      <div key={item.topic.id} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <AnimatedTaskCheck
                            size="sm"
                            checked={item.reviewedTonight}
                            onToggle={() => onToggleEndOfDayReview(item.topic.id)}
                            ariaLabel={`${item.topic.title} akşam tekrarı`}
                          />
                          <button
                            type="button"
                            onClick={() => onSelectTopic(item.topic)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div
                              className={`truncate text-[13px] font-semibold ${
                                item.reviewedTonight ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'
                              }`}
                            >
                              {item.topic.title}
                            </div>
                            <div className="truncate text-[11px] text-[var(--muted)]">
                              Gün Sonu Tekrarı · {formatDuration(item.studiedSecondsToday)}
                            </div>
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectTopic(item.topic)}
                          className="btn-tactile rounded-full border border-[var(--line)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
                        >
                          Notu Aç
                        </button>
                      </div>
                    ))}
                    {dueWeeklyReviews.map((item) => (
                      <div key={item.topic.id} className="flex items-center justify-between gap-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => onSelectTopic(item.topic)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="truncate text-[13px] font-semibold text-[var(--ink)]">
                            {item.topic.title}
                          </div>
                          <div className="truncate text-[11px] text-[var(--muted)]">
                            +7 Gün Tekrar · {formatTurkishDate(item.dueDate)}
                          </div>
                        </button>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onToggleWeeklyReview(item.topic.id, 'r2')}
                            className="btn-tactile inline-flex items-center gap-1 rounded-full border border-[var(--line-strong)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)]"
                          >
                            <CheckCircle2 className="h-3 w-3 text-[var(--sage)]" />
                            Tamam
                          </button>
                          <button
                            type="button"
                            onClick={() => onStartTimer(item.topic.id)}
                            className="btn-lime px-2.5 py-1 text-[11px]"
                          >
                            Başlat
                          </button>
                        </div>
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Elera Peak Activity Times Today Card (5 cols) */}
        <section className="coach-card flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg)] text-[var(--ink)]">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Haftalık Odak Ritmi
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('journal')}
                aria-label="Detaylı analiz"
                className="btn-tactile rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>

            {/* 3 Mini KPI Tiles inside Chart Card (Elera exact style) */}
            <div className="mt-3.5 grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-center">
                <div className="font-mono-tech tabular-nums text-sm font-bold text-[var(--ink)]">
                  {weekBarData.avgMin} dk
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--muted)]">Günlük ort.</div>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-center">
                <div className="font-mono-tech tabular-nums text-sm font-bold text-[var(--ink)]">
                  {weekBarData.totalWeekMin} dk
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--muted)]">Bu hafta</div>
              </div>
              <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 py-2 text-center">
                <div className="font-mono-tech tabular-nums text-sm font-bold text-[var(--sage)]">
                  {settings.dailyTargetMinutes} dk
                </div>
                <div className="mt-0.5 text-[10px] text-[var(--muted)]">Gün hedefi</div>
              </div>
            </div>

            {/* Vertical Bar Chart — Only TODAY's Bar Is Bright Elera Lime! */}
            <div className="mt-5 flex h-36 items-end gap-2.5">
              {weekBarData.days.map((d) => {
                const ratio = Math.max(0.08, d.minutes / weekBarData.maxMin);
                return (
                  <div key={d.iso} className="flex flex-1 flex-col items-center gap-1.5">
                    <div className="flex h-28 w-full items-end">
                      <div
                        title={`${d.label}: ${d.minutes} dk`}
                        className={`w-full origin-bottom rounded-lg transition-transform duration-300 ${
                          d.isToday
                            ? 'bg-[var(--lime)]'
                            : d.minutes > 0
                            ? 'bg-[var(--line-strong)]'
                            : 'bg-[var(--bg)]'
                        }`}
                        style={{
                          height: '100%',
                          transform: `scaleY(${Math.min(1, ratio)})`,
                        }}
                      />
                    </div>
                    <span
                      className={`text-[11px] ${
                        d.isToday ? 'font-bold text-[var(--ink)]' : 'font-medium text-[var(--muted)]'
                      }`}
                    >
                      {d.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Bottom Intensity Gradient Bar (Elera Less busy -> Busy) */}
          <div className="mt-3.5 border-t border-[var(--line)] pt-2.5">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
              <div
                className="h-full w-2/3 rounded-full"
                style={{
                  background: 'linear-gradient(90deg, var(--bg) 0%, var(--lime) 65%, var(--bg) 100%)',
                }}
              />
            </div>
            <div className="mt-1 flex items-center justify-between text-[10px] text-[var(--subtle)]">
              <span>Az yoğun</span>
              <span>Yoğun tempo</span>
            </div>
          </div>
        </section>
      </div>

      {/* 3. ELERA BOTTOM 3-COLUMN BENTO: Dark Calendar + Pastel Bubbles + Actionable Queue */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        {/* COL 1: Dark Contrast Monthly Focus Dot-Matrix Calendar (Elera #1D1E1D Card!) */}
        <section className="elera-contrast-card flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 text-white">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-semibold text-[var(--contrast-ink)]">
                  {monthCalendar.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('journal')}
                aria-label="Çalışma günlüğüne git"
                className="rounded-lg p-1 text-[var(--contrast-muted)] hover:bg-white/10 hover:text-white"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-7 gap-1.5 text-center text-[10px] font-semibold text-[var(--contrast-muted)]">
              {['P', 'S', 'Ç', 'P', 'C', 'C', 'P'].map((lbl, idx) => (
                <span key={idx}>{lbl}</span>
              ))}
            </div>

            <div className="mt-2 grid grid-cols-7 gap-1.5">
              {monthCalendar.cells.map((cell) => {
                if (cell.day === null) {
                  return <span key={cell.key} className="aspect-square" />;
                }
                const studied = (cell.minutes ?? 0) > 0;
                return (
                  <div
                    key={cell.key}
                    title={
                      cell.iso
                        ? `${formatTurkishDate(cell.iso)} · ${cell.minutes ?? 0} dk`
                        : undefined
                    }
                    className={`font-mono-tech tabular-nums flex aspect-square items-center justify-center rounded-full text-[11px] font-semibold transition-transform ${
                      cell.isToday
                        ? 'bg-[var(--lime)] text-[var(--lime-ink)] scale-105'
                        : studied
                        ? 'bg-white/20 text-white'
                        : cell.isFuture
                        ? 'border border-white/10 text-white/25'
                        : 'bg-[var(--contrast-cell)] text-[var(--contrast-muted)]'
                    }`}
                  >
                    {cell.isToday ? (
                      cell.minutes && cell.minutes > 0 ? cell.minutes : cell.day
                    ) : studied ? (
                      <Check className="h-3 w-3 stroke-[2.6]" aria-hidden="true" />
                    ) : (
                      cell.day
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* COL 2: Elera Daily Caseload Proportional Pastel Bubble Cluster */}
        <section className="coach-card flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg)] text-[var(--ink)]">
                <PieChart className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">Ders Yükü Dağılımı</h2>
                <p className="text-[10.5px] text-[var(--muted)]">{poolShareData.sourceLabel}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('curriculum')}
              aria-label="Yol haritasına git"
              className="rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>

          {/* Overlapping Proportional Pastel Circles */}
          <div className="relative mx-auto my-4 flex h-40 w-full max-w-[230px] items-center justify-center">
            <div
              className="flex h-28 w-28 -translate-x-5 items-center justify-center rounded-full shadow-xs transition-transform"
              style={{ backgroundColor: 'var(--bubble-a)' }}
            >
              <span className="font-mono-tech tabular-nums text-lg font-bold text-[#121412] dark:text-[var(--ink)]">
                %{poolShareData.commonPct}
              </span>
            </div>
            <div
              className="flex h-20 w-20 translate-x-10 -translate-y-6 items-center justify-center rounded-full shadow-xs"
              style={{ backgroundColor: 'var(--bubble-b)' }}
            >
              <span className="font-mono-tech tabular-nums text-xs font-bold text-[#121412] dark:text-[var(--ink)]">
                %{poolShareData.alesPct}
              </span>
            </div>
            <div
              className="flex h-16 w-16 translate-x-7 translate-y-8 items-center justify-center rounded-full shadow-xs"
              style={{ backgroundColor: 'var(--bubble-c)' }}
            >
              <span className="font-mono-tech tabular-nums text-xs font-bold text-[#121412] dark:text-[var(--ink)]">
                %{poolShareData.agsPct}
              </span>
            </div>
          </div>

          {/* Clean Legend */}
          <div className="grid grid-cols-3 gap-2 border-t border-[var(--line)] pt-3 text-[11px] text-[var(--muted)]">
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--bubble-a)' }} />
              <span className="truncate font-medium">Ortak</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--bubble-b)' }} />
              <span className="truncate font-medium">ALES</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: 'var(--bubble-c)' }} />
              <span className="truncate font-medium">AGS</span>
            </div>
          </div>
        </section>

        {/* COL 3: Elera Staff Tasks & Authorizations -> Koç Önerileri & Aksiyonlar */}
        <section className="coach-card flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg)] text-[var(--ink)]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
                <h2 className="text-sm font-semibold text-[var(--ink)]">
                  Öncelikli Koç Adımları
                </h2>
              </div>
              <span className="font-mono-tech tabular-nums rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                {priorityQueue.length}
              </span>
            </div>

            <div className="mt-3 divide-y divide-[var(--line)]">
              {priorityQueue.map((entry, idx) => {
                const testStats = computeTopicTestStats(entry.topic.id, testRecords);
                return (
                  <div
                    key={entry.topic.id}
                    className="flex items-center justify-between gap-2.5 py-2.5 first:pt-1 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onSelectTopic(entry.topic)}
                        className="block w-full truncate text-left text-xs font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
                      >
                        {entry.topic.title}
                      </button>
                      <div className="truncate text-[10.5px] text-[var(--muted)]">
                        {entry.reasonLabel}
                        {testStats.latestAccuracy !== null ? ` · Test %${testStats.latestAccuracy}` : ''}
                      </div>
                    </div>

                    {idx === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          const existsToday = todayPlanItems.some((p) => p.topicId === entry.topic.id);
                          if (!existsToday) {
                            onAddPlanItem({
                              weekStart: currentWeekStart,
                              dayIndex: todayDayIndex,
                              topicId: entry.topic.id,
                              plannedMinutes: 45,
                              completed: false,
                              note: 'Koç önceliği',
                            });
                          }
                          onStartTimer(entry.topic.id);
                        }}
                        className="btn-primary shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold"
                      >
                        Başlat
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectTopic(entry.topic)}
                        className="btn-tactile shrink-0 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
                      >
                        İncele
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-2.5 text-[11px]">
            <button
              type="button"
              onClick={() => setPhotoAiOpen((v) => !v)}
              className="btn-tactile inline-flex items-center gap-1.5 font-semibold text-[var(--ink)] hover:text-[var(--accent)]"
            >
              <ImagePlus className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              Soru Fotoğrafı Çöz (AI)
            </button>
            <button
              type="button"
              onClick={() => {
                const tomWeek = getMondayOfWeekISO(new Date(`${tomorrowISO}T12:00:00`));
                const tomIdx = getDayIndexFromMonday(tomorrowISO);
                if (priorityQueue[0]) {
                  onAddPlanItem({
                    weekStart: tomWeek,
                    dayIndex: tomIdx,
                    topicId: priorityQueue[0].topic.id,
                    plannedMinutes: 45,
                    completed: false,
                    note: 'Yarın öncelik',
                  });
                }
                onNavigateTab('planner');
              }}
              className="text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Yarını Planla →
            </button>
          </div>
        </section>
      </div>

      {/* Expandable Quick Photo AI Strip */}
      {photoAiOpen && (
        <section className="coach-card animate-panel-enter p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              Hızlı Soru Fotoğrafı Çözümü (AI)
            </h3>
            <button
              type="button"
              onClick={() => setPhotoAiOpen(false)}
              aria-label="Kapat"
              className="btn-tactile rounded-lg p-1 text-[var(--muted)] hover:bg-[var(--hover)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <QuestionPhotoAnalyzer
            curriculumTopics={visibleTopics}
            model={settings.geminiModels.explain}
            onApiError={onApiError}
          />
        </section>
      )}
    </div>
  );
};
