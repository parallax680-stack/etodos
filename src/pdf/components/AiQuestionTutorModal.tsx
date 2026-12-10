import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Crop,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  KeyRound,
  Lightbulb,
  Loader2,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import type { AnswerOption, NormalizedRect } from '../types/models';
import type { SolvedQuestionRecord } from '../../types';
import { saveSolvedQuestion } from '../../services/solvedQuestionStore';
import {
  QUICK_AI_MODEL_PRESETS,
  buildAiHeaders,
  getPreferredAiModel,
  getUserGeminiApiKey,
  hasUserGeminiApiKey,
  openInGoogleAiMode,
  sanitizeInlineSvg,
  setPreferredAiModel,
  setUserGeminiApiKey,
  type SimilarQuestionData,
} from '../utils/aiSettingsClient';
import {
  buildAiSolutionContextSummary,
  formatAiSolutionForWrongNote,
  parseAiQuestionSolution,
  type AiQuestionSolution,
} from '../utils/studyLogic';

interface FollowUpMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  sources?: GroundingSource[];
}

interface GroundingSource {
  title: string;
  url: string;
}

export interface AiQuestionTutorModalProps {
  page: number;
  rect: NormalizedRect;
  imageDataUrl: string;
  subject: string;
  pdfTitle?: string;
  onClose: () => void;
  onCopyImage: () => void;
  onDownloadImage: () => void;
  onSaveToWrongNotebook: (prefill: {
    page: number;
    rect: NormalizedRect;
    correctAnswer: AnswerOption | '';
    note: string;
  }) => void;
}

const QUICK_FOLLOWUP_PROMPTS = [
  'Bu adımı biraz daha açar mısın?',
  'Daha kısa pratik bir yolu var mı?',
  'Benzer bir örnek daha verir misin?',
];

export const AiQuestionTutorModal: React.FC<AiQuestionTutorModalProps> = ({
  page,
  rect,
  imageDataUrl,
  subject,
  pdfTitle,
  onClose,
  onCopyImage,
  onDownloadImage,
  onSaveToWrongNotebook,
}) => {
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [needsApiKey, setNeedsApiKey] = useState<boolean>(() => !hasUserGeminiApiKey());
  const [inlineApiKey, setInlineApiKey] = useState<string>(() => getUserGeminiApiKey());
  const [showInlineKey, setShowInlineKey] = useState<boolean>(false);

  const [selectedModel, setSelectedModel] = useState<string>(() => getPreferredAiModel());
  const [useGoogleSearch] = useState<boolean>(false);
  const [usedModelInfo, setUsedModelInfo] = useState<string | null>(null);
  const [groundingSources, setGroundingSources] = useState<GroundingSource[]>([]);
  const [searchFallbackNotice, setSearchFallbackNotice] = useState<string | null>(null);
  const [googleCopyNotice, setGoogleCopyNotice] = useState<string | null>(null);

  const [solution, setSolution] = useState<AiQuestionSolution | null>(null);

  const [followUpMessages, setFollowUpMessages] = useState<FollowUpMessage[]>([]);
  const [followUpInput, setFollowUpInput] = useState<string>('');
  const [followUpLoading, setFollowUpLoading] = useState<boolean>(false);
  const [followUpError, setFollowUpError] = useState<string | null>(null);
  const [showMobileImage, setShowMobileImage] = useState<boolean>(false);

  const [similarLoading, setSimilarLoading] = useState<boolean>(false);
  const [similarError, setSimilarError] = useState<string | null>(null);
  const [similarData, setSimilarData] = useState<SimilarQuestionData | null>(null);
  const [selectedSimilarOption, setSelectedSimilarOption] = useState<string | null>(null);
  const [showSimilarExplanation, setShowSimilarExplanation] = useState<boolean>(false);

  const solveAbortRef = useRef<AbortController | null>(null);
  const followUpAbortRef = useRef<AbortController | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const archiveRecordRef = useRef<SolvedQuestionRecord | null>(null);

  const solutionContext = useMemo(
    () => (solution ? buildAiSolutionContextSummary(solution) : ''),
    [solution]
  );

  const runSolve = useCallback(
    async (overrideSearch?: boolean, overrideModel?: string) => {
      if (!hasUserGeminiApiKey()) {
        setNeedsApiKey(true);
        setLoading(false);
        setError(null);
        return;
      }

      const searchEnabled = overrideSearch ?? useGoogleSearch;
      const modelToUse = (overrideModel ?? selectedModel).trim() || getPreferredAiModel();

      solveAbortRef.current?.abort();
      const controller = new AbortController();
      solveAbortRef.current = controller;

      setNeedsApiKey(false);
      setLoading(true);
      setError(null);
      setSolution(null);
      setUsedModelInfo(null);
      setGroundingSources([]);
      setSearchFallbackNotice(null);
      setFollowUpMessages([]);
      setFollowUpError(null);

      try {
        const response = await fetch('/api/ai/solve-question', {
          method: 'POST',
          headers: buildAiHeaders(undefined, modelToUse),
          body: JSON.stringify({
            imageBase64: imageDataUrl,
            subject,
            model: modelToUse,
            useGoogleSearch: searchEnabled,
          }),
          signal: controller.signal,
        });

        const payload = (await response.json().catch(() => ({}))) as {
          solution?: unknown;
          usedModel?: string;
          thinkingLevel?: string;
          groundingSources?: GroundingSource[];
          searchFallbackNotice?: string | null;
          code?: string;
          error?: string;
        };

        if (!response.ok) {
          if (payload.code === 'NO_API_KEY' || payload.code === 'INVALID_KEY') {
            setNeedsApiKey(true);
          }
          throw new Error(payload.error || 'Soru çözülürken bir hata oluştu.');
        }

        const parsed = parseAiQuestionSolution(payload.solution);
        if (!parsed) {
          throw new Error('Çözüm yanıtı beklenen biçimde alınamadı. Lütfen tekrar dene.');
        }

        if (!controller.signal.aborted) {
          setSolution(parsed);
          const nowISO = new Date().toISOString();
          const archiveRecord: SolvedQuestionRecord = {
            id: `pdf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            source: 'pdf',
            subject: subject || 'PDF Sorusu',
            topicTitle: parsed.topicTitle || undefined,
            pdfTitle: pdfTitle || undefined,
            page,
            imageDataUrl,
            correctAnswer: parsed.finalAnswerLetter || parsed.finalAnswer || undefined,
            explanation: buildAiSolutionContextSummary(parsed),
            createdAt: nowISO,
            updatedAt: nowISO,
          };
          archiveRecordRef.current = archiveRecord;
          void saveSolvedQuestion(archiveRecord);
          if (payload.usedModel) {
            setUsedModelInfo(
              payload.thinkingLevel
                ? `${payload.usedModel} · ${payload.thinkingLevel}`
                : payload.usedModel
            );
          }
          setGroundingSources(
            Array.isArray(payload.groundingSources) ? payload.groundingSources : []
          );
          setSearchFallbackNotice(payload.searchFallbackNotice ?? null);
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Soru çözülürken bir hata oluştu. Lütfen tekrar deneyin.';
        setError(msg);
      } finally {
        if (solveAbortRef.current === controller) {
          solveAbortRef.current = null;
          setLoading(false);
        }
      }
    },
    [imageDataUrl, page, pdfTitle, selectedModel, subject, useGoogleSearch]
  );

  const handleOpenInGoogleAiMode = async () => {
    const query = solution
      ? `${subject ? subject + ' ' : ''}${solution.topicTitle}`
      : subject || 'Bu soruyu çöz';
    const mode = await openInGoogleAiMode(imageDataUrl, query);
    setGoogleCopyNotice(
      mode === 'extension'
        ? 'Görsel eklenti ile Google AI Modu’na otomatik gönderildi!'
        : mode === 'clipboard'
        ? 'Görsel panoya kopyalandı! Açılan Google AI Modu kutusunda Ctrl+V ile yapıştırabilirsin.'
        : 'Google AI Modu açıldı. Görseli indirip veya kopyalayıp yapıştırabilirsin.'
    );
    window.setTimeout(() => setGoogleCopyNotice(null), 5000);
  };

  const handleSaveInlineApiKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineApiKey.trim();
    if (trimmed.length < 15) {
      setError('Lütfen geçerli bir Google AI Studio Gemini API anahtarı (AQ... veya AIza...) gir.');
      return;
    }
    setUserGeminiApiKey(trimmed);
    setNeedsApiKey(false);
    setError(null);
    void runSolve();
  };

  useEffect(() => {
    if (hasUserGeminiApiKey()) {
      void runSolve();
    }
    return () => {
      solveAbortRef.current?.abort();
      followUpAbortRef.current?.abort();
    };
  }, [runSolve]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const scrollToBottom = useCallback(() => {
    window.requestAnimationFrame(() => {
      const el = scrollBodyRef.current;
      if (el) {
        el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      }
    });
  }, []);

  const handleSendFollowUp = useCallback(
    async (rawQuestion: string) => {
      const question = rawQuestion.trim();
      if (!question || !solution || followUpLoading) return;

      followUpAbortRef.current?.abort();
      const controller = new AbortController();
      followUpAbortRef.current = controller;

      const userMsg: FollowUpMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: question,
      };
      const priorHistory = followUpMessages.map((m) => ({ role: m.role, text: m.text }));

      setFollowUpMessages((prev) => [...prev, userMsg]);
      setFollowUpInput('');
      setFollowUpError(null);
      setFollowUpLoading(true);
      scrollToBottom();

      try {
        const response = await fetch('/api/ai/followup-question', {
          method: 'POST',
          headers: buildAiHeaders(),
          body: JSON.stringify({
            imageBase64: imageDataUrl,
            subject,
            solutionContext,
            history: priorHistory,
            question,
            useGoogleSearch,
          }),
          signal: controller.signal,
        });

        const payload = (await response.json().catch(() => ({}))) as {
          answer?: string;
          groundingSources?: GroundingSource[];
          error?: string;
        };

        if (!response.ok || !payload.answer?.trim()) {
          throw new Error(payload.error || 'Devam sorusu yanıtlanamadı.');
        }

        if (!controller.signal.aborted) {
          const modelReplyText = payload.answer!.trim();
          setFollowUpMessages((prev) => [
            ...prev,
            {
              id: `m-${Date.now()}`,
              role: 'model',
              text: modelReplyText,
              sources: Array.isArray(payload.groundingSources) ? payload.groundingSources : undefined,
            },
          ]);
          if (archiveRecordRef.current) {
            const nextFollowUps = [
              ...priorHistory,
              { role: 'user' as const, text: question },
              { role: 'model' as const, text: modelReplyText },
            ];
            const updatedRecord: SolvedQuestionRecord = {
              ...archiveRecordRef.current,
              followUps: nextFollowUps,
              updatedAt: new Date().toISOString(),
            };
            archiveRecordRef.current = updatedRecord;
            void saveSolvedQuestion(updatedRecord);
          }
          scrollToBottom();
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
        const msg =
          err instanceof Error && err.message
            ? err.message
            : 'Devam sorusu yanıtlanırken bir hata oluştu.';
        setFollowUpError(msg);
      } finally {
        if (followUpAbortRef.current === controller) {
          followUpAbortRef.current = null;
          setFollowUpLoading(false);
        }
      }
    },
    [
      followUpLoading,
      followUpMessages,
      imageDataUrl,
      scrollToBottom,
      solution,
      solutionContext,
      subject,
      useGoogleSearch,
    ]
  );

  const handleSaveNote = () => {
    onSaveToWrongNotebook({
      page,
      rect,
      correctAnswer: solution?.finalAnswerLetter ?? '',
      note: solution ? formatAiSolutionForWrongNote(solution) : '',
    });
  };

  const handleGenerateSimilar = async () => {
    if (!solution || similarLoading) return;
    setSimilarLoading(true);
    setSimilarError(null);
    setSimilarData(null);
    setSelectedSimilarOption(null);
    setShowSimilarExplanation(false);
    try {
      const res = await fetch('/api/ai/similar-question', {
        method: 'POST',
        headers: buildAiHeaders(undefined, selectedModel),
        body: JSON.stringify({
          imageBase64: imageDataUrl,
          subject,
          solutionContext,
          model: selectedModel,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        similar?: SimilarQuestionData;
        error?: string;
      };
      if (!res.ok || !payload.similar?.questionText) {
        throw new Error(payload.error || 'Benzer soru üretilemedi.');
      }
      const normalizedSimilar: SimilarQuestionData = {
        ...payload.similar,
        diagramSvg: sanitizeInlineSvg(payload.similar.diagramSvg),
      };
      setSimilarData(normalizedSimilar);
      if (archiveRecordRef.current) {
        const optsText = normalizedSimilar.options
          .map((o) => `${o.letter}) ${o.text}`)
          .join('\n');
        const simSummary = [
          normalizedSimilar.questionText,
          optsText,
          `Doğru Cevap: ${normalizedSimilar.correctLetter}`,
          normalizedSimilar.explanation ? `Çözüm: ${normalizedSimilar.explanation}` : '',
        ]
          .filter(Boolean)
          .join('\n\n');
        const updatedRecord: SolvedQuestionRecord = {
          ...archiveRecordRef.current,
          followUps: [
            ...(archiveRecordRef.current.followUps ?? []),
            { role: 'user', text: 'Benzer ÖSYM Sorusu Üret' },
            { role: 'model', text: simSummary },
          ],
          updatedAt: new Date().toISOString(),
        };
        archiveRecordRef.current = updatedRecord;
        void saveSolvedQuestion(updatedRecord);
      }
      scrollToBottom();
    } catch (err) {
      setSimilarError(err instanceof Error ? err.message : 'Benzer soru üretilemedi.');
    } finally {
      setSimilarLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-tutor-modal-title"
      data-testid="ai-tutor-modal"
    >
      <div className="flex h-[92dvh] max-h-[820px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top Bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white shadow-xs">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="ai-tutor-modal-title"
                className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-white"
              >
                Yapay Zeka Öğretmen
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {subject ? `${subject} · ` : ''}Sayfa {page} · Konu Özeti ve Adım Adım Çözüm
                {usedModelInfo ? ` · ${usedModelInfo}` : ''}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!needsApiKey && (
              <select
                value={selectedModel}
                aria-label="Çözüm modeli seç"
                onChange={(e) => {
                  const nextModel = e.target.value;
                  setSelectedModel(nextModel);
                  setPreferredAiModel(nextModel);
                  if (!loading) {
                    void runSolve(undefined, nextModel);
                  }
                }}
                className="h-9 max-w-[150px] rounded-xl border border-slate-200 bg-white px-2 font-mono text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {Array.from(new Set([selectedModel, ...QUICK_AI_MODEL_PRESETS])).map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            {!needsApiKey && (
              <button
                type="button"
                onClick={() => void handleOpenInGoogleAiMode()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Görseli panoya kopyala ve Google AI Modu'nu aç (Ctrl+V ile yapıştır)"
              >
                <Globe className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                <span className="hidden sm:inline">Google AI&apos;a Yapıştır</span>
              </button>
            )}
            {!loading && !needsApiKey && (
              <button
                type="button"
                onClick={() => void runSolve()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                title="Soruyu yeniden çöz"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Yeniden Çöz</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Öğretmen penceresini kapat"
              onClick={onClose}
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Responsive Content */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* Mobile collapsible image header */}
          <div className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 py-2 md:hidden dark:border-slate-800 dark:bg-slate-950/60">
            <button
              type="button"
              onClick={() => setShowMobileImage((v) => !v)}
              className="flex w-full items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <span>Kırpılan Soru Görseli (Sayfa {page})</span>
              {showMobileImage ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </button>
            {showMobileImage && (
              <div className="mt-2 flex max-h-[26vh] items-center justify-center overflow-auto rounded-lg border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                <img
                  src={imageDataUrl}
                  alt={`Sayfa ${page} kırpılan soru`}
                  className="max-h-[22vh] max-w-full rounded object-contain"
                />
              </div>
            )}
          </div>

          {/* Desktop Left Column: Cropped Question Image + Quick Actions */}
          <aside className="hidden w-[38%] shrink-0 flex-col border-r border-slate-200 bg-slate-50/80 p-4 md:flex dark:border-slate-800 dark:bg-slate-950/60">
            <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase dark:text-slate-400">
              Kırpılan Soru
            </span>
            <div className="mt-2 flex min-h-0 flex-1 items-center justify-center overflow-auto rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <img
                src={imageDataUrl}
                alt={`Sayfa ${page} kırpılan soru`}
                className="max-h-full max-w-full rounded-lg object-contain"
              />
            </div>

            <div className="mt-3 flex flex-col gap-2">
              <button
                type="button"
                data-testid="ai-save-wrong-btn"
                onClick={handleSaveNote}
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Crop className="h-4 w-4" />
                <span>Çözümü Yanlış Defterine Ekle</span>
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={onDownloadImage}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>PNG İndir</span>
                </button>
                <button
                  type="button"
                  onClick={onCopyImage}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Copy className="h-3.5 w-3.5" />
                  <span>Kopyala</span>
                </button>
              </div>
            </div>
          </aside>

          {/* Right Column: Structured Teacher Explanation + Follow-up Q&A */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div
              ref={scrollBodyRef}
              className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-5"
            >
              {!loading && needsApiKey && (
                <form
                  onSubmit={handleSaveInlineApiKey}
                  className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/30"
                >
                  <div className="flex items-start gap-2.5">
                    <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
                    <div className="min-w-0 flex-1">
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Kendi Gemini API Anahtarını Gir
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        Bu uygulamada her kullanıcı kendi Gemini API anahtarını kullanır. Anahtarın yalnızca bu cihazın tarayıcısında (<code className="font-mono">localStorage</code>) saklanır.
                      </p>
                    </div>
                  </div>

                  {error && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                      {error}
                    </div>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <input
                        type={showInlineKey ? 'text' : 'password'}
                        value={inlineApiKey}
                        onChange={(e) => setInlineApiKey(e.target.value)}
                        placeholder="AQ.... veya AIza... (API anahtarını yapıştır)"
                        autoComplete="off"
                        spellCheck={false}
                        className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-10 pl-3 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInlineKey((v) => !v)}
                        aria-label={showInlineKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-700"
                      >
                        {showInlineKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
                    >
                      <span>API Anahtarı Al</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>

                  <button
                    type="submit"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Kaydet ve Soruyu Çöz</span>
                  </button>
                </form>
              )}

              {loading && (
                <div
                  data-testid="ai-tutor-loading"
                  className="flex flex-col items-center justify-center py-12 text-center"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                  <p className="mt-4 text-sm font-semibold text-slate-900 dark:text-white">
                    Öğretmen soruyu inceliyor...
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">
                    Önce kısa konu özeti ve pratik bilgiler, ardından adım adım detaylı çözüm hazırlanıyor.
                  </p>
                </div>
              )}

              {!loading && !needsApiKey && error && (
                <div
                  role="alert"
                  data-testid="ai-tutor-error"
                  className="rounded-2xl border border-red-200 bg-red-50/90 p-4 dark:border-red-900/60 dark:bg-red-950/40"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-red-900 dark:text-red-200">
                        Çözüm oluşturulamadı
                      </p>
                      <p className="mt-1 text-xs text-red-700 dark:text-red-300">{error}</p>
                      <button
                        type="button"
                        onClick={() => void runSolve()}
                        className="mt-3 inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-red-700 px-3.5 text-xs font-semibold text-white hover:bg-red-800"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Tekrar Dene</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {!loading && solution && (
                <div data-testid="ai-teacher-solution" className="space-y-4">
                  {/* 1. Konu Özeti */}
                  <section
                    data-testid="ai-topic-summary"
                    className="rounded-2xl border border-blue-200/80 bg-blue-50/60 p-4 dark:border-blue-900/60 dark:bg-blue-950/30"
                  >
                    <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300">
                      <BookOpen className="h-4 w-4 shrink-0" />
                      <h3 className="text-xs font-bold tracking-wide uppercase">
                        1. Kısa Konu Özeti — {solution.topicTitle}
                      </h3>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                      {solution.topicSummary}
                    </p>
                  </section>

                  {/* 2. Pratik Bilgiler */}
                  {solution.practicalTips.length > 0 && (
                    <section
                      data-testid="ai-practical-tips"
                      className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/25"
                    >
                      <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                        <Lightbulb className="h-4 w-4 shrink-0" />
                        <h3 className="text-xs font-bold tracking-wide uppercase">
                          2. Pratik Bilgiler ve İpuçları
                        </h3>
                      </div>
                      <ul className="mt-2.5 space-y-1.5 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                        {solution.practicalTips.map((tip, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600 dark:bg-amber-400" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* 3. Adım Adım Öğretmen Çözümü */}
                  {solution.steps.length > 0 && (
                    <section
                      data-testid="ai-solution-steps"
                      className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70"
                    >
                      <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                        <Sparkles className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                        <h3 className="text-xs font-bold tracking-wide uppercase">
                          3. Öğretmen Anlatımıyla Adım Adım Çözüm
                        </h3>
                      </div>
                      <ol className="mt-3 space-y-3">
                        {solution.steps.map((step, idx) => (
                          <li key={idx} className="flex items-start gap-3">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-white dark:bg-blue-700">
                              {idx + 1}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-slate-900 sm:text-sm dark:text-white">
                                {step.title}
                              </p>
                              {step.visual && (
                                <pre className="mt-1.5 overflow-x-auto rounded-xl border border-slate-700/60 bg-slate-900 px-3.5 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-emerald-300 shadow-xs dark:bg-slate-950">
                                  {step.visual}
                                </pre>
                              )}
                              <p className="mt-1.5 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap dark:text-slate-300">
                                {step.explanation}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}

                  {/* 4. Şık Analizi */}
                  {solution.optionAnalysis.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                      <h3 className="text-xs font-bold tracking-wide text-slate-700 uppercase dark:text-slate-300">
                        Şık Değerlendirmesi
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-slate-700 sm:text-sm dark:text-slate-300">
                        {solution.optionAnalysis.map((opt, idx) => (
                          <li key={idx} className="rounded-lg bg-white px-3 py-2 border border-slate-200/70 dark:border-slate-800 dark:bg-slate-900">
                            {opt}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Google Arama (AI Modu) Bildirimi & Kaynaklar */}
                  {searchFallbackNotice && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      {searchFallbackNotice}
                    </div>
                  )}

                  {groundingSources.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700 uppercase dark:text-slate-200">
                        <Globe className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                        <span>Google Arama Kaynakları</span>
                      </div>
                      <ul className="mt-2 space-y-1 text-xs">
                        {groundingSources.map((src, i) => (
                          <li key={i}>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-700 hover:underline dark:text-blue-300"
                            >
                              <span className="truncate">{src.title}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {/* Doğru Cevap & Mobile Save Action */}
                  {solution.finalAnswer && (
                    <div
                      data-testid="ai-final-answer"
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/35"
                    >
                      <div className="flex items-center gap-2.5">
                        <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-400" />
                        <div>
                          <span className="block text-[11px] font-semibold text-emerald-800 uppercase dark:text-emerald-300">
                            Doğru Cevap
                          </span>
                          <span className="text-sm font-bold text-emerald-950 dark:text-emerald-100">
                            {solution.finalAnswer}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleOpenInGoogleAiMode()}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                        >
                          <Globe className="h-3.5 w-3.5" />
                          <span>Google AI&apos;da Ara (Kopyala &amp; Aç)</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleSaveNote}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800 md:hidden"
                        >
                          <Crop className="h-3.5 w-3.5" />
                          <span>Yanlış Defterine Ekle</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {googleCopyNotice && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-medium text-blue-800 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                      {googleCopyNotice}
                    </div>
                  )}

                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-1.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Bu soru, cevabı ve anlatımıyla Çözülen Sorular Arşivi&apos;ne (ve AI Koç&apos;a) otomatik kaydedildi.
                    </span>
                  </div>

                  {/* Benzer ÖSYM Sorusu Üret */}
                  <div className="space-y-3 border-t border-slate-200 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={similarLoading}
                      onClick={() => void handleGenerateSimilar()}
                      className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50/70 px-4 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-100 disabled:opacity-60 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200 dark:hover:bg-blue-950/70"
                    >
                      {similarLoading ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Benzer ÖSYM Sorusu Hazırlanıyor...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          <span>Benzer ÖSYM Sorusu Üret (Kendini Dene)</span>
                        </>
                      )}
                    </button>

                    {similarError && (
                      <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                        {similarError}
                      </div>
                    )}

                    {similarData && (
                      <section className="space-y-3 rounded-2xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/25">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold tracking-wide text-indigo-800 uppercase dark:text-indigo-300">
                            Benzer ÖSYM Tarzı Soru
                          </span>
                          {selectedSimilarOption && (
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                                selectedSimilarOption === similarData.correctLetter
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                  : 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                              }`}
                            >
                              {selectedSimilarOption === similarData.correctLetter
                                ? 'Doğru!'
                                : `Yanlış · Doğru: ${similarData.correctLetter}`}
                            </span>
                          )}
                        </div>

                        {similarData.diagramSvg && (
                          <div
                            className="flex items-center justify-center overflow-x-auto rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700"
                            dangerouslySetInnerHTML={{ __html: similarData.diagramSvg }}
                          />
                        )}

                        <p className="text-sm leading-relaxed whitespace-pre-wrap text-slate-900 dark:text-slate-100">
                          {similarData.questionText}
                        </p>

                        <div className="space-y-1.5">
                          {similarData.options.map((opt) => {
                            const isPicked = selectedSimilarOption === opt.letter;
                            const isCorrect = similarData.correctLetter === opt.letter;
                            const reveal = Boolean(selectedSimilarOption);
                            return (
                              <button
                                key={opt.letter}
                                type="button"
                                onClick={() => setSelectedSimilarOption(opt.letter)}
                                className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition-colors sm:text-sm ${
                                  reveal && isCorrect
                                    ? 'border-emerald-500 bg-emerald-50 text-emerald-950 dark:border-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-100'
                                    : reveal && isPicked && !isCorrect
                                    ? 'border-red-400 bg-red-50 text-red-900 dark:border-red-600 dark:bg-red-950/50 dark:text-red-100'
                                    : 'border-slate-200 bg-white text-slate-800 hover:border-indigo-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                                }`}
                              >
                                <span className="font-mono font-bold">{opt.letter})</span>
                                <span className="flex-1">{opt.text}</span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => setShowSimilarExplanation((v) => !v)}
                            className="text-xs font-semibold text-indigo-700 hover:underline dark:text-indigo-300"
                          >
                            {showSimilarExplanation ? 'Çözümü Gizle' : 'Çözümü Göster'}
                          </button>
                          {showSimilarExplanation && (
                            <div className="mt-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 sm:text-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                              {similarData.explanation}
                            </div>
                          )}
                        </div>
                      </section>
                    )}
                  </div>

                  {/* Follow-up Q&A Conversation Thread */}
                  {(followUpMessages.length > 0 || followUpLoading || followUpError) && (
                    <section
                      data-testid="ai-followup-thread"
                      className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800"
                    >
                      <h3 className="text-xs font-bold tracking-wide text-slate-500 uppercase dark:text-slate-400">
                        Devam Soruları
                      </h3>
                      {followUpMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                        >
                          <div
                            className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                              msg.role === 'user'
                                ? 'bg-blue-700 text-white'
                                : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/80 dark:text-slate-100'
                            }`}
                          >
                            {msg.role === 'model' && (
                              <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                                <GraduationCap className="h-3.5 w-3.5" />
                                Öğretmen
                              </span>
                            )}
                            {msg.text}
                          </div>
                        </div>
                      ))}

                      {followUpLoading && (
                        <div className="flex justify-start">
                          <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-300">
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-700 dark:text-blue-400" />
                            <span>Öğretmen yanıtlıyor...</span>
                          </div>
                        </div>
                      )}

                      {followUpError && (
                        <div
                          role="alert"
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                        >
                          <span>{followUpError}</span>
                          {followUpMessages.length > 0 &&
                            followUpMessages[followUpMessages.length - 1].role === 'user' && (
                              <button
                                type="button"
                                onClick={() => {
                                  const lastQ = followUpMessages[followUpMessages.length - 1].text;
                                  setFollowUpMessages((prev) => prev.slice(0, -1));
                                  void handleSendFollowUp(lastQ);
                                }}
                                className="inline-flex items-center gap-1 rounded-lg bg-red-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-800"
                              >
                                <RefreshCw className="h-3 w-3" />
                                <span>Tekrar Dene</span>
                              </button>
                            )}
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Follow-up Composer Footer */}
            {!loading && solution && (
              <div className="shrink-0 border-t border-slate-200 bg-slate-50/90 px-3 py-2.5 sm:px-4 dark:border-slate-800 dark:bg-slate-900/95">
                {followUpMessages.length === 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    {QUICK_FOLLOWUP_PROMPTS.map((promptText) => (
                      <button
                        key={promptText}
                        type="button"
                        disabled={followUpLoading}
                        onClick={() => void handleSendFollowUp(promptText)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-700 dark:hover:bg-blue-950/60"
                      >
                        {promptText}
                      </button>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSendFollowUp(followUpInput);
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="ai-followup-input"
                    value={followUpInput}
                    onChange={(e) => setFollowUpInput(e.target.value)}
                    disabled={followUpLoading}
                    placeholder="Anlamadığın adımı sor... (ör. Bu adımı biraz daha açar mısın?)"
                    className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:opacity-60 sm:text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="submit"
                    data-testid="ai-followup-send"
                    disabled={followUpLoading || !followUpInput.trim()}
                    aria-label="Devam sorusunu gönder"
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {followUpLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    <span className="hidden sm:inline">Sor</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
