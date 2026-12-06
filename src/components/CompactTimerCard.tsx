import React, { useMemo, useState } from 'react';
import {
  Coffee,
  Flag,
  Flame,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Square,
  Timer,
} from 'lucide-react';
import {
  ActiveTimerState,
  CurriculumData,
  ExamPool,
  PomodoroPhase,
  StudyLogEntry,
  TimerMode,
  TopicProgress,
} from '../types';
import { formatDuration, formatStopwatch } from '../utils/dateUtils';

interface CompactTimerCardProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  oabtEnabled: boolean;
  timer: ActiveTimerState;
  elapsedSeconds: number;
  onSetMode: (mode: TimerMode) => void;
  onSetPomodoroPreset: (workMinutes: number, breakMinutes: number) => void;
  onSwitchPomodoroPhase: (nextPhase: PomodoroPhase, incrementCycle?: boolean) => void;
  onStartTimer: (topicId: string, mode?: TimerMode) => void;
  onPauseTimer: () => void;
  onResumeTimer: () => void;
  onAddLap: (label?: string) => void;
  onFinishTimer: (desc: string, evaluation: StudyLogEntry['evaluation']) => void;
  onDiscardTimer: () => void;
  onOpen3DStudio: () => void;
}

const POMODORO_PRESETS = [
  { label: '25/5', work: 25, brk: 5 },
  { label: '40/10', work: 40, brk: 10 },
  { label: '50/10', work: 50, brk: 10 },
];

export const CompactTimerCard: React.FC<CompactTimerCardProps> = ({
  curriculum,
  progressMap,
  oabtEnabled,
  timer,
  elapsedSeconds,
  onSetMode,
  onSetPomodoroPreset,
  onSwitchPomodoroPhase,
  onStartTimer,
  onPauseTimer,
  onResumeTimer,
  onAddLap,
  onFinishTimer,
  onDiscardTimer,
  onOpen3DStudio,
}) => {
  const [pool, setPool] = useState<ExamPool>('common');
  const [selectedTopicId, setSelectedTopicId] = useState<string>(timer.topicId ?? '');
  const [finishDesc, setFinishDesc] = useState('');
  const [finishEval, setFinishEval] = useState<StudyLogEntry['evaluation']>('Verimli');

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt),
    [curriculum.subjects, oabtEnabled]
  );

  const visibleTopics = useMemo(
    () =>
      curriculum.topics.filter(
        (t) => t.pool === pool && visibleSubjects.some((s) => s.id === t.subjectId)
      ),
    [curriculum.topics, pool, visibleSubjects]
  );

  const effectiveTopicId = useMemo(() => {
    if (visibleTopics.some((t) => t.id === selectedTopicId)) return selectedTopicId;
    return visibleTopics[0]?.id ?? '';
  }, [visibleTopics, selectedTopicId]);

  const activeTopic = timer.topicId
    ? curriculum.topics.find((t) => t.id === timer.topicId) ?? null
    : null;

  const hasSession = Boolean(timer.topicId);
  const targetPomoSeconds =
    (timer.pomodoroPhase === 'work' ? timer.pomodoroWorkMinutes : timer.pomodoroBreakMinutes) * 60;
  const pomoRemaining = hasSession
    ? Math.max(0, targetPomoSeconds - elapsedSeconds)
    : timer.pomodoroWorkMinutes * 60;
  const pomoRatio =
    hasSession && targetPomoSeconds > 0 ? Math.min(1, elapsedSeconds / targetPomoSeconds) : 0;

  const displayTime =
    timer.mode === 'pomodoro'
      ? formatStopwatch(pomoRemaining)
      : formatStopwatch(hasSession ? elapsedSeconds : 0);

  return (
    <section className="coach-card overflow-hidden">
      {/* Header Row: Mode Switch + 3D Owl Studio Trigger */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="inline-flex rounded-lg bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => !hasSession && onSetMode('stopwatch')}
            disabled={hasSession && timer.mode !== 'stopwatch'}
            className={`btn-tactile inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45 ${
              timer.mode === 'stopwatch'
                ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Timer className="h-3 w-3" aria-hidden="true" />
            Kronometre
          </button>
          <button
            type="button"
            onClick={() => !hasSession && onSetMode('pomodoro')}
            disabled={hasSession && timer.mode !== 'pomodoro'}
            className={`btn-tactile inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-45 ${
              timer.mode === 'pomodoro'
                ? 'bg-[var(--card)] text-[var(--ink)] border border-[var(--line)]'
                : 'border border-transparent text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            <Flame className="h-3 w-3" aria-hidden="true" />
            Pomodoro
          </button>
        </div>

        <button
          type="button"
          onClick={onOpen3DStudio}
          className="btn-tactile inline-flex items-center gap-1 rounded-md border border-[var(--line)] px-2 py-1 text-[11px] font-semibold text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] whitespace-nowrap"
          title="3D Bilge Baykuş ve Tam Ekran Zen Stüdyosunu Aç"
        >
          <Maximize2 className="h-3 w-3" aria-hidden="true" />
          3D Stüdyo
        </button>
      </div>

      {/* Pure Typographic Clock Readout */}
      <div className="px-4 pt-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">
            {timer.mode === 'pomodoro'
              ? hasSession
                ? timer.pomodoroPhase === 'work'
                  ? `Odak · ${timer.pomodoroCyclesCompleted + 1}. döngü`
                  : 'Mola zamanı'
                : `Pomodoro ${timer.pomodoroWorkMinutes}/${timer.pomodoroBreakMinutes} dk`
              : hasSession
              ? timer.isRunning
                ? 'Aktif odak oturumu'
                : 'Duraklatıldı'
              : 'Hızlı odak sayacı'}
          </span>

          {timer.mode === 'pomodoro' && !hasSession && (
            <div className="flex items-center gap-1">
              {POMODORO_PRESETS.map((p) => {
                const active =
                  timer.pomodoroWorkMinutes === p.work && timer.pomodoroBreakMinutes === p.brk;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => onSetPomodoroPreset(p.work, p.brk)}
                    className={`btn-tactile font-mono-tech rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div
          data-testid="timer-readout"
          className={`font-mono-tech tabular-nums mt-1.5 text-[34px] leading-none font-bold tracking-tight ${
            timer.mode === 'pomodoro' && timer.pomodoroPhase === 'break'
              ? 'text-[var(--sage)]'
              : 'text-[var(--ink)]'
          }`}
        >
          {displayTime}
        </div>

        {timer.mode === 'pomodoro' && (
          <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-[var(--bg)]">
            <div
              className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                timer.pomodoroPhase === 'work' ? 'bg-[var(--accent)]' : 'bg-[var(--sage)]'
              }`}
              style={{ transform: `scaleX(${hasSession ? pomoRatio : 0})` }}
            />
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="border-t border-[var(--line)] bg-[var(--surface)] px-4 py-3">
        {!hasSession ? (
          <div className="space-y-2">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'common', label: 'Ortak' },
                  { id: 'ales', label: 'ALES' },
                  { id: 'ags', label: 'AGS' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setPool(g.id)}
                  className={`btn-tactile rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                    pool === g.id
                      ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                      : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                aria-label="Hızlı odak konusu"
                value={effectiveTopicId}
                onChange={(e) => setSelectedTopicId(e.target.value)}
                className="min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs leading-5 text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                {visibleTopics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => effectiveTopicId && onStartTimer(effectiveTopicId, timer.mode)}
                className="btn-primary inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                Başlat
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-semibold text-[var(--ink)]">
                {activeTopic?.title ?? 'Aktif Konu'}
              </span>
              <span className="font-mono-tech tabular-nums shrink-0 text-[11px] text-[var(--muted)]">
                {formatDuration(
                  ((timer.topicId ? progressMap[timer.topicId]?.totalStudySeconds : 0) ?? 0) +
                    elapsedSeconds
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {timer.isRunning ? (
                <button
                  type="button"
                  onClick={onPauseTimer}
                  className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--amber)]/40 bg-[var(--amber-soft)] px-3 text-xs font-semibold text-[var(--amber)]"
                >
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Duraklat
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResumeTimer}
                  className="btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg bg-[var(--sage)] px-3 text-xs font-semibold text-white"
                >
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Devam
                </button>
              )}

              {timer.mode === 'pomodoro' ? (
                <button
                  type="button"
                  onClick={() =>
                    onSwitchPomodoroPhase(
                      timer.pomodoroPhase === 'work' ? 'break' : 'work',
                      timer.pomodoroPhase === 'work'
                    )
                  }
                  className="btn-tactile inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
                >
                  <Coffee className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  {timer.pomodoroPhase === 'work' ? 'Mola' : 'Odak'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onAddLap()}
                  className="btn-tactile inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
                >
                  <Flag className="h-3 w-3 text-[var(--accent)]" aria-hidden="true" />
                  Tur
                </button>
              )}

              <button
                type="button"
                onClick={onDiscardTimer}
                aria-label="Kronometreyi sıfırla"
                title="Sıfırla"
                className="btn-tactile ml-auto flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={finishDesc}
                onChange={(e) => setFinishDesc(e.target.value)}
                placeholder="Kısa oturum notu..."
                aria-label="Oturum notu"
                className="min-w-0 flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none focus:border-[var(--accent)]"
              />
              <select
                value={finishEval}
                onChange={(e) => setFinishEval(e.target.value as StudyLogEntry['evaluation'])}
                aria-label="Oturum verimliliği"
                className="rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1.5 text-xs text-[var(--ink)] outline-none"
              >
                <option value="Verimli">Verimli</option>
                <option value="Orta">Orta</option>
                <option value="Zorlayıcı">Zorlayıcı</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  onFinishTimer(finishDesc.trim() || 'Odak oturumu', finishEval);
                  setFinishDesc('');
                }}
                className="btn-primary inline-flex h-8 items-center gap-1 px-3 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Square className="h-3 w-3" aria-hidden="true" />
                Kaydet
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
