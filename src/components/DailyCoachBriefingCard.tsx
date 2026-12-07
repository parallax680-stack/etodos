import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  ChevronDown,
  ChevronUp,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CoachMemoryItem,
  CurriculumData,
  CurriculumTopic,
  DailyBriefingCache,
  NavTab,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import { getLocalTimeHM, getTodayISO } from '../utils/dateUtils';
import { buildFullCockpitContext } from '../utils/aiContextBuilder';
import { buildDashboardDiagnostics, DiagnosticFinding } from '../utils/briefingDiagnostics';
import {
  getAutoDailyBriefingPref,
  getDailyBriefingCache,
  MEMORY_CATEGORY_LABELS,
  saveDailyBriefingCache,
  setAutoDailyBriefingPref,
} from '../services/coachMemoryStore';
import { generateDailyCoachBriefing, hasUserGeminiApiKey } from '../services/geminiService';

interface DailyCoachBriefingCardProps {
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
  timer?: ActiveTimerState;
  elapsedSeconds?: number;
  settings: AppSettings;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onNavigateTab: (tab: NavTab) => void;
  onLaunchCoachPrompt: (prompt: string) => void;
  onApiError: (msg: string | null) => void;
}

function getTimeOfDayGreeting(nowHM: string): string {
  const hour = Number(nowHM.split(':')[0] ?? 12);
  if (hour >= 5 && hour < 12) return 'Günaydın — Sabah Koç Brifingi';
  if (hour >= 12 && hour < 18) return 'İyi Çalışmalar — Canlı Koç Brifingi';
  if (hour >= 18 && hour < 23) return 'Akşam Değerlendirmesi & Tekrar Brifingi';
  return 'Gece Çalışması & Yarın Hazırlık Brifingi';
}

export const DailyCoachBriefingCard: React.FC<DailyCoachBriefingCardProps> = ({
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
  timer,
  elapsedSeconds = 0,
  settings,
  onSelectTopic,
  onNavigateTab,
  onLaunchCoachPrompt,
  onApiError,
}) => {
  const todayISO = getTodayISO();
  const nowHM = getLocalTimeHM();

  const [collapsed, setCollapsed] = useState(false);
  const [autoBriefing, setAutoBriefing] = useState<boolean>(() => getAutoDailyBriefingPref());
  const [aiBriefing, setAiBriefing] = useState<DailyBriefingCache | null>(null);
  const [cacheLoaded, setCacheLoaded] = useState(false);
  const [loadingAi, setLoadingAi] = useState(false);
  const [briefingError, setBriefingError] = useState<string | null>(null);

  const autoTriggeredForDayRef = useRef<string | null>(null);

  const findings = useMemo<DiagnosticFinding[]>(
    () =>
      buildDashboardDiagnostics({
        curriculum,
        progressMap,
        logs,
        testRecords,
        weeklyPlans,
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
      noteImages,
      pdfWorkspace,
      settings.oabtEnabled,
      todayISO,
    ]
  );

  useEffect(() => {
    let cancelled = false;
    void getDailyBriefingCache().then((cached) => {
      if (!cancelled) {
        setAiBriefing(cached);
        setCacheLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleGenerateBriefing = useCallback(
    async (silent = false) => {
      if (loadingAi) return;
      if (!hasUserGeminiApiKey()) {
        if (!silent) {
          setBriefingError(
            'Kişisel Gemini API anahtarın henüz ekli değil. Ayarlar → Gemini AI üzerinden ekleyebilirsin.'
          );
        }
        return;
      }

      setLoadingAi(true);
      setBriefingError(null);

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
        coachMemories,
        timer,
        elapsedTimerSeconds: elapsedSeconds,
        settings,
        todayISO,
        nowTimeHM: nowHM,
        maxChars: 44_000,
      });

      const res = await generateDailyCoachBriefing(
        {
          todayISO,
          nowTimeHM: nowHM,
          coachMemories: coachMemories.map(
            (m) => `[${MEMORY_CATEGORY_LABELS[m.category] ?? 'Kural'}] ${m.content}`
          ),
          diagnosticLines: findings.map((f) => `${f.title}: ${f.detail}`),
          fullCockpitContext: fullContext.contextText,
        },
        settings.geminiModels.planner
      );

      setLoadingAi(false);
      if (!res.ok) {
        if (!silent) {
          setBriefingError(res.message);
          onApiError(res.message);
        }
        return;
      }

      onApiError(null);
      const nextCache: DailyBriefingCache = {
        key: 'dailyBriefing',
        dateISO: todayISO,
        headline: res.data.headline,
        summary: res.data.summary,
        actionItems: res.data.actionItems,
        usedModel: res.usedModel,
        generatedAt: new Date().toISOString(),
      };
      setAiBriefing(nextCache);
      await saveDailyBriefingCache(nextCache);
    },
    [
      loadingAi,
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
      timer,
      elapsedSeconds,
      settings,
      todayISO,
      nowHM,
      findings,
      onApiError,
    ]
  );

  useEffect(() => {
    if (!cacheLoaded || !autoBriefing) return;
    if (!hasUserGeminiApiKey()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (aiBriefing?.dateISO === todayISO) return;
    if (autoTriggeredForDayRef.current === todayISO) return;

    autoTriggeredForDayRef.current = todayISO;
    void handleGenerateBriefing(true);
  }, [cacheLoaded, autoBriefing, aiBriefing?.dateISO, todayISO, handleGenerateBriefing]);

  const handleToggleAuto = () => {
    const next = !autoBriefing;
    setAutoBriefing(next);
    setAutoDailyBriefingPref(next);
  };

  const handleFindingAction = (finding: DiagnosticFinding) => {
    if (finding.action.kind === 'topic') {
      onSelectTopic(finding.action.topic);
    } else if (finding.action.kind === 'tab') {
      onNavigateTab(finding.action.tab);
    } else {
      onLaunchCoachPrompt(finding.action.prompt);
    }
  };

  const hasTodaysAiBriefing = aiBriefing?.dateISO === todayISO;

  return (
    <section
      aria-label="Günlük Koç Brifingi ve Hata Dedektörü"
      data-testid="daily-coach-briefing-card"
      className="coach-card overflow-hidden p-4 sm:p-5"
    >
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--lime-soft)] text-[var(--sage)]">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-sm font-semibold text-[var(--ink)]">
                {hasTodaysAiBriefing && aiBriefing?.headline
                  ? aiBriefing.headline
                  : getTimeOfDayGreeting(nowHM)}
              </h2>
              <span className="font-mono-tech rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--muted)]">
                {findings.filter((f) => f.severity === 'high').length > 0
                  ? `${findings.filter((f) => f.severity === 'high').length} kritik tespit`
                  : `${findings.length} kontrol`}
              </span>
              {coachMemories.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigateTab('ai_coach')}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--sage-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sage-ink)] hover:opacity-85"
                >
                  <Brain className="h-2.5 w-2.5" />
                  {coachMemories.length} hafıza kuralı
                </button>
              )}
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              Tüm derslerin, test boşlukların, tekrar gecikmelerin ve PDF yanlışların tarandı.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={autoBriefing}
            onClick={handleToggleAuto}
            className={`btn-tactile rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              autoBriefing
                ? 'border-[var(--sage)]/40 bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
            }`}
          >
            Oto-Brifing: {autoBriefing ? 'Açık' : 'Kapalı'}
          </button>

          <button
            type="button"
            disabled={loadingAi}
            onClick={() => void handleGenerateBriefing(false)}
            className="btn-lime inline-flex items-center gap-1 px-3 py-1 text-[11px] disabled:opacity-50"
          >
            {loadingAi ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
            <span>{hasTodaysAiBriefing ? 'AI Brifingi Yenile' : 'AI Brifingi Oluştur'}</span>
          </button>

          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Brifingi genişlet' : 'Brifingi daralt'}
            className="btn-tactile rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-3.5 space-y-3">
          {briefingError && (
            <div className="rounded-xl border border-[var(--amber)]/30 bg-[var(--amber-soft)] px-3 py-2 text-xs text-[var(--amber)]">
              {briefingError}
            </div>
          )}

          {/* Cached or Fresh Gemini Daily Briefing Block */}
          {aiBriefing && (
            <div className="elera-mint-banner space-y-2 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-[var(--sage-ink)]">
                  Koçum AI Günlük Yorumu {hasTodaysAiBriefing ? '(Bugün)' : `(${aiBriefing.dateISO})`}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchCoachPrompt(
                      'Bugünkü Koç Brifingini derinleştir; önerdiğin adımlara göre günümü planlayalım.'
                    )
                  }
                  className="inline-flex items-center gap-1 font-semibold text-[var(--sage-ink)] hover:underline"
                >
                  Koçta Detaylandır <ArrowRight className="h-3 w-3" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[var(--ink)]">{aiBriefing.summary}</p>
              {aiBriefing.actionItems.length > 0 && (
                <ul className="grid gap-1.5 pt-1 sm:grid-cols-2">
                  {aiBriefing.actionItems.map((act, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--card)]/75 px-2.5 py-1.5 text-[11px] text-[var(--ink)]"
                    >
                      <span className="font-mono-tech mt-0.5 text-[10px] font-bold text-[var(--sage)]">
                        {idx + 1}.
                      </span>
                      <span>{act}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* Deterministic Instant Cross-Workspace Diagnostics */}
          {findings.length > 0 ? (
            <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
              {findings.slice(0, 6).map((f) => {
                const badgeStyle =
                  f.severity === 'high'
                    ? 'text-[var(--danger)] bg-[var(--danger-soft)]'
                    : f.severity === 'medium'
                    ? 'text-[var(--amber)] bg-[var(--amber-soft)]'
                    : 'text-[var(--sage)] bg-[var(--sage-soft)]';
                const Icon =
                  f.severity === 'high'
                    ? ShieldAlert
                    : f.severity === 'medium'
                    ? AlertTriangle
                    : Info;
                return (
                  <div
                    key={f.id}
                    className="flex items-start justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-start gap-2">
                      <span
                        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${badgeStyle}`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold leading-snug text-[var(--ink)]">
                          {f.title}
                        </div>
                        <div className="mt-0.5 truncate text-[10.5px] text-[var(--muted)]" title={f.detail}>
                          {f.detail}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleFindingAction(f)}
                      className="btn-tactile shrink-0 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1 text-[10.5px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                    >
                      {f.action.label}
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-xs text-[var(--sage-ink)]">
              Harika — geciken tekrar, eksik test veya plan boşluğu tespit edilmedi.
            </div>
          )}
        </div>
      )}
    </section>
  );
};
