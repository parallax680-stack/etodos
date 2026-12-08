import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ChevronDown,
  ChevronUp,
  FileText,
  Image as ImageIcon,
  Search,
  Trash2,
} from 'lucide-react';
import type { SolvedQuestionRecord, SolvedQuestionSource } from '../types';
import {
  deleteSolvedQuestion,
  listSolvedQuestions,
  subscribeSolvedQuestionsChanged,
} from '../services/solvedQuestionStore';
import { formatLocalDateTime } from '../utils/dateUtils';
import { MarkdownView } from './MarkdownView';

interface SolvedQuestionsArchiveProps {
  defaultExpanded?: boolean;
}

export const SolvedQuestionsArchive: React.FC<SolvedQuestionsArchiveProps> = ({
  defaultExpanded = false,
}) => {
  const [items, setItems] = useState<SolvedQuestionRecord[]>([]);
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | SolvedQuestionSource>('all');
  const [openIds, setOpenIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void listSolvedQuestions().then((rows) => {
        if (!cancelled) setItems(rows);
      });
    };
    load();
    const unsub = subscribeSolvedQuestionsChanged(load);
    return () => {
      cancelled = true;
      unsub();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('tr');
    return items.filter((item) => {
      if (sourceFilter !== 'all' && item.source !== sourceFilter) return false;
      if (!q) return true;
      const haystack = [
        item.subject,
        item.topicTitle ?? '',
        item.pdfTitle ?? '',
        item.userQuestion ?? '',
        item.correctAnswer ?? '',
        item.explanation,
      ]
        .join(' ')
        .toLocaleLowerCase('tr');
      return haystack.includes(q);
    });
  }, [items, search, sourceFilter]);

  const toggleItem = (id: string) => {
    setOpenIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      className="rounded-xl border border-[#e4dac8] bg-[#f8f3e9]/70 dark:border-[#302923] dark:bg-[#181411]/80"
      data-testid="solved-questions-archive"
    >
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
      >
        <div className="flex items-center gap-2">
          <Archive className="h-4 w-4 text-[#b84a27] dark:text-[#e07a52]" />
          <span className="text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
            Çözülen Sorular Arşivi ({items.length})
          </span>
          <span className="hidden text-[11px] text-[#6c6358] sm:inline dark:text-[#a69b8d]">
            — AI çözümleri cevap & anlatımlarıyla kalıcı saklanır
          </span>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#6c6358] dark:text-[#a69b8d]" />
        ) : (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#6c6358] dark:text-[#a69b8d]" />
        )}
      </button>

      {expanded && (
        <div className="space-y-3 border-t border-[#e4dac8] p-3.5 dark:border-[#302923]">
          {items.length === 0 ? (
            <p className="py-3 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
              Henüz arşivlenmiş soru yok. Fotoğraftan veya PDF&apos;ten bir soru çözdürdüğünde
              buraya otomatik kaydedilir.
            </p>
          ) : (
            <>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8b7f72]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Ders, konu, soru notu veya çözüm içinde ara..."
                    className="w-full rounded-lg border border-[#d7cab6] bg-white py-1.5 pr-3 pl-8 text-xs text-[#231f1b] placeholder:text-[#8b7f72] focus:border-[#b84a27] focus:outline-none dark:border-[#3e352d] dark:bg-[#120f0d] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
                  />
                </div>
                <div className="flex items-center gap-1">
                  {(['all', 'photo', 'pdf'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setSourceFilter(mode)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${
                        sourceFilter === mode
                          ? 'bg-[#b84a27] text-white dark:bg-[#e07a52] dark:text-[#151210]'
                          : 'border border-[#d7cab6] text-[#5a5147] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#b5a99a] dark:hover:bg-[#29231e]'
                      }`}
                    >
                      {mode === 'all' ? 'Tümü' : mode === 'photo' ? 'Fotoğraf' : 'PDF'}
                    </button>
                  ))}
                </div>
              </div>

              {filtered.length === 0 ? (
                <p className="py-2 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
                  Arama kriterine uyan kayıt bulunamadı.
                </p>
              ) : (
                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {filtered.map((item) => {
                    const isOpen = !!openIds[item.id];
                    return (
                      <div
                        key={item.id}
                        className="rounded-xl border border-[#e4dac8] bg-white/90 p-3 dark:border-[#302923] dark:bg-[#120f0d]/90"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => toggleItem(item.id)}
                            className="min-w-0 flex-1 text-left"
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#efe5d5] px-1.5 py-0.5 text-[10px] font-semibold text-[#5a5147] dark:bg-[#26201b] dark:text-[#d5c8b8]">
                                {item.source === 'pdf' ? (
                                  <FileText className="h-3 w-3" />
                                ) : (
                                  <ImageIcon className="h-3 w-3" />
                                )}
                                {item.source === 'pdf' ? 'PDF' : 'Fotoğraf'}
                              </span>
                              <span className="text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                                {item.topicTitle || item.subject}
                              </span>
                              {item.page ? (
                                <span className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                                  s.{item.page}
                                </span>
                              ) : null}
                              {item.correctAnswer ? (
                                <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                  Cevap: {item.correctAnswer}
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                              <span>{formatLocalDateTime(item.createdAt)}</span>
                              {item.userQuestion ? (
                                <span className="truncate">· {item.userQuestion}</span>
                              ) : null}
                            </div>
                          </button>
                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => toggleItem(item.id)}
                              aria-label={isOpen ? 'Çözümü gizle' : 'Çözümü göster'}
                              className="rounded-lg p-1 text-[#6c6358] hover:bg-[#efe5d5] dark:text-[#a69b8d] dark:hover:bg-[#26201b]"
                            >
                              {isOpen ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => void deleteSolvedQuestion(item.id)}
                              aria-label="Kayıttan sil"
                              className="rounded-lg p-1 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:text-[#7d7266] dark:hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        {isOpen && (
                          <div className="mt-3 space-y-3 border-t border-[#e4dac8] pt-3 dark:border-[#302923]">
                            {item.imageDataUrl && (
                              <img
                                src={item.imageDataUrl}
                                alt="Çözülen soru görseli"
                                className="max-h-56 w-full rounded-lg bg-[#231f1b]/5 object-contain dark:bg-black/30"
                              />
                            )}
                            <div className="text-xs">
                              <MarkdownView content={item.explanation} />
                            </div>
                            {item.followUps && item.followUps.length > 0 && (
                              <div className="space-y-1.5 rounded-lg bg-[#f8f3e9] p-2.5 text-[11px] dark:bg-[#1a1512]">
                                <div className="font-semibold text-[#5a5147] dark:text-[#d5c8b8]">
                                  Devam Soruları
                                </div>
                                {item.followUps.map((fu, idx) => (
                                  <div key={idx} className="leading-relaxed">
                                    <span className="font-semibold">
                                      {fu.role === 'user' ? 'Sen: ' : 'AI: '}
                                    </span>
                                    <span className="whitespace-pre-wrap">{fu.text}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
