import React, { useMemo } from 'react';
import type { PdfMeta, StudyDay, TestAttempt } from '../types/models';
import {
  formatDurationTurkish,
  getDateKey,
  getLastNDaysKeys,
} from '../utils/studyLogic';

interface StatsViewProps {
  studyDays: StudyDay[];
  attempts: TestAttempt[];
  pdfs: PdfMeta[];
  dailyGoalMinutes: number;
}

const SHORT_DAYS_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

export const StatsView: React.FC<StatsViewProps> = ({
  studyDays,
  attempts,
  pdfs,
  dailyGoalMinutes,
}) => {
  const todayKey = getDateKey(new Date());
  const last7Keys = useMemo(() => getLastNDaysKeys(7, new Date()), []);

  const dayMap = useMemo(() => {
    const m = new Map<string, StudyDay>();
    studyDays
      .filter((d) => !d.deleted)
      .forEach((d) => m.set(d.dateKey, d));
    return m;
  }, [studyDays]);

  const todaySeconds = dayMap.get(todayKey)?.totalSeconds ?? 0;
  const todayQuestions = dayMap.get(todayKey)?.questionsSolved ?? 0;

  const weeklySeries = useMemo(() => {
    return last7Keys.map((key) => {
      const [y, mo, da] = key.split('-').map(Number);
      const dt = new Date(y, mo - 1, da);
      const rec = dayMap.get(key);
      return {
        dateKey: key,
        label: SHORT_DAYS_TR[dt.getDay()],
        seconds: rec?.totalSeconds ?? 0,
        minutes: Math.round((rec?.totalSeconds ?? 0) / 60),
        questions: rec?.questionsSolved ?? 0,
      };
    });
  }, [last7Keys, dayMap]);

  const weeklyTotalSeconds = weeklySeries.reduce((sum, d) => sum + d.seconds, 0);
  const weeklyQuestions = weeklySeries.reduce((sum, d) => sum + d.questions, 0);
  const maxDailyMinutes = Math.max(30, ...weeklySeries.map((d) => d.minutes));

  const sortedAttempts = useMemo(
    () =>
      attempts
        .filter((a) => !a.deleted)
        .sort((a, b) => a.completedAt - b.completedAt)
        .slice(-10),
    [attempts]
  );

  const avgNet = useMemo(() => {
    if (sortedAttempts.length === 0) return null;
    const sum = sortedAttempts.reduce((acc, a) => acc + a.netScore, 0);
    return Math.round((sum / sortedAttempts.length) * 100) / 100;
  }, [sortedAttempts]);

  // Subject breakdown across last 7 days
  const subjectBreakdown = useMemo(() => {
    const totals: Record<string, number> = {};
    last7Keys.forEach((key) => {
      const rec = dayMap.get(key);
      if (!rec) return;
      Object.entries(rec.bySubject || {}).forEach(([sub, sec]) => {
        totals[sub] = (totals[sub] ?? 0) + sec;
      });
    });
    return Object.entries(totals)
      .map(([subject, seconds]) => ({ subject, seconds }))
      .sort((a, b) => b.seconds - a.seconds);
  }, [last7Keys, dayMap]);

  // PDF breakdown across last 7 days
  const pdfBreakdown = useMemo(() => {
    const totals: Record<string, number> = {};
    last7Keys.forEach((key) => {
      const rec = dayMap.get(key);
      if (!rec) return;
      Object.entries(rec.byPdf || {}).forEach(([pdfId, sec]) => {
        totals[pdfId] = (totals[pdfId] ?? 0) + sec;
      });
    });
    return Object.entries(totals)
      .map(([pdfId, seconds]) => {
        const meta = pdfs.find((p) => p.id === pdfId);
        return {
          pdfId,
          title: meta?.title ?? 'Silinmiş PDF',
          subject: meta?.subject ?? 'Genel',
          seconds,
        };
      })
      .sort((a, b) => b.seconds - a.seconds);
  }, [last7Keys, dayMap, pdfs]);

  const goalProgressPct = Math.min(
    100,
    Math.round((todaySeconds / Math.max(60, dailyGoalMinutes * 60)) * 100)
  );

  // Net chart SVG coordinates
  const netPoints = useMemo(() => {
    if (sortedAttempts.length === 0) return [];
    const maxVal = Math.max(10, ...sortedAttempts.map((a) => a.netScore));
    const minVal = Math.min(0, ...sortedAttempts.map((a) => a.netScore));
    const span = Math.max(1, maxVal - minVal);
    return sortedAttempts.map((a, idx) => {
      const x =
        sortedAttempts.length === 1
          ? 200
          : 28 + (idx / (sortedAttempts.length - 1)) * 344;
      const y = 128 - ((a.netScore - minVal) / span) * 100;
      return { x, y, net: a.netScore, subject: a.subject };
    });
  }, [sortedAttempts]);

  const branchNetBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { count: number; totalNet: number; bestNet: number; correct: number; wrong: number; blank: number }
    >();
    for (const att of sortedAttempts) {
      const subj = att.subject || 'Genel';
      const cur = map.get(subj) ?? {
        count: 0,
        totalNet: 0,
        bestNet: -Infinity,
        correct: 0,
        wrong: 0,
        blank: 0,
      };
      cur.count += 1;
      cur.totalNet += att.netScore;
      if (att.netScore > cur.bestNet) cur.bestNet = att.netScore;
      cur.correct += att.correctCount;
      cur.wrong += att.wrongCount;
      cur.blank += att.blankCount;
      map.set(subj, cur);
    }
    return Array.from(map.entries())
      .map(([subject, s]) => ({
        subject,
        count: s.count,
        avgNet: Math.round((s.totalNet / s.count) * 100) / 100,
        bestNet: Math.round(s.bestNet * 100) / 100,
        correct: s.correct,
        wrong: s.wrong,
        blank: s.blank,
      }))
      .sort((a, b) => b.count - a.count);
  }, [sortedAttempts]);

  return (
    <div className="space-y-8">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Çalışma Takibi
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          PDF okurken süre otomatik işler; uygulama arka plandayken veya 3 dakika hareketsiz kalınca durur.
        </p>
      </div>

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Bugünkü Süre</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatDurationTurkish(todaySeconds)}
          </p>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-blue-700 dark:bg-blue-500"
              style={{ width: `${goalProgressPct}%` }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
            Günlük hedef: {dailyGoalMinutes} dk (%{goalProgressPct})
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Haftalık Toplam</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {formatDurationTurkish(weeklyTotalSeconds)}
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Son 7 gün toplamı
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Çözülen Soru (7 Gün)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
            {weeklyQuestions}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Bugün: {todayQuestions} soru
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Ortalama Net</p>
          <p className="mt-2 font-mono text-2xl font-bold text-blue-700 tabular-nums dark:text-blue-400">
            {avgNet !== null ? avgNet : '—'}
          </p>
          <p className="mt-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            Son {sortedAttempts.length} test denemesi
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 7-Day Study Duration Bar Chart */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Günlük Çalışma Süresi (dk)
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Son 7 günün dakika bazlı dağılımı
          </p>

          <div className="mt-5 grid h-48 grid-cols-7 items-end gap-2.5 pt-4">
            {weeklySeries.map((day) => {
              const heightPct = Math.max(4, Math.round((day.minutes / maxDailyMinutes) * 100));
              const isToday = day.dateKey === todayKey;
              return (
                <div key={day.dateKey} className="flex h-full flex-col items-center justify-end gap-1.5">
                  <span className="font-mono text-[11px] text-slate-600 tabular-nums dark:text-slate-300">
                    {day.minutes}
                  </span>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className={`w-full rounded-t-lg transition-all ${
                        isToday
                          ? 'bg-blue-700 dark:bg-blue-500'
                          : 'bg-slate-300 dark:bg-slate-700'
                      }`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </div>
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Net Progression Chart */}
        <section className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Net Değişimi
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tamamlanan test denemelerine göre net grafiği
          </p>

          {netPoints.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              Henüz tamamlanmış test denemesi yok.
            </div>
          ) : (
            <div className="mt-5">
              <svg viewBox="0 0 400 156" className="h-48 w-full" role="img" aria-label="Net değişim grafiği">
                <line x1="20" y1="28" x2="380" y2="28" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="4 4" />
                <line x1="20" y1="78" x2="380" y2="78" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="4 4" />
                <line x1="20" y1="128" x2="380" y2="128" className="stroke-slate-200 dark:stroke-slate-800" />
                {netPoints.length > 1 && (
                  <polyline
                    fill="none"
                    className="stroke-blue-700 dark:stroke-blue-400"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={netPoints.map((p) => `${p.x},${p.y}`).join(' ')}
                  />
                )}
                {netPoints.map((p, idx) => (
                  <g key={idx}>
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r="5"
                      className="fill-blue-700 stroke-white dark:fill-blue-400 dark:stroke-slate-900"
                      strokeWidth="2"
                    />
                    <text
                      x={p.x}
                      y={Math.max(16, p.y - 11)}
                      textAnchor="middle"
                      className="fill-slate-700 font-mono text-[11px] font-semibold dark:fill-slate-200"
                    >
                      {p.net}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          )}
        </section>
      </div>

      {/* Subject & PDF Breakdown Tables */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Ders Bazlı Süre (Son 7 Gün)
            </h3>
          </div>
          {subjectBreakdown.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Henüz kayıtlı çalışma süresi yok.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {subjectBreakdown.map((row) => {
                const pct =
                  weeklyTotalSeconds > 0
                    ? Math.round((row.seconds / weeklyTotalSeconds) * 100)
                    : 0;
                return (
                  <div key={row.subject} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                    <span className="font-medium text-slate-800 dark:text-slate-100">
                      {row.subject}
                    </span>
                    <span className="font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
                      {formatDurationTurkish(row.seconds)} · %{pct}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              PDF Bazlı Süre (Son 7 Gün)
            </h3>
          </div>
          {pdfBreakdown.length === 0 ? (
            <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
              Henüz kayıtlı PDF süresi yok.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {pdfBreakdown.map((row) => (
                <div key={row.pdfId} className="flex items-center justify-between gap-4 px-5 py-3.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800 dark:text-slate-100">
                      {row.title}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{row.subject}</p>
                  </div>
                  <span className="shrink-0 font-mono text-xs text-slate-600 tabular-nums dark:text-slate-300">
                    {formatDurationTurkish(row.seconds)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Branş Bazlı PDF Net Özeti */}
      {branchNetBreakdown.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Branş Bazlı PDF Net Özeti
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {branchNetBreakdown.map((row) => (
              <div
                key={row.subject}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    {row.subject}
                  </span>
                  <span className="shrink-0 rounded-md bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    {row.count} test
                  </span>
                </div>
                <div className="mt-2 flex items-baseline justify-between">
                  <span className="font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-white">
                    {row.avgNet}{' '}
                    <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                      ort. net
                    </span>
                  </span>
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    En iyi: {row.bestNet}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  {row.correct}D · {row.wrong}Y · {row.blank}B
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
