import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, TrendingDown, Minus, Plus } from 'lucide-react';
import {
  CurriculumSubject,
  CurriculumTopic,
  ThemeMode,
  TopicTestRecord,
} from '../types';
import {
  buildTestTrendSeries,
  summarizeTestTrend,
  TestTrendPoint,
} from '../utils/testChartData';

interface TestTrendChartProps {
  testRecords: TopicTestRecord[];
  topicMap: Map<string, CurriculumTopic>;
  subjectMap: Map<string, CurriculumSubject>;
  theme: ThemeMode;
  onRequestAddTest?: () => void;
}

type ChartMetric = 'accuracy' | 'net';

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: TestTrendPoint }>;
  metric: ChartMetric;
}

const MinimalTooltip: React.FC<CustomTooltipProps> = ({ active, payload, metric }) => {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;

  return (
    <div className="coach-card px-3 py-2.5 text-xs">
      <div className="font-semibold text-[var(--ink)]">{point.topicTitle}</div>
      <div className="mt-0.5 text-[11px] text-[var(--muted)]">
        {point.shortDate} · {point.subjectName}
      </div>
      <div className="font-mono-tech tabular-nums mt-2 flex items-center gap-3 text-xs">
        <span className="font-semibold text-[var(--accent)]">
          {metric === 'accuracy' ? `%${point.accuracy} başarı` : `${point.net} net`}
        </span>
        <span className="text-[11px] text-[var(--muted)]">
          {point.correct}D · {point.wrong}Y · {point.blank}B
        </span>
      </div>
    </div>
  );
};

export const TestTrendChart: React.FC<TestTrendChartProps> = ({
  testRecords,
  topicMap,
  subjectMap,
  theme,
  onRequestAddTest,
}) => {
  const [metric, setMetric] = useState<ChartMetric>('accuracy');

  const points = useMemo(
    () => buildTestTrendSeries(testRecords, topicMap, subjectMap, 14),
    [testRecords, topicMap, subjectMap]
  );

  const summary = useMemo(() => summarizeTestTrend(points), [points]);

  const isDark = theme === 'dark';
  const strokeColor = isDark ? '#a0efc0' : '#16a34a';
  const gridColor = isDark ? '#262629' : '#e7e9e6';
  const axisColor = isDark ? '#8c8c92' : '#686d68';
  const dotFill = isDark ? '#151517' : '#ffffff';

  const activeDelta = metric === 'accuracy' ? summary.accuracyDelta : summary.netDelta;
  const activeAverage = metric === 'accuracy' ? summary.averageAccuracy : summary.averageNet;

  return (
    <section
      data-testid="test-trend-chart-section"
      className="coach-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-editorial text-base font-semibold tracking-tight text-[var(--ink)]">
            Son Test Sonuçları Gelişimi
          </h3>
          {summary.count > 0 ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span className="font-mono-tech tabular-nums">Son {summary.count} test</span>
              <span aria-hidden="true">·</span>
              <span>
                Ortalama{' '}
                <strong className="font-mono-tech tabular-nums font-semibold text-[var(--ink)]">
                  {metric === 'accuracy'
                    ? `%${summary.averageAccuracy}`
                    : `${summary.averageNet} net`}
                </strong>
              </span>
              {activeDelta !== null && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`font-mono-tech tabular-nums inline-flex items-center gap-1 font-semibold ${
                      activeDelta > 0
                        ? 'text-[var(--sage)]'
                        : activeDelta < 0
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--muted)]'
                    }`}
                  >
                    {activeDelta > 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : activeDelta < 0 ? (
                      <TrendingDown className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {activeDelta > 0 ? '+' : ''}
                    {metric === 'accuracy' ? `${activeDelta}%` : `${activeDelta} net`}
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[var(--muted)]">
              Girdiğin konu testleri ve PDF denemeleri burada kronolojik çizgi grafikle takip edilir.
            </p>
          )}
        </div>

        <div className="inline-flex rounded-lg bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => setMetric('accuracy')}
            className={`btn-tactile rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
              metric === 'accuracy'
                ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Başarı (%)
          </button>
          <button
            type="button"
            onClick={() => setMetric('net')}
            className={`btn-tactile rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
              metric === 'net'
                ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            Net
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="mt-4 flex min-h-[180px] flex-col items-center justify-center rounded-xl border border-dashed border-[var(--line-strong)] px-4 py-8 text-center">
          <p className="max-w-sm text-xs text-[var(--muted)]">
            Henüz kayıtlı test sonucun yok. İlk konu testini kaydettiğinde başarı ve net gelişim eğrin otomatik çizilecek.
          </p>
          {onRequestAddTest && (
            <button
              type="button"
              onClick={onRequestAddTest}
              className="btn-primary mt-3.5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              İlk Test Sonucunu Gir
            </button>
          )}
        </div>
      ) : (
        <div className="mt-4">
          <div className="h-[220px] w-full" data-testid="recharts-line-wrapper">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={points} margin={{ top: 10, right: 14, left: -14, bottom: 2 }}>
                <CartesianGrid stroke={gridColor} strokeDasharray="3 4" vertical={false} />
                <XAxis
                  dataKey="shortDate"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  domain={metric === 'accuracy' ? [0, 100] : ['auto', 'auto']}
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (metric === 'accuracy' ? `%${v}` : String(v))}
                />
                {activeAverage !== null && (
                  <ReferenceLine
                    y={activeAverage}
                    stroke={axisColor}
                    strokeDasharray="4 4"
                    strokeOpacity={0.55}
                  />
                )}
                <Tooltip
                  content={<MinimalTooltip metric={metric} />}
                  cursor={{ stroke: strokeColor, strokeWidth: 1, strokeDasharray: '3 3' }}
                />
                <Line
                  type="monotone"
                  dataKey={metric}
                  stroke={strokeColor}
                  strokeWidth={2.25}
                  dot={{ r: 3.5, fill: dotFill, stroke: strokeColor, strokeWidth: 2 }}
                  activeDot={{ r: 5.5, fill: strokeColor, stroke: dotFill, strokeWidth: 2 }}
                  isAnimationActive={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>

          {points.length === 1 && (
            <p className="mt-2 text-center text-[11px] text-[var(--muted)]">
              Trend çizgisini görmek için en az bir test sonucu daha ekle.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
