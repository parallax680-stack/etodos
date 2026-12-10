import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Sparkles, X, AlertCircle, CheckCircle2 } from 'lucide-react';
import { CurriculumTopic, SolvedQuestionRecord } from '../types';
import { PreparedQuestionImage, prepareQuestionImage } from '../utils/imageUtils';
import { analyzeQuestionImage } from '../services/geminiService';
import { saveSolvedQuestion } from '../services/solvedQuestionStore';
import { MarkdownView } from './MarkdownView';
import { SolvedQuestionsArchive } from './SolvedQuestionsArchive';
import {
  formatSimilarQuestionSummary,
  SimilarQuestionPanel,
} from './SimilarQuestionPanel';

interface QuestionPhotoAnalyzerProps {
  curriculumTopics: CurriculumTopic[];
  model?: string;
  onApiError?: (msg: string | null) => void;
}

export const QuestionPhotoAnalyzer: React.FC<QuestionPhotoAnalyzerProps> = ({
  curriculumTopics,
  model = 'gemini-4-hydrogen',
  onApiError,
}) => {
  const [image, setImage] = useState<PreparedQuestionImage | null>(null);
  const [questionText, setQuestionText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [activeArchiveRecord, setActiveArchiveRecord] = useState<SolvedQuestionRecord | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (image?.previewUrl) {
        URL.revokeObjectURL(image.previewUrl);
      }
    };
  }, [image]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setResult(null);
    setSavedNotice(false);
    try {
      const prepared = await prepareQuestionImage(file);
      setImage((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return prepared;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Görsel hazırlanırken hata oluştu.');
    }
  };

  const handleClearImage = () => {
    setImage((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    setResult(null);
    setError(null);
    setSavedNotice(false);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!image) {
      setError('Önce analiz etmek istediğin soru fotoğrafını seç.');
      return;
    }

    setError(null);
    setLoading(true);
    const res = await analyzeQuestionImage(
      {
        image: { mimeType: image.mimeType, data: image.data },
        userQuestion: questionText.trim() || undefined,
        curriculumTopics: curriculumTopics.map((t) => t.title),
      },
      model
    );
    setLoading(false);

    if (!res.ok) {
      setError(res.message);
      onApiError?.(res.message);
    } else {
      onApiError?.(null);
      setResult(res.data);
      const matchedTopic = curriculumTopics.find((t) =>
        res.data.toLocaleLowerCase('tr').includes(t.title.toLocaleLowerCase('tr'))
      );
      const answerMatch = res.data.match(
        /(?:Doğru\s*(?:Cevap|Şık|Seçenek)\s*[:\-–]?\s*\*{0,2})([A-E])\b/i
      );
      const nowISO = new Date().toISOString();
      const record: SolvedQuestionRecord = {
        id: `photo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        source: 'photo',
        subject: matchedTopic?.title ?? 'Soru Fotoğrafı',
        topicTitle: matchedTopic?.title,
        userQuestion: questionText.trim() || undefined,
        imageDataUrl: `data:${image.mimeType};base64,${image.data}`,
        correctAnswer: answerMatch ? answerMatch[1].toUpperCase() : undefined,
        explanation: res.data,
        createdAt: nowISO,
        updatedAt: nowISO,
      };
      setActiveArchiveRecord(record);
      await saveSolvedQuestion(record);
      setSavedNotice(true);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAnalyze} className="space-y-3">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handleFileChange}
          className="hidden"
          aria-label="Soru fotoğrafı yükle"
        />

        {!image ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#d7cab6] bg-[#f8f3e9] px-4 py-8 text-center transition hover:border-[#b84a27] dark:border-[#3e352d] dark:bg-[#181411] dark:hover:border-[#e07a52]"
          >
            <ImagePlus className="h-6 w-6 text-[#b84a27] dark:text-[#e07a52]" />
            <div className="text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
              Soru fotoğrafı seç veya yükle (JPG, PNG, WEBP)
            </div>
            <p className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
              AI sorunun hangi konuya ait olduğunu, soru tarzını ve çözüm mantığını çıkarır.
            </p>
          </button>
        ) : (
          <div className="relative overflow-hidden rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3 dark:border-[#302923] dark:bg-[#181411]">
            <div className="flex items-start justify-between gap-2 pb-2">
              <span className="truncate text-xs font-medium text-[#5a5147] dark:text-[#b5a99a]">
                {image.fileName}
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="rounded-lg border border-[#d7cab6] px-2 py-1 text-[11px] font-medium text-[#5a5147] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#b5a99a] dark:hover:bg-[#29231e]"
                >
                  Değiştir
                </button>
                <button
                  type="button"
                  onClick={handleClearImage}
                  aria-label="Görseli kaldır"
                  className="rounded-lg p-1 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:text-[#7d7266] dark:hover:text-rose-400"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <img
              src={image.previewUrl}
              alt="Yüklenen soru fotoğrafı önizlemesi"
              className="max-h-64 w-full rounded-lg object-contain bg-[#231f1b]/5 dark:bg-black/30"
            />
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            placeholder="İsteğe bağlı not / soru (örn: Hangi konu bu? B şıkkı neden yanlış?)..."
            className="min-w-0 flex-1 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] placeholder:text-[#8b7f72] focus:border-[#b84a27] focus:outline-none dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder:text-[#7d7266] dark:focus:border-[#e07a52]"
          />
          <button
            type="submit"
            disabled={loading || !image}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] disabled:opacity-50 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {loading ? 'Analiz Ediliyor...' : 'Soruyu Analiz Et'}
          </button>
        </div>
      </form>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {result && (
        <div className="space-y-2 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 dark:border-[#302923] dark:bg-[#181411]">
          {savedNotice && (
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Çözüm & görsel arşive otomatik kaydedildi (AI Koç da görebilir)</span>
            </div>
          )}
          <MarkdownView content={result} />
          <SimilarQuestionPanel
            key={activeArchiveRecord?.id ?? 'similar'}
            imageBase64={image ? `data:${image.mimeType};base64,${image.data}` : undefined}
            subject={activeArchiveRecord?.subject}
            solutionContext={result}
            model={model}
            onGenerated={(simData) => {
              if (!activeArchiveRecord) return;
              const updated: SolvedQuestionRecord = {
                ...activeArchiveRecord,
                followUps: [
                  ...(activeArchiveRecord.followUps ?? []),
                  { role: 'user', text: 'Benzer ÖSYM Sorusu Üret' },
                  { role: 'model', text: formatSimilarQuestionSummary(simData) },
                ],
                updatedAt: new Date().toISOString(),
              };
              setActiveArchiveRecord(updated);
              void saveSolvedQuestion(updated);
            }}
          />
        </div>
      )}

      <SolvedQuestionsArchive />
    </div>
  );
};
