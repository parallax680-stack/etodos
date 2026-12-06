import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Bot,
  Send,
  AlertCircle,
  Trash2,
  Eye,
  ChevronUp,
  Database,
  Sparkles,
  CornerDownRight,
  CalendarCheck2,
} from 'lucide-react';
import {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CurriculumData,
  CurriculumTopic,
  StudyLogEntry,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import { askStudyCoach, CoachHistoryMessage } from '../services/geminiService';
import { calculateExamStats, isTopicCompleted } from '../utils/progressStats';
import {
  getPhaseProgressList,
  getWeakAndWeeklyReviewQueue,
} from '../utils/priorityEngine';
import {
  TURKISH_WEEKDAYS,
  addDaysISO,
  daysUntil,
  formatDuration,
  formatTurkishDate,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import { buildFullCockpitContext } from '../utils/aiContextBuilder';
import {
  buildContextualCoachSuggestions,
  parseCoachReplyWithSuggestions,
} from '../utils/coachSuggestions';
import { MarkdownView } from './MarkdownView';

interface AiCoachDrawerProps {
  open: boolean;
  onClose: () => void;
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs: Record<string, WeeklyDayConfig>;
  recentActivities: ActivityEvent[];
  timer: ActiveTimerState;
  elapsedTimerSeconds: number;
  settings: AppSettings;
  onAddPlanBatch?: (items: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>) => void;
  onApiError: (msg: string | null) => void;
}

interface ChatMsg extends CoachHistoryMessage {
  id: string;
  suggestions?: string[];
  pendingPlanBatch?: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>;
  pendingPlanLabels?: string[];
  calendarStatus?: 'pending' | 'approved' | 'dismissed';
  calendarWarning?: string;
}

interface RawCalendarAction {
  date?: string;
  dayIndex?: number;
  topicTitle?: string;
  plannedMinutes?: number;
  note?: string;
}

function normalizeTr(text: string): string {
  return text
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .trim();
}

function resolveTopicMatch(
  rawTitle: string,
  topics: CurriculumTopic[]
): CurriculumTopic | null {
  const clean = rawTitle.trim();
  if (!clean || topics.length === 0) return null;

  const normTarget = normalizeTr(clean);
  const exact = topics.find((t) => normalizeTr(t.title) === normTarget);
  if (exact) return exact;

  const partial = topics.find((t) => {
    const nt = normalizeTr(t.title);
    return nt.includes(normTarget) || normTarget.includes(nt);
  });
  return partial ?? null;
}

function parseDateToWeekAndDay(
  dateStr: string | undefined,
  fallbackDayIndex: number | undefined,
  todayISO: string
): { weekStart: string; dayIndex: number; label: string } {
  if (typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr.trim())) {
    const [y, m, d] = dateStr.trim().split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (!Number.isNaN(dt.getTime())) {
      const jsDay = dt.getDay(); // 0=Pazar, 1=Pazartesi ... 6=Cumartesi
      const dayIndex = jsDay === 0 ? 6 : jsDay - 1;
      const weekStart = getMondayOfWeekISO(dt);
      return {
        weekStart,
        dayIndex,
        label: `${TURKISH_WEEKDAYS[dayIndex]} (${formatTurkishDate(dateStr.trim())})`,
      };
    }
  }

  const clampedDay = Math.min(6, Math.max(0, Math.round(Number(fallbackDayIndex) || 0)));
  const weekStart = getMondayOfWeekISO(new Date(`${todayISO}T12:00:00`));
  const resolvedISO = addDaysISO(weekStart, clampedDay);
  return {
    weekStart,
    dayIndex: clampedDay,
    label: `${TURKISH_WEEKDAYS[clampedDay]} (${formatTurkishDate(resolvedISO)})`,
  };
}

function extractCalendarActions(
  rawReply: string,
  visibleTopics: CurriculumTopic[],
  todayISO: string
): {
  cleanText: string;
  batch: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>;
  labels: string[];
} {
  const calendarRegex = /```calendar-actions\s*([\s\S]*?)```/gi;
  const matches = [...rawReply.matchAll(calendarRegex)];
  let cleanText = rawReply.replace(calendarRegex, '').trim();

  const rawItems: RawCalendarAction[] = [];

  for (const m of matches) {
    try {
      const parsed = JSON.parse(m[1]) as unknown;
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (item && typeof item === 'object') {
            rawItems.push(item as RawCalendarAction);
          }
        }
      }
    } catch {
      // ignore malformed block
    }
  }

  // Fallback: if model returned ```json [...]``` with date + topicTitle
  if (rawItems.length === 0) {
    const jsonFallbackRegex = /```json\s*([\s\S]*?)```/gi;
    const jsonMatches = [...cleanText.matchAll(jsonFallbackRegex)];
    for (const jm of jsonMatches) {
      try {
        const parsed = JSON.parse(jm[1]) as unknown;
        if (
          Array.isArray(parsed) &&
          parsed.some(
            (x) =>
              x &&
              typeof x === 'object' &&
              'topicTitle' in x &&
              ('date' in x || 'dayIndex' in x)
          )
        ) {
          for (const item of parsed) {
            if (item && typeof item === 'object') {
              rawItems.push(item as RawCalendarAction);
            }
          }
          cleanText = cleanText.replace(jm[0], '').trim();
        }
      } catch {
        // ignore non-calendar json
      }
    }
  }

  const batch: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>> = [];
  const labels: string[] = [];

  for (const item of rawItems) {
    const matchedTopic =
      resolveTopicMatch(item.topicTitle ?? '', visibleTopics) ?? visibleTopics[0] ?? null;
    if (!matchedTopic) continue;

    const { weekStart, dayIndex, label } = parseDateToWeekAndDay(
      item.date,
      item.dayIndex,
      todayISO
    );
    const plannedMinutes = Math.min(240, Math.max(15, Math.round(Number(item.plannedMinutes) || 60)));
    const noteText =
      typeof item.note === 'string' && item.note.trim()
        ? item.note.trim().slice(0, 140)
        : `AI Koç${item.topicTitle && normalizeTr(item.topicTitle) !== normalizeTr(matchedTopic.title) ? ` · ${item.topicTitle.trim()}` : ''}`;

    batch.push({
      weekStart,
      dayIndex,
      topicId: matchedTopic.id,
      plannedMinutes,
      completed: false,
      note: noteText,
    });
    labels.push(`${label} · ${matchedTopic.title} (${plannedMinutes} dk)`);
  }

  return { cleanText, batch, labels };
}

const COACH_CHAT_STORAGE_KEY = 'ales_ags_kokpit_coach_chat_v1';

export const AiCoachDrawer: React.FC<AiCoachDrawerProps> = ({
  open,
  onClose,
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
  onAddPlanBatch,
  onApiError,
}) => {
  const [messages, setMessages] = useState<ChatMsg[]>(() => {
    try {
      const raw = localStorage.getItem(COACH_CHAT_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as ChatMsg[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(COACH_CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-30)));
    } catch {
      // ignore storage quota
    }
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages.length, loading]);

  const todayISO = getTodayISO();

  const fullContext = useMemo(() => {
    if (!open) return null;
    return buildFullCockpitContext({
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
    });
  }, [
    open,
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
  ]);

  const contextualStarters = useMemo(() => {
    if (!open) return [];
    return buildContextualCoachSuggestions({
      curriculum,
      progressMap,
      logs,
      testRecords,
      weeklyPlans,
      recentActivities,
      oabtEnabled: settings.oabtEnabled,
      todayISO,
    });
  }, [
    open,
    curriculum,
    progressMap,
    logs,
    testRecords,
    weeklyPlans,
    recentActivities,
    settings.oabtEnabled,
    todayISO,
  ]);

  if (!open || !fullContext) return null;

  const tomorrowISO = addDaysISO(todayISO, 1);
  const stats = calculateExamStats(curriculum, progressMap, settings.oabtEnabled);
  const phases = getPhaseProgressList(curriculum, progressMap, settings.oabtEnabled);
  const phase1Percent = phases[0]?.percent ?? 0;

  const weakQueue = getWeakAndWeeklyReviewQueue(
    curriculum,
    progressMap,
    testRecords,
    todayISO,
    settings.oabtEnabled
  );
  const weakTopics = weakQueue.slice(0, 10).map((w) => `${w.topic.title} (${w.reasonLabel})`);

  const visibleSubjects = curriculum.subjects.filter(
    (s) => settings.oabtEnabled || !s.isOabt
  );
  const visibleTopics = curriculum.topics.filter((t) =>
    visibleSubjects.some((s) => s.id === t.subjectId)
  );
  const subjectBreakdown = visibleSubjects.map((subj) => {
    const subjTopics = curriculum.topics.filter((t) => t.subjectId === subj.id);
    const done = subjTopics.filter((t) => isTopicCompleted(progressMap[t.id])).length;
    const sec = logs
      .filter((l) => l.subjectId === subj.id)
      .reduce((a, b) => a + b.durationSeconds, 0);
    return `${subj.name}: ${done}/${subjTopics.length} konu, ${formatDuration(sec)}`;
  });

  const recentLogsSummary = logs.slice(0, 5).map(
    (l) =>
      `${formatTurkishDate(l.date)} · ${l.topicTitle} (${formatDuration(l.durationSeconds)}, ${l.evaluation})`
  );

  const todayPlanTopics = weeklyPlans
    .filter((p) => addDaysISO(p.weekStart, p.dayIndex) === todayISO && !p.completed)
    .map((p) => curriculum.topics.find((t) => t.id === p.topicId)?.title ?? '')
    .filter(Boolean);

  const tomorrowPlanTopics = weeklyPlans
    .filter((p) => addDaysISO(p.weekStart, p.dayIndex) === tomorrowISO)
    .map((p) => curriculum.topics.find((t) => t.id === p.topicId)?.title ?? '')
    .filter(Boolean);

  const lastMessage = messages.length > 0 ? messages[messages.length - 1] : null;
  const followUpSuggestions: string[] =
    lastMessage?.role === 'assistant' && lastMessage.suggestions && lastMessage.suggestions.length > 0
      ? lastMessage.suggestions
      : messages.length > 0
      ? contextualStarters.slice(0, 3)
      : [];

  const handleSend = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    if (!q || loading) return;

    setError(null);
    const prevHistory = messages.map(({ role, text }) => ({ role, text }));
    const userMsg: ChatMsg = { id: `u-${Date.now()}`, role: 'user', text: q };
    setMessages((prev) => [...prev, userMsg]);
    if (!questionText) setInput('');
    setLoading(true);

    const freshTodayISO = getTodayISO();
    const freshContext = buildFullCockpitContext({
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
      todayISO: freshTodayISO,
    });

    const res = await askStudyCoach(
      {
        question: q,
        history: prevHistory,
        alesDaysLeft: daysUntil(settings.alesDate),
        agsDaysLeft: daysUntil(settings.agsDate),
        alesPercent: stats.alesPercent,
        agsWeightedPercent: stats.agsWeightedPercent,
        phase1Percent,
        dailyTargetMinutes: settings.dailyTargetMinutes,
        subjectBreakdown,
        weakTopics,
        todayPlanTopics,
        tomorrowPlanTopics,
        recentLogsSummary,
        todayISO: freshTodayISO,
        curriculumTopics: visibleTopics.map((t) => t.title),
        fullCockpitContext: freshContext.contextText,
      },
      settings.geminiModels.planner
    );

    setLoading(false);
    if (!res.ok) {
      setError(res.message);
      onApiError(res.message);
      return;
    }

    onApiError(null);
    const calendarParsed = extractCalendarActions(res.data, visibleTopics, freshTodayISO);
    const hasPendingPlan = calendarParsed.batch.length > 0;

    const parsed = parseCoachReplyWithSuggestions(calendarParsed.cleanText);
    const mergedSuggestions =
      res.suggestions && res.suggestions.length > 0
        ? res.suggestions
        : parsed.suggestions.length > 0
        ? parsed.suggestions
        : contextualStarters.slice(0, 3);

    setMessages((prev) => [
      ...prev,
      {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: parsed.replyText,
        suggestions: mergedSuggestions,
        pendingPlanBatch: hasPendingPlan ? calendarParsed.batch : undefined,
        pendingPlanLabels: hasPendingPlan ? calendarParsed.labels : undefined,
        calendarStatus: hasPendingPlan ? 'pending' : undefined,
        calendarWarning:
          hasPendingPlan && !onAddPlanBatch
            ? 'Plan hazırlandı ancak takvime yazma bağlantısı (App.tsx → onAddPlanBatch) eksik.'
            : undefined,
      },
    ]);
  };

  const handleApprovePendingPlan = (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target || target.calendarStatus !== 'pending' || !target.pendingPlanBatch?.length) {
      return;
    }
    if (!onAddPlanBatch) {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                calendarWarning:
                  'Takvime yazma bağlantısı (App.tsx → onAddPlanBatch) henüz eklenmemiş.',
              }
            : m
        )
      );
      return;
    }

    onAddPlanBatch(target.pendingPlanBatch);
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, calendarStatus: 'approved', calendarWarning: undefined } : m
      )
    );
  };

  const handleDismissPendingPlan = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId ? { ...m, calendarStatus: 'dismissed' } : m
      )
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-[#151210]/55 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[#e4dac8] bg-[#fffdf8] shadow-2xl dark:border-[#302923] dark:bg-[#1f1a17]">
        <div className="flex items-center justify-between border-b border-[#e4dac8] px-5 py-4 dark:border-[#302923]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#231f1b] text-[#e07a52] dark:bg-[#e07a52] dark:text-[#151210]">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-editorial text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                AI Çalışma Koçu
              </h2>
              <p className="font-mono-tech text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                {settings.geminiModels.planner} · Tam Kokpit &amp; Takvim Yazma Aktif
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] hover:text-rose-600 dark:text-[#a69b8d] dark:hover:bg-[#29231e] dark:hover:text-rose-400"
                aria-label="Sohbeti temizle"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
              aria-label="Kapat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Canlı Tam Kokpit Bağlamı Çubuğu */}
        <div className="border-b border-[#3a3129] bg-[#231f1b] px-4 py-2.5 text-xs text-[#f4ede3]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Database className="h-3.5 w-3.5 shrink-0 text-[#52b788]" />
              <div
                className="truncate font-mono-tech text-[11px] text-[#d9cec0]"
                data-testid="coach-context-stats"
              >
                <strong className="text-[#fffdf8]">{fullContext.stats.visibleTopicsCount}</strong> konu ·{' '}
                <strong className="text-[#e07a52]">{fullContext.stats.notedTopicsCount}</strong> not ·{' '}
                <strong className="text-[#fffdf8]">{fullContext.stats.testRecordsCount}</strong> test ·{' '}
                <strong className="text-[#fffdf8]">{fullContext.stats.logsCount}</strong> oturum ·{' '}
                <strong className="text-[#52b788]">{fullContext.stats.activitiesCount}</strong> işlem
              </div>
            </div>
            <button
              type="button"
              data-testid="toggle-coach-context-preview"
              title="Koçun gördüğü tam kokpit verisini incele"
              onClick={() => setShowContextPreview((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#3f352c] bg-[#2d2722] px-2.5 py-1 text-[11px] font-medium text-[#f4ede3] transition hover:border-[#e07a52] hover:text-[#e07a52]"
            >
              {showContextPreview ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  Gizle
                </>
              ) : (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  Veriyi İncele
                </>
              )}
            </button>
          </div>

          {showContextPreview && (
            <div className="mt-2.5 space-y-1.5 border-t border-[#3a3129] pt-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#b5a99a]">
                <span>
                  Notlu: <strong className="text-[#f4ede3]">{fullContext.stats.notedTopicsCount}</strong> ·
                  Notsuz: <strong className="text-[#f4ede3]">{fullContext.stats.unnotedTopicsCount}</strong> ·
                  Plan: <strong className="text-[#f4ede3]">{fullContext.stats.weeklyPlansCount}</strong>
                  {fullContext.stats.unnotedStudiedTopicsCount > 0 && (
                    <>
                      {' '}· Çalışılıp notsuz:{' '}
                      <strong className="text-[#e07a52]">
                        {fullContext.stats.unnotedStudiedTopicsCount}
                      </strong>
                    </>
                  )}
                </span>
                <span className="font-mono-tech">
                  {fullContext.stats.charCount.toLocaleString('tr-TR')} karakter
                  {fullContext.stats.truncated ? ' (kısaltıldı)' : ''}
                </span>
              </div>
              <pre
                data-testid="coach-full-context-preview"
                className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[#3a3129] bg-[#171310] p-2.5 font-mono-tech text-[10px] leading-relaxed text-[#d9cec0]"
              >
                {fullContext.contextText}
              </pre>
            </div>
          )}
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 text-xs text-[#231f1b] dark:border-[#302923] dark:bg-[#181411] dark:text-[#f4ede3]">
                <div className="font-semibold text-[#b84a27] dark:text-[#e07a52]">
                  Tüm Kayıtların ve Takvimin Koça Bağlı
                </div>
                <p className="mt-1.5 leading-relaxed text-[#5c5247] dark:text-[#b5a99a]">
                  Aşama 1 Ortak <strong className="text-[#231f1b] dark:text-[#fffdf8]">%{phase1Percent}</strong> · ALES{' '}
                  <strong className="text-[#231f1b] dark:text-[#fffdf8]">%{stats.alesPercent}</strong> · MEB-AGS-P1{' '}
                  <strong className="text-[#231f1b] dark:text-[#fffdf8]">%{stats.agsWeightedPercent}</strong> · Tekrar
                  Bekleyen <strong className="text-[#2f7d58] dark:text-[#52b788]">{weakQueue.length}</strong>.
                  Notların, alt başlıkların, testlerin ve planların koça canlı aktarılır; ayrıca{' '}
                  <strong className="text-[#231f1b] dark:text-[#fffdf8]">
                    &ldquo;Cumartesi için plan yap ve takvime ekle&rdquo;
                  </strong>{' '}
                  dediğinde öneriyi hazırlar, senin tek tıkla onayınla takvime işler.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]">
                  <Sparkles className="h-3.5 w-3.5 text-[#b84a27] dark:text-[#e07a52]" />
                  Kayıtlarına Göre Tek Tıkla Sor
                </div>
                <div className="flex flex-col gap-2" data-testid="coach-starter-suggestions">
                  {contextualStarters.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      data-testid="coach-suggestion-chip"
                      onClick={() => handleSend(qp)}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] px-3.5 py-2.5 text-left text-xs font-medium text-[#231f1b] transition hover:border-[#b84a27] hover:bg-[#ebe2d2] dark:border-[#302923] dark:bg-[#181411] dark:text-[#f4ede3] dark:hover:border-[#e07a52] dark:hover:bg-[#29231e]"
                    >
                      <span>{qp}</span>
                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[#8b7f72]" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-xl p-3.5 text-xs ${
                m.role === 'user'
                  ? 'ml-8 bg-[#b84a27] text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]'
                  : 'mr-4 border border-[#e4dac8] bg-[#f8f3e9] dark:border-[#302923] dark:bg-[#181411]'
              }`}
            >
              {m.role === 'user' ? (
                <p className="font-medium">{m.text}</p>
              ) : (
                <div className="space-y-2.5">
                  <MarkdownView content={m.text} />
                  {m.pendingPlanLabels &&
                    m.pendingPlanLabels.length > 0 &&
                    m.calendarStatus === 'pending' && (
                      <div className="space-y-2 rounded-lg border border-[#b84a27]/30 bg-[#b84a27]/8 p-3 text-[11px] text-[#231f1b] dark:border-[#e07a52]/35 dark:bg-[#e07a52]/10 dark:text-[#f4ede3]">
                        <div className="flex items-center gap-1.5 font-bold text-[#b84a27] dark:text-[#e07a52]">
                          <CalendarCheck2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Takvime Eklenecek Plan ({m.pendingPlanLabels.length} blok)</span>
                        </div>
                        <ul className="list-disc space-y-0.5 pl-5 text-[#5c5247] dark:text-[#d9cec0]">
                          {m.pendingPlanLabels.map((lbl, idx) => (
                            <li key={idx}>{lbl}</li>
                          ))}
                        </ul>
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleApprovePendingPlan(m.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2d6a4f] px-3 py-1.5 text-[11px] font-semibold text-[#fffdf8] transition hover:bg-[#23543e] dark:bg-[#52b788] dark:text-[#151210] dark:hover:bg-[#66c79a]"
                          >
                            <CalendarCheck2 className="h-3.5 w-3.5" />
                            Onayla ve Takvime Ekle
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDismissPendingPlan(m.id)}
                            className="rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-[11px] font-medium text-[#5a5147] transition hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:bg-[#1f1a17] dark:text-[#b5a99a] dark:hover:bg-[#29231e]"
                          >
                            Vazgeç
                          </button>
                        </div>
                      </div>
                    )}
                  {m.pendingPlanLabels &&
                    m.pendingPlanLabels.length > 0 &&
                    m.calendarStatus === 'approved' && (
                      <div className="rounded-lg border border-[#2d6a4f]/25 bg-[#2d6a4f]/10 p-2.5 text-[11px] text-[#2d6a4f] dark:border-[#52b788]/30 dark:bg-[#52b788]/12 dark:text-[#52b788]">
                        <div className="flex items-center gap-1.5 font-bold">
                          <CalendarCheck2 className="h-3.5 w-3.5 shrink-0" />
                          <span>Onaylandı ve Takvime Eklendi ({m.pendingPlanLabels.length} blok)</span>
                        </div>
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                          {m.pendingPlanLabels.map((lbl, idx) => (
                            <li key={idx}>{lbl}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  {m.calendarStatus === 'dismissed' && (
                    <div className="rounded-lg border border-[#e4dac8] bg-[#fffdf8]/70 px-2.5 py-1.5 text-[11px] text-[#6c6358] dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#a69b8d]">
                      Bu takvim önerisi iptal edildi, takvime eklenmedi.
                    </div>
                  )}
                  {m.calendarWarning && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-800 dark:text-amber-300">
                      {m.calendarWarning}
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {loading && (
            <div className="mr-4 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 text-xs text-[#6c6358] dark:border-[#302923] dark:bg-[#181411] dark:text-[#a69b8d]">
              Tüm notların, testlerin ve son işlemlerin inceleniyor...
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Konuşmaya Göre Tek Tıkla Önerilen Devam Soruları */}
        {!loading && followUpSuggestions.length > 0 && (
          <div
            data-testid="coach-followup-suggestions"
            className="border-t border-[#e4dac8] bg-[#f8f3e9]/80 px-4 py-2.5 dark:border-[#302923] dark:bg-[#191512]/90"
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]">
              <Sparkles className="h-3 w-3 text-[#b84a27] dark:text-[#e07a52]" />
              Konuşmaya göre tek tıkla devam et
            </div>
            <div className="flex flex-col gap-1.5">
              {followUpSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  data-testid="coach-suggestion-chip"
                  onClick={() => handleSend(suggestion)}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[#dfd3be] bg-[#fffdf8] px-3 py-2 text-left text-[11px] font-medium text-[#231f1b] transition hover:border-[#b84a27] hover:bg-[#f2e8d7] dark:border-[#362e27] dark:bg-[#221d19] dark:text-[#f4ede3] dark:hover:border-[#e07a52] dark:hover:bg-[#2b241f]"
                >
                  <span className="leading-snug">{suggestion}</span>
                  <CornerDownRight className="h-3 w-3 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-[#e4dac8] p-4 dark:border-[#302923]">
          <div className="flex gap-2">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Notlarına, son işlemlerine veya takvime eklememi iste..."
              className="flex-1 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3.5 py-2 text-xs text-[#231f1b] placeholder:text-[#8b7f72] focus:border-[#b84a27] focus:outline-none dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder:text-[#7d7266] dark:focus:border-[#e07a52]"
            />
            <button
              type="button"
              onClick={() => handleSend()}
              disabled={loading || !input.trim()}
              className="inline-flex items-center justify-center rounded-xl bg-[#b84a27] px-3.5 py-2 text-[#fffdf8] transition hover:bg-[#9d3c1e] disabled:opacity-50 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
              aria-label="Gönder"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};