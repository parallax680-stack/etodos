import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUp,
  Bot,
  Brain,
  CalendarCheck2,
  CalendarDays,
  Check,
  ChevronUp,
  ClipboardCheck,
  CornerDownRight,
  Database,
  Eye,
  FolderOpen,
  ImagePlus,
  Plus,
  Send,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CoachChatMessageRecord,
  CoachDigestMeta,
  CoachMemoryCategory,
  CoachMemoryItem,
  CurriculumData,
  CurriculumTopic,
  PdfWorkspaceSnapshot,
  SolvedQuestionRecord,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import {
  askStudyCoach,
  CoachHistoryMessage,
  hasUserGeminiApiKey,
  summarizeCoachHistory,
} from '../services/geminiService';
import {
  clearAllCoachMessagesAndDigest,
  getCoachDigest,
  listCoachMessagesWithLegacyMigration,
  MEMORY_CATEGORY_LABELS,
  saveCoachDigest,
  saveCoachMessages,
} from '../services/coachMemoryStore';
import { CoachMemoryPanel } from './CoachMemoryPanel';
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
  getLocalTimeHM,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import { buildFullCockpitContext } from '../utils/aiContextBuilder';
import {
  buildContextualCoachSuggestions,
  parseCoachReplyWithSuggestions,
} from '../utils/coachSuggestions';
import {
  buildImageDataUrl,
  extractClipboardImageFiles,
  PreparedQuestionImage,
  prepareQuestionImage,
} from '../utils/imageUtils';
import { MarkdownView } from './MarkdownView';

export interface AiCoachSharedProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs: Record<string, WeeklyDayConfig>;
  recentActivities: ActivityEvent[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  coachMemories?: CoachMemoryItem[];
  solvedQuestions?: SolvedQuestionRecord[];
  onAddCoachMemory?: (category: CoachMemoryCategory, content: string, source?: 'ai' | 'user') => CoachMemoryItem | null;
  onRemoveCoachMemory?: (id: string) => void;
  onClearCoachMemories?: () => void;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
  timer: ActiveTimerState;
  elapsedTimerSeconds: number;
  settings: AppSettings;
  onAddPlanBatch?: (items: Array<Omit<WeeklyPlanItem, 'id' | 'createdAt'>>) => void;
  onApiError: (msg: string | null) => void;
}

interface AiCoachSurfaceProps extends AiCoachSharedProps {
  variant: 'page' | 'drawer';
  onClose?: () => void;
}

type ChatMsg = CoachChatMessageRecord;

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
      const jsDay = dt.getDay();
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

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return 'Günaydın, Şampiyon';
  if (h >= 12 && h < 18) return 'İyi Çalışmalar';
  return 'İyi Akşamlar';
}

export const AiCoachSurface: React.FC<AiCoachSurfaceProps> = ({
  variant,
  onClose,
  curriculum,
  progressMap,
  logs,
  testRecords,
  weeklyPlans,
  weeklyDayConfigs,
  recentActivities,
  noteImages = [],
  pdfWorkspace = null,
  coachMemories = [],
  solvedQuestions = [],
  onAddCoachMemory,
  onRemoveCoachMemory,
  onClearCoachMemories,
  pendingPrompt = null,
  onConsumePendingPrompt,
  timer,
  elapsedTimerSeconds,
  settings,
  onAddPlanBatch,
  onApiError,
}) => {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [digestMeta, setDigestMeta] = useState<CoachDigestMeta | null>(null);
  const [memoryPanelOpen, setMemoryPanelOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showContextPreview, setShowContextPreview] = useState(false);
  const [clockMinuteTick, setClockMinuteTick] = useState<number>(() => Math.floor(Date.now() / 60000));
  const [showImagePicker, setShowImagePicker] = useState(false);
  const [selectedNoteImageIds, setSelectedNoteImageIds] = useState<string[]>([]);
  const [uploadedImages, setUploadedImages] = useState<PreparedQuestionImage[]>([]);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadedImagesRef = useRef<PreparedQuestionImage[]>([]);
  uploadedImagesRef.current = uploadedImages;
  const summarizingRef = useRef(false);

  useEffect(() => {
    return () => {
      for (const img of uploadedImagesRef.current) {
        URL.revokeObjectURL(img.previewUrl);
      }
    };
  }, []);

  // Load unlimited coach chat archive + rolling conversation digest from IndexedDB on mount
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [archivedMsgs, digest] = await Promise.all([
        listCoachMessagesWithLegacyMigration(),
        getCoachDigest(),
      ]);
      if (!cancelled) {
        setMessages(archivedMsgs);
        setDigestMeta(digest);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, loading]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockMinuteTick(Math.floor(Date.now() / 60000));
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Automatically compress older conversation turns into rolling summary when chat exceeds window
  useEffect(() => {
    const KEEP_RECENT = 14;
    const summarizedCount = digestMeta?.summarizedCount ?? 0;
    const unsummarizedOlderCount = messages.length - KEEP_RECENT - summarizedCount;
    if (
      unsummarizedOlderCount < 14 ||
      summarizingRef.current ||
      !hasUserGeminiApiKey() ||
      (typeof navigator !== 'undefined' && !navigator.onLine)
    ) {
      return;
    }

    const sliceToSummarize = messages.slice(summarizedCount, messages.length - KEEP_RECENT);
    if (sliceToSummarize.length === 0) return;

    summarizingRef.current = true;
    void (async () => {
      const res = await summarizeCoachHistory(
        {
          previousDigest: digestMeta?.summary ?? '',
          turns: sliceToSummarize.map(({ role, text }) => ({ role, text })),
        },
        settings.geminiModels.summary
      );
      summarizingRef.current = false;
      if (res.ok && res.data.trim()) {
        const nextDigest: CoachDigestMeta = {
          key: 'digest',
          summary: res.data.trim(),
          summarizedCount: messages.length - KEEP_RECENT,
          updatedAt: new Date().toISOString(),
        };
        setDigestMeta(nextDigest);
        await saveCoachDigest(nextDigest);
      }
    })();
  }, [messages, digestMeta, settings.geminiModels.summary]);

  const todayISO = getTodayISO();
  const nowTimeHM = getLocalTimeHM();

  const fullContext = useMemo(
    () =>
      buildFullCockpitContext({
        curriculum,
        progressMap,
        logs,
        testRecords,
        weeklyPlans,
        weeklyDayConfigs,
        recentActivities,
        noteImages,
        pdfWorkspace,
        coachMemories,
        solvedQuestions,
        conversationDigest: digestMeta?.summary ?? '',
        timer,
        elapsedTimerSeconds,
        settings,
        todayISO,
        nowTimeHM,
      }),
    [
      curriculum,
      progressMap,
      logs,
      testRecords,
      weeklyPlans,
      weeklyDayConfigs,
      recentActivities,
      noteImages,
      pdfWorkspace,
      coachMemories,
      solvedQuestions,
      digestMeta?.summary,
      timer,
      elapsedTimerSeconds,
      settings,
      todayISO,
      nowTimeHM,
      clockMinuteTick,
    ]
  );

  const contextualStarters = useMemo(
    () =>
      buildContextualCoachSuggestions({
        curriculum,
        progressMap,
        logs,
        testRecords,
        weeklyPlans,
        recentActivities,
        noteImages,
        pdfWorkspace,
        oabtEnabled: settings.oabtEnabled,
        todayISO,
      }),
    [
      curriculum,
      progressMap,
      logs,
      testRecords,
      weeklyPlans,
      recentActivities,
      noteImages,
      pdfWorkspace,
      settings.oabtEnabled,
      todayISO,
    ]
  );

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

  const noteImageMap = useMemo(
    () => new Map(noteImages.map((img) => [img.id, img])),
    [noteImages]
  );
  const selectedGalleryImages = selectedNoteImageIds
    .map((id) => noteImageMap.get(id))
    .filter((img): img is TopicNoteImage => Boolean(img));

  const handleAttachCoachFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setError(null);
    const remainingSlots = Math.max(0, 4 - (uploadedImages.length + selectedGalleryImages.length));
    if (remainingSlots === 0) {
      setError('Tek seferde en fazla 4 görsel iliştirebilirsin.');
      return;
    }
    for (const file of files.slice(0, remainingSlots)) {
      try {
        const prepared = await prepareQuestionImage(file);
        setUploadedImages((prev) => [...prev, prepared]);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Görsel yüklenemedi.');
      }
    }
  };

  const handleToggleGalleryImage = (id: string) => {
    setError(null);
    setSelectedNoteImageIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length + uploadedImages.length >= 4) {
        setError('Tek seferde en fazla 4 görsel seçebilirsin.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSend = async (questionText?: string) => {
    const q = (questionText ?? input).trim();
    const combinedImages = [
      ...selectedGalleryImages.map((img) => ({ mimeType: img.mimeType, data: img.dataBase64 })),
      ...uploadedImages.map((img) => ({ mimeType: img.mimeType, data: img.data })),
    ].slice(0, 4);

    if ((!q && combinedImages.length === 0) || loading) return;

    const finalQuestion =
      q ||
      (combinedImages.length > 1
        ? `İliştirdiğim ${combinedImages.length} görseli incele, çalışma verilerimle karşılaştırıp bana yol göster.`
        : 'İliştirdiğim görseli incele ve çalışma verilerimle bağdaştırarak değerlendir.');

    setError(null);
    const prevHistory: CoachHistoryMessage[] = messages
      .slice(-16)
      .map(({ role, text }) => ({ role, text }));
    const nowIso = new Date().toISOString();
    const userMsg: ChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: finalQuestion,
      imageCount: combinedImages.length > 0 ? combinedImages.length : undefined,
      attachedNoteIds:
        selectedGalleryImages.length > 0
          ? selectedGalleryImages.map((x) => x.id)
          : undefined,
      createdAt: nowIso,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!questionText) setInput('');
    setLoading(true);

    const freshTodayISO = getTodayISO();
    const freshTimeHM = getLocalTimeHM();
    const formattedMemories = coachMemories.map(
      (m) => `[${MEMORY_CATEGORY_LABELS[m.category] ?? 'Kural'}] ${m.content}`
    );
    const freshContext = buildFullCockpitContext({
      curriculum,
      progressMap,
      logs,
      testRecords,
      weeklyPlans,
      weeklyDayConfigs,
      recentActivities,
      noteImages,
      pdfWorkspace,
      coachMemories,
      solvedQuestions,
      conversationDigest: digestMeta?.summary ?? '',
      timer,
      elapsedTimerSeconds,
      settings,
      todayISO: freshTodayISO,
      nowTimeHM: freshTimeHM,
    });

    const res = await askStudyCoach(
      {
        question: finalQuestion,
        images: combinedImages,
        history: prevHistory,
        coachMemories: formattedMemories,
        conversationDigest: digestMeta?.summary ?? '',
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
        nowTimeHM: freshTimeHM,
        curriculumTopics: visibleTopics.map((t) => t.title),
        fullCockpitContext: freshContext.contextText,
      },
      settings.geminiModels.planner
    );

    setLoading(false);
    if (!res.ok) {
      // Still persist the user's message to archive even if offline/error
      void saveCoachMessages([userMsg]);
      setError(res.message);
      onApiError(res.message);
      return;
    }

    onApiError(null);
    for (const img of uploadedImages) {
      URL.revokeObjectURL(img.previewUrl);
    }
    setUploadedImages([]);
    setSelectedNoteImageIds([]);
    setShowImagePicker(false);
    const calendarParsed = extractCalendarActions(res.data, visibleTopics, freshTodayISO);
    const hasPendingPlan = calendarParsed.batch.length > 0;

    const parsed = parseCoachReplyWithSuggestions(calendarParsed.cleanText);
    const savedMemoryRefs: NonNullable<ChatMsg['addedMemoryItems']> = [];
    if (onAddCoachMemory && parsed.memoryDrafts.length > 0) {
      for (const draft of parsed.memoryDrafts) {
        const createdMem = onAddCoachMemory(draft.category, draft.content, 'ai');
        if (createdMem) {
          savedMemoryRefs.push({
            id: createdMem.id,
            content: createdMem.content,
            category: createdMem.category,
          });
        }
      }
    }

    const mergedSuggestions =
      res.suggestions && res.suggestions.length > 0
        ? res.suggestions
        : parsed.suggestions.length > 0
        ? parsed.suggestions
        : contextualStarters.slice(0, 3);

    const assistantMsg: ChatMsg = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: parsed.replyText,
      addedMemoryItems: savedMemoryRefs.length > 0 ? savedMemoryRefs : undefined,
      suggestions: mergedSuggestions,
      pendingPlanBatch: hasPendingPlan ? calendarParsed.batch : undefined,
      pendingPlanLabels: hasPendingPlan ? calendarParsed.labels : undefined,
      calendarStatus: hasPendingPlan ? 'pending' : undefined,
      calendarWarning:
        hasPendingPlan && !onAddPlanBatch
          ? 'Plan hazırlandı ancak takvime yazma bağlantısı eksik.'
          : undefined,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, assistantMsg]);
    void saveCoachMessages([userMsg, assistantMsg]);
  };

  useEffect(() => {
    if (pendingPrompt && !loading) {
      const promptToRun = pendingPrompt;
      onConsumePendingPrompt?.();
      void handleSend(promptToRun);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPrompt]);

  const handleClearChat = () => {
    setMessages([]);
    setDigestMeta(null);
    void clearAllCoachMessagesAndDigest();
  };

  const handleApprovePendingPlan = (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target || target.calendarStatus !== 'pending' || !target.pendingPlanBatch?.length || !onAddPlanBatch) {
      return;
    }
    onAddPlanBatch(target.pendingPlanBatch);
    const updated: ChatMsg = { ...target, calendarStatus: 'approved', calendarWarning: undefined };
    setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    void saveCoachMessages([updated]);
  };

  const handleDismissPendingPlan = (msgId: string) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target) return;
    const updated: ChatMsg = { ...target, calendarStatus: 'dismissed' };
    setMessages((prev) => prev.map((m) => (m.id === msgId ? updated : m)));
    void saveCoachMessages([updated]);
  };

  const pageStarterCards: Array<{
    prompt: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      prompt:
        'Tüm çalışma alanlarımı (konu notlarım, defter fotoğraflarım, test sonuçlarım, PDF Çalışma Defteri ve Yanlış Defterim, odak sürelerim ve planım) inceleyip bana bugünün Koç Brifingi + tespit ettiğin hatalar/kör noktalar raporunu çıkar.',
      label: 'Koç Brifingi & Hata Analizi',
      icon: Target,
    },
    {
      prompt: contextualStarters[1] ?? 'Bu hafta için öncelikli çalışma planı yap ve takvime ekle.',
      label: 'Haftalık Plan Kur & Ekle',
      icon: CalendarDays,
    },
    {
      prompt: contextualStarters[0] ?? 'Test sonuçlarıma ve yanlış defterime göre en zayıf konularımı analiz et.',
      label: 'Zayıf Konu & Yanlışlar',
      icon: TrendingUp,
    },
    {
      prompt: 'ALES/1 ve MEB-AGS için kalan süreyi, not eksiklerimi ve tempomu değerlendir.',
      label: 'Tempo & Not Eksikleri',
      icon: ClipboardCheck,
    },
  ];

  const topicTitleMap = useMemo(
    () => new Map(curriculum.topics.map((t) => [t.id, t.title])),
    [curriculum.topics]
  );

  // Shared attachment strip + gallery picker rendered in both page & drawer composers
  const renderAttachmentBar = (
    <>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          void handleAttachCoachFiles(files);
        }}
        className="hidden"
        aria-label="Görsel yükle"
      />

      {(selectedGalleryImages.length > 0 || uploadedImages.length > 0) && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {selectedGalleryImages.map((img) => (
            <div
              key={img.id}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--sage)]/40 bg-[var(--sage-soft)] px-2 py-1 text-[11px]"
            >
              <img
                src={buildImageDataUrl(img.mimeType, img.dataBase64)}
                alt={img.caption}
                className="h-6 w-6 rounded object-cover"
              />
              <span className="max-w-[110px] truncate font-medium text-[var(--sage-ink)]">
                {img.caption || topicTitleMap.get(img.topicId) || 'Defter Notu'}
              </span>
              <button
                type="button"
                onClick={() => setSelectedNoteImageIds((prev) => prev.filter((id) => id !== img.id))}
                aria-label="Seçili fotoğrafı kaldır"
                className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--danger)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
          {uploadedImages.map((img, idx) => (
            <div
              key={`${img.fileName}-${idx}`}
              className="flex items-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2 py-1 text-[11px]"
            >
              <img
                src={img.previewUrl}
                alt={img.fileName}
                className="h-6 w-6 rounded object-cover"
              />
              <span className="max-w-[110px] truncate text-[var(--ink)]">{img.fileName}</span>
              <button
                type="button"
                onClick={() => {
                  URL.revokeObjectURL(img.previewUrl);
                  setUploadedImages((prev) => prev.filter((_, i) => i !== idx));
                }}
                aria-label="Yüklenen görseli kaldır"
                className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--danger)]"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {showImagePicker && (
        <div className="mb-2.5 max-h-52 overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2.5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--ink)]">
              Konulara Kaydedilen Defter Fotoğrafları ({noteImages.length})
            </span>
            <button
              type="button"
              onClick={() => setShowImagePicker(false)}
              className="text-[11px] text-[var(--muted)] hover:text-[var(--ink)]"
            >
              Kapat
            </button>
          </div>
          {noteImages.length === 0 ? (
            <p className="py-3 text-center text-[11px] text-[var(--muted)]">
              Henüz konuların içine fotoğraf eklenmemiş. Konu Kartı → Notlarım üzerinden ekleyebilir veya soldan doğrudan görsel yükleyebilirsin.
            </p>
          ) : (
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
              {noteImages.map((img) => {
                const selected = selectedNoteImageIds.includes(img.id);
                return (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => handleToggleGalleryImage(img.id)}
                    className={`flex items-center gap-2 rounded-lg border p-1.5 text-left transition ${
                      selected
                        ? 'border-[var(--sage)] bg-[var(--sage-soft)]'
                        : 'border-[var(--line)] bg-[var(--card)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <img
                      src={buildImageDataUrl(img.mimeType, img.dataBase64)}
                      alt={img.caption}
                      className="h-9 w-9 shrink-0 rounded object-cover"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10.5px] font-semibold text-[var(--ink)]">
                        {img.caption || 'Defter Notu'}
                      </div>
                      <div className="truncate text-[9.5px] text-[var(--muted)]">
                        {topicTitleMap.get(img.topicId) ?? 'Konu'}
                      </div>
                    </div>
                    {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--sage)]" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </>
  );

  // Shared context bar + messages renderer
  const renderContextInspector = (
    <div className="rounded-xl border border-[var(--line)] bg-[var(--contrast-card)] px-3.5 py-2 text-xs text-[var(--contrast-ink)]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Database className="h-3.5 w-3.5 shrink-0 text-[var(--lime)]" aria-hidden="true" />
          <div
            className="truncate font-mono-tech text-[11px] opacity-90"
            data-testid="coach-context-stats"
          >
            <strong>{fullContext.stats.visibleTopicsCount}</strong> konu ·{' '}
            <strong>{fullContext.stats.notedTopicsCount}</strong> not ·{' '}
            {fullContext.stats.noteImagesCount > 0 && (
              <>
                <strong>{fullContext.stats.noteImagesCount}</strong> görsel ·{' '}
              </>
            )}
            <strong>{fullContext.stats.testRecordsCount}</strong> test ·{' '}
            <strong>{fullContext.stats.logsCount}</strong> oturum
            {fullContext.stats.pdfUnlearnedWrongCount > 0 && (
              <>
                {' '}· <strong>{fullContext.stats.pdfUnlearnedWrongCount}</strong> PDF yanlış
              </>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="coach-memory-button"
            onClick={() => setMemoryPanelOpen(true)}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-white/8 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
            title="Koçun hakkında öğrendiği kalıcı kuralları gör ve düzenle"
          >
            <Brain className="h-3 w-3 text-[var(--lime)]" />
            <span>Hafıza ({coachMemories.length})</span>
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleClearChat}
              className="rounded-md px-2 py-1 text-[11px] font-medium text-rose-300 hover:bg-white/10"
              aria-label="Sohbeti temizle"
            >
              Temizle
            </button>
          )}
          <button
            type="button"
            data-testid="toggle-coach-context-preview"
            onClick={() => {
              setClockMinuteTick(Math.floor(Date.now() / 60000));
              setShowContextPreview((v) => !v);
            }}
            className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/15 bg-white/8 px-2 py-1 text-[11px] font-medium hover:bg-white/15"
          >
            {showContextPreview ? (
              <>
                <ChevronUp className="h-3 w-3" /> Gizle
              </>
            ) : (
              <>
                <Eye className="h-3 w-3" /> Veri
              </>
            )}
          </button>
        </div>
      </div>

      {showContextPreview && (
        <pre
          data-testid="coach-full-context-preview"
          className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/10 bg-black/40 p-2.5 font-mono-tech text-[10px] leading-relaxed text-zinc-300"
        >
          {fullContext.contextText}
        </pre>
      )}
    </div>
  );

  const renderMessageList = (
    <div className="space-y-4">
      {messages.map((m) => (
        <div
          key={m.id}
          className={`rounded-2xl p-4 text-xs ${
            m.role === 'user'
              ? 'ml-auto max-w-[82%] bg-[var(--cta-bg)] text-[var(--cta-ink)]'
              : 'mr-auto max-w-[92%] border border-[var(--line)] bg-[var(--card)] text-[var(--ink)]'
          }`}
        >
          {m.role === 'user' ? (
            <div className="space-y-1.5">
              {m.imageCount && m.imageCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="inline-block rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-medium">
                    {m.imageCount} görsel eklendi
                  </span>
                  {m.attachedNoteIds?.map((id) => {
                    const refImg = noteImageMap.get(id);
                    if (!refImg) return null;
                    return (
                      <img
                        key={id}
                        src={buildImageDataUrl(refImg.mimeType, refImg.dataBase64)}
                        alt={refImg.caption}
                        className="h-7 w-7 rounded border border-white/20 object-cover"
                      />
                    );
                  })}
                </div>
              )}
              <p className="font-medium leading-relaxed">{m.text}</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <MarkdownView content={m.text} />

              {m.addedMemoryItems && m.addedMemoryItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {m.addedMemoryItems.map((mem) => (
                    <span
                      key={mem.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--sage)]/35 bg-[var(--sage-soft)] px-2.5 py-1 text-[10.5px] font-medium text-[var(--sage-ink)]"
                    >
                      <Brain className="h-3 w-3 shrink-0" />
                      <span>Hafızaya eklendi: {mem.content}</span>
                      {onRemoveCoachMemory && (
                        <button
                          type="button"
                          onClick={() => onRemoveCoachMemory(mem.id)}
                          aria-label="Hafıza kaydını geri al"
                          className="rounded-full p-0.5 hover:bg-black/10"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}

              {m.pendingPlanLabels &&
                m.pendingPlanLabels.length > 0 &&
                m.calendarStatus === 'pending' && (
                  <div className="elera-mint-banner space-y-2 p-3 text-[11px]">
                    <div className="flex items-center gap-1.5 font-semibold text-[var(--sage-ink)]">
                      <CalendarCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Takvime Eklenecek Plan ({m.pendingPlanLabels.length} blok)</span>
                    </div>
                    <ul className="list-disc space-y-0.5 pl-5 text-[var(--ink)]">
                      {m.pendingPlanLabels.map((lbl, idx) => (
                        <li key={idx}>{lbl}</li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => handleApprovePendingPlan(m.id)}
                        className="btn-lime inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px]"
                      >
                        <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Onayla ve Takvime Ekle
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDismissPendingPlan(m.id)}
                        className="btn-tactile rounded-full border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                      >
                        Vazgeç
                      </button>
                    </div>
                  </div>
                )}

              {m.pendingPlanLabels &&
                m.pendingPlanLabels.length > 0 &&
                m.calendarStatus === 'approved' && (
                  <div className="elera-mint-banner p-2.5 text-[11px] text-[var(--sage-ink)]">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <CalendarCheck2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Onaylandı ve Takvime Eklendi ({m.pendingPlanLabels.length} blok)</span>
                    </div>
                  </div>
                )}

              {m.calendarStatus === 'dismissed' && (
                <div className="rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] text-[var(--muted)]">
                  Takvim önerisi iptal edildi.
                </div>
              )}

              {m.calendarWarning && (
                <div className="rounded-lg border border-[var(--amber)]/30 bg-[var(--amber-soft)] p-2 text-[11px] text-[var(--amber)]">
                  {m.calendarWarning}
                </div>
              )}
            </div>
          )}
        </div>
      ))}

      {loading && (
        <div className="mr-auto max-w-sm rounded-2xl border border-[var(--line)] bg-[var(--card)] p-4 text-xs text-[var(--muted)]">
          Tüm notların, testlerin ve son oturumların inceleniyor...
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div ref={messagesEndRef} />
    </div>
  );

  /* ELERA FULL-PAGE VIEW (Frame 019 — "Morning, Dr. Bennet") */
  if (variant === 'page') {
    return (
      <div className="animate-panel-enter mx-auto flex min-h-[calc(100vh-140px)] max-w-3xl flex-col justify-between pb-16">
        <div className="space-y-4">
          {renderContextInspector}

          {messages.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-2 pt-10 pb-8 text-center sm:pt-16">
              <h2 className="text-3xl font-semibold tracking-tight text-[var(--ink)] sm:text-[38px]">
                {getGreeting()}
              </h2>
              <p className="mt-2 max-w-md text-xs text-[var(--muted)] sm:text-[13px]">
                Aşama 1 Ortak <strong className="text-[var(--ink)]">%{phase1Percent}</strong> · ALES{' '}
                <strong className="text-[var(--ink)]">%{stats.alesPercent}</strong> · MEB-AGS{' '}
                <strong className="text-[var(--ink)]">%{stats.agsWeightedPercent}</strong> · Tekrar bekleyen{' '}
                <strong className="text-[var(--sage)]">{weakQueue.length}</strong> konu
              </p>

              {/* Elera 2x2 Starter Pills with Soft-Tinted Square Icons */}
              <div
                data-testid="coach-starter-suggestions"
                className="mt-8 grid w-full max-w-xl gap-3 sm:grid-cols-2"
              >
                {pageStarterCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <button
                      key={card.label}
                      type="button"
                      data-testid="coach-suggestion-chip"
                      onClick={() => handleSend(card.prompt)}
                      className="coach-card coach-card-interactive btn-tactile flex items-center gap-3 p-3.5 text-left"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lime-soft)] text-[var(--sage)]">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="min-w-0 text-xs font-semibold leading-snug text-[var(--ink)]">
                        {card.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-2">{renderMessageList}</div>
          )}
        </div>

        {/* Bottom Floating Prompt Box with Elera Radial Ambient Glow */}
        <div className="relative mt-6 pt-2">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -inset-x-6 -bottom-4 h-24 rounded-full opacity-55 blur-2xl dark:opacity-25"
            style={{
              background: 'radial-gradient(closest-side, var(--lime-soft), transparent)',
            }}
          />

          {!loading && followUpSuggestions.length > 0 && (
            <div
              data-testid="coach-followup-suggestions"
              className="relative z-10 mb-2.5 flex flex-wrap gap-1.5"
            >
              {followUpSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  data-testid="coach-suggestion-chip"
                  onClick={() => handleSend(suggestion)}
                  className="btn-tactile rounded-full border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          <div className="coach-card relative z-10 p-3 shadow-sm">
            {renderAttachmentBar}
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const files = extractClipboardImageFiles(e.clipboardData);
                if (files.length > 0) {
                  e.preventDefault();
                  void handleAttachCoachFiles(files);
                }
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Koçum AI'a sor, brifing iste veya görsel yapıştır (Ctrl+V)..."
              className="w-full bg-transparent px-1.5 py-1.5 text-sm text-[var(--ink)] placeholder-[var(--subtle)] outline-none"
            />
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowContextPreview((v) => !v)}
                  className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Canlı Bağlam</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemoryPanelOpen(true)}
                  className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                >
                  <Brain className="h-3.5 w-3.5 text-[var(--sage)]" aria-hidden="true" />
                  <span>Bellek ({coachMemories.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--muted)] hover:text-[var(--ink)]"
                  title="Cihazdan fotoğraf/ekran görüntüsü yükle"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Görsel</span>
                </button>
                {noteImages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowImagePicker((v) => !v)}
                    className={`btn-tactile inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium ${
                      showImagePicker || selectedNoteImageIds.length > 0
                        ? 'bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                        : 'bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Defterimden ({noteImages.length})</span>
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleSend()}
                disabled={
                  loading ||
                  (!input.trim() && uploadedImages.length === 0 && selectedNoteImageIds.length === 0)
                }
                aria-label="Gönder"
                className="btn-tactile flex h-8 w-8 items-center justify-center rounded-full bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 dark:bg-[var(--lime)] dark:text-[var(--lime-ink)]"
              >
                <ArrowUp className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        <CoachMemoryPanel
          open={memoryPanelOpen}
          memories={coachMemories}
          conversationDigest={digestMeta?.summary ?? ''}
          totalArchivedMessages={messages.length}
          onAddMemory={(cat, content) => onAddCoachMemory?.(cat, content, 'user')}
          onRemoveMemory={(id) => onRemoveCoachMemory?.(id)}
          onClearAllMemories={() => onClearCoachMemories?.()}
          onClose={() => setMemoryPanelOpen(false)}
        />
      </div>
    );
  }

  /* SLIDE-OVER DRAWER VARIANT */
  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/55 backdrop-blur-xs" onClick={onClose} />
      <div className="animate-drawer-in relative z-10 flex h-full w-full max-w-lg flex-col border-l border-[var(--line)] bg-[var(--card)]">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--lime)] text-[var(--lime-ink)] dark:bg-[var(--raised)] dark:text-[var(--lime)]">
              <Bot className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-editorial text-base font-semibold text-[var(--ink)]">
                Kişisel Sınav Koçun
              </h2>
              <p className="font-mono-tech text-[11px] text-[var(--muted)]">
                {settings.geminiModels.planner} · Program &amp; Takvim Bağlı
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                className="btn-tactile rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                aria-label="Sohbeti temizle"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="btn-tactile rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--hover)]"
              aria-label="Kapat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="border-b border-[var(--line)] p-3">{renderContextInspector}</div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="elera-mint-banner p-4 text-xs text-[var(--ink)]">
                <div className="font-semibold text-[var(--sage-ink)]">
                  Tüm Kayıtların ve Takvimin Koça Bağlı
                </div>
                <p className="mt-1.5 leading-relaxed text-[var(--muted)]">
                  Aşama 1 Ortak <strong className="text-[var(--ink)]">%{phase1Percent}</strong> · ALES{' '}
                  <strong className="text-[var(--ink)]">%{stats.alesPercent}</strong> · MEB-AGS{' '}
                  <strong className="text-[var(--ink)]">%{stats.agsWeightedPercent}</strong>.
                  Takvime eklemek için <strong>&ldquo;Cumartesi için plan yap ve takvime ekle&rdquo;</strong> yazabilirsin.
                </p>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--muted)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  Kayıtlarına Göre Tek Tıkla Sor
                </div>
                <div className="flex flex-col gap-2" data-testid="coach-starter-suggestions">
                  {contextualStarters.map((qp) => (
                    <button
                      key={qp}
                      type="button"
                      data-testid="coach-suggestion-chip"
                      onClick={() => handleSend(qp)}
                      className="btn-tactile flex items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-left text-xs font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
                    >
                      <span>{qp}</span>
                      <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            renderMessageList
          )}
        </div>

        {!loading && followUpSuggestions.length > 0 && (
          <div
            data-testid="coach-followup-suggestions"
            className="border-t border-[var(--line)] bg-[var(--surface)] px-4 py-2.5"
          >
            <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--muted)]">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              Devam Et
            </div>
            <div className="flex flex-col gap-1.5">
              {followUpSuggestions.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  data-testid="coach-suggestion-chip"
                  onClick={() => handleSend(suggestion)}
                  className="btn-tactile flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-1.5 text-left text-[11px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
                >
                  <span className="leading-snug">{suggestion}</span>
                  <CornerDownRight className="h-3 w-3 shrink-0 text-[var(--accent)]" />
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="border-t border-[var(--line)] p-4">
          {renderAttachmentBar}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Görsel ekle"
              aria-label="Görsel ekle"
              className="btn-tactile rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-2.5 py-2 text-[var(--muted)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <ImagePlus className="h-4 w-4" />
            </button>
            {noteImages.length > 0 && (
              <button
                type="button"
                onClick={() => setShowImagePicker((v) => !v)}
                title="Defter fotoğraflarımdan seç"
                aria-label="Defter fotoğraflarımdan seç"
                className={`btn-tactile rounded-xl border px-2.5 py-2 ${
                  showImagePicker || selectedNoteImageIds.length > 0
                    ? 'border-[var(--sage)] bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                    : 'border-[var(--line-strong)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--ink)]'
                }`}
              >
                <FolderOpen className="h-4 w-4" />
              </button>
            )}
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={(e) => {
                const files = extractClipboardImageFiles(e.clipboardData);
                if (files.length > 0) {
                  e.preventDefault();
                  void handleAttachCoachFiles(files);
                }
              }}
              onKeyDown={(e) => e.key === 'Enter' && handleSend()}
              placeholder="Notlarına, son işlemlerine, defter görsellerine dair sor..."
              className="flex-1 rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs text-[var(--ink)] placeholder-[var(--subtle)] outline-none focus:border-[var(--sel)]"
            />
            <button
              type="button"
              onClick={() => handleSend()}
              disabled={
                loading ||
                (!input.trim() && uploadedImages.length === 0 && selectedNoteImageIds.length === 0)
              }
              className="btn-primary inline-flex items-center justify-center px-3.5 py-2 disabled:opacity-50"
              aria-label="Gönder"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <CoachMemoryPanel
        open={memoryPanelOpen}
        memories={coachMemories}
        conversationDigest={digestMeta?.summary ?? ''}
        totalArchivedMessages={messages.length}
        onAddMemory={(cat, content) => onAddCoachMemory?.(cat, content, 'user')}
        onRemoveMemory={(id) => onRemoveCoachMemory?.(id)}
        onClearAllMemories={() => onClearCoachMemories?.()}
        onClose={() => setMemoryPanelOpen(false)}
      />
    </div>
  );
};
