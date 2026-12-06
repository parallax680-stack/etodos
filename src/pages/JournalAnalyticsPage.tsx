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
  X,
  ChevronRight,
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
import { computeTopicTestStats } from '../utils/priorityEngine';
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
  onApiError: (msg: string | null) => void;
  pdfStats?: SyncedPdfBridgeData | null;
  onOpenPdfTab?: () => void;
}

type ActivePanel = 'photo' | 'tests' | 'weekly_chart' | 'subjects' | 'logs' | null;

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
  onApiError,
  pdfStats,
  onOpenPdfTab,
}) => {
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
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

  const togglePanel = (key: Exclude<ActivePanel, null>) => {
    setActivePanel((prev) => (prev === key ? null : key));
  };

  const PANEL_CARDS: Array<{
    key: Exclude<ActivePanel, null>;
    title: string;
    subtitle: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'photo',
      title: 'Soru Fotoğrafı Analizi (AI)',
      subtitle: 'Fotoğraf ekle; hangi konu, soru tarzı ve çözüm mantığını öğren.',
      meta: 'Görsel AI',
      icon: ImagePlus,
    },
    {
      key: 'tests',
      title: 'Test Sonucu Gir & AI Değerlendir',
      subtitle: 'Doğru/yanlış kaydet ve AI ile performansını yorumlat.',
      meta: `${testRecords.length} test`,
      icon: ClipboardList,
    },
    {
      key: 'weekly_chart',
      title: 'Haftalık Çalışma Süresi',
      subtitle: 'Bu hafta gün gün toplam çalışma dağılımın.',
      meta: formatDuration(weekSeconds),
      icon: BarChart3,
    },
    {
      key: 'subjects',
      title: 'Ders Bazlı İlerleme',
      subtitle: 'Her dersteki konu tamamlama ve test ortalaması.',
      meta: `${visibleSubjects.length} ders`,
      icon: Layers,
    },
    {
      key: 'logs',
      title: 'Çalışma Günlüğü',
      subtitle: 'Kronometre ve manuel oturum kayıtlarını görüntüle/düzenle.',
      meta: `${logs.length} kayıt`,
      icon: BookOpen,
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[30px] leading-tight font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
          Gelişim & Testler
        </h2>
        <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">
          Son test sonuçlarındaki ilerlemeni grafikte izle; detay için istediğin araca tıkla.
        </p>
      </div>

      {/* Minimalist Recharts Test Progression Chart */}
      <TestTrendChart
        testRecords={testRecords}
        topicMap={topicMap}
        subjectMap={subjectMap}
        theme={settings.theme}
        onRequestAddTest={() => setActivePanel('tests')}
      />

      {/* ÇalışmaDefteri (PDF) Entegre Özeti */}
      <section className="space-y-3 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-4 dark:border-[#302923] dark:bg-[#1f1a17]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#b84a27] dark:text-[#e07a52]" />
            <h3 className="text-xs font-bold tracking-wide text-[#231f1b] uppercase dark:text-[#f4ede3]">
              ÇalışmaDefteri (PDF) · Canlı Senkron
            </h3>
          </div>
          {onOpenPdfTab && (
            <button
              type="button"
              onClick={onOpenPdfTab}
              className="inline-flex items-center gap-1 rounded-lg bg-[#b84a27] px-3 py-1.5 text-[11px] font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210]"
            >
              <span>PDF &amp; Test Defterini Aç</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>

        {!displayedPdfSummary ? (
          <p className="text-xs text-[#6c6358] dark:text-[#a69b8d]">
            PDF &amp; Test sekmesinden kitap ekleyip test çözdüğünde sonuçlar buraya otomatik olarak aktarılır.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <div className="rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-2.5 dark:border-[#2d2620] dark:bg-[#181411]">
                <div className="text-[10px] text-[#6c6358] dark:text-[#a69b8d]">PDF Kitap</div>
                <div className="font-mono-tech mt-0.5 text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  {displayedPdfSummary.activePdfCount}
                </div>
              </div>
              <div className="rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-2.5 dark:border-[#2d2620] dark:bg-[#181411]">
                <div className="text-[10px] text-[#6c6358] dark:text-[#a69b8d]">Çözülen Test</div>
                <div className="font-mono-tech mt-0.5 text-sm font-bold text-[#2d6a4f] dark:text-[#52b788]">
                  {displayedPdfSummary.totalAttempts}
                </div>
              </div>
              <div className="col-span-2 rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-2.5 sm:col-span-1 dark:border-[#2d2620] dark:bg-[#181411]">
                <div className="text-[10px] text-[#6c6358] dark:text-[#a69b8d]">Son Senkron</div>
                <div className="font-mono-tech mt-0.5 text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                  {new Date(displayedPdfSummary.syncedAt).toLocaleTimeString('tr-TR', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </div>
              </div>
            </div>

            {displayedPdfSummary.recentAttempts.length > 0 && (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {displayedPdfSummary.recentAttempts.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[#ece3d3] bg-[#f8f3e9] px-3 py-2 text-xs dark:border-[#2d2620] dark:bg-[#181411]"
                  >
                    <span className="truncate font-medium text-[#231f1b] dark:text-[#f4ede3]">
                      {att.subject} · {att.testTitle}
                    </span>
                    <span className="font-mono-tech shrink-0 text-[11px] font-semibold text-[#2d6a4f] dark:text-[#52b788]">
                      {att.net} net ({att.correct}D/{att.wrong}Y)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </section>

      {/* Unified Click-to-Open Hub */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {PANEL_CARDS.map((card) => {
          const Icon = card.icon;
          const isOpen = activePanel === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => togglePanel(card.key)}
              aria-expanded={isOpen}
              className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                isOpen
                  ? 'border-[#b84a27] bg-[#b84a27]/[0.06] dark:border-[#e07a52] dark:bg-[#e07a52]/[0.09]'
                  : 'border-[#e4dac8] bg-[#fffdf8] hover:border-[#b84a27]/45 dark:border-[#302923] dark:bg-[#1f1a17] dark:hover:border-[#e07a52]/45'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <Icon className="h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                <span className="font-mono-tech tabular-nums text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                  {card.meta}
                </span>
              </div>
              <div className="mt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    {card.title}
                  </span>
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 text-[#6c6358] transition-transform dark:text-[#a69b8d] ${
                      isOpen ? 'rotate-90 text-[#b84a27] dark:text-[#e07a52]' : ''
                    }`}
                  />
                </div>
                <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">{card.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Opened Panel: 1. Question Photo AI */}
      {activePanel === 'photo' && (
        <section className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Soru Fotoğrafı Analizi (Gemini AI)
              </h3>
              <p className="mt-0.5 text-xs text-[#6c6358] dark:text-[#a69b8d]">
                Çalışırken karşılaştığın sorunun fotoğrafını ekle; AI konuyu, soru tarzını ve çözüm mantığını açıklasın.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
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

      {/* Opened Panel: 2. Test Entry + AI Evaluation + History */}
      {activePanel === 'tests' && (
        <section className="space-y-5 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Konu Testleri ve AI Değerlendirme
              </h3>
              <p className="mt-0.5 text-xs text-[#6c6358] dark:text-[#a69b8d]">
                Test sonuçlarını kaydet, ardından Gemini AI ile gerçek eksik ve tekrar önceliklerini yorumlat.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid min-w-0 gap-5 lg:grid-cols-12">
            {/* Test form */}
            <form
              onSubmit={handleSaveTest}
              className="min-w-0 space-y-3 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 lg:col-span-5 dark:border-[#302923] dark:bg-[#181411]"
            >
              <div className="text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Yeni Konu Testi Kaydet
              </div>

              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                <div className="min-w-0">
                  <label
                    htmlFor="quick-test-subject"
                    className="block text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]"
                  >
                    Ders
                  </label>
                  <select
                    id="quick-test-subject"
                    value={testSubjectId}
                    onChange={(e) => setTestSubjectId(e.target.value)}
                    className="mt-1 w-full max-w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                    className="block text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]"
                  >
                    Tarih
                  </label>
                  <input
                    id="quick-test-date"
                    type="date"
                    value={testDate}
                    onChange={(e) => setTestDate(e.target.value)}
                    className="font-mono-tech mt-1 w-full max-w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="quick-test-topic"
                  className="block text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]"
                >
                  Konu
                </label>
                <select
                  id="quick-test-topic"
                  value={effectiveTestTopicId}
                  onChange={(e) => setTestTopicId(e.target.value)}
                  className="mt-1 w-full max-w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                    className="block text-[11px] font-semibold text-[#2d6a4f] dark:text-[#52b788]"
                  >
                    Doğru
                  </label>
                  <input
                    id="quick-correct"
                    type="number"
                    min={0}
                    value={correct}
                    onChange={(e) => setCorrect(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-sm font-semibold text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-wrong"
                    className="block text-[11px] font-semibold text-rose-700 dark:text-rose-400"
                  >
                    Yanlış
                  </label>
                  <input
                    id="quick-wrong"
                    type="number"
                    min={0}
                    value={wrong}
                    onChange={(e) => setWrong(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-sm font-semibold text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="quick-blank"
                    className="block text-[11px] font-semibold text-[#6c6358] dark:text-[#a69b8d]"
                  >
                    Boş
                  </label>
                  <input
                    id="quick-blank"
                    type="number"
                    min={0}
                    value={blank}
                    onChange={(e) => setBlank(e.target.value)}
                    className="font-mono-tech tabular-nums mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-sm font-semibold text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                  />
                </div>
              </div>

              <input
                type="text"
                value={testNote}
                onChange={(e) => setTestNote(e.target.value)}
                placeholder="Eksik kaldığın soru tipi / kısa not..."
                className="w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3 py-2 text-xs text-[#231f1b] placeholder-[#8b7f72] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder-[#7d7266]"
              />

              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="font-mono-tech tabular-nums text-xs text-[#6c6358] dark:text-[#a69b8d]">
                  Önizleme:{' '}
                  <strong className="text-[#231f1b] dark:text-[#f4ede3]">%{previewAcc}</strong> (
                  {previewNet} net)
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Testi Kaydet
                </button>
              </div>
            </form>

            {/* AI Test Analysis + Recorded tests */}
            <div className="space-y-4 lg:col-span-7">
              <div className="space-y-2.5 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 dark:border-[#302923] dark:bg-[#181411]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    AI Test Değerlendirmesi
                  </div>
                  <button
                    type="button"
                    onClick={handleAiAnalyzeTests}
                    disabled={aiTestLoading || testRecords.length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#231f1b] px-3 py-1.5 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#38312b] disabled:opacity-40 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {aiTestLoading ? 'Yorumlanıyor...' : 'Testlerimi AI ile Analiz Et'}
                  </button>
                </div>
                <input
                  type="text"
                  value={aiTestFocus}
                  onChange={(e) => setAiTestFocus(e.target.value)}
                  placeholder="AI'a özel soru sorabilirsin (örn: Hangi konuya önce dönmeliyim?)..."
                  className="w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#231f1b] placeholder-[#8b7f72] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder-[#7d7266]"
                />

                {aiTestError && (
                  <div className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs text-rose-700 dark:text-rose-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{aiTestError}</span>
                  </div>
                )}

                {aiTestResult && (
                  <div className="rounded-lg border border-[#e4dac8] bg-[#fffdf8] p-3.5 dark:border-[#302923] dark:bg-[#1f1a17]">
                    <MarkdownView content={aiTestResult} />
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-2 text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]">
                  Kayıtlı Testler ({testRecords.length})
                </h4>
                {testRecords.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#d7cab6] py-6 text-center text-xs text-[#6c6358] dark:border-[#3e352d] dark:text-[#a69b8d]">
                    Henüz test kaydı eklenmedi.
                  </p>
                ) : (
                  <div className="divide-y divide-[#efe7d8] rounded-xl border border-[#e4dac8] px-3.5 dark:divide-[#2c251f] dark:border-[#302923]">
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
                            <div className="truncate font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                              {topic?.title ?? 'Konu'}
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                              {formatTurkishDate(rec.date)}
                              {rec.note ? ` · ${rec.note}` : ''}
                            </div>
                          </button>

                          <div className="flex items-center gap-2.5">
                            <span className="font-mono-tech tabular-nums text-[#6c6358] dark:text-[#a69b8d]">
                              {rec.correct}D · {rec.wrong}Y · {rec.blank}B ({net} net · %{acc})
                            </span>
                            <button
                              type="button"
                              onClick={() => onDeleteTestRecord(rec.id)}
                              aria-label="Test kaydını sil"
                              className="rounded-lg p-1 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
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

      {/* Opened Panel: 3. Weekly Bar Chart */}
      {activePanel === 'weekly_chart' && (
        <section className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Bu Haftalık Çalışma Süresi
              </h3>
              <span className="font-mono-tech tabular-nums inline-flex items-center gap-1 text-xs font-semibold text-[#b84a27] dark:text-[#e07a52]">
                <Clock className="h-3.5 w-3.5" />
                {formatDuration(weekSeconds)}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4 flex h-44 items-end gap-3">
            {weeklyChart.days.map((d) => (
              <div key={d.date} className="flex flex-1 flex-col items-center gap-1.5">
                <span className="font-mono-tech tabular-nums text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                  {d.minutes}d
                </span>
                <div className="flex h-28 w-full items-end rounded-lg bg-[#f3ecdf] p-1 dark:bg-[#29231e]">
                  <div
                    className="w-full origin-bottom rounded-md bg-[#b84a27] transition-transform duration-300 dark:bg-[#e07a52]"
                    style={{
                      height: '100%',
                      transform: `scaleY(${Math.max(0.03, d.minutes / weeklyChart.maxMin)})`,
                    }}
                  />
                </div>
                <span className="text-xs font-semibold text-[#5a5147] dark:text-[#b5a99a]">
                  {d.label}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Opened Panel: 4. Subject Progress */}
      {activePanel === 'subjects' && (
        <section className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Ders Bazlı İlerleme & Test Ortalaması
            </h3>
            <button
              type="button"
              onClick={() => setActivePanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {subjectAnalytics.map((s) => (
              <div key={s.subject.id}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                    {s.subject.name}
                  </span>
                  <span className="font-mono-tech tabular-nums shrink-0 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                    {s.completed}/{s.total} · {formatDuration(s.totalSeconds)}
                    {s.testAccuracy !== null ? ` · Test %${s.testAccuracy}` : ''}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#ebe2d2] dark:bg-[#2d2620]">
                  <div
                    className="h-full w-full origin-left rounded-full bg-[#2d6a4f] transition-transform duration-300 dark:bg-[#52b788]"
                    style={{ transform: `scaleX(${s.percent / 100})` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Opened Panel: 5. Study Log History */}
      {activePanel === 'logs' && (
        <section className="space-y-4 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Çalışma Geçmişi ({logs.length} oturum)
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowLogForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-3 py-1.5 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
              >
                <Plus className="h-3.5 w-3.5" />
                Manuel Süre Ekle
              </button>
              <button
                type="button"
                onClick={() => setActivePanel(null)}
                aria-label="Paneli kapat"
                className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {showLogForm && (
            <div className="space-y-2.5 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 dark:border-[#302923] dark:bg-[#181411]">
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <input
                  type="date"
                  value={logDate}
                  onChange={(e) => setLogDate(e.target.value)}
                  className="font-mono-tech rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                />
                <select
                  value={logTopicId}
                  onChange={(e) => setLogTopicId(e.target.value)}
                  className="rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                  className="font-mono-tech rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                />
                <select
                  value={logEval}
                  onChange={(e) => setLogEval(e.target.value as StudyLogEntry['evaluation'])}
                  className="rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                  className="flex-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#231f1b] placeholder-[#8b7f72] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder-[#7d7266]"
                />
                <button
                  type="button"
                  onClick={handleSaveManualLog}
                  className="rounded-lg bg-[#b84a27] px-4 py-1.5 text-xs font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
                >
                  Kaydet
                </button>
              </div>
            </div>
          )}

          {logs.length === 0 ? (
            <p className="py-8 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
              Henüz çalışma kaydı yok. Odak kronometresini başlat veya manuel süre ekle.
            </p>
          ) : (
            <div className="divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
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
                        className="font-mono-tech w-20 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2 py-1 text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                      />
                      <input
                        type="text"
                        value={editDesc}
                        onChange={(e) => setEditDesc(e.target.value)}
                        className="flex-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2 py-1 text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                        className="rounded-lg bg-[#b84a27] px-3 py-1 font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]"
                      >
                        Kaydet
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                          {log.topicTitle}
                        </div>
                        <div className="mt-0.5 text-[#6c6358] dark:text-[#a69b8d]">
                          {formatTurkishDate(log.date)} · {log.subjectName} · {log.evaluation} ·{' '}
                          {log.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono-tech tabular-nums font-semibold text-[#231f1b] dark:text-[#f4ede3]">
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
                          className="rounded-lg p-1 text-[#8b7f72] hover:bg-[#ebe2d2] dark:hover:bg-[#29231e]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteLog(log.id)}
                          aria-label="Kaydı sil"
                          className="rounded-lg p-1 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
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
