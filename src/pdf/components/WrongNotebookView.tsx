import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { db, enqueueSync } from '../db/database';
import { SolvedQuestionsArchive } from '../../components/SolvedQuestionsArchive';
import type {
  AnswerOption,
  PdfMeta,
  StudyTest,
  WrongQuestion,
} from '../types/models';
import {
  loadPdfDocumentFromBlob,
  renderCroppedRegionToCanvas,
  type PDFDocumentProxy,
} from '../utils/pdfEngine';

const OPTIONS: AnswerOption[] = ['A', 'B', 'C', 'D', 'E'];

interface WrongCropPreviewProps {
  pdf: PdfMeta | undefined;
  question: WrongQuestion;
  onAttachMissingFile: (pdf: PdfMeta) => void;
}

const WrongCropPreview: React.FC<WrongCropPreviewProps> = ({
  pdf,
  question,
  onAttachMissingFile,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');

  useEffect(() => {
    let cancelled = false;
    let handle: { doc: PDFDocumentProxy; destroy: () => Promise<void> } | null = null;

    const renderCrop = async () => {
      if (!pdf) {
        setStatus('missing');
        return;
      }
      const blobRec = await db.pdfBlobs.get(pdf.sha256);
      if (!blobRec) {
        if (!cancelled) setStatus('missing');
        return;
      }
      try {
        setStatus('loading');
        handle = await loadPdfDocumentFromBlob(blobRec.blob);
        if (cancelled) {
          await handle.destroy();
          handle = null;
          return;
        }
        const canvas = canvasRef.current;
        if (canvas) {
          await renderCroppedRegionToCanvas(
            handle.doc,
            question.page,
            {
              x: question.rectX,
              y: question.rectY,
              w: question.rectW,
              h: question.rectH,
            },
            canvas,
            1.6
          );
        }
        if (!cancelled) setStatus('ready');
      } catch (err) {
        console.error('Yanlış soru kırpma hatası:', err);
        if (!cancelled) setStatus('error');
      } finally {
        if (handle) {
          await handle.destroy();
          handle = null;
        }
      }
    };

    void renderCrop();

    return () => {
      cancelled = true;
      const c = canvasRef.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
    };
  }, [pdf?.sha256, question.page, question.rectX, question.rectY, question.rectW, question.rectH]);

  if (status === 'missing') {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-5 text-center dark:border-amber-900/60 dark:bg-amber-950/40">
        <p className="text-xs text-amber-900 dark:text-amber-200">
          Görüntü cihazdaki PDF&apos;ten üretilir. Bu PDF dosyası bu cihazda henüz ekli değil.
        </p>
        {pdf && (
          <button
            type="button"
            onClick={() => onAttachMissingFile(pdf)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-700 px-3 text-xs font-medium text-white hover:bg-amber-800"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
            <span>Dosyayı ekle</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800">
      <canvas
        ref={canvasRef}
        className={`mx-auto block max-h-[340px] w-auto max-w-full object-contain ${
          status === 'ready' ? 'opacity-100' : 'opacity-0'
        }`}
      />
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-50 text-xs text-slate-500 dark:bg-slate-900 dark:text-slate-400">
          Soru görüntüsü PDF&apos;ten hazırlanıyor...
        </div>
      )}
      {status === 'error' && (
        <div className="p-4 text-center text-xs text-red-600 dark:text-red-400">
          Soru kırpıntısı oluşturulamadı.
        </div>
      )}
    </div>
  );
};

interface WrongNotebookViewProps {
  wrongQuestions: WrongQuestion[];
  pdfs: PdfMeta[];
  tests: StudyTest[];
  onOpenPdfAtPage: (pdf: PdfMeta, page: number) => void;
  onJumpToTopic: (topicPdfId: string, topicPage: number) => void;
  onAttachMissingFile: (pdf: PdfMeta) => void;
  onDataChanged: () => void;
}

export const WrongNotebookView: React.FC<WrongNotebookViewProps> = ({
  wrongQuestions,
  pdfs,
  tests,
  onOpenPdfAtPage,
  onJumpToTopic,
  onAttachMissingFile,
  onDataChanged,
}) => {
  const [subjectFilter, setSubjectFilter] = useState<string>('Tümü');
  const [testFilter, setTestFilter] = useState<string>('Tümü');
  const [statusFilter, setStatusFilter] = useState<'all' | 'todo' | 'learned'>('all');
  const [retryChoices, setRetryChoices] = useState<Record<string, AnswerOption>>({});

  const activeItems = useMemo(
    () =>
      wrongQuestions
        .filter((w) => !w.deleted)
        .sort((a, b) => b.clientUpdatedAt - a.clientUpdatedAt),
    [wrongQuestions]
  );

  const subjects = useMemo(() => {
    const s = new Set<string>();
    activeItems.forEach((w) => s.add(w.subject));
    return ['Tümü', ...Array.from(s).sort((a, b) => a.localeCompare(b, 'tr'))];
  }, [activeItems]);

  const activeTests = useMemo(
    () => tests.filter((t) => !t.deleted),
    [tests]
  );

  const filtered = useMemo(() => {
    return activeItems.filter((w) => {
      if (subjectFilter !== 'Tümü' && w.subject !== subjectFilter) return false;
      if (testFilter !== 'Tümü' && w.testId !== testFilter) return false;
      if (statusFilter === 'todo' && w.learned) return false;
      if (statusFilter === 'learned' && !w.learned) return false;
      return true;
    });
  }, [activeItems, subjectFilter, testFilter, statusFilter]);

  const handleToggleLearned = async (item: WrongQuestion) => {
    const updated: WrongQuestion = {
      ...item,
      learned: !item.learned,
      clientUpdatedAt: Date.now(),
    };
    await db.wrongQuestions.put(updated);
    await enqueueSync('wrongQuestions', item.id);
    onDataChanged();
  };

  const handleDelete = async (item: WrongQuestion) => {
    await db.wrongQuestions.put({
      ...item,
      deleted: true,
      clientUpdatedAt: Date.now(),
    });
    await enqueueSync('wrongQuestions', item.id);
    onDataChanged();
  };

  const resetRetry = (id: string) => {
    setRetryChoices((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            Yanlış Defteri
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {activeItems.filter((i) => !i.learned).length} tekrar bekliyor ·{' '}
            {activeItems.filter((i) => i.learned).length} öğrenildi · Tekrar çözme modunda cevap siz işaretleyene kadar gizlenir
          </p>
        </div>

        <div
          role="group"
          aria-label="Öğrenme durumu filtresi"
          className="flex items-center gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800"
        >
          {(
            [
              { id: 'all', label: 'Tümü' },
              { id: 'todo', label: 'Tekrar' },
              { id: 'learned', label: 'Öğrendim' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`min-h-[36px] rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="wrong-subject-filter" className="sr-only">
            Derse göre filtrele
          </label>
          <select
            id="wrong-subject-filter"
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
          >
            {subjects.map((sub) => (
              <option key={sub} value={sub}>
                {sub === 'Tümü' ? 'Tüm Dersler' : sub}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="wrong-test-filter" className="sr-only">
            Teste göre filtrele
          </label>
          <select
            id="wrong-test-filter"
            value={testFilter}
            onChange={(e) => setTestFilter(e.target.value)}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white"
          >
            <option value="Tümü">Tüm Testler</option>
            {activeTests.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Wrong Question Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Bu filtrede yanlış soru kaydı bulunmuyor. PDF okuyucuda <strong>Çizim → Yanlış Seç</strong> aracıyla herhangi bir soruyu kutuyla seçip ekleyebilirsiniz.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          {filtered.map((item) => {
            const pdf = pdfs.find((p) => p.id === item.pdfId);
            const test = tests.find((t) => t.id === item.testId);
            const picked = retryChoices[item.id];
            const isRevealed = Boolean(picked);
            const isRetryCorrect = isRevealed && item.correctAnswer && picked === item.correctAnswer;

            return (
              <article
                key={item.id}
                className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="space-y-3">
                  {/* Quiet unboxed metadata header */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                        {item.subject} · Soru {item.questionNumber || '—'}
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {pdf?.title ?? 'PDF'} · Sayfa {item.page}
                        {test ? ` · ${test.title}` : ''}
                        {item.learned ? ' · Öğrenildi' : ''}
                      </p>
                    </div>

                    <button
                      type="button"
                      aria-label={`Soru ${item.questionNumber} kaydını sil`}
                      onClick={() => void handleDelete(item)}
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Live PDF Crop Preview */}
                  <WrongCropPreview
                    pdf={pdf}
                    question={item}
                    onAttachMissingFile={onAttachMissingFile}
                  />

                  {/* Retry Quiz Controls (Answer Hidden Until Selected) */}
                  <div className="rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/60">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                        Tekrar Çözme Modu
                      </span>
                      {isRevealed && (
                        <button
                          type="button"
                          onClick={() => resetRetry(item.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Sıfırla</span>
                        </button>
                      )}
                    </div>

                    <div className="mt-2.5 grid grid-cols-5 gap-2">
                      {OPTIONS.map((opt) => {
                        const isPicked = picked === opt;
                        const isOfficial = isRevealed && item.correctAnswer === opt;
                        let style =
                          'border-slate-200 bg-white text-slate-800 hover:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100';
                        if (isOfficial) {
                          style = 'border-emerald-600 bg-emerald-600 text-white';
                        } else if (isPicked && item.correctAnswer && picked !== item.correctAnswer) {
                          style = 'border-red-600 bg-red-600 text-white';
                        } else if (isPicked) {
                          style = 'border-blue-700 bg-blue-700 text-white';
                        }
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => setRetryChoices((prev) => ({ ...prev, [item.id]: opt }))}
                            aria-label={`Soru ${item.questionNumber} tekrar cevabı ${opt}`}
                            className={`min-h-[42px] rounded-xl border text-sm font-bold transition-colors ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>

                    {isRevealed ? (
                      <div className="mt-3 space-y-1 text-xs">
                        <p
                          className={`font-semibold ${
                            isRetryCorrect
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {item.correctAnswer
                            ? isRetryCorrect
                              ? `Doğru! Cevap ${item.correctAnswer}.`
                              : `Yanlış. Doğru cevap: ${item.correctAnswer}${
                                  item.userAnswer ? ` (İlk denemende: ${item.userAnswer})` : ''
                                }.`
                            : `İşaretlenen şık: ${picked} (Bu soru için doğru cevap kaydedilmemiş).`}
                        </p>
                        {item.note && (
                          <p className="text-slate-600 dark:text-slate-300">
                            <strong>Not:</strong> {item.note}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
                        Doğru cevap ve notunuzu görmek için bir şık işaretleyin.
                      </p>
                    )}
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleToggleLearned(item)}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium transition-colors whitespace-nowrap ${
                      item.learned
                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                        : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{item.learned ? 'Öğrendim' : 'Öğrendim İşaretle'}</span>
                  </button>

                  {item.topicPdfId && item.topicPage > 0 && (
                    <button
                      type="button"
                      onClick={() => onJumpToTopic(item.topicPdfId, item.topicPage)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 text-xs font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap"
                    >
                      <BookOpen className="h-4 w-4 shrink-0" />
                      <span>Konuya Dön (S.{item.topicPage})</span>
                    </button>
                  )}

                  {pdf && pdf.hasLocalFile && (
                    <button
                      type="button"
                      onClick={() => onOpenPdfAtPage(pdf, item.page)}
                      className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>Kitapta Aç</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="pt-2">
        <SolvedQuestionsArchive />
      </div>
    </div>
  );
};
