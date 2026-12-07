import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  ArrowRight,
  Sparkles,
  AlertCircle,
  Check,
  Play,
  Wand2,
} from 'lucide-react';
import {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CurriculumData,
  CurriculumTopic,
  ExamPool,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import {
  TURKISH_WEEKDAYS,
  addDaysISO,
  formatTurkishDate,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import {
  buildPriorityWeeklyPlan,
  getSubjectPhase,
  getWeakAndWeeklyReviewQueue,
} from '../utils/priorityEngine';
import { isTopicCompleted } from '../utils/progressStats';
import { buildFullCockpitContext } from '../utils/aiContextBuilder';
import { generateWeeklyPlanSuggestion } from '../services/geminiService';
import { MarkdownView } from '../components/MarkdownView';
import { AnimatedTaskCheck } from '../components/AnimatedTaskCheck';

interface WeeklyPlannerPageProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs: Record<string, WeeklyDayConfig>;
  recentActivities?: ActivityEvent[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  timer?: ActiveTimerState;
  elapsedTimerSeconds?: number;
  settings: AppSettings;
  onAddPlanItem: (item: Omit<WeeklyPlanItem, 'id' | 'createdAt'>) => void;
  onAddPlanBatch: (items: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>) => void;
  onUpdatePlanItem: (id: string, patch: Partial<WeeklyPlanItem>) => void;
  onMovePlanItemNextDay: (id: string) => void;
  onDeletePlanItem: (id: string) => void;
  onSetDayConfig: (weekStart: string, dayIndex: number, targetMinutes: number, note: string) => void;
  onStartTimer: (topicId: string) => void;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onApiError: (msg: string | null) => void;
}

interface AiSuggestedItem {
  dayIndex: number;
  topicTitle: string;
  plannedMinutes: number;
  note: string;
}

export const WeeklyPlannerPage: React.FC<WeeklyPlannerPageProps> = ({
  curriculum,
  progressMap,
  logs,
  testRecords,
  weeklyPlans,
  weeklyDayConfigs,
  recentActivities,
  noteImages,
  pdfWorkspace,
  timer,
  elapsedTimerSeconds,
  settings,
  onAddPlanItem,
  onAddPlanBatch,
  onUpdatePlanItem,
  onMovePlanItemNextDay,
  onDeletePlanItem,
  onStartTimer,
  onSelectTopic,
  onApiError,
}) => {
  const [weekStart, setWeekStart] = useState<string>(() => getMondayOfWeekISO());
  const [addingDay, setAddingDay] = useState<number | null>(null);
  const [pickerPool, setPickerPool] = useState<ExamPool>('common');
  const [selectedTopicId, setSelectedTopicId] = useState<string>('');
  const [plannedMinutes, setPlannedMinutes] = useState<number>(60);
  const [itemNote, setItemNote] = useState<string>('');
  const [recentlyCompletedId, setRecentlyCompletedId] = useState<string | null>(null);
  const [quickFillMsg, setQuickFillMsg] = useState<string | null>(null);

  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiMarkdown, setAiMarkdown] = useState<string | null>(null);
  const [aiSuggestedItems, setAiSuggestedItems] = useState<AiSuggestedItem[]>([]);

  const todayISO = getTodayISO();

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => settings.oabtEnabled || !s.isOabt),
    [curriculum.subjects, settings.oabtEnabled]
  );

  const visibleTopics = useMemo(
    () => curriculum.topics.filter((t) => visibleSubjects.some((s) => s.id === t.subjectId)),
    [curriculum.topics, visibleSubjects]
  );

  const topicMap = useMemo(
    () => new Map(curriculum.topics.map((t) => [t.id, t])),
    [curriculum.topics]
  );

  const poolTopics = useMemo(
    () => visibleTopics.filter((t) => t.pool === pickerPool),
    [visibleTopics, pickerPool]
  );

  const effectiveSelectedTopicId = useMemo(() => {
    if (poolTopics.some((t) => t.id === selectedTopicId)) return selectedTopicId;
    return poolTopics[0]?.id ?? '';
  }, [poolTopics, selectedTopicId]);

  const shiftWeek = (deltaDays: number) => {
    setWeekStart((prev) => addDaysISO(prev, deltaDays));
    setQuickFillMsg(null);
  };

  const handleToggleItemComplete = (item: WeeklyPlanItem) => {
    const nextCompleted = !item.completed;
    onUpdatePlanItem(item.id, { completed: nextCompleted });
    if (nextCompleted) {
      setRecentlyCompletedId(item.id);
      window.setTimeout(() => {
        setRecentlyCompletedId((curr) => (curr === item.id ? null : curr));
      }, 600);
    }
  };

  const handlePriorityAutoFill = () => {
    const existingWeekPlans = weeklyPlans.filter((p) => p.weekStart === weekStart);
    const items = buildPriorityWeeklyPlan({
      curriculum,
      progressMap,
      testRecords,
      existingWeekPlans,
      weekStart,
      todayISO,
      dailyTargetMinutes: settings.dailyTargetMinutes,
      oabtEnabled: settings.oabtEnabled,
    });
    if (items.length === 0) {
      setQuickFillMsg('Bu hafta zaten günlük hedefine göre dolu.');
      return;
    }
    onAddPlanBatch(items);
    const isEndOfCurrentWeek = addDaysISO(weekStart, 6) === todayISO;
    setQuickFillMsg(
      isEndOfCurrentWeek
        ? `Bugün için ${items.length} öncelikli Ortak konu eklendi. Yarın (Pazartesi) için sağ okla gelecek haftaya geçip tüm haftayı doldurabilirsin.`
        : `${items.length} konu öncelik sırasına göre (önce Ortak Sözel & Sayısal) haftaya eklendi.`
    );
  };

  const handleGenerateAiPlan = async () => {
    setAiError(null);
    setQuickFillMsg(null);
    setAiLoading(true);

    const subjectMap = new Map(visibleSubjects.map((s) => [s.id, s]));
    const phase1Topics: string[] = [];
    const phase2Topics: string[] = [];
    const phase3Topics: string[] = [];
    const inProgressTopics: string[] = [];
    let completedCount = 0;

    for (const t of visibleTopics) {
      const prog = progressMap[t.id];
      if (isTopicCompleted(prog)) {
        completedCount++;
        continue;
      }
      if (prog?.status === 'in_progress') {
        inProgressTopics.push(t.title);
      }
      const subj = subjectMap.get(t.subjectId);
      const phase = subj ? getSubjectPhase(subj) : 1;
      if (phase === 1) phase1Topics.push(t.title);
      else if (phase === 2) phase2Topics.push(t.title);
      else phase3Topics.push(t.title);
    }

    const weakOrReviewTopics = getWeakAndWeeklyReviewQueue(
      curriculum,
      progressMap,
      testRecords,
      todayISO,
      settings.oabtEnabled
    )
      .slice(0, 10)
      .map((w) => w.topic.title);

    const existingWeekItems = weeklyPlans.filter((p) => p.weekStart === weekStart);
    const existingPlanSummary = existingWeekItems
      .map((p) => `${TURKISH_WEEKDAYS[p.dayIndex]}: ${topicMap.get(p.topicId)?.title ?? ''}`)
      .join('; ');

    const fullContext = buildFullCockpitContext({
      curriculum,
      progressMap,
      logs,
      testRecords,
      weeklyPlans,
      weeklyDayConfigs,
      recentActivities,
      noteImages,
      pdfWorkspace,
      timer,
      elapsedTimerSeconds,
      settings,
      todayISO,
      maxChars: 54_000,
    });

    const res = await generateWeeklyPlanSuggestion(
      {
        dailyTargetMinutes: settings.dailyTargetMinutes,
        phase1Topics,
        phase2Topics,
        phase3Topics,
        weakOrReviewTopics,
        inProgressTopics,
        completedCount,
        existingPlanSummary,
        fullCockpitContext: fullContext.contextText,
      },
      settings.geminiModels.planner
    );

    setAiLoading(false);
    if (!res.ok) {
      setAiError(res.message);
      onApiError(res.message);
      return;
    }

    onApiError(null);
    setAiMarkdown(res.data);

    const jsonMatch = res.data.match(/```json\s*([\s\S]*?)```/i);
    if (jsonMatch?.[1]) {
      try {
        const parsed = JSON.parse(jsonMatch[1]) as AiSuggestedItem[];
        if (Array.isArray(parsed)) {
          setAiSuggestedItems(parsed);
        }
      } catch {
        setAiSuggestedItems([]);
      }
    } else {
      setAiSuggestedItems([]);
    }
  };

  const applyAiSuggestions = () => {
    const batch: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>> = [];
    for (const item of aiSuggestedItems) {
      const matched = visibleTopics.find(
        (t) =>
          t.title.toLowerCase() === item.topicTitle?.toLowerCase() ||
          t.title.toLowerCase().includes(item.topicTitle?.toLowerCase() ?? '___')
      );
      if (matched && item.dayIndex >= 0 && item.dayIndex <= 6) {
        batch.push({
          weekStart,
          dayIndex: item.dayIndex,
          topicId: matched.id,
          plannedMinutes: Number(item.plannedMinutes) || 60,
          completed: false,
          note: item.note || 'AI Öncelik Planı',
        });
      }
    }
    if (batch.length > 0) {
      onAddPlanBatch(batch);
      setAiSuggestedItems([]);
      setAiMarkdown(null);
      setQuickFillMsg(`${batch.length} konu AI önerisinden haftalık plana eklendi.`);
    }
  };

  return (
    <div className="animate-panel-enter min-w-0 space-y-6">
      {/* Header & Controls */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
            Haftalık Akış
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)] sm:text-[13px]">
            Önce Aşama 1 Ortak konular, ardından alan dersleri sırasıyla planlanır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-full border border-[var(--line)] bg-[var(--card)] px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => shiftWeek(-7)}
              aria-label="Önceki hafta"
              className="btn-tactile flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="font-mono-tech tabular-nums px-2 text-xs font-semibold text-[var(--ink)]">
              {formatTurkishDate(weekStart)} — {formatTurkishDate(addDaysISO(weekStart, 6))}
            </span>
            <button
              type="button"
              onClick={() => shiftWeek(7)}
              aria-label="Sonraki hafta"
              className="btn-tactile flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={handleGenerateAiPlan}
            disabled={aiLoading}
            className="btn-beam h-9 gap-1.5 px-4 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {aiLoading ? 'Hazırlanıyor...' : 'AI Plan Öner'}
          </button>
        </div>
      </header>

      {/* Elera Mint Smart Recommendation Strip (Frame 013) */}
      <div className="elera-mint-banner flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5 text-xs">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--lime)] text-[var(--lime-ink)]">
            <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="font-semibold text-[var(--ink)]">
              Öncelik Motoru Hazır · Günlük Hedef {settings.dailyTargetMinutes} dk
            </div>
            <div className="truncate text-[11px] text-[var(--muted)]">
              Açık günlere Aşama 1 Ortak konular ve tekrar süresi gelen başlıklar otomatik yerleştirilir.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handlePriorityAutoFill}
          className="btn-lime inline-flex h-8 items-center gap-1.5 px-3.5 text-xs whitespace-nowrap shrink-0"
        >
          <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
          Önceliğe Göre Doldur
        </button>
      </div>

      {quickFillMsg && (
        <div className="rounded-xl border border-[var(--sage)]/30 bg-[var(--sage-soft)] px-4 py-2.5 text-xs font-medium text-[var(--sage-ink)]">
          {quickFillMsg}
        </div>
      )}

      {aiError && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{aiError}</span>
        </div>
      )}

      {/* AI Suggestion Preview */}
      {aiMarkdown && (
        <div className="coach-card p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                AI Öncelikli Haftalık Plan Önerisi
              </h3>
              <p className="text-xs text-[var(--muted)]">
                Onaylarsan mevcut planını silmeden eklenir.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {aiSuggestedItems.length > 0 && (
                <button
                  type="button"
                  onClick={applyAiSuggestions}
                  className="btn-primary inline-flex min-h-[34px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  Plana Ekle ({aiSuggestedItems.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAiMarkdown(null);
                  setAiSuggestedItems([]);
                }}
                className="btn-tactile rounded-lg border border-[var(--line-strong)] px-3 py-1.5 text-xs font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                Kapat
              </button>
            </div>
          </div>
          <MarkdownView content={aiMarkdown.replace(/```json[\s\S]*?```/i, '')} />
        </div>
      )}

      {/* 7-Day Grid */}
      <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {TURKISH_WEEKDAYS.map((dayName, dayIndex) => {
          const dayISO = addDaysISO(weekStart, dayIndex);
          const isToday = dayISO === todayISO;
          const isTomorrow = dayISO === addDaysISO(todayISO, 1);
          const dayItems = weeklyPlans.filter(
            (p) => p.weekStart === weekStart && p.dayIndex === dayIndex
          );
          const totalPlanned = dayItems.reduce((acc, i) => acc + i.plannedMinutes, 0);
          const doneCount = dayItems.filter((i) => i.completed).length;
          const dayStudiedMin = Math.round(
            logs
              .filter((l) => l.date === dayISO)
              .reduce((acc, l) => acc + l.durationSeconds, 0) / 60
          );

          return (
            <section
              key={dayIndex}
              className={`coach-card flex min-w-0 flex-col justify-between overflow-hidden p-4 ${
                isToday ? 'border-[var(--accent)]/60' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 border-b border-[var(--line)] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--ink)]">
                        {dayName}
                      </h3>
                      {isToday && (
                        <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          Bugün
                        </span>
                      )}
                      {isTomorrow && (
                        <span className="text-[11px] font-medium text-[var(--muted)]">
                          · Yarın
                        </span>
                      )}
                    </div>
                    <span className="font-mono-tech text-[11px] text-[var(--muted)]">
                      {formatTurkishDate(dayISO)}
                    </span>
                  </div>

                  <div className="text-right">
                    <div className="font-mono-tech tabular-nums text-xs font-semibold text-[var(--ink)]">
                      {totalPlanned > 0 ? `${totalPlanned} dk` : 'Serbest'}
                      {dayStudiedMin > 0 && (
                        <span className="ml-1.5 font-normal text-[var(--sage)]">
                          · {dayStudiedMin} dk odak
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingDay(addingDay === dayIndex ? null : dayIndex)}
                      className="btn-tactile mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      Konu Ekle
                    </button>
                  </div>
                </div>

                {/* Add Topic Form */}
                {addingDay === dayIndex && (
                  <div className="mt-3 space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'common', label: 'Ortak' },
                          { id: 'ales', label: 'ALES' },
                          { id: 'ags', label: 'MEB-AGS' },
                        ] as Array<{ id: ExamPool; label: string }>
                      ).map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setPickerPool(p.id)}
                          className={`btn-tactile rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                            pickerPool === p.id
                              ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                              : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>

                    <select
                      value={effectiveSelectedTopicId}
                      onChange={(e) => setSelectedTopicId(e.target.value)}
                      aria-label={`${dayName} için konu seç`}
                      className="w-full max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                    >
                      {poolTopics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>

                    <div className="flex min-w-0 gap-2">
                      <input
                        type="number"
                        min={15}
                        step={15}
                        value={plannedMinutes}
                        onChange={(e) => setPlannedMinutes(Number(e.target.value) || 45)}
                        aria-label="Planlanan süre (dakika)"
                        className="font-mono-tech w-20 shrink-0 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                      />
                      <input
                        type="text"
                        value={itemNote}
                        onChange={(e) => setItemNote(e.target.value)}
                        placeholder="Kısa odak notu..."
                        className="min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (!effectiveSelectedTopicId) return;
                        onAddPlanItem({
                          weekStart,
                          dayIndex,
                          topicId: effectiveSelectedTopicId,
                          plannedMinutes,
                          completed: false,
                          note: itemNote.trim(),
                        });
                        setItemNote('');
                        setAddingDay(null);
                      }}
                      className="btn-primary w-full py-2 text-xs font-semibold"
                    >
                      Plana Ekle
                    </button>
                  </div>
                )}

                {/* Planned Items with Tactile Completion */}
                <div className="mt-3 divide-y divide-[var(--line)]">
                  {dayItems.length === 0 ? (
                    <p className="py-5 text-center text-xs text-[var(--muted)]">
                      Planlanan konu yok
                    </p>
                  ) : (
                    dayItems.map((item) => {
                      const topic = topicMap.get(item.topicId);
                      const justCompleted = recentlyCompletedId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`group relative overflow-hidden py-2.5 text-xs transition-colors first:pt-1 last:pb-0 ${
                            item.completed ? 'opacity-80' : ''
                          }`}
                        >
                          {justCompleted && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-lg bg-[var(--sage-soft)] animate-card-sweep"
                            />
                          )}

                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              <AnimatedTaskCheck
                                size="sm"
                                checked={item.completed}
                                onToggle={() => handleToggleItemComplete(item)}
                                ariaLabel={`${topic?.title ?? 'Konu'} tamamlama durumu`}
                              />
                              <button
                                type="button"
                                onClick={() => topic && onSelectTopic(topic)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div
                                  className={`truncate text-[13px] font-semibold transition-colors ${
                                    item.completed
                                      ? 'text-[var(--muted)] line-through'
                                      : 'text-[var(--ink)]'
                                  }`}
                                >
                                  {topic?.title ?? 'Konu'}
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                                  <span className="font-mono-tech tabular-nums">
                                    {item.plannedMinutes} dk
                                  </span>
                                  {item.note ? ` · ${item.note}` : ''}
                                  {item.completed ? ' · Tamamlandı' : ''}
                                </div>
                              </button>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              {!item.completed && topic && (
                                <button
                                  type="button"
                                  onClick={() => onStartTimer(topic.id)}
                                  aria-label={`${topic.title} çalışmaya başla`}
                                  title="Odak Oturumu Başlat"
                                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                >
                                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                              {!item.completed && (
                                <button
                                  type="button"
                                  onClick={() => onMovePlanItemNextDay(item.id)}
                                  aria-label={`${topic?.title ?? 'Konu'} sonraki güne aktar`}
                                  title="Sonraki Güne Aktar"
                                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                                >
                                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeletePlanItem(item.id)}
                                aria-label={`${topic?.title ?? 'Konu'} plandan sil`}
                                title="Sil"
                                className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {dayItems.length > 0 && (
                <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-2.5 text-[11px] text-[var(--muted)]">
                  <span>İlerleme</span>
                  <span className="font-mono-tech tabular-nums font-semibold text-[var(--sage)]">
                    {doneCount}/{dayItems.length} bitti
                  </span>
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
