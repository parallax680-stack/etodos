import React, { useMemo, useState } from 'react';
import {
  Play,
  Plus,
  Trash2,
  ArrowRight,
  ImagePlus,
  X,
  ChevronRight,
  CalendarDays,
  CheckCircle2,
  RotateCcw,
  BookOpen,
  Flame,
  Sparkles,
  FileText,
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
  getDayIndexFromMonday,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import { getEndOfDayReviewItems } from '../utils/priorityEngine';
import { isTopicCompleted } from '../utils/progressStats';
import { CompactTimerCard } from '../components/CompactTimerCard';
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
  onOpenFocusStudio: () => void;
  onAddPlanItem: (item: Omit<WeeklyPlanItem, 'id' | 'createdAt'>) => void;
  onUpdatePlanItem: (id: string, patch: Partial<WeeklyPlanItem>) => void;
  onMovePlanItemNextDay: (id: string) => void;
  onDeletePlanItem: (id: string) => void;
  onTogglePlanCompleted: (id: string, completed: boolean) => void;
  onToggleEndOfDayReview: (topicId: string) => void;
  onToggleWeeklyReview: (topicId: string, stage: keyof TopicReviews) => void;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onNavigateTab: (tab: NavTab) => void;
  onApiError: (msg: string | null) => void;
}

type SmartTab = 'today' | 'tomorrow' | 'reviews';

const DURATION_OPTIONS = [30, 45, 60, 90] as const;

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 12) return 'Günaydın';
  if (hour >= 12 && hour < 18) return 'İyi çalışmalar';
  return 'İyi akşamlar';
}

function computeStudyStreak(logs: StudyLogEntry[], todayISO: string): number {
  const activeDates = new Set(logs.filter((l) => l.durationSeconds >= 60).map((l) => l.date));
  if (activeDates.size === 0) return 0;
  let streak = 0;
  let cursor = activeDates.has(todayISO) ? todayISO : addDaysISO(todayISO, -1);
  while (activeDates.has(cursor)) {
    streak += 1;
    cursor = addDaysISO(cursor, -1);
  }
  return streak;
}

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
  onOpenFocusStudio,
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
  const todayISO = getTodayISO();
  const tomorrowISO = addDaysISO(todayISO, 1);
  const currentWeekStart = getMondayOfWeekISO();
  const todayDayIndex = getDayIndexFromMonday(todayISO);

  const [activeSmartTab, setActiveSmartTab] = useState<SmartTab>('today');
  const [quickPool, setQuickPool] = useState<ExamPool>('common');
  const [quickTopicId, setQuickTopicId] = useState<string>('');
  const [quickMinutes, setQuickMinutes] = useState<number>(45);
  const [quickNote, setQuickNote] = useState<string>('');
  const [photoAiOpen, setPhotoAiOpen] = useState<boolean>(false);
  const [overdueExpanded, setOverdueExpanded] = useState<boolean>(false);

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

  const tomorrowPlanItems = useMemo(
    () => weeklyPlans.filter((p) => addDaysISO(p.weekStart, p.dayIndex) === tomorrowISO),
    [weeklyPlans, tomorrowISO]
  );

  const thisWeekItems = useMemo(
    () => weeklyPlans.filter((p) => p.weekStart === currentWeekStart),
    [weeklyPlans, currentWeekStart]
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

  const todayStudiedSeconds = useMemo(() => {
    const logged = logs
      .filter((l) => l.date === todayISO)
      .reduce((acc, l) => acc + l.durationSeconds, 0);
    return logged + (timer.topicId ? elapsedSeconds : 0);
  }, [logs, todayISO, timer.topicId, elapsedSeconds]);

  const dailyTargetSeconds = Math.max(1, settings.dailyTargetMinutes * 60);
  const dailyPercent = Math.min(100, Math.round((todayStudiedSeconds / dailyTargetSeconds) * 100));
  const studyStreak = useMemo(() => computeStudyStreak(logs, todayISO), [logs, todayISO]);

  const todayPendingItems = useMemo(
    () => todayPlanItems.filter((i) => !i.completed),
    [todayPlanItems]
  );
  const todayPendingCount = todayPendingItems.length;
  const todayCompletedCount = todayPlanItems.length - todayPendingCount;
  const thisWeekCompletedCount = thisWeekItems.filter((i) => i.completed).length;

  const pendingReviewCount =
    endOfDayItems.filter((i) => !i.reviewedTonight).length + dueWeeklyReviews.length;

  // Smart Coach First-Step Recommendation
  const coachBriefing = useMemo(() => {
    if (todayPendingItems.length > 0) {
      const nextItem = todayPendingItems[0];
      const topic = topicMap.get(nextItem.topicId) ?? null;
      const subj = topic ? subjectMap.get(topic.subjectId) : null;
      return {
        mode: 'today_task' as const,
        tag: 'Sıradaki Görev',
        headline: topic?.title ?? 'Günlük Görev',
        detail: `${subj ? `${subj.name.split('(')[0].trim()} · ` : ''}${nextItem.plannedMinutes} dk planlandı${nextItem.note ? ` · ${nextItem.note}` : ''}`,
        topic,
        planItem: nextItem,
      };
    }

    if (overduePlanItems.length > 0) {
      const firstOverdue = overduePlanItems[0];
      const topic = topicMap.get(firstOverdue.topicId) ?? null;
      return {
        mode: 'overdue' as const,
        tag: `${overduePlanItems.length} Geciken Görev`,
        headline: topic?.title ?? 'Önceki Günden Kalan',
        detail: 'Önceki günden kalan ilk konuyu bugüne alıp temiz bir başlangıç yapalım.',
        topic,
        planItem: firstOverdue,
      };
    }

    if (dueWeeklyReviews.length > 0) {
      const firstRev = dueWeeklyReviews[0];
      return {
        mode: 'review' as const,
        tag: 'Haftalık Pekiştirme',
        headline: firstRev.topic.title,
        detail: `${firstRev.subjectName} · +7 gün tekrar zamanı geldi — kısa tekrar hafızayı kilitler.`,
        topic: firstRev.topic,
        planItem: null,
      };
    }

    if (todayPlanItems.length > 0 && todayPendingItems.length === 0) {
      return {
        mode: 'all_done' as const,
        tag: 'Gün Tamamlandı',
        headline: 'Bugünün tüm görevlerini bitirdin',
        detail: 'Harika tempo. İstersen Soru & PDF kitabından 1 deneme testi çöz veya akşam tekrarlarına göz at.',
        topic: null,
        planItem: null,
      };
    }

    // Empty plan -> suggest first uncompleted Phase 1 Ortak topic
    const recommendedTopic =
      visibleTopics.find((t) => t.pool === 'common' && !isTopicCompleted(progressMap[t.id])) ??
      visibleTopics.find((t) => !isTopicCompleted(progressMap[t.id])) ??
      visibleTopics[0] ??
      null;
    const subj = recommendedTopic ? subjectMap.get(recommendedTopic.subjectId) : null;

    return {
      mode: 'suggest_topic' as const,
      tag: 'Koç Önerisi · 1. Öncelik Ortak',
      headline: recommendedTopic?.title ?? 'Bugünkü ilk çalışma bloğunu seç',
      detail: recommendedTopic
        ? `${subj ? `${subj.name.split('(')[0].trim()} · ` : ''}Hem ALES hem MEB-AGS için yüksek getirili ilk adım. 45 dakikalık blokla başlayalım.`
        : 'Aşağıdan ilk görevini ekleyerek programa başla.',
      topic: recommendedTopic,
      planItem: null,
    };
  }, [
    todayPendingItems,
    overduePlanItems,
    dueWeeklyReviews,
    todayPlanItems.length,
    visibleTopics,
    progressMap,
    topicMap,
    subjectMap,
  ]);

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveQuickTopicId) return;
    const targetISO = activeSmartTab === 'tomorrow' ? tomorrowISO : todayISO;
    const targetWeekStart = getMondayOfWeekISO(new Date(`${targetISO}T12:00:00`));
    const targetDayIndex = getDayIndexFromMonday(targetISO);
    onAddPlanItem({
      weekStart: targetWeekStart,
      dayIndex: targetDayIndex,
      topicId: effectiveQuickTopicId,
      plannedMinutes: quickMinutes,
      completed: false,
      note: quickNote.trim(),
    });
    setQuickNote('');
  };

  const handleMoveOverdueToToday = (itemId: string) => {
    onUpdatePlanItem(itemId, {
      weekStart: currentWeekStart,
      dayIndex: todayDayIndex,
    });
  };

  const handleMoveAllOverdueToToday = () => {
    for (const item of overduePlanItems) {
      onUpdatePlanItem(item.id, {
        weekStart: currentWeekStart,
        dayIndex: todayDayIndex,
      });
    }
    setOverdueExpanded(false);
  };

  const handleBriefingPrimaryAction = () => {
    if (coachBriefing.mode === 'today_task' && coachBriefing.topic) {
      onStartTimer(coachBriefing.topic.id);
      return;
    }
    if (coachBriefing.mode === 'overdue' && coachBriefing.planItem) {
      handleMoveOverdueToToday(coachBriefing.planItem.id);
      if (coachBriefing.topic) onStartTimer(coachBriefing.topic.id);
      return;
    }
    if (coachBriefing.mode === 'review' && coachBriefing.topic) {
      onStartTimer(coachBriefing.topic.id);
      return;
    }
    if (coachBriefing.mode === 'suggest_topic' && coachBriefing.topic) {
      onAddPlanItem({
        weekStart: currentWeekStart,
        dayIndex: todayDayIndex,
        topicId: coachBriefing.topic.id,
        plannedMinutes: 45,
        completed: false,
        note: 'Koç öncelik bloğu',
      });
      onStartTimer(coachBriefing.topic.id);
      return;
    }
    onNavigateTab('pdf');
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
      {/* 1. HIGH-CONTRAST DAILY COACH BRIEFING HERO */}
      <section className="coach-briefing overflow-hidden p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--brief-muted)]">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-[var(--brief-ink)]">{getTimeGreeting()}</span>
            <span aria-hidden="true">·</span>
            <span>{formatTurkishDate(todayISO)}</span>
          </div>

          <div className="flex flex-wrap items-center gap-3 font-mono-tech tabular-nums text-[11px]">
            <span className="inline-flex items-center gap-1 text-[var(--brief-ink)]">
              <Flame className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              {studyStreak} gün seri
            </span>
            <span aria-hidden="true" className="opacity-40">
              |
            </span>
            <span>
              ALES/1 <strong className="text-[var(--brief-ink)]">{alesDays >= 0 ? `${alesDays}g` : 'Bitti'}</strong>
            </span>
            <span>
              MEB-AGS <strong className="text-[var(--brief-ink)]">{agsDays >= 0 ? `${agsDays}g` : 'Bitti'}</strong>
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-2.5 py-0.5 text-[11px] font-medium text-white/90">
              <Sparkles className="h-3 w-3 text-blue-400" aria-hidden="true" />
              <span>{coachBriefing.tag}</span>
            </div>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight text-[var(--brief-ink)] sm:text-[28px]">
              {coachBriefing.headline}
            </h1>
            <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-[var(--brief-muted)] sm:text-[13px]">
              {coachBriefing.detail}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleBriefingPrimaryAction}
              className="btn-tactile inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-xs font-semibold text-[#09090b] hover:bg-zinc-200 whitespace-nowrap"
            >
              {coachBriefing.mode === 'all_done' ? (
                <>
                  <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Soru &amp; PDF Aç</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>
                    {coachBriefing.mode === 'suggest_topic'
                      ? 'Bugüne Ekle & Başlat'
                      : coachBriefing.mode === 'overdue'
                      ? 'Bugüne Al & Başlat'
                      : 'Odak Oturumu Başlat'}
                  </span>
                </>
              )}
            </button>

            {coachBriefing.topic && (
              <button
                type="button"
                onClick={() => coachBriefing.topic && onSelectTopic(coachBriefing.topic)}
                className="btn-tactile inline-flex h-10 items-center gap-1.5 rounded-lg border border-white/15 bg-white/6 px-3.5 text-xs font-semibold text-white hover:bg-white/12 whitespace-nowrap"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Konu Notu</span>
              </button>
            )}
          </div>
        </div>

        {/* Daily Study Target Progress Bar */}
        <div className="mt-5 border-t border-[var(--brief-line)] pt-3.5">
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className="text-[var(--brief-muted)]">
              Günlük Odak Hedefi ({settings.dailyTargetMinutes} dk)
            </span>
            <span className="font-mono-tech tabular-nums font-semibold text-[var(--brief-ink)]">
              {formatDuration(todayStudiedSeconds)} · %{dailyPercent}
            </span>
          </div>
          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full w-full origin-left rounded-full bg-emerald-400 transition-transform duration-300"
              style={{ transform: `scaleX(${Math.max(0.01, dailyPercent / 100)})` }}
            />
          </div>
        </div>
      </section>

      {/* 2. ASYMMETRIC 8 + 4 MODERN COACH WORKSPACE */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-12 lg:items-start">
        {/* LEFT 8 COLS: Things / Linear Task Sheet */}
        <div className="min-w-0 space-y-4 lg:col-span-8">
          {/* Overdue Carry-Over Strip */}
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
                    Önceki günlerden kalan{' '}
                    <strong className="font-mono-tech tabular-nums">{overduePlanItems.length}</strong>{' '}
                    görev
                  </span>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleMoveAllOverdueToToday}
                    className="btn-tactile rounded-md bg-[var(--danger)] px-2.5 py-1 text-[11px] font-semibold text-white"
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
                            className="btn-tactile rounded-md border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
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

          {/* Primary Clean Task Sheet */}
          <section className="coach-card min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
              <div
                role="tablist"
                aria-label="Görev görünümleri"
                className="inline-flex max-w-full items-center gap-1 rounded-lg bg-[var(--bg)] p-0.5"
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
                      className={`btn-tactile inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                        active
                          ? 'border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]'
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

              <span className="font-mono-tech tabular-nums text-[11px] font-medium text-[var(--muted)]">
                Bugün {todayCompletedCount}/{todayPlanItems.length} · Bu hafta {thisWeekCompletedCount}/{thisWeekItems.length}
              </span>
            </div>

            {/* Inline Quick-Add Form */}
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
                    className="w-full min-w-0 max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs leading-5 font-medium text-[var(--ink)] outline-none transition-colors focus:border-[var(--accent)]"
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
                      className="block h-9 min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none transition-colors focus:border-[var(--accent)]"
                    />

                    <button
                      type="submit"
                      className="btn-primary inline-flex h-9 items-center justify-center gap-1.5 px-4 text-xs font-semibold whitespace-nowrap shrink-0"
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
                      Yukarıdaki koç önerisiyle hemen başlayabilir veya buradan istediğin konuyu programa ekleyebilirsin.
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
                                isTimerHere ? 'bg-[var(--accent-soft)]/60' : ''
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
                                    {subj ? ` · ${subj.name.split('(')[0].trim()}` : ''}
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
                                      {subj ? ` · ${subj.name.split('(')[0].trim()}` : ''}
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

        {/* RIGHT 4 COLS: Lightweight Typographic Timer + Exam Readiness Bars */}
        <aside className="min-w-0 space-y-4 lg:col-span-4">
          <CompactTimerCard
            curriculum={curriculum}
            progressMap={progressMap}
            oabtEnabled={settings.oabtEnabled}
            timer={timer}
            elapsedSeconds={elapsedSeconds}
            onSetMode={onSetTimerMode}
            onSetPomodoroPreset={onSetPomodoroPreset}
            onSwitchPomodoroPhase={onSwitchPomodoroPhase}
            onStartTimer={onStartTimer}
            onPauseTimer={onPauseTimer}
            onResumeTimer={onResumeTimer}
            onAddLap={onAddTimerLap}
            onFinishTimer={onFinishTimer}
            onDiscardTimer={onDiscardTimer}
            onOpen3DStudio={onOpenFocusStudio}
          />

          {/* Exam Readiness Progress Card */}
          <section className="coach-card p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold text-[var(--ink)]">
                Sınav Hazırlık Temposu
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('curriculum')}
                className="text-[11px] font-semibold text-[var(--accent)] hover:underline"
              >
                Yol Haritası
              </button>
            </div>

            <button
              type="button"
              onClick={() => onNavigateTab('curriculum')}
              className="block w-full text-left group"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--ink)] group-hover:text-[var(--accent)] transition-colors">
                  2027 ALES/1
                </span>
                <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
                  {alesDays >= 0 ? `${alesDays} gün` : 'Bitti'} ·{' '}
                  <strong className="text-[var(--ink)]">%{alesPercent}</strong>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[var(--accent)] transition-transform duration-300"
                  style={{ transform: `scaleX(${Math.max(0.02, alesPercent / 100)})` }}
                />
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateTab('curriculum')}
              className="block w-full text-left group"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--ink)] group-hover:text-[var(--sage)] transition-colors">
                  2027 MEB-AGS-P1
                </span>
                <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
                  {agsDays >= 0 ? `${agsDays} gün` : 'Bitti'} ·{' '}
                  <strong className="text-[var(--ink)]">%{agsPercent}</strong>
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[var(--sage)] transition-transform duration-300"
                  style={{ transform: `scaleX(${Math.max(0.02, agsPercent / 100)})` }}
                />
              </div>
            </button>

            <div className="grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-3">
              <button
                type="button"
                onClick={() => onNavigateTab('planner')}
                className="btn-tactile inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <CalendarDays className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                Haftalık Plan
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('pdf')}
                className="btn-tactile inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <BookOpen className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                Soru &amp; PDF
              </button>
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
};
