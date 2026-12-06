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
    <div className="rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-3 py-2.5 text-xs shadow-sm dark:border-[#362f28] dark:bg-[#1f1a17]">
      <div className="font-semibold text-[#231f1b] dark:text-[#f4ede3]">{point.topicTitle}</div>
      <div className="mt-0.5 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
        {point.shortDate} · {point.subjectName}
      </div>
      <div className="font-mono-tech tabular-nums mt-2 flex items-center gap-3 text-xs">
        <span className="font-bold text-[#b84a27] dark:text-[#e07a52]">
          {metric === 'accuracy' ? `%${point.accuracy} başarı` : `${point.net} net`}
        </span>
        <span className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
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
  const strokeColor = isDark ? '#e07a52' : '#b84a27';
  const gridColor = isDark ? '#302923' : '#ece3d3';
  const axisColor = isDark ? '#9e9283' : '#7b7063';
  const dotFill = isDark ? '#1f1a17' : '#fffdf8';

  const activeDelta = metric === 'accuracy' ? summary.accuracyDelta : summary.netDelta;
  const activeAverage = metric === 'accuracy' ? summary.averageAccuracy : summary.averageNet;

  return (
    <section
      data-testid="test-trend-chart-section"
      className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-editorial text-base font-semibold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
            Son Test Sonuçları Gelişimi
          </h3>
          {summary.count > 0 ? (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6c6358] dark:text-[#a69b8d]">
              <span className="font-mono-tech tabular-nums">Son {summary.count} test</span>
              <span aria-hidden="true">·</span>
              <span>
                Ortalama{' '}
                <strong className="font-mono-tech tabular-nums font-semibold text-[#231f1b] dark:text-[#f4ede3]">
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
                        ? 'text-[#2d6a4f] dark:text-[#52b788]'
                        : activeDelta < 0
                        ? 'text-[#b84a27] dark:text-[#e07a52]'
                        : 'text-[#6c6358] dark:text-[#a69b8d]'
                    }`}
                  >
                    {activeDelta > 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : activeDelta < 0 ? (
                      <TrendingDown className="h-3.5 w-3.5" />
                    ) : (
                      <Minus className="h-3.5 w-3.5" />
                    )}
                    {activeDelta > 0 ? '+' : ''}
                    {metric === 'accuracy' ? `${activeDelta}%` : `${activeDelta} net`}
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">
              Girdiğin konu testleri burada kronolojik çizgi grafikle takip edilir.
            </p>
          )}
        </div>

        <div className="inline-flex rounded-xl bg-[#f1eadc] p-0.5 dark:bg-[#171310]">
          <button
            type="button"
            onClick={() => setMetric('accuracy')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              metric === 'accuracy'
                ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
            }`}
          >
            Başarı (%)
          </button>
          <button
            type="button"
            onClick={() => setMetric('net')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              metric === 'net'
                ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
            }`}
          >
            Net
          </button>
        </div>
      </div>

      {points.length === 0 ? (
        <div className="mt-4 flex min-h-[190px] flex-col items-center justify-center rounded-xl border border-dashed border-[#d7cab6] px-4 py-8 text-center dark:border-[#3c332b]">
          <p className="max-w-sm text-xs text-[#6c6358] dark:text-[#a69b8d]">
            Henüz kayıtlı test sonucun yok. İlk konu testini kaydettiğinde başarı ve net gelişim eğrin otomatik çizilecek.
          </p>
          {onRequestAddTest && (
            <button
              type="button"
              onClick={onRequestAddTest}
              className="mt-3.5 inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
            >
              <Plus className="h-3.5 w-3.5" />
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
            <p className="mt-2 text-center text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
              Trend çizgisini görmek için en az bir test sonucu daha ekle.
            </p>
          )}
        </div>
      )}
    </section>
  );
};
