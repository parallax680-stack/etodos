import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FilePlus2,
  FileText,
  ListChecks,
  Search,
  Send,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import type { PdfMeta, PdfType, StudyTest, TestAttempt } from '../types/models';

interface SyncedKokpitData {
  alesDate: string;
  agsDate: string;
  todayItems: Array<{ title: string; plannedMinutes: number; completed: boolean }>;
  syncedAt: string;
}

const KOKPIT_BRIDGE_STORAGE_KEY = 'calisma_defteri_kokpit_bridge_v1';

interface LibraryViewProps {
  user?: User | null;
  pdfs: PdfMeta[];
  tests: StudyTest[];
  attempts: TestAttempt[];
  onOpenPdf: (pdf: PdfMeta, page?: number, openTestId?: string) => void;
  onAttachMissingFile: (pdf: PdfMeta) => void;
  onDeletePdf: (pdf: PdfMeta) => void;
  onDeleteTest?: (test: StudyTest) => void;
  onOpenAddPdf: () => void;
  kokpitTodayPlans?: Array<{ title: string; plannedMinutes: number; completed: boolean }>;
  onOpenKokpitJournal?: () => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  user,
  pdfs,
  tests,
  attempts,
  onOpenPdf,
  onAttachMissingFile,
  onDeletePdf,
  onDeleteTest,
  onOpenAddPdf,
  kokpitTodayPlans,
  onOpenKokpitJournal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | PdfType>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('Tümü');
  const [confirmDeleteTestId, setConfirmDeleteTestId] = useState<string | null>(null);
  const [kokpitData, setKokpitData] = useState<SyncedKokpitData | null>(() => {
    try {
      const raw = localStorage.getItem(KOKPIT_BRIDGE_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as SyncedKokpitData) : null;
    } catch {
      return null;
    }
  });
  void user;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const encoded = params.get('kokpitSync');
    if (!encoded) return;
    try {
      const json = decodeURIComponent(escape(atob(encoded)));
      const parsed = JSON.parse(json) as SyncedKokpitData;
      if (parsed && Array.isArray(parsed.todayItems)) {
        localStorage.setItem(KOKPIT_BRIDGE_STORAGE_KEY, JSON.stringify(parsed));
        setKokpitData(parsed);
      }
      params.delete('kokpitSync');
      const nextUrl =
        window.location.pathname +
        (params.toString() ? `?${params.toString()}` : '') +
        window.location.hash;
      window.history.replaceState({}, '', nextUrl);
    } catch {
      // ignore invalid payload
    }
  }, []);

  const activePdfs = useMemo(
    () =>
      pdfs
        .filter((p) => !p.deleted)
        .sort((a, b) => (b.lastOpenedAt || b.clientUpdatedAt) - (a.lastOpenedAt || a.clientUpdatedAt)),
    [pdfs]
  );

  const subjects = useMemo(() => {
    const unique = new Set<string>();
    activePdfs.forEach((p) => unique.add(p.subject));
    return ['Tümü', ...Array.from(unique).sort((a, b) => a.localeCompare(b, 'tr'))];
  }, [activePdfs]);

  const recentLocalPdfs = useMemo(
    () => activePdfs.filter((p) => p.hasLocalFile).slice(0, 3),
    [activePdfs]
  );

  const activeTests = useMemo(
    () =>
      tests
        .filter((t) => !t.deleted)
        .sort((a, b) => b.clientUpdatedAt - a.clientUpdatedAt)
        .slice(0, 3),
    [tests]
  );

  const filteredPdfs = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr');
    return activePdfs.filter((p) => {
      if (typeFilter !== 'all' && p.pdfType !== typeFilter) return false;
      if (subjectFilter !== 'Tümü' && p.subject !== subjectFilter) return false;
      if (q) {
        const hay = `${p.title} ${p.subject}`.toLocaleLowerCase('tr');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [activePdfs, searchQuery, typeFilter, subjectFilter]);

  const getLatestAttemptForTest = (testId: string) =>
    attempts
      .filter((a) => !a.deleted && a.testId === testId)
      .sort((a, b) => b.completedAt - a.completedAt)[0];

  const liveTodayItems = kokpitTodayPlans ?? kokpitData?.todayItems ?? [];

  return (
    <div className="space-y-5 sm:space-y-8">
      {/* ALES + MEB-AGS Kokpit Entegre Köprüsü */}
      <section className="rounded-2xl border border-blue-200/80 bg-blue-50/50 p-4 dark:border-blue-900/50 dark:bg-blue-950/20">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <h2 className="text-xs font-bold tracking-wide text-blue-900 uppercase dark:text-blue-200">
              ALES + MEB-AGS Kokpit Senkronu
            </h2>
          </div>
          {onOpenKokpitJournal && (
            <button
              type="button"
              onClick={onOpenKokpitJournal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Send className="h-3 w-3" />
              <span>Gelişim &amp; Testlere Git</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
          ÇalışmaDefteri&apos;ndeki {activePdfs.length} PDF ve {attempts.filter((a) => !a.deleted).length} çözülen test sonucu otomatik olarak Kokpit Gelişim &amp; Testler ekranına işlenir.
        </p>
        {liveTodayItems.length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-blue-200/70 pt-2.5 dark:border-blue-900/40">
            <div className="text-[11px] font-semibold text-blue-900 dark:text-blue-200">
              Bugünün Kokpit Planı ({liveTodayItems.length} konu)
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {liveTodayItems.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-xl border border-blue-100 bg-white px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        item.completed ? 'text-emerald-600' : 'text-slate-300 dark:text-slate-600'
                      }`}
                    />
                    <span className={`truncate ${item.completed ? 'line-through opacity-60' : ''}`}>
                      {item.title}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[11px] text-slate-500">
                    {item.plannedMinutes} dk
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      {/* Kaldığın Yerden Devam Et */}
      <section aria-labelledby="resume-heading">
        <div className="mb-2.5 flex items-baseline justify-between gap-2 sm:mb-4">
          <h2 id="resume-heading" className="text-base font-bold text-slate-900 sm:text-xl dark:text-white">
            Kaldığın yerden devam et
          </h2>
          <span className="hidden text-xs text-slate-500 sm:inline dark:text-slate-400">
            Son açılan çalışma materyalleri
          </span>
        </div>

        {recentLocalPdfs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-5 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-600 sm:text-sm dark:text-slate-300">
              Henüz cihazınızda açık bir PDF bulunmuyor. Çalışmaya başlamak için ilk PDF dosyanızı ekleyin.
            </p>
            <button
              type="button"
              onClick={onOpenAddPdf}
              className="mt-3 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800 transition-colors sm:text-sm"
            >
              <FilePlus2 className="h-4 w-4" />
              <span>İlk PDF&apos;i Ekle</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:gap-4 md:grid-cols-2 lg:grid-cols-3">
            {recentLocalPdfs.map((pdf) => {
              const progressPct = Math.min(
                100,
                Math.max(1, Math.round((pdf.lastPage / Math.max(1, pdf.pageCount)) * 100))
              );
              return (
                <button
                  key={pdf.id}
                  type="button"
                  onClick={() => onOpenPdf(pdf, pdf.lastPage)}
                  className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition-colors hover:border-blue-400 sm:p-5 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 sm:text-xs dark:text-slate-400">
                      <span className="truncate">
                        {pdf.subject} · {pdf.pdfType === 'konu' ? 'Konu' : 'Soru Kitabı'}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-blue-700 dark:group-hover:text-blue-400" />
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-slate-900 sm:mt-2 sm:text-base dark:text-white line-clamp-1 sm:line-clamp-2">
                      {pdf.title}
                    </h3>
                  </div>

                  <div className="mt-2.5 sm:mt-4">
                    <div className="flex items-center justify-between text-[11px] text-slate-600 sm:text-xs dark:text-slate-300 tabular-nums">
                      <span>Sayfa {pdf.lastPage} / {pdf.pageCount}</span>
                      <span className="font-mono">%{progressPct}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-blue-700 dark:bg-blue-500"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Recent Tests Strip */}
        {activeTests.length > 0 && (
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:mt-4 sm:gap-3 md:grid-cols-3">
            {activeTests.map((t) => {
              const parentPdf = activePdfs.find((p) => p.id === t.pdfId);
              if (!parentPdf) return null;
              const lastAttempt = getLatestAttemptForTest(t.id);
              const isConfirming = confirmDeleteTestId === t.id;
              return (
                <div
                  key={t.id}
                  className="flex min-h-[56px] items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 transition-colors hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-500"
                >
                  {isConfirming ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-medium text-red-700 dark:text-red-300">
                        Testi sil?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTestId(null)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteTestId(null);
                            onDeleteTest?.(t);
                          }}
                          className="rounded-lg bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700"
                        >
                          Sil
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          parentPdf.hasLocalFile
                            ? onOpenPdf(parentPdf, t.startPage, t.id)
                            : onAttachMissingFile(parentPdf)
                        }
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <ListChecks className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium text-slate-900 dark:text-white">
                            {t.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                            {t.subject} · Soru {t.startQuestion}–{t.endQuestion}
                            {lastAttempt ? ` · Son net: ${lastAttempt.netScore}` : ''}
                          </p>
                        </div>
                      </button>
                      {onDeleteTest && (
                        <button
                          type="button"
                          aria-label={`'${t.title}' testini sil`}
                          onClick={() => setConfirmDeleteTestId(t.id)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Kütüphane */}
      <section aria-labelledby="library-heading" className="space-y-3 sm:space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 id="library-heading" className="text-base font-bold text-slate-900 sm:text-xl dark:text-white">
              Kütüphane
            </h2>
            <p className="text-[11px] text-slate-500 sm:text-xs dark:text-slate-400 tabular-nums">
              {activePdfs.length} kaynak · Cihazda saklanır
            </p>
          </div>

          <div
            role="group"
            aria-label="PDF türü filtresi"
            className="flex shrink-0 items-center gap-0.5 rounded-xl bg-slate-200/70 p-0.5 sm:gap-1 sm:p-1 dark:bg-slate-800"
          >
            {(
              [
                { id: 'all', label: 'Tümü' },
                { id: 'konu', label: 'Konu' },
                { id: 'soru', label: 'Soru' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`h-8 rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:min-h-[34px] sm:px-3 ${
                  typeFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Compact Search & Subject Filter Row */}
        <div className="grid grid-cols-12 gap-2 sm:gap-3">
          <div className="relative col-span-7 sm:col-span-8">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400 sm:left-3.5 sm:h-4 sm:w-4" />
            <label htmlFor="library-search" className="sr-only">
              PDF ara
            </label>
            <input
              id="library-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kitap veya ders ara..."
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none sm:min-h-[44px] sm:pl-10 sm:pr-4 sm:text-sm dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            />
          </div>

          <div className="col-span-5 sm:col-span-4">
            <label htmlFor="subject-filter" className="sr-only">
              Ders filtresi
            </label>
            <select
              id="subject-filter"
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:min-h-[44px] sm:px-3.5 sm:text-sm dark:border-slate-800 dark:bg-slate-900 dark:text-white"
            >
              {subjects.map((sub) => (
                <option key={sub} value={sub}>
                  {sub === 'Tümü' ? 'Tüm Dersler' : sub}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Compact Single-Row PDF List */}
        {filteredPdfs.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center dark:border-slate-800 dark:bg-slate-900">
            <p className="text-xs text-slate-600 sm:text-sm dark:text-slate-300">
              Aramanıza uygun PDF bulunamadı.
            </p>
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white divide-y divide-slate-200 dark:border-slate-800 dark:bg-slate-900 dark:divide-slate-800">
            {filteredPdfs.map((pdf) => {
              const isMissingLocally = !pdf.hasLocalFile;
              return (
                <div
                  key={pdf.id}
                  className="flex items-center justify-between gap-2.5 p-3 sm:gap-4 sm:p-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl sm:h-11 sm:w-11 ${
                        isMissingLocally
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : pdf.pdfType === 'konu'
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {pdf.pdfType === 'konu' ? (
                        <BookOpen className="h-4 w-4 sm:h-5 sm:w-5" />
                      ) : (
                        <FileText className="h-4 w-4 sm:h-5 sm:w-5" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="truncate text-sm font-semibold text-slate-900 sm:text-base dark:text-white">
                        {pdf.title}
                      </h3>
                      <p className="mt-0.5 truncate text-[11px] text-slate-500 sm:text-xs dark:text-slate-400 tabular-nums">
                        {pdf.subject} · S.{pdf.lastPage}/{pdf.pageCount}
                        {isMissingLocally ? ' · Dosya yok' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                    {isMissingLocally ? (
                      <button
                        type="button"
                        onClick={() => onAttachMissingFile(pdf)}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors whitespace-nowrap sm:min-h-[42px] sm:px-4 sm:text-sm dark:border-amber-800 dark:bg-amber-950/70 dark:text-amber-200"
                      >
                        <FilePlus2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Ekle</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenPdf(pdf, pdf.lastPage)}
                        className="inline-flex h-9 items-center rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap sm:min-h-[42px] sm:px-4 sm:text-sm dark:bg-blue-600 dark:hover:bg-blue-500"
                      >
                        <span>Aç</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`'${pdf.title}' kaynağını sil`}
                      onClick={() => onDeletePdf(pdf)}
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors sm:h-10 sm:w-10 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
