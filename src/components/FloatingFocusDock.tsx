import React, { useMemo, useState } from 'react';
import {
  ChevronUp,
  Coffee,
  Flag,
  Flame,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Timer,
  X,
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

interface FloatingFocusDockProps {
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

const PRESETS = [
  { label: '25/5', work: 25, brk: 5 },
  { label: '40/10', work: 40, brk: 10 },
  { label: '50/10', work: 50, brk: 10 },
];

export const FloatingFocusDock: React.FC<FloatingFocusDockProps> = ({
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
  const [expanded, setExpanded] = useState(false);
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

  const displayTime =
    timer.mode === 'pomodoro'
      ? formatStopwatch(pomoRemaining)
      : formatStopwatch(hasSession ? elapsedSeconds : 0);

  return (
    <div className="pointer-events-none fixed right-0 bottom-20 left-0 z-40 flex justify-center px-3 lg:bottom-5">
      <div className="pointer-events-auto flex w-full max-w-md flex-col items-center">
        {/* Meyalab Morphing Frosted Sheet (.dk-panel) */}
        {expanded && (
          <div className="animate-modal-in meyalab-glass mb-2.5 w-full rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
              <div className="inline-flex rounded-full bg-[var(--bg)] p-0.5">
                <button
                  type="button"
                  onClick={() => !hasSession && onSetMode('stopwatch')}
                  disabled={hasSession && timer.mode !== 'stopwatch'}
                  className={`btn-tactile inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-45 ${
                    timer.mode === 'stopwatch'
                      ? 'bg-[var(--card)] text-[var(--ink)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  <Timer className="h-3 w-3" />
                  Kronometre
                </button>
                <button
                  type="button"
                  onClick={() => !hasSession && onSetMode('pomodoro')}
                  disabled={hasSession && timer.mode !== 'pomodoro'}
                  className={`btn-tactile inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold disabled:opacity-45 ${
                    timer.mode === 'pomodoro'
                      ? 'bg-[var(--card)] text-[var(--ink)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  <Flame className="h-3 w-3" />
                  Pomodoro
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setExpanded(false);
                    onOpen3DStudio();
                  }}
                  className="btn-beam h-7 gap-1 px-2.5 text-[11px] font-semibold"
                >
                  <Maximize2 className="h-3 w-3" />
                  3D Stüdyo
                </button>
                <button
                  type="button"
                  onClick={() => setExpanded(false)}
                  aria-label="Odak panelini kapat"
                  className="btn-tactile flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="mt-3 flex items-baseline justify-between">
              <div>
                <div className="text-[11px] text-[var(--muted)]">
                  {hasSession ? activeTopic?.title ?? 'Seçili Konu' : 'Konu seç ve odak başlat'}
                </div>
                <div className="font-mono-tech tabular-nums text-2xl font-bold text-[var(--ink)]">
                  {displayTime}
                </div>
              </div>

              {timer.mode === 'pomodoro' && !hasSession && (
                <div className="flex items-center gap-1">
                  {PRESETS.map((p) => {
                    const active =
                      timer.pomodoroWorkMinutes === p.work && timer.pomodoroBreakMinutes === p.brk;
                    return (
                      <button
                        key={p.label}
                        type="button"
                        onClick={() => onSetPomodoroPreset(p.work, p.brk)}
                        className={`btn-tactile font-mono-tech rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          active
                            ? 'bg-[var(--lime)] text-[var(--lime-ink)]'
                            : 'bg-[var(--bg)] text-[var(--muted)]'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {hasSession && (
                <span className="font-mono-tech tabular-nums text-[11px] text-[var(--muted)]">
                  Toplam:{' '}
                  {formatDuration(
                    ((timer.topicId ? progressMap[timer.topicId]?.totalStudySeconds : 0) ?? 0) +
                      elapsedSeconds
                  )}
                </span>
              )}
            </div>

            {!hasSession ? (
              <div className="mt-3 space-y-2">
                <div className="flex gap-1">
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
                      className={`btn-tactile rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        pool === g.id
                          ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                          : 'bg-[var(--bg)] text-[var(--muted)]'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    aria-label="Odak konusu"
                    value={effectiveTopicId}
                    onChange={(e) => setSelectedTopicId(e.target.value)}
                    className="min-w-0 flex-1 rounded-full border border-[var(--line-strong)] bg-[var(--field)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none"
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
                    className="btn-lime inline-flex h-8 items-center gap-1 px-3.5 text-xs whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Başlat
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 space-y-2">
                <div className="flex items-center gap-1.5">
                  {timer.isRunning ? (
                    <button
                      type="button"
                      onClick={onPauseTimer}
                      className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full bg-[var(--amber-soft)] px-3 text-xs font-semibold text-[var(--amber)]"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Duraklat
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onResumeTimer}
                      className="btn-lime inline-flex h-8 items-center gap-1 px-3 text-xs"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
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
                      className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full border border-[var(--line-strong)] px-2.5 text-xs font-semibold text-[var(--ink)]"
                    >
                      <Coffee className="h-3 w-3" />
                      {timer.pomodoroPhase === 'work' ? 'Mola' : 'Odak'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onAddLap()}
                      className="btn-tactile inline-flex h-8 items-center gap-1 rounded-full border border-[var(--line-strong)] px-2.5 text-xs font-semibold text-[var(--ink)]"
                    >
                      <Flag className="h-3 w-3" />
                      Tur
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={onDiscardTimer}
                    aria-label="Kronometreyi sıfırla"
                    className="btn-tactile ml-auto flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={finishDesc}
                    onChange={(e) => setFinishDesc(e.target.value)}
                    placeholder="Kısa oturum notu..."
                    className="min-w-0 flex-1 rounded-full border border-[var(--line-strong)] bg-[var(--field)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder-[var(--subtle)] outline-none"
                  />
                  <select
                    value={finishEval}
                    onChange={(e) => setFinishEval(e.target.value as StudyLogEntry['evaluation'])}
                    className="rounded-full border border-[var(--line-strong)] bg-[var(--field)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none"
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
                      setExpanded(false);
                    }}
                    className="btn-primary inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold"
                  >
                    <Square className="h-3 w-3" />
                    Kaydet
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Collapsed Meyalab Floating Pill */}
        <div className="meyalab-glass inline-flex items-center gap-2 rounded-full px-2.5 py-1.5">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="btn-tactile inline-flex items-center gap-2 rounded-full px-2 py-1 text-xs font-semibold text-[var(--ink)]"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                hasSession && timer.isRunning
                  ? 'bg-[var(--sage)] animate-pulse'
                  : hasSession
                  ? 'bg-[var(--amber)]'
                  : 'bg-[var(--subtle)]'
              }`}
            />
            <span className="font-mono-tech tabular-nums">{displayTime}</span>
            <span className="hidden max-w-[140px] truncate font-medium text-[var(--muted)] sm:inline">
              {activeTopic?.title ?? 'Odak Dock'}
            </span>
            <ChevronUp
              className={`h-3.5 w-3.5 text-[var(--muted)] transition-transform ${
                expanded ? 'rotate-180' : ''
              }`}
            />
          </button>

          {hasSession ? (
            <button
              type="button"
              onClick={timer.isRunning ? onPauseTimer : onResumeTimer}
              aria-label={timer.isRunning ? 'Duraklat' : 'Devam et'}
              className="btn-lime inline-flex h-7 items-center gap-1 px-3 text-[11px]"
            >
              {timer.isRunning ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 fill-current" />}
              <span>{timer.isRunning ? 'Durdur' : 'Devam'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpen3DStudio}
              className="btn-beam h-7 gap-1 px-3 text-[11px] font-semibold"
            >
              <Sparkles className="h-3 w-3" />
              <span>3D Baykuş</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
