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
  StudyLogEntry,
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
      timer,
      elapsedTimerSeconds,
      settings,
      todayISO,
      maxChars: 48_000,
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
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[30px] leading-tight font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
            Haftalık Çalışma Planı
          </h2>
          <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">
            Önce Aşama 1 Ortak konular, ardından alan dersleri sırasıyla planlanır.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-1.5 py-1 dark:border-[#302923] dark:bg-[#1f1a17]">
            <button
              type="button"
              onClick={() => shiftWeek(-7)}
              aria-label="Önceki hafta"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="font-mono-tech tabular-nums px-2.5 text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
              {formatTurkishDate(weekStart)} — {formatTurkishDate(addDaysISO(weekStart, 6))}
            </span>
            <button
              type="button"
              onClick={() => shiftWeek(7)}
              aria-label="Sonraki hafta"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={handlePriorityAutoFill}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-3.5 py-2 text-xs font-semibold text-[#231f1b] transition hover:border-[#b84a27] dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:border-[#e07a52] whitespace-nowrap shrink-0"
          >
            <Wand2 className="h-3.5 w-3.5 text-[#b84a27] dark:text-[#e07a52]" />
            Önceliğe Göre Doldur
          </button>

          <button
            type="button"
            onClick={handleGenerateAiPlan}
            disabled={aiLoading}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-3.5 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] disabled:opacity-50 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {aiLoading ? 'Hazırlanıyor...' : 'AI Plan Öner'}
          </button>
        </div>
      </div>

      {quickFillMsg && (
        <div className="rounded-xl border border-[#2d6a4f]/30 bg-[#2d6a4f]/10 px-4 py-2.5 text-xs font-medium text-[#2d6a4f] dark:border-[#52b788]/30 dark:bg-[#52b788]/10 dark:text-[#52b788]">
          {quickFillMsg}
        </div>
      )}

      {aiError && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{aiError}</span>
        </div>
      )}

      {/* AI Suggestion Preview */}
      {aiMarkdown && (
        <div className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                AI Öncelikli Haftalık Plan Önerisi
              </h3>
              <p className="text-xs text-[#6c6358] dark:text-[#a69b8d]">
                Onaylarsan mevcut planını silmeden eklenir.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {aiSuggestedItems.length > 0 && (
                <button
                  type="button"
                  onClick={applyAiSuggestions}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-3.5 py-2 text-xs font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210]"
                >
                  <Check className="h-3.5 w-3.5" />
                  Plana Ekle ({aiSuggestedItems.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAiMarkdown(null);
                  setAiSuggestedItems([]);
                }}
                className="rounded-xl border border-[#d7cab6] px-3 py-2 text-xs font-medium text-[#5a5147] dark:border-[#3e352d] dark:text-[#b5a99a]"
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

          return (
            <section
              key={dayIndex}
              className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-2xl border bg-[#fffdf8] p-4 dark:bg-[#1f1a17] ${
                isToday
                  ? 'border-[#b84a27]/55 dark:border-[#e07a52]/55'
                  : 'border-[#e4dac8] dark:border-[#302923]'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 border-b border-[#ece3d3] pb-3 dark:border-[#2d2620]">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                        {dayName}
                      </h3>
                      {isToday && (
                        <span className="text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                          · Bugün
                        </span>
                      )}
                      {isTomorrow && (
                        <span className="text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]">
                          · Yarın
                        </span>
                      )}
                    </div>
                    <span className="font-mono-tech text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                      {formatTurkishDate(dayISO)}
                    </span>
                  </div>

                  <div className="text-right">
                    <div className="font-mono-tech tabular-nums text-xs font-semibold text-[#b84a27] dark:text-[#e07a52]">
                      {totalPlanned > 0 ? `${totalPlanned} dk` : 'Serbest'}
                    </div>
                    <button
                      type="button"
                      onClick={() => setAddingDay(addingDay === dayIndex ? null : dayIndex)}
                      className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-[#5a5147] hover:text-[#b84a27] dark:text-[#b5a99a] dark:hover:text-[#e07a52]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Konu Ekle
                    </button>
                  </div>
                </div>

                {/* Add Topic Form */}
                {addingDay === dayIndex && (
                  <div className="mt-3 space-y-2 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3 dark:border-[#302923] dark:bg-[#181411]">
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
                          className={`rounded-md px-2 py-1 text-[11px] font-semibold transition ${
                            pickerPool === p.id
                              ? 'bg-[#b84a27] text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]'
                              : 'text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]'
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
                      className="w-full max-w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                        className="font-mono-tech w-20 shrink-0 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                      />
                      <input
                        type="text"
                        value={itemNote}
                        onChange={(e) => setItemNote(e.target.value)}
                        placeholder="Kısa odak notu..."
                        className="min-w-0 flex-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-xs text-[#231f1b] placeholder-[#8b7f72] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder-[#7d7266]"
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
                      className="w-full rounded-lg bg-[#b84a27] py-1.5 text-xs font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210]"
                    >
                      Plana Ekle
                    </button>
                  </div>
                )}

                {/* Planned Items with Animated Completion */}
                <div className="mt-3 space-y-2">
                  {dayItems.length === 0 ? (
                    <p className="py-5 text-center text-xs text-[#8b7f72]">Planlanan konu yok</p>
                  ) : (
                    dayItems.map((item) => {
                      const topic = topicMap.get(item.topicId);
                      const justCompleted = recentlyCompletedId === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`group relative overflow-hidden rounded-xl border p-3 text-xs transition-all duration-300 ${
                            item.completed
                              ? 'border-[#2d6a4f]/35 bg-[#2d6a4f]/[0.07] dark:border-[#52b788]/35 dark:bg-[#52b788]/[0.08]'
                              : 'border-[#e4dac8] bg-[#f8f3e9] hover:border-[#b84a27]/45 dark:border-[#302923] dark:bg-[#181411] dark:hover:border-[#e07a52]/45'
                          }`}
                        >
                          {justCompleted && (
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#2d6a4f]/30 via-[#e07a52]/20 to-transparent animate-card-sweep"
                            />
                          )}

                          <div className="relative z-10 flex items-start justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-start gap-2.5">
                              <AnimatedTaskCheck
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
                                  className={`font-semibold transition-colors ${
                                    item.completed
                                      ? 'text-[#2d6a4f] dark:text-[#52b788]'
                                      : 'text-[#231f1b] dark:text-[#f4ede3]'
                                  }`}
                                >
                                  {topic?.title ?? 'Konu'}
                                </div>
                                <div className="mt-0.5 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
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
                                  title="Odak Kronometresini Başlat"
                                  className="rounded-lg p-1.5 text-[#b84a27] hover:bg-[#b84a27]/12 dark:text-[#e07a52] dark:hover:bg-[#e07a52]/15"
                                >
                                  <Play className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {!item.completed && (
                                <button
                                  type="button"
                                  onClick={() => onMovePlanItemNextDay(item.id)}
                                  aria-label={`${topic?.title ?? 'Konu'} sonraki güne aktar`}
                                  title="Sonraki Güne Aktar"
                                  className="rounded-lg p-1.5 text-[#8b7f72] hover:bg-[#ebe2d2] hover:text-[#231f1b] dark:hover:bg-[#29231e] dark:hover:text-[#f4ede3]"
                                >
                                  <ArrowRight className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeletePlanItem(item.id)}
                                aria-label={`${topic?.title ?? 'Konu'} plandan sil`}
                                title="Sil"
                                className="rounded-lg p-1.5 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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
                <div className="mt-3 flex items-center justify-between border-t border-[#ece3d3] pt-2.5 text-[11px] text-[#6c6358] dark:border-[#2d2620] dark:text-[#a69b8d]">
                  <span>İlerleme</span>
                  <span className="font-mono-tech tabular-nums font-semibold text-[#2d6a4f] dark:text-[#52b788]">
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
