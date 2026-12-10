import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  ImagePlus,
  KeyRound,
  Lightbulb,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  QUICK_AI_MODEL_PRESETS,
  buildAiHeaders,
  getPreferredAiModel,
  getUserGeminiApiKey,
  hasUserGeminiApiKey,
  openInGoogleAiMode,
  setPreferredAiModel,
  setUserGeminiApiKey,
} from '../utils/aiSettingsClient';
import {
  buildAiSolutionContextSummary,
  parseAiQuestionSolution,
  type AiQuestionSolution,
} from '../utils/studyLogic';
import type { SolvedQuestionRecord } from '../../types';
import { saveSolvedQuestion } from '../../services/solvedQuestionStore';
import {
  formatSimilarQuestionSummary,
  SimilarQuestionPanel,
} from '../../components/SimilarQuestionPanel';

interface GroundingSource {
  title: string;
  url: string;
}

interface FollowUpMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  sources?: GroundingSource[];
}

export interface AiSearchModeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const MAX_IMAGE_DIM = 1600;

async function fileToResizedDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Görsel okunamadı.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Görsel yüklenemedi.'));
    el.src = rawUrl;
  });

  const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  return canvas.toDataURL('image/jpeg', 0.9);
}

export const AiSearchModeModal: React.FC<AiSearchModeModalProps> = ({ isOpen, onClose }) => {
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [subject, setSubject] = useState<string>('');
  const [questionText, setQuestionText] = useState<string>('');
  const [selectedModel, setSelectedModel] = useState<string>(() => getPreferredAiModel());
  const [useGoogleSearch, setUseGoogleSearch] = useState<boolean>(false);
  const [dragOver, setDragOver] = useState<boolean>(false);
  const [googleCopyNotice, setGoogleCopyNotice] = useState<string | null>(null);

  const [needsApiKey, setNeedsApiKey] = useState<boolean>(() => !hasUserGeminiApiKey());
  const [inlineApiKey, setInlineApiKey] = useState<string>(() => getUserGeminiApiKey());
  const [showInlineKey, setShowInlineKey] = useState<boolean>(false);

  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [solution, setSolution] = useState<AiQuestionSolution | null>(null);
  const [usedModelInfo, setUsedModelInfo] = useState<string | null>(null);
  const [groundingSources, setGroundingSources] = useState<GroundingSource[]>([]);
  const [searchFallbackNotice, setSearchFallbackNotice] = useState<string | null>(null);

  const [followUpMessages, setFollowUpMessages] = useState<FollowUpMessage[]>([]);
  const [followUpInput, setFollowUpInput] = useState<string>('');
  const [followUpLoading, setFollowUpLoading] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const archiveRecordRef = useRef<SolvedQuestionRecord | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setNeedsApiKey(!hasUserGeminiApiKey());
    setInlineApiKey(getUserGeminiApiKey());
  }, [isOpen]);

  const handleImageFile = useCallback(async (file: File) => {
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      setError('Lütfen JPG, PNG veya WEBP formatında bir görsel seç.');
      return;
    }
    try {
      setError(null);
      const dataUrl = await fileToResizedDataUrl(file);
      setImageDataUrl(dataUrl);
      setSolution(null);
      setFollowUpMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Görsel hazırlanamadı.');
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void handleImageFile(file);
            return;
          }
        }
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, handleImageFile, onClose]);

  const solutionContext = useMemo(
    () => (solution ? buildAiSolutionContextSummary(solution) : ''),
    [solution]
  );

  if (!isOpen) return null;

  const handleSolve = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!hasUserGeminiApiKey()) {
      setNeedsApiKey(true);
      setError(null);
      return;
    }
    if (!imageDataUrl && !questionText.trim()) {
      setError('Lütfen bir soru ekran görüntüsü ekle (veya Ctrl+V ile yapıştır) ya da soru yaz.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    setSolution(null);
    setUsedModelInfo(null);
    setGroundingSources([]);
    setSearchFallbackNotice(null);
    setFollowUpMessages([]);

    try {
      const res = await fetch('/api/ai/solve-question', {
        method: 'POST',
        headers: buildAiHeaders(undefined, selectedModel),
        body: JSON.stringify({
          imageBase64: imageDataUrl ?? '',
          subject: subject.trim(),
          userNote: questionText.trim(),
          model: selectedModel,
          useGoogleSearch,
        }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as {
        solution?: unknown;
        usedModel?: string;
        thinkingLevel?: string;
        groundingSources?: GroundingSource[];
        searchFallbackNotice?: string | null;
        code?: string;
        error?: string;
      };

      if (!res.ok) {
        if (payload.code === 'NO_API_KEY' || payload.code === 'INVALID_KEY') {
          setNeedsApiKey(true);
        }
        throw new Error(payload.error || 'Soru çözülemedi.');
      }

      const parsed = parseAiQuestionSolution(payload.solution);
      if (!parsed) {
        throw new Error('Yanıt beklenen biçimde alınamadı. Lütfen tekrar dene.');
      }

      setSolution(parsed);
      const nowISO = new Date().toISOString();
      const archiveRecord: SolvedQuestionRecord = {
        id: `pdf_search_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        source: 'pdf',
        subject: subject.trim() || 'AI Çözücü',
        topicTitle: parsed.topicTitle || undefined,
        userQuestion: questionText.trim() || undefined,
        imageDataUrl: imageDataUrl || undefined,
        correctAnswer: parsed.finalAnswerLetter || parsed.finalAnswer || undefined,
        explanation: buildAiSolutionContextSummary(parsed),
        createdAt: nowISO,
        updatedAt: nowISO,
      };
      archiveRecordRef.current = archiveRecord;
      void saveSolvedQuestion(archiveRecord);
      if (payload.usedModel) {
        setUsedModelInfo(
          payload.thinkingLevel ? `${payload.usedModel} · ${payload.thinkingLevel}` : payload.usedModel
        );
      }
      setGroundingSources(Array.isArray(payload.groundingSources) ? payload.groundingSources : []);
      setSearchFallbackNotice(payload.searchFallbackNotice ?? null);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Bir hata oluştu.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveInlineKey = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = inlineApiKey.trim();
    if (trimmed.length < 15) {
      setError('Lütfen geçerli bir Gemini API anahtarı (AQ... veya AIza...) gir.');
      return;
    }
    setUserGeminiApiKey(trimmed);
    setNeedsApiKey(false);
    setError(null);
  };

  const handleSendFollowUp = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = followUpInput.trim();
    if (!q || !solution || followUpLoading) return;

    const prior = followUpMessages.map((m) => ({ role: m.role, text: m.text }));
    setFollowUpMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text: q }]);
    setFollowUpInput('');
    setFollowUpLoading(true);

    try {
      const res = await fetch('/api/ai/followup-question', {
        method: 'POST',
        headers: buildAiHeaders(),
        body: JSON.stringify({
          imageBase64: imageDataUrl ?? '',
          subject: subject.trim(),
          solutionContext,
          history: prior,
          question: q,
          useGoogleSearch,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        answer?: string;
        groundingSources?: GroundingSource[];
        error?: string;
      };
      if (!res.ok || !payload.answer?.trim()) {
        throw new Error(payload.error || 'Devam sorusu yanıtlanamadı.');
      }
      setFollowUpMessages((prev) => [
        ...prev,
        {
          id: `m-${Date.now()}`,
          role: 'model',
          text: payload.answer!.trim(),
          sources: Array.isArray(payload.groundingSources) ? payload.groundingSources : undefined,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Devam sorusu yanıtlanamadı.');
    } finally {
      setFollowUpLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-search-mode-title"
    >
      <div className="flex h-[92dvh] max-h-[850px] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Top Bar */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
              <Sparkles className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="ai-search-mode-title"
                className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-white"
              >
                AI Modu — Fotoğraflı Soru &amp; Öğretmen Çözümü
              </h2>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Herhangi bir ekran görüntüsünü yapıştır (Ctrl+V), sürükle veya yükle
                {usedModelInfo ? ` · ${usedModelInfo}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="AI Modunu kapat"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          {/* Left: Drop / Paste / Upload Zone */}
          <aside className="flex w-full shrink-0 flex-col gap-3 border-b border-slate-200 bg-slate-50/80 p-4 md:w-[38%] md:border-r md:border-b-0 dark:border-slate-800 dark:bg-slate-950/60">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleImageFile(file);
                e.target.value = '';
              }}
              className="hidden"
            />

            {!imageDataUrl ? (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void handleImageFile(file);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
                }}
                className={`flex min-h-[160px] cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragOver
                    ? 'border-blue-600 bg-blue-50 dark:border-blue-500 dark:bg-blue-950/40'
                    : 'border-slate-300 bg-white hover:border-blue-500 dark:border-slate-700 dark:bg-slate-900'
                }`}
              >
                <ImagePlus className="h-7 w-7 text-blue-700 dark:text-blue-400" />
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Görsel Seç, Sürükle veya <kbd className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] dark:bg-slate-800">Ctrl+V</kbd> Yapıştır
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  JPG, PNG, WEBP ekran görüntüsü
                </p>
              </div>
            ) : (
              <div className="relative flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-slate-900">
                <button
                  type="button"
                  onClick={() => {
                    setImageDataUrl(null);
                    setSolution(null);
                  }}
                  aria-label="Görseli kaldır"
                  className="absolute top-2 right-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/90 text-red-600 shadow-xs hover:bg-red-50 dark:bg-slate-900/90 dark:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto">
                  <img
                    src={imageDataUrl}
                    alt="Yüklenen soru"
                    className="max-h-[34vh] max-w-full rounded-lg object-contain md:max-h-full"
                  />
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleSolve(e)} className="space-y-2.5">
              <input
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Ders (isteğe bağlı, ör. Matematik / Tarih)"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />
              <textarea
                rows={2}
                value={questionText}
                onChange={(e) => setQuestionText(e.target.value)}
                placeholder="Soruyu yaz veya ek not ekle..."
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white"
              />

              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900">
                <span className="font-medium text-slate-600 dark:text-slate-300">Model:</span>
                <select
                  value={selectedModel}
                  aria-label="Çözüm modeli seç"
                  onChange={(e) => {
                    setSelectedModel(e.target.value);
                    setPreferredAiModel(e.target.value);
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-medium text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {Array.from(new Set([selectedModel, ...QUICK_AI_MODEL_PRESETS])).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900">
                <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                  <Globe className="h-3.5 w-3.5 text-blue-700 dark:text-blue-400" />
                  <span>Google Arama API (Tier 1)</span>
                </span>
                <input
                  type="checkbox"
                  checked={useGoogleSearch}
                  onChange={(e) => setUseGoogleSearch(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
              </label>

              <button
                type="submit"
                disabled={loading || needsApiKey}
                className="inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Öğretmen Çözüyor...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>Yapay Zekaya Sor</span>
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={!imageDataUrl && !questionText.trim()}
                onClick={async () => {
                  const query =
                    questionText.trim() ||
                    `${subject.trim() ? subject.trim() + ' ' : ''}Bu soruyu adım adım çöz`;
                  const mode = await openInGoogleAiMode(imageDataUrl, query);
                  setGoogleCopyNotice(
                    mode === 'extension'
                      ? 'Görsel eklenti ile Google AI Modu’na otomatik gönderildi!'
                      : mode === 'clipboard'
                      ? 'Görsel panoya kopyalandı! Açılan Google AI Modu kutusunda Ctrl+V ile yapıştırabilirsin.'
                      : 'Google AI Modu açıldı.'
                  );
                  window.setTimeout(() => setGoogleCopyNotice(null), 5000);
                }}
                className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
              >
                <Globe className="h-3.5 w-3.5" />
                <span>Google AI&apos;da Ara (Doğrudan Gönder)</span>
              </button>
            </form>
          </aside>

          {/* Right: Key Gate or Structured Teacher Output */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {needsApiKey && (
                <form
                  onSubmit={handleSaveInlineKey}
                  className="space-y-3 rounded-2xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/60 dark:bg-blue-950/30"
                >
                  <div className="flex items-start gap-2.5">
                    <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-blue-700 dark:text-blue-300" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        Kendi Gemini API Anahtarını Gir
                      </h3>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        AI Modu kendi API anahtarınla çalışır; anahtar yalnızca bu tarayıcıda saklanır.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <div className="relative flex-1">
                      <input
                        type={showInlineKey ? 'text' : 'password'}
                        value={inlineApiKey}
                        onChange={(e) => setInlineApiKey(e.target.value)}
                        placeholder="AQ.... veya AIza..."
                        className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-white py-2 pr-10 pl-3 font-mono text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setShowInlineKey((v) => !v)}
                        className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500"
                      >
                        {showInlineKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <a
                      href="https://aistudio.google.com/apikey"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-semibold text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300"
                    >
                      <span>Anahtar Al</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                  <button
                    type="submit"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    Kaydet ve Devam Et
                  </button>
                </form>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {!loading && !solution && !needsApiKey && !error && (
                <div className="flex flex-col items-center justify-center py-12 text-center text-slate-500 dark:text-slate-400">
                  <GraduationCap className="h-10 w-10 text-blue-600/70" />
                  <p className="mt-3 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    Sorunu yükle veya yapıştır, öğretmen çözsün
                  </p>
                  <p className="mt-1 max-w-sm text-xs">
                    Önce kısa konu özeti ve pratik bilgiler, ardından adım adım detaylı çözüm hazırlanır.
                  </p>
                </div>
              )}

              {solution && (
                <div className="space-y-4">
                  <section className="rounded-2xl border border-blue-200/80 bg-blue-50/60 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
                    <div className="flex items-center gap-2 text-blue-800 dark:text-blue-300">
                      <BookOpen className="h-4 w-4 shrink-0" />
                      <h3 className="text-xs font-bold uppercase">
                        1. Kısa Konu Özeti — {solution.topicTitle}
                      </h3>
                    </div>
                    <p className="mt-2 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                      {solution.topicSummary}
                    </p>
                  </section>

                  {solution.practicalTips.length > 0 && (
                    <section className="rounded-2xl border border-amber-200/90 bg-amber-50/70 p-4 dark:border-amber-900/60 dark:bg-amber-950/25">
                      <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
                        <Lightbulb className="h-4 w-4 shrink-0" />
                        <h3 className="text-xs font-bold uppercase">2. Pratik Bilgiler ve İpuçları</h3>
                      </div>
                      <ul className="mt-2 space-y-1.5 text-sm text-slate-800 dark:text-slate-100">
                        {solution.practicalTips.map((tip, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-600" />
                            <span>{tip}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {solution.steps.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/70">
                      <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                        <Sparkles className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                        <h3 className="text-xs font-bold uppercase">
                          3. Öğretmen Anlatımıyla Adım Adım Çözüm
                        </h3>
                      </div>
                      <ol className="mt-3 space-y-3">
                        {solution.steps.map((step, i) => (
                          <li key={i} className="flex items-start gap-3">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-slate-900 font-mono text-xs font-bold text-white dark:bg-blue-700">
                              {i + 1}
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
                              <p className="mt-1.5 text-sm leading-relaxed whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                                {step.explanation}
                              </p>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>
                  )}

                  {solution.optionAnalysis.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                      <h3 className="text-xs font-bold text-slate-700 uppercase dark:text-slate-300">
                        Şık Değerlendirmesi
                      </h3>
                      <ul className="mt-2 space-y-1.5 text-xs text-slate-700 sm:text-sm dark:text-slate-300">
                        {solution.optionAnalysis.map((opt, i) => (
                          <li
                            key={i}
                            className="rounded-lg border border-slate-200/70 bg-white px-3 py-2 dark:border-slate-800 dark:bg-slate-900"
                          >
                            {opt}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {searchFallbackNotice && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                      {searchFallbackNotice}
                    </div>
                  )}

                  {groundingSources.length > 0 && (
                    <section className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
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

                  {solution.finalAnswer && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/90 px-4 py-3 dark:border-emerald-900/60 dark:bg-emerald-950/35">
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
                      <button
                        type="button"
                        onClick={async () => {
                          const query = `${subject ? subject + ' ' : ''}${solution.topicTitle}`;
                          const mode = await openInGoogleAiMode(imageDataUrl, query);
                          setGoogleCopyNotice(
                            mode === 'extension'
                              ? 'Görsel eklenti ile Google AI Modu’na otomatik gönderildi!'
                              : mode === 'clipboard'
                              ? 'Görsel panoya kopyalandı! Açılan Google AI Modu kutusunda Ctrl+V ile yapıştırabilirsin.'
                              : 'Google AI Modu açıldı.'
                          );
                          window.setTimeout(() => setGoogleCopyNotice(null), 5000);
                        }}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                      >
                        <Globe className="h-3.5 w-3.5" />
                        <span>Google AI&apos;da Ara</span>
                      </button>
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

                  <SimilarQuestionPanel
                    key={archiveRecordRef.current?.id ?? 'search-similar'}
                    imageBase64={imageDataUrl || undefined}
                    subject={subject.trim() || solution.topicTitle}
                    solutionContext={buildAiSolutionContextSummary(solution)}
                    model={selectedModel}
                    onGenerated={(simData) => {
                      if (!archiveRecordRef.current) return;
                      const updated: SolvedQuestionRecord = {
                        ...archiveRecordRef.current,
                        followUps: [
                          ...(archiveRecordRef.current.followUps ?? []),
                          { role: 'user', text: 'Benzer ÖSYM Sorusu Üret' },
                          { role: 'model', text: formatSimilarQuestionSummary(simData) },
                        ],
                        updatedAt: new Date().toISOString(),
                      };
                      archiveRecordRef.current = updated;
                      void saveSolvedQuestion(updated);
                    }}
                  />

                  {followUpMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap ${
                          msg.role === 'user'
                            ? 'bg-blue-700 text-white'
                            : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800 dark:text-slate-100'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {solution && (
              <form
                onSubmit={(e) => void handleSendFollowUp(e)}
                className="flex shrink-0 items-center gap-2 border-t border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-900"
              >
                <input
                  type="text"
                  value={followUpInput}
                  onChange={(e) => setFollowUpInput(e.target.value)}
                  disabled={followUpLoading}
                  placeholder="Anlamadığın adımı sor..."
                  className="min-h-[40px] flex-1 rounded-xl border border-slate-300 bg-white px-3 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={followUpLoading || !followUpInput.trim()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  {followUpLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  <span>Sor</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
