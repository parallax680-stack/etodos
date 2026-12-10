import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Sparkles } from 'lucide-react';
import {
  buildAiHeaders,
  sanitizeInlineSvg,
  type SimilarQuestionData,
} from '../pdf/utils/aiSettingsClient';

interface SimilarQuestionPanelProps {
  imageBase64?: string;
  subject?: string;
  solutionContext: string;
  model?: string;
  onGenerated?: (data: SimilarQuestionData) => void;
}

export function formatSimilarQuestionSummary(data: SimilarQuestionData): string {
  const opts = data.options.map((o) => `${o.letter}) ${o.text}`).join('\n');
  return [
    data.questionText,
    opts,
    `Doğru Cevap: ${data.correctLetter}`,
    data.explanation ? `Çözüm: ${data.explanation}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export const SimilarQuestionPanel: React.FC<SimilarQuestionPanelProps> = ({
  imageBase64,
  subject,
  solutionContext,
  model,
  onGenerated,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SimilarQuestionData | null>(null);
  const [selectedOption, setSelectedOption] = useState<string | null>(null);
  const [showExplanation, setShowExplanation] = useState(false);

  const handleGenerate = async () => {
    if (loading || !solutionContext.trim()) return;
    setLoading(true);
    setError(null);
    setData(null);
    setSelectedOption(null);
    setShowExplanation(false);
    try {
      const res = await fetch('/api/ai/similar-question', {
        method: 'POST',
        headers: buildAiHeaders(undefined, model),
        body: JSON.stringify({
          imageBase64,
          subject,
          solutionContext,
          model,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        similar?: SimilarQuestionData;
        error?: string;
      };
      if (!res.ok || !payload.similar?.questionText) {
        throw new Error(payload.error || 'Benzer soru üretilemedi.');
      }
      const normalized: SimilarQuestionData = {
        ...payload.similar,
        diagramSvg: sanitizeInlineSvg(payload.similar.diagramSvg),
      };
      setData(normalized);
      onGenerated?.(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Benzer soru üretilemedi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-[#e4dac8] pt-3 dark:border-[#302923]">
      <button
        type="button"
        disabled={loading}
        onClick={() => void handleGenerate()}
        data-testid="photo-generate-similar-btn"
        className="inline-flex min-h-[38px] w-full items-center justify-center gap-2 rounded-xl border border-[#d7cab6] bg-white/90 px-4 text-xs font-semibold text-[#b84a27] transition hover:bg-[#efe5d5] disabled:opacity-60 dark:border-[#3e352d] dark:bg-[#120f0d] dark:text-[#e07a52] dark:hover:bg-[#241d18]"
      >
        {loading ? (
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

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {data && (
        <section className="space-y-3 rounded-xl border border-[#d7cab6] bg-white/90 p-3.5 dark:border-[#3e352d] dark:bg-[#120f0d]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold tracking-wide text-[#b84a27] uppercase dark:text-[#e07a52]">
              Benzer ÖSYM Tarzı Soru
            </span>
            {selectedOption && (
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                  selectedOption === data.correctLetter
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                }`}
              >
                {selectedOption === data.correctLetter
                  ? 'Doğru!'
                  : `Yanlış · Doğru: ${data.correctLetter}`}
              </span>
            )}
          </div>

          {data.diagramSvg && (
            <div
              className="flex items-center justify-center overflow-x-auto rounded-lg border border-[#e4dac8] bg-white p-3 dark:border-[#302923]"
              dangerouslySetInnerHTML={{ __html: data.diagramSvg }}
            />
          )}

          <p className="text-xs leading-relaxed whitespace-pre-wrap text-[#231f1b] sm:text-sm dark:text-[#f4ede3]">
            {data.questionText}
          </p>

          <div className="space-y-1.5">
            {data.options.map((opt) => {
              const isPicked = selectedOption === opt.letter;
              const isCorrect = data.correctLetter === opt.letter;
              const reveal = Boolean(selectedOption);
              return (
                <button
                  key={opt.letter}
                  type="button"
                  onClick={() => setSelectedOption(opt.letter)}
                  className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left text-xs transition ${
                    reveal && isCorrect
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-900 dark:border-emerald-600 dark:text-emerald-100'
                      : reveal && isPicked && !isCorrect
                      ? 'border-rose-400 bg-rose-500/10 text-rose-900 dark:border-rose-600 dark:text-rose-100'
                      : 'border-[#e4dac8] bg-[#f8f3e9]/60 text-[#231f1b] hover:border-[#b84a27] dark:border-[#302923] dark:bg-[#181411] dark:text-[#f4ede3] dark:hover:border-[#e07a52]'
                  }`}
                >
                  <span className="font-bold">{opt.letter})</span>
                  <span>{opt.text}</span>
                </button>
              );
            })}
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowExplanation((prev) => !prev)}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#b84a27] hover:underline dark:text-[#e07a52]"
            >
              {showExplanation ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" />
                  <span>Çözümü Gizle</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" />
                  <span>Çözümü Göster</span>
                </>
              )}
            </button>
            {showExplanation && data.explanation && (
              <div className="mt-2 rounded-lg border border-[#e4dac8] bg-[#f8f3e9] p-3 text-xs leading-relaxed whitespace-pre-wrap text-[#231f1b] dark:border-[#302923] dark:bg-[#181411] dark:text-[#f4ede3]">
                {data.explanation}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
};
