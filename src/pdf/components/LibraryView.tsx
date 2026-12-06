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
    <div className="space-y-6">
      {/* Koç Programı Senkronu */}
      <section className="coach-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <h3 className="text-xs font-semibold text-[var(--ink)]">
              Koç Programı Senkronu
            </h3>
          </div>
          {onOpenKokpitJournal && (
            <button
              type="button"
              onClick={onOpenKokpitJournal}
              className="btn-tactile inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-1 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
            >
              <Send className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
              <span>Performansa Git</span>
              <ExternalLink className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
            </button>
          )}
        </div>
        <p className="mt-1.5 text-xs text-[var(--muted)]">
          Kitaplığındaki{' '}
          <strong className="font-mono-tech tabular-nums text-[var(--ink)]">{activePdfs.length}</strong> PDF ve{' '}
          <strong className="font-mono-tech tabular-nums text-[var(--sage)]">
            {attempts.filter((a) => !a.deleted).length}
          </strong>{' '}
          çözülen test sonucu otomatik olarak Performans ekranına işlenir.
        </p>
        {liveTodayItems.length > 0 && (
          <div className="mt-3 space-y-1.5 border-t border-[var(--line)] pt-2.5">
            <div className="text-[11px] font-semibold text-[var(--muted)]">
              Bugünün Programı ({liveTodayItems.length} görev)
            </div>
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {liveTodayItems.map((item, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 py-1.5 text-xs"
                >
                  <span className="flex min-w-0 items-center gap-1.5 font-medium text-[var(--ink)]">
                    <CheckCircle2
                      className={`h-3.5 w-3.5 shrink-0 ${
                        item.completed ? 'text-[var(--sage)]' : 'text-[var(--line-strong)]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className={`truncate ${item.completed ? 'line-through opacity-60' : ''}`}>
                      {item.title}
                    </span>
                  </span>
                  <span className="font-mono-tech tabular-nums shrink-0 text-[11px] text-[var(--muted)]">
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
        <div className="mb-3 flex items-baseline justify-between gap-2">
          <h3 id="resume-heading" className="font-editorial text-lg font-semibold text-[var(--ink)]">
            Kaldığın yerden devam et
          </h3>
          <span className="hidden text-xs text-[var(--muted)] sm:inline">
            Son açılan çalışma materyalleri
          </span>
        </div>

        {recentLocalPdfs.length === 0 ? (
          <div className="coach-card p-6 text-center">
            <p className="text-xs text-[var(--muted)] sm:text-sm">
              Henüz cihazında açık bir PDF bulunmuyor. Çalışmaya başlamak için ilk PDF dosyanı ekle.
            </p>
            <button
              type="button"
              onClick={onOpenAddPdf}
              className="btn-primary mt-3.5 inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-xs font-semibold sm:text-sm"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              <span>İlk PDF&apos;i Ekle</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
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
                  className="coach-card coach-card-interactive btn-tactile group flex flex-col justify-between p-4 text-left"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                      <span className="truncate">
                        {pdf.subject} · {pdf.pdfType === 'konu' ? 'Konu' : 'Soru Kitabı'}
                      </span>
                      <ArrowRight
                        className="h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]"
                        aria-hidden="true"
                      />
                    </div>
                    <h4 className="mt-1.5 text-sm font-semibold text-[var(--ink)] line-clamp-1 sm:line-clamp-2">
                      {pdf.title}
                    </h4>
                  </div>

                  <div className="mt-3.5">
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)] tabular-nums">
                      <span>
                        Sayfa {pdf.lastPage} / {pdf.pageCount}
                      </span>
                      <span className="font-mono-tech font-semibold text-[var(--ink)]">
                        %{progressPct}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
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
          <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-3">
            {activeTests.map((t) => {
              const parentPdf = activePdfs.find((p) => p.id === t.pdfId);
              if (!parentPdf) return null;
              const lastAttempt = getLatestAttemptForTest(t.id);
              const isConfirming = confirmDeleteTestId === t.id;
              return (
                <div
                  key={t.id}
                  className="coach-card coach-card-interactive flex min-h-[56px] items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  {isConfirming ? (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--danger)]">
                        Testi sil?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTestId(null)}
                          className="btn-tactile rounded-md border border-[var(--line-strong)] px-2.5 py-1 text-xs font-medium text-[var(--muted)]"
                        >
                          Vazgeç
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteTestId(null);
                            onDeleteTest?.(t);
                          }}
                          className="btn-tactile rounded-md bg-[var(--danger)] px-2.5 py-1 text-xs font-semibold text-white"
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
                        <ListChecks className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--ink)] sm:text-[13px]">
                            {t.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--muted)] tabular-nums">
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
                          className="btn-tactile inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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

      {/* Kitaplık */}
      <section aria-labelledby="library-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="library-heading" className="font-editorial text-lg font-semibold text-[var(--ink)]">
              Kitaplık
            </h3>
            <p className="text-[11px] text-[var(--muted)] tabular-nums sm:text-xs">
              {activePdfs.length} kaynak · Cihazda saklanır
            </p>
          </div>

          <div
            role="group"
            aria-label="PDF türü filtresi"
            className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[var(--line)] bg-[var(--card)] p-0.5"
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
                className={`btn-tactile h-8 rounded-md px-2.5 text-xs font-semibold whitespace-nowrap sm:px-3 ${
                  typeFilter === tab.id
                    ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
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
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)] sm:left-3.5 sm:h-4 sm:w-4"
              aria-hidden="true"
            />
            <label htmlFor="library-search" className="sr-only">
              PDF ara
            </label>
            <input
              id="library-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Kitap veya ders ara..."
              className="h-10 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] pl-8 pr-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] outline-none focus:border-[var(--accent)] sm:pl-10 sm:pr-4"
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
              className="h-10 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] sm:px-3.5"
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
          <div className="coach-card p-8 text-center">
            <p className="text-xs text-[var(--muted)] sm:text-sm">
              Aramana uygun PDF bulunamadı.
            </p>
          </div>
        ) : (
          <div className="coach-card divide-y divide-[var(--line)] overflow-hidden">
            {filteredPdfs.map((pdf) => {
              const isMissingLocally = !pdf.hasLocalFile;
              return (
                <div
                  key={pdf.id}
                  className="flex items-center justify-between gap-2.5 p-3 transition-colors hover:bg-[var(--surface)] sm:gap-4 sm:p-4"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5 sm:gap-3.5">
                    <div
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg sm:h-10 sm:w-10 ${
                        isMissingLocally
                          ? 'bg-[var(--amber-soft)] text-[var(--amber)]'
                          : pdf.pdfType === 'konu'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'bg-[var(--bg)] text-[var(--ink)]'
                      }`}
                    >
                      {pdf.pdfType === 'konu' ? (
                        <BookOpen className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <FileText className="h-4 w-4" aria-hidden="true" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h4 className="truncate text-sm font-semibold text-[var(--ink)]">
                        {pdf.title}
                      </h4>
                      <p className="mt-0.5 truncate text-[11px] text-[var(--muted)] tabular-nums sm:text-xs">
                        {pdf.subject} · S.{pdf.lastPage}/{pdf.pageCount}
                        {isMissingLocally ? ' · Dosya yok' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {isMissingLocally ? (
                      <button
                        type="button"
                        onClick={() => onAttachMissingFile(pdf)}
                        className="btn-tactile inline-flex h-9 items-center gap-1.5 rounded-lg border border-[var(--amber)]/35 bg-[var(--amber-soft)] px-3 text-xs font-semibold text-[var(--amber)] whitespace-nowrap"
                      >
                        <FilePlus2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Ekle</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onOpenPdf(pdf, pdf.lastPage)}
                        className="btn-primary inline-flex h-9 items-center px-3.5 text-xs font-semibold whitespace-nowrap"
                      >
                        <span>Aç</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label={`'${pdf.title}' kaynağını sil`}
                      onClick={() => onDeletePdf(pdf)}
                      className="btn-tactile inline-flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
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
