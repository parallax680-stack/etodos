import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Trash2,
  Edit3,
  Clock,
  ImagePlus,
  ClipboardList,
  BarChart3,
  Layers,
  BookOpen,
  Sparkles,
  AlertCircle,
  ExternalLink,
} from 'lucide-react';
import {
  AppSettings,
  CurriculumData,
  CurriculumTopic,
  StudyLogEntry,
  TopicProgress,
  TopicTestRecord,
} from '../types';
import {
  addDaysISO,
  formatDuration,
  formatTurkishDate,
  getMondayOfWeekISO,
  getTodayISO,
} from '../utils/dateUtils';
import { isTopicCompleted } from '../utils/progressStats';
import { computeTopicTestStats, getWeakAndWeeklyReviewQueue } from '../utils/priorityEngine';
import { analyzeTestPerformance } from '../services/geminiService';
import { QuestionPhotoAnalyzer } from '../components/QuestionPhotoAnalyzer';
import { MarkdownView } from '../components/MarkdownView';
import { TestTrendChart } from '../components/TestTrendChart';

export interface SyncedPdfAttempt {
  id: string;
  testTitle: string;
  subject: string;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
}

export interface SyncedPdfBridgeData {
  activePdfCount: number;
  totalAttempts: number;
  recentAttempts: SyncedPdfAttempt[];
  syncedAt: string;
}

const PDF_BRIDGE_STORAGE_KEY = 'ales_ags_pdf_bridge_v1';
const PDF_IMPORTED_ATTEMPTS_KEY = 'ales_ags_pdf_imported_attempt_ids_v1';

interface JournalAnalyticsPageProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  settings: AppSettings;
  onAddLog: (entry: Omit<StudyLogEntry, 'id' | 'createdAt'>) => void;
  onUpdateLog: (id: string, patch: Partial<StudyLogEntry>) => void;
  onDeleteLog: (id: string) => void;
  onAddTestRecord: (entry: Omit<TopicTestRecord, 'id' | 'createdAt'>) => void;
  onDeleteTestRecord: (id: string) => void;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onStartTimer?: (topicId: string) => void;
  onApiError: (msg: string | null) => void;
  pdfStats?: SyncedPdfBridgeData | null;
  onOpenPdfTab?: () => void;
}

type ActivePanel = 'tests' | 'subjects' | 'weekly_chart' | 'logs' | 'photo';

export const JournalAnalyticsPage: React.FC<JournalAnalyticsPageProps> = ({
  curriculum,
  progressMap,
  logs,
  testRecords,
  settings,
  onAddLog,
  onUpdateLog,
  onDeleteLog,
  onAddTestRecord,
  onDeleteTestRecord,
  onSelectTopic,
  onStartTimer,
  onApiError,
  pdfStats,
  onOpenPdfTab,
}) => {
  const [activePanel, setActivePanel] = useState<ActivePanel>('tests');
  const [branchFilterId, setBranchFilterId] = useState<string>('all');
  const [pdfSummary, setPdfSummary] = useState<SyncedPdfBridgeData | null>(() => {
    try {
      const raw = localStorage.getItem(PDF_BRIDGE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SyncedPdfBridgeData) : null;
    } catch {
      return null;
    }
  });
  const displayedPdfSummary = pdfStats ?? pdfSummary;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get('pdfSync');
    if (!encoded) return;
    try {
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json) as SyncedPdfBridgeData;
      if (parsed && typeof parsed.activePdfCount === 'number') {
        localStorage.setItem(PDF_BRIDGE_STORAGE_KEY, JSON.stringify(parsed));
        setPdfSummary(parsed);

        if (Array.isArray(parsed.recentAttempts) && parsed.recentAttempts.length > 0 && visibleTopics.length > 0) {
          let importedIds: string[] = [];
          try {
            importedIds = JSON.parse(localStorage.getItem(PDF_IMPORTED_ATTEMPTS_KEY) ?? '[]') as string[];
          } catch {
            importedIds = [];
          }
          const importedSet = new Set(importedIds);
          const today = getTodayISO();

          for (const att of parsed.recentAttempts) {
            if (!att?.id || importedSet.has(att.id)) continue;
            const normText = `${att.subject || ''} ${att.testTitle || ''}`
              .toLocaleLowerCase('tr-TR')
              .replace(/ı/g, 'i')
              .replace(/ğ/g, 'g')
              .replace(/ü/g, 'u')
              .replace(/ş/g, 's')
              .replace(/ö/g, 'o')
              .replace(/ç/g, 'c');

            const normTopic = (s: string) =>
              s
                .toLocaleLowerCase('tr-TR')
                .replace(/ı/g, 'i')
                .replace(/ğ/g, 'g')
                .replace(/ü/g, 'u')
                .replace(/ş/g, 's')
                .replace(/ö/g, 'o')
                .replace(/ç/g, 'c');

            const branchKeywords: Array<[RegExp, string]> = [
              [/turkce|sozel|paragraf|dil bilgisi|anlam/, 'sozel'],
              [/matematik|sayisal|geometri|problem|temel kavram/, 'sayisal'],
              [/tarih|inkilap|ataturk/, 'tarih'],
              [/cografya/, 'cografya'],
              [/mevzuat|anayasa|vatandaslik|kanun/, 'mevzuat'],
              [/egitim|ogretim|gelisim|rehberlik/, 'egitim'],
            ];
            const branchHint = branchKeywords.find(([re]) => re.test(normText))?.[1] ?? '';

            const matchedTopic =
              visibleTopics.find((t) => {
                const nt = normTopic(t.title);
                const ns = normTopic(subjectMap.get(t.subjectId)?.name ?? '');
                return (
                  normText.includes(nt) ||
                  nt.includes(normTopic(att.testTitle || '')) ||
                  (branchHint ? ns.includes(branchHint) : false)
                );
              }) ?? visibleTopics[0];

            if (matchedTopic) {
              onAddTestRecord({
                topicId: matchedTopic.id,
                date: today,
                correct: Math.max(0, Number(att.correct) || 0),
                wrong: Math.max(0, Number(att.wrong) || 0),
                blank: Math.max(0, Number(att.blank) || 0),
                note: `[PDF] ${att.subject} · ${att.testTitle} (${att.net} net)`,
              });
              importedSet.add(att.id);
            }
          }
          localStorage.setItem(PDF_IMPORTED_ATTEMPTS_KEY, JSON.stringify(Array.from(importedSet).slice(-100)));
        }
      }
      params.delete('pdfSync');
      const nextUrl =
        window.location.pathname +
        (params.toString() ? `?${params.toString()}` : '') +
        window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore invalid payload
    }
  }, []);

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

  // Test entry form
  const [testSubjectId, setTestSubjectId] = useState(visibleSubjects[0]?.id ?? '');
  const testSubjectTopics = useMemo(
    () => visibleTopics.filter((t) => t.subjectId === testSubjectId),
    [visibleTopics, testSubjectId]
  );
  const [testTopicId, setTestTopicId] = useState(visibleTopics[0]?.id ?? '');
  const effectiveTestTopicId = useMemo(() => {
    if (testSubjectTopics.some((t) => t.id === testTopicId)) return testTopicId;
    return testSubjectTopics[0]?.id ?? '';
  }, [testSubjectTopics, testTopicId]);

  const [testDate, setTestDate] = useState(getTodayISO());
  const [correct, setCorrect] = useState('14');
  const [wrong, setWrong] = useState('4');
  const [blank, setBlank] = useState('2');
  const [testNote, setTestNote] = useState('');

  // AI test analysis state
  const [aiTestFocus, setAiTestFocus] = useState('');
  const [aiTestLoading, setAiTestLoading] = useState(false);
  const [aiTestError, setAiTestError] = useState<string | null>(null);
  const [aiTestResult, setAiTestResult] = useState<string | null>(null);

  // Manual study log form
  const [showLogForm, setShowLogForm] = useState(false);
  const [logDate, setLogDate] = useState(getTodayISO());
  const [logTopicId, setLogTopicId] = useState(visibleTopics[0]?.id ?? '');
  const [logMinutes, setLogMinutes] = useState(45);
  const [logDesc, setLogDesc] = useState('');
  const [logEval, setLogEval] = useState<StudyLogEntry['evaluation']>('Verimli');

  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editDesc, setEditDesc] = useState('');
  const [editMinutes, setEditMinutes] = useState(30);

  const weekStart = getMondayOfWeekISO();

  const weekSeconds = useMemo(() => {
    const weekEnd = addDaysISO(weekStart, 6);
    return logs
      .filter((l) => l.date >= weekStart && l.date <= weekEnd)
      .reduce((a, b) => a + b.durationSeconds, 0);
  }, [logs, weekStart]);

  const weeklyChart = useMemo(() => {
    const labels = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
    const days = labels.map((label, idx) => {
      const d = addDaysISO(weekStart, idx);
      const sec = logs.filter((l) => l.date === d).reduce((a, b) => a + b.durationSeconds, 0);
      return { label, date: d, minutes: Math.round(sec / 60) };
    });
    const maxMin = Math.max(60, ...days.map((d) => d.minutes));
    return { days, maxMin };
  }, [logs, weekStart]);

  const subjectAnalytics = useMemo(() => {
    return visibleSubjects.map((subj) => {
      const subjTopics = visibleTopics.filter((t) => t.subjectId === subj.id);
      const completed = subjTopics.filter((t) => isTopicCompleted(progressMap[t.id])).length;
      const totalSeconds = logs
        .filter((l) => l.subjectId === subj.id)
        .reduce((a, b) => a + b.durationSeconds, 0);

      let testCorrect = 0;
      let testTotal = 0;
      for (const t of subjTopics) {
        const st = computeTopicTestStats(t.id, testRecords);
        testCorrect += st.totalCorrect;
        testTotal += st.totalQuestions;
      }

      return {
        subject: subj,
        completed,
        total: subjTopics.length,
        percent: subjTopics.length > 0 ? Math.round((completed / subjTopics.length) * 100) : 0,
        totalSeconds,
        testAccuracy: testTotal > 0 ? Math.round((testCorrect / testTotal) * 100) : null,
      };
    });
  }, [visibleSubjects, visibleTopics, progressMap, logs, testRecords]);

  const branchNetSummaries = useMemo(() => {
    return visibleSubjects
      .map((subj) => {
        const subjTopicIds = new Set(
          visibleTopics.filter((t) => t.subjectId === subj.id).map((t) => t.id)
        );
        const recs = testRecords.filter((r) => subjTopicIds.has(r.topicId));
        if (recs.length === 0) return null;
        let totalCorrect = 0;
        let totalWrong = 0;
        let totalBlank = 0;
        let totalNet = 0;
        let bestNet = -Infinity;
        for (const r of recs) {
          totalCorrect += r.correct;
          totalWrong += r.wrong;
          totalBlank += r.blank;
          const net = r.correct - r.wrong / 4;
          totalNet += net;
          if (net > bestNet) bestNet = net;
        }
        const totalQuestions = totalCorrect + totalWrong + totalBlank;
        const accuracyPct =
          totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
        return {
          subject: subj,
          shortName: subj.name.split('(')[0].trim(),
          testCount: recs.length,
          avgNet: Math.round((totalNet / recs.length) * 100) / 100,
          bestNet: Math.round(bestNet * 100) / 100,
          totalCorrect,
          totalWrong,
          totalBlank,
          accuracyPct,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [visibleSubjects, visibleTopics, testRecords]);

  const filteredTrendRecords = useMemo(() => {
    if (branchFilterId === 'all') return testRecords;
    const subjTopicIds = new Set(
      visibleTopics.filter((t) => t.subjectId === branchFilterId).map((t) => t.id)
    );
    return testRecords.filter((r) => subjTopicIds.has(r.topicId));
  }, [branchFilterId, testRecords, visibleTopics]);

  const readinessScore = useMemo(() => {
    const totalDone = subjectAnalytics.reduce((a, b) => a + b.completed, 0);
    const totalTopics = Math.max(1, visibleTopics.length);
    const topicPart = (totalDone / totalTopics) * 60;
    const avgAcc =
      testRecords.length > 0
        ? testRecords.reduce((acc, r) => {
            const tot = r.correct + r.wrong + r.blank;
            return acc + (tot > 0 ? (r.correct / tot) * 100 : 0);
          }, 0) / testRecords.length
        : 65;
    return Math.min(
      100,
      Math.round(topicPart + (testRecords.length > 0 ? (avgAcc / 100) * 40 : Math.min(20, topicPart * 0.5)))
    );
  }, [subjectAnalytics, visibleTopics.length, testRecords]);

  const careGaps = useMemo(
    () =>
      getWeakAndWeeklyReviewQueue(
        curriculum,
        progressMap,
        testRecords,
        getTodayISO(),
        settings.oabtEnabled
      ).slice(0, 5),
    [curriculum, progressMap, testRecords, settings.oabtEnabled]
  );

  const previewCorrect = Math.max(0, Number(correct) || 0);
  const previewWrong = Math.max(0, Number(wrong) || 0);
  const previewBlank = Math.max(0, Number(blank) || 0);
  const previewTotal = previewCorrect + previewWrong + previewBlank;
  const previewAcc = previewTotal > 0 ? Math.round((previewCorrect / previewTotal) * 100) : 0;
  const previewNet = Math.round((previewCorrect - previewWrong / 4) * 100) / 100;

  const handleSaveTest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveTestTopicId || previewTotal === 0) return;
    onAddTestRecord({
      topicId: effectiveTestTopicId,
      date: testDate,
      correct: previewCorrect,
      wrong: previewWrong,
      blank: previewBlank,
      note: testNote.trim() || undefined,
    });
    setTestNote('');
  };

  const handleAiAnalyzeTests = async () => {
    setAiTestError(null);
    setAiTestLoading(true);
    const summaries = testRecords.slice(0, 40).map((r) => {
      const topic = topicMap.get(r.topicId);
      const subj = topic ? subjectMap.get(topic.subjectId) : null;
      const net = Math.round((r.correct - r.wrong / 4) * 100) / 100;
      return `${r.date} | ${subj?.name ?? 'Genel'} > ${topic?.title ?? 'Konu'}: ${r.correct}D, ${r.wrong}Y, ${r.blank}B (${net} net)${r.note ? ` — Not: ${r.note}` : ''}`;
    });

    const res = await analyzeTestPerformance(
      {
        testSummaries: summaries,
        userFocus: aiTestFocus.trim() || undefined,
      },
      settings.geminiModels.summary
    );
    setAiTestLoading(false);
    if (!res.ok) {
      setAiTestError(res.message);
      onApiError(res.message);
    } else {
      onApiError(null);
      setAiTestResult(res.data);
    }
  };

  const handleSaveManualLog = () => {
    const topic = curriculum.topics.find((t) => t.id === logTopicId);
    const subj = curriculum.subjects.find((s) => s.id === topic?.subjectId);
    if (!topic) return;
    onAddLog({
      date: logDate,
      exam: topic.pool === 'ales' ? 'ALES' : topic.pool === 'ags' ? 'AGS' : 'ORTAK',
      subjectId: subj?.id ?? '',
      subjectName: subj?.name ?? 'Genel',
      topicId: topic.id,
      topicTitle: topic.title,
      durationSeconds: Math.max(1, logMinutes) * 60,
      description: logDesc.trim() || 'Manuel çalışma kaydı',
      evaluation: logEval,
      source: 'manual',
    });
    setLogDesc('');
    setShowLogForm(false);
  };

  const PANEL_TABS: Array<{
    key: ActivePanel;
    label: string;
    meta?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'tests',
      label: 'Testler & AI',
      meta: String(testRecords.length),
      icon: ClipboardList,
    },
    {
      key: 'subjects',
      label: 'Ders İlerlemesi',
      meta: String(visibleSubjects.length),
      icon: Layers,
    },
    {
      key: 'weekly_chart',
      label: 'Haftalık Süre',
      icon: BarChart3,
    },
    {
      key: 'logs',
      label: 'Çalışma Günlüğü',
      meta: String(logs.length),
      icon: BookOpen,
    },
    {
      key: 'photo',
      label: 'Soru Fotoğrafı AI',
      icon: ImagePlus,
    },
  ];

  return (
    <div className="animate-panel-enter min-w-0 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
            Performans
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)] sm:text-[13px]">
            Test gelişimini, haftalık odak süreni ve ders bazlı tamamlanma oranlarını tek ekranda izle.
          </p>
        </div>

        {onOpenPdfTab && (
          <button
            type="button"
            onClick={onOpenPdfTab}
            className="btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            <span>Soru &amp; PDF Aç</span>
            <ExternalLink className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
          </button>
        )}
      </header>

      {/* ELERA REPORTS TOP 3-CARD ROW (Frame 025: Radial Gauge + Benchmark Bars + Summary) */}
      <div className="grid min-w-0 gap-5 lg:grid-cols-12">
        {/* Card 1: Radial Arc Readiness Score Gauge (X of 100) */}
        <section className="coach-card flex flex-col items-center justify-between p-5 text-center lg:col-span-4">
          <div className="w-full text-left text-xs font-semibold text-[var(--ink)]">
            Sınav Hazırlık Skoru
          </div>

          <div className="relative my-3 flex h-32 w-44 items-center justify-center">
            <svg viewBox="0 0 160 110" className="h-full w-full overflow-visible" aria-hidden="true">
              <path
                d="M 22 92 A 62 62 0 1 1 138 92"
                fill="none"
                stroke="var(--bg)"
                strokeWidth="12"
                strokeLinecap="round"
              />
              <path
                d="M 22 92 A 62 62 0 1 1 138 92"
                fill="none"
                stroke="var(--lime)"
                strokeWidth="12"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100"
                strokeDashoffset={Math.max(0, 100 - readinessScore)}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center pt-4">
              <span className="font-mono-tech tabular-nums text-3xl font-bold text-[var(--ink)]">
                {readinessScore}
              </span>
              <span className="text-[11px] text-[var(--muted)]">100 üzerinden</span>
            </div>
          </div>

          <div className="grid w-full grid-cols-2 divide-x divide-[var(--line)] border-t border-[var(--line)] pt-2.5 text-xs">
            <div>
              <div className="text-[10px] text-[var(--muted)]">Haftalık Odak</div>
              <div className="font-mono-tech tabular-nums font-semibold text-[var(--sage)]">
                {formatDuration(weekSeconds)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-[var(--muted)]">Çözülen Test</div>
              <div className="font-mono-tech tabular-nums font-semibold text-[var(--ink)]">
                {testRecords.length} test
              </div>
            </div>
          </div>
        </section>

        {/* Card 2: Elera Quality Measures Horizontal Benchmark Bars (%70 Target Tick) */}
        <section className="coach-card flex flex-col justify-between p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold text-[var(--ink)]">
              Ders Bazlı Hedef Kıyaslaması
            </h3>
            <span className="text-[10px] text-[var(--muted)]">Dikey çizgi = %70 hedefi</span>
          </div>

          <div className="mt-3 space-y-2.5">
            {subjectAnalytics.slice(0, 4).map((s) => {
              const score = s.testAccuracy ?? s.percent;
              const isAbove = score >= 70;
              return (
                <div key={s.subject.id} className="grid grid-cols-12 items-center gap-2 text-xs">
                  <span className="col-span-5 truncate font-medium text-[var(--ink)]">
                    {s.subject.name.split('(')[0].trim()}
                  </span>
                  <div className="col-span-5 relative h-2 rounded-full bg-[var(--bg)]">
                    <div
                      className={`h-full rounded-full ${
                        isAbove ? 'bg-[var(--lime)]' : 'bg-[var(--amber)]'
                      }`}
                      style={{ width: `${Math.max(4, Math.min(100, score))}%` }}
                    />
                    <span
                      aria-hidden="true"
                      className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-[var(--ink)]"
                      style={{ left: '70%' }}
                    />
                  </div>
                  <div className="col-span-2 text-right">
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                        isAbove
                          ? 'bg-[var(--lime-soft)] text-[var(--sage-ink)]'
                          : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                      }`}
                    >
                      {isAbove ? 'İyi' : 'Geliştir'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Card 3: PDF & Live Summary */}
        <section className="coach-card flex flex-col justify-between p-5 lg:col-span-3">
          <div>
            <h3 className="text-xs font-semibold text-[var(--ink)]">Soru &amp; PDF Senkronu</h3>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Aktif PDF Kaynak</span>
                <span className="font-mono-tech tabular-nums font-semibold text-[var(--ink)]">
                  {displayedPdfSummary?.activePdfCount ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">PDF Test Denemesi</span>
                <span className="font-mono-tech tabular-nums font-semibold text-[var(--sage)]">
                  {displayedPdfSummary?.totalAttempts ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Toplam Oturum</span>
                <span className="font-mono-tech tabular-nums font-semibold text-[var(--ink)]">
                  {logs.length}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-2.5 text-[11px] text-[var(--muted)]">
            {displayedPdfSummary && displayedPdfSummary.recentAttempts[0] ? (
              <>
                Son PDF: <strong className="text-[var(--ink)]">{displayedPdfSummary.recentAttempts[0].testTitle}</strong> ({displayedPdfSummary.recentAttempts[0].net} net)
              </>
            ) : (
              'ÇalışmaDefteri PDF testlerin buraya otomatik aktarılır.'
            )}
          </div>
        </section>
      </div>

      {/* ELERA CARE GAPS TABLE ("Kapatabileceğin Eksikler" — Frame 025) */}
      {careGaps.length > 0 && (
        <section className="coach-card overflow-hidden p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Kapatabileceğin Eksikler ({careGaps.length})
              </h3>
              <p className="text-xs text-[var(--muted)]">
                Düşük test başarısı veya tekrar zamanı nedeniyle puana en hızlı etki edecek konular.
              </p>
            </div>
            {onStartTimer && careGaps[0] && (
              <button
                type="button"
                onClick={() => onStartTimer(careGaps[0].topic.id)}
                className="btn-primary inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                En Öncelikliyi Başlat
              </button>
            )}
          </div>

          <div className="mt-3 divide-y divide-[var(--line)]">
            {careGaps.map((gap) => (
              <div key={gap.topic.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <button
                  type="button"
                  onClick={() => onSelectTopic(gap.topic)}
                  className="min-w-0 flex-1 text-left"
                >
                  <div className="truncate font-semibold text-[var(--ink)] hover:text-[var(--accent)]">
                    {gap.topic.title}
                  </div>
                  <div className="truncate text-[11px] text-[var(--muted)]">
                    {gap.subjectName.split('(')[0].trim()} · {gap.reasonLabel}
                  </div>
                </button>
                <div className="flex items-center gap-2">
                  {gap.accuracy !== null && (
                    <span className="font-mono-tech tabular-nums rounded-md bg-[var(--danger-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--danger)]">
                      %{gap.accuracy}
                    </span>
                  )}
                  {onStartTimer && (
                    <button
                      type="button"
                      onClick={() => onStartTimer(gap.topic.id)}
                      className="btn-lime px-2.5 py-1 text-[11px]"
                    >
                      Odaklan
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Elera Mint Coach Takeaway Banner */}
      <div className="elera-mint-banner flex items-center gap-2.5 px-4 py-3 text-xs text-[var(--ink)]">
        <Sparkles className="h-4 w-4 shrink-0 text-[var(--sage)]" aria-hidden="true" />
        <span>
          <strong>Koç Notu:</strong>{' '}
          {careGaps[0]
            ? `En yüksek puan getirisi "${careGaps[0].topic.title}" konusunda (${careGaps[0].reasonLabel}). Kısa bir 30 dk tekrar skoru doğrudan yukarı çeker.`
            : 'Tüm tekrar ve zayıf konu kuyruğun temiz — düzenli deneme çözmeye devam edebilirsin.'}
        </span>
      </div>

      {/* Minimalist Recharts Test Progression Chart */}
      <TestTrendChart
        testRecords={filteredTrendRecords}
        topicMap={topicMap}
        subjectMap={subjectMap}
        theme={settings.theme}
        onRequestAddTest={() => setActivePanel('tests')}
      />

      {/* Branş / Ders Bazlı Net Özeti */}
      {branchNetSummaries.length > 0 && (
        <section className="coach-card space-y-3 p-4 sm:p-5" data-testid="branch-net-summary">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-editorial text-sm font-semibold text-[var(--ink)]">
                Branş / Ders Bazlı Net Özeti
              </h3>
              <p className="text-[11px] text-[var(--muted)]">
                Bir derse tıklayarak yukarıdaki net grafiğini o branşa göre filtreleyebilirsin.
              </p>
            </div>
            {branchFilterId !== 'all' && (
              <button
                type="button"
                onClick={() => setBranchFilterId('all')}
                className="rounded-lg border border-[var(--line)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                Tüm Branşları Göster
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {branchNetSummaries.map((b) => {
              const isSelected = branchFilterId === b.subject.id;
              return (
                <button
                  key={b.subject.id}
                  type="button"
                  onClick={() =>
                    setBranchFilterId((prev) => (prev === b.subject.id ? 'all' : b.subject.id))
                  }
                  className={`rounded-xl border p-3 text-left transition ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10'
                      : 'border-[var(--line)] bg-[var(--bg)]/60 hover:border-[var(--accent)]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-semibold text-[var(--ink)]">
                      {b.shortName}
                    </span>
                    <span className="shrink-0 rounded-md bg-[var(--card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                      {b.testCount} test
                    </span>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="font-mono text-base font-bold text-[var(--ink)] tabular-nums">
                      {b.avgNet} <span className="text-[10px] font-normal text-[var(--muted)]">ort. net</span>
                    </span>
                    <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                      En iyi: {b.bestNet}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-[var(--muted)] tabular-nums">
                    <span>
                      {b.totalCorrect}D · {b.totalWrong}Y · {b.totalBlank}B
                    </span>
                    <span>%{b.accuracyPct}</span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Horizontal Segmented Tab Bar (Replaces 5 Identical Launcher Cards) */}
      <div
        role="tablist"
        aria-label="Performans araçları"
        className="flex flex-wrap gap-1 rounded-xl border border-[var(--line)] bg-[var(--card)] p-1"
      >
        {PANEL_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activePanel === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActivePanel(tab.key)}
              className={`btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.meta !== undefined && (
                <span
                  className={`font-mono-tech tabular-nums text-[11px] ${
                    isActive ? 'opacity-80' : 'text-[var(--muted)]'
                  }`}
                >
                  {tab.meta}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Panel: 1. Question Photo AI */}
      {activePanel === 'photo' && (
        <section className="coach-card p-5">
          <div className="mb-4">
            <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
              Soru Fotoğrafı Analizi (AI)
            </h3>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Çalışırken karşılaştığın sorunun fotoğrafını ekle; AI konuyu, soru tarzını ve çözüm mantığını açıklasın.
            </p>
          </div>
          <QuestionPhotoAnalyzer
            curriculumTopics={visibleTopics}
            model={settings.geminiModels.explain}
            onApiError={onApiError}
          />
        </section>
      )}

      {/* Active Panel: 2. Test Entry + AI Evaluation + History */}
      {activePanel === 'tests' && (
        <section className="coach-card space-y-5 p-5">
          <div>
            <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
              Konu Testleri ve AI Değerlendirme
            </h3>
            <p className="mt-0.5 text-xs text-[var(--muted)]">
              Test sonuçlarını kaydet, ardından AI koçuna gerçek eksik ve tekrar önceliklerini yorumlat.
            </p>
          </div>

          <div className="grid min-w-0 gap-5 lg:grid-cols-12">
            {/* Test form */}
            <form
              onSubmit={handleSaveTest}
              className="min-w-0 space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 lg:col-span-5"
            >
              <div className="text-xs font-semibold text-[var(--ink)]">
                Yeni Konu Testi Kaydet
              </div>

              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="quick-test-subject"
                    className="block text-[11px] font-semibold text-[var(--muted)]"
                  >
                    Ders
                  </label>
                  <select
                    id="quick-test-subject"
                    value={testSubjectId}
                    onChange={(e) => setTestSubjectId(e.target.value)}
                    className="mt-1 w-full max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  >
                    {visibleSubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor="quick-test-date"
                    className="block text-[11px] font-semibold text-[var(--muted)]"
                  >
                    Tarih
                  </label>
                  <input
                    id="quick-test-date"
                    type="date"
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                    className="font-mono-tech mt-1 w-full max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="quick-test-topic"
                  className="block text-[11px] font-semibold text-[var(--muted)]"
                >
                  Konu
                </label>
                <select
                  id="quick-test-topic"
                  value={effectiveTestTopicId}
                  onChange={(e) => setTestTopicId(e.target.value)}
                  className="mt-1 w-full max-w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                >
                  {testSubjectTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label
                    htmlFor="quick-correct"
                    className="block text-[11px] font-semibold text-[var(--sage)]"
                  >
                    Doğru
                  </label>
                  <input
                    id="quick-correct"
                    type="number"
                    min={0}
                    value={correct}
                    onChange={(e) => setCorrect(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-sm font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-wrong"
                    className="block text-[11px] font-semibold text-[var(--danger)]"
                  >
                    Yanlış
                  </label>
                  <input
                    id="quick-wrong"
                    type="number"
                    min={0}
                    value={wrong}
                    onChange={(e) => setWrong(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-sm font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-blank"
                    className="block text-[11px] font-semibold text-[var(--muted)]"
                  >
                    Boş
                  </label>
                  <input
                    id="quick-blank"
                    type="number"
                    min={0}
                    value={blank}
                    onChange={(e) => setBlank(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-sm font-semibold text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <input
                type="text"
                value={testNote}
                onChange={(e) => setTestNote(e.target.value)}
                placeholder="Eksik kaldığın soru tipi / kısa not..."
                className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none focus:border-[var(--accent)]"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="font-mono-tech tabular-nums text-xs text-[var(--muted)]">
                  Önizleme:{' '}
                  <strong className="text-[var(--ink)]">%{previewAcc}</strong> ({previewNet} net)
                </div>
                <button
                  type="submit"
                  className="btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-4 py-1.5 text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Testi Kaydet
                </button>
              </div>
            </form>

            {/* AI Test Analysis + Recorded tests */}
            <div className="space-y-4 lg:col-span-7">
              <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-semibold text-[var(--ink)]">
                    AI Koç Test Değerlendirmesi
                  </div>
                  <button
                    type="button"
                    onClick={handleAiAnalyzeTests}
                    disabled={aiTestLoading || testRecords.length === 0}
                    className="btn-primary inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    {aiTestLoading ? 'Yorumlanıyor...' : 'Testlerimi AI ile Analiz Et'}
                  </button>
                </div>
                <input
                  type="text"
                  value={aiTestFocus}
                  onChange={(e) => setAiTestFocus(e.target.value)}
                  placeholder="AI koçuna özel soru sorabilirsin (örn: Hangi konuya önce dönmeliyim?)..."
                  className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none focus:border-[var(--accent)]"
                />

                {aiTestError && (
                  <div className="flex items-start gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-2.5 text-xs text-[var(--danger)]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{aiTestError}</span>
                  </div>
                )}

                {aiTestResult && (
                  <div className="rounded-lg border border-[var(--line)] bg-[var(--card)] p-3.5">
                    <MarkdownView content={aiTestResult} />
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold text-[var(--muted)]">
                  Kayıtlı Testler ({testRecords.length})
                </h4>
                {testRecords.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[var(--line-strong)] py-6 text-center text-xs text-[var(--muted)]">
                    Henüz test kaydı eklenmedi.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] px-3.5">
                    {testRecords.map((rec) => {
                      const topic = topicMap.get(rec.topicId);
                      const tot = rec.correct + rec.wrong + rec.blank;
                      const acc = tot > 0 ? Math.round((rec.correct / tot) * 100) : 0;
                      const net = Math.round((rec.correct - rec.wrong / 4) * 100) / 100;
                      return (
                        <div
                          key={rec.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => topic && onSelectTopic(topic)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="truncate font-semibold text-[var(--ink)]">
                              {topic?.title ?? 'Konu'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                              {formatTurkishDate(rec.date)}
                              {rec.note ? ` · ${rec.note}` : ''}
                            </div>
                          </button>

                          <div className="flex items-center gap-2">
                            <span className="font-mono-tech tabular-nums text-[var(--muted)]">
                              {rec.correct}D · {rec.wrong}Y · {rec.blank}B ({net} net · %{acc})
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteTestRecord(rec.id)}
                              aria-label="Test kaydını sil"
                              className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Active Panel: 3. Weekly Bar Chart */}
      {activePanel === 'weekly_chart' && (
        <section className="coach-card p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
              Bu Haftalık Çalışma Süresi
            </h3>
            <span className="font-mono-tech tabular-nums inline-flex items-center gap-1 text-xs font-semibold text-[var(--accent)]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {formatDuration(weekSeconds)}
            </span>
          </div>
          <div className="mt-4 flex h-44 items-end gap-3">
            {weeklyChart.days.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
                  {d.minutes}d
                </span>
                <div className="flex h-28 w-full items-end rounded-lg bg-[var(--bg)] p-1">
                  <div
                    className="w-full origin-bottom rounded-md bg-[var(--accent)] transition-transform duration-300"
                    style={{
                      height: '100%',
                      transform: `scaleY(${Math.max(0.03, d.minutes / weeklyChart.maxMin)})`,
                    }}
                  />
                </div>
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {d.label}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Panel: 4. Subject Progress */}
      {activePanel === 'subjects' && (
        <section className="coach-card p-5">
          <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
            Ders Bazlı İlerleme &amp; Test Ortalaması
          </h3>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {subjectAnalytics.map((s) => (
              <div key={s.subject.id}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[var(--ink)]">
                    {s.subject.name}
                  </span>
                  <span className="font-mono-tech tabular-nums shrink-0 text-[11px] text-[var(--muted)]">
                    {s.completed}/{s.total} · {formatDuration(s.totalSeconds)}
                    {s.testAccuracy !== null ? ` · Test %${s.testAccuracy}` : ''}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                  <div
                    className="h-full w-full origin-left rounded-full bg-[var(--sage)] transition-transform duration-300"
                    style={{ transform: `scaleX(${s.percent / 100})` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Panel: 5. Study Log History */}
      {activePanel === 'logs' && (
        <section className="coach-card space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
              Çalışma Geçmişi ({logs.length} oturum)
            </h3>
            <button
              type="button"
              onClick={() => setShowLogForm((v) => !v)}
              className="btn-primary inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1.5 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Manuel Süre Ekle
            </button>
          </div>

          {showLogForm && (
            <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="font-mono-tech rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
                <select
                  value={logTopicId}
                  onChange={(e) => setLogTopicId(e.target.value)}
                  className="rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                >
                  {visibleTopics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  value={logMinutes}
                  onChange={(e) => setLogMinutes(Number(e.target.value) || 1)}
                  placeholder="Dakika"
                  className="font-mono-tech rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                />
                <select
                  value={logEval}
                  onChange={(e) => setLogEval(e.target.value as StudyLogEntry['evaluation'])}
                  className="rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
                >
                  <option value="Verimli">Verimli</option>
                  <option value="Orta">Orta</option>
                  <option value="Zorlayıcı">Zorlayıcı</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={logDesc}
                  onChange={(e) => setLogDesc(e.target.value)}
                  placeholder="Kısa çalışma notu..."
                  className="flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--muted)]"
                />
                <button
                  type="button"
                  onClick={handleSaveManualLog}
                  className="btn-primary px-4 py-1.5 text-xs font-semibold"
                >
                  Kaydet
                </button>
              </div>
            </div>
          )}

          {logs.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--muted)]">
              Henüz çalışma kaydı yok. Odak kronometresini başlat veya manuel süre ekle.
            </p>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                >
                  {editingLogId === log.id ? (
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        value={editMinutes}
                        onChange={(e) => setEditMinutes(Number(e.target.value) || 1)}
                        className="font-mono-tech w-20 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1 text-[var(--ink)]"
                      />
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1 text-[var(--ink)]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateLog(log.id, {
                            durationSeconds: editMinutes * 60,
                            description: editDesc,
                          });
                          setEditingLogId(null);
                        }}
                        className="btn-primary px-3 py-1 font-semibold"
                      >
                        Kaydet
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[var(--ink)]">
                          {log.topicTitle}
                        </div>
                        <div className="mt-0.5 text-[var(--muted)]">
                          {formatTurkishDate(log.date)} · {log.subjectName} · {log.evaluation} ·{' '}
                          {log.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className="font-mono-tech tabular-nums mr-1 font-semibold text-[var(--ink)]">
                          {formatDuration(log.durationSeconds)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingLogId(log.id);
                            setEditDesc(log.description);
                            setEditMinutes(Math.max(1, Math.round(log.durationSeconds / 60)));
                          }}
                          aria-label="Kaydı düzenle"
                          className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLog(log.id)}
                          aria-label="Kaydı sil"
                          className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
