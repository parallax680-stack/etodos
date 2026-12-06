import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Flag,
  BookOpen,
  Coffee,
  Timer,
  Flame,
  Maximize2,
  Minimize2,
  ChevronDown,
  ChevronUp,
  Hand,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ActiveTimerState,
  CurriculumData,
  ExamPool,
  PomodoroPhase,
  StudyLogEntry,
  ThemeMode,
  TimerMode,
  TopicProgress,
} from '../types';
import { formatDuration, formatStopwatch } from '../utils/dateUtils';
import { getMascotMoodLabel, MascotMood } from '../utils/mascotMood';
import { FocusEffectEvent, FocusEffectKind, getFocusEffectSpec } from '../utils/focusEffects';
import { playFocusSound } from '../utils/focusSound';
import { FocusDesk3D } from './FocusDesk3D';

interface FocusTimerCardProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  oabtEnabled: boolean;
  timer: ActiveTimerState;
  elapsedSeconds: number;
  dailyCompletionRatio: number;
  theme: ThemeMode;
  onSetMode: (mode: TimerMode) => void;
  onSetPomodoroPreset: (workMinutes: number, breakMinutes: number) => void;
  onSwitchPomodoroPhase: (nextPhase: PomodoroPhase, incrementCycle?: boolean) => void;
  onStartTimer: (topicId: string, mode?: TimerMode) => void;
  onPauseTimer: () => void;
  onResumeTimer: () => void;
  onAddLap: (label?: string) => void;
  onFinishTimer: (desc: string, evaluation: StudyLogEntry['evaluation']) => void;
  onDiscardTimer: () => void;
}

const POMODORO_PRESETS = [
  { label: '25 / 5', work: 25, brk: 5 },
  { label: '40 / 10', work: 40, brk: 10 },
  { label: '50 / 10', work: 50, brk: 10 },
];

export const FocusTimerCard: React.FC<FocusTimerCardProps> = ({
  curriculum,
  progressMap,
  oabtEnabled,
  timer,
  elapsedSeconds,
  dailyCompletionRatio,
  theme,
  onSetMode,
  onSetPomodoroPreset,
  onSwitchPomodoroPhase,
  onStartTimer,
  onPauseTimer,
  onResumeTimer,
  onAddLap,
  onFinishTimer,
  onDiscardTimer,
}) => {
  const [pickerGroup, setPickerGroup] = useState<ExamPool>('common');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    timer.topicId ?? curriculum.topics[0]?.id ?? ''
  );
  const [lapLabel, setLapLabel] = useState('');
  const [finishDesc, setFinishDesc] = useState('');
  const [finishEval, setFinishEval] = useState<StudyLogEntry['evaluation']>('Verimli');
  const [zenOpen, setZenOpen] = useState(false);
  const [zenDockCollapsed, setZenDockCollapsed] = useState(false);
  const [cheerTrigger, setCheerTrigger] = useState(0);
  const [mascotMood, setMascotMood] = useState<MascotMood>('idle');
  const [viewMode, setViewMode] = useState<TimerMode>(timer.mode);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem('study_cockpit_sound_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const [effectEvent, setEffectEvent] = useState<FocusEffectEvent | null>(null);
  const [reactionHint, setReactionHint] = useState<string | null>(null);
  const effectSeqRef = useRef(0);
  const hintTimeoutRef = useRef<number | null>(null);
  const prevPomoCompleteRef = useRef(false);

  useEffect(() => {
    setViewMode(timer.mode);
  }, [timer.mode, timer.topicId]);

  useEffect(() => {
    return () => {
      if (hintTimeoutRef.current !== null) {
        window.clearTimeout(hintTimeoutRef.current);
      }
    };
  }, []);

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('study_cockpit_sound_v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      if (next) {
        playFocusSound('clock_tap', true);
      }
      return next;
    });
  }, []);

  const emitEffect = useCallback(
    (kind: FocusEffectKind, options?: { skip3D?: boolean }) => {
      playFocusSound(kind, soundEnabled);
      const spec = getFocusEffectSpec(kind);
      setReactionHint(spec.reactionLabel);
      if (hintTimeoutRef.current !== null) {
        window.clearTimeout(hintTimeoutRef.current);
      }
      hintTimeoutRef.current = window.setTimeout(() => {
        setReactionHint(null);
      }, 2400);

      if (!options?.skip3D) {
        effectSeqRef.current += 1;
        setEffectEvent({ id: effectSeqRef.current, kind });
      }
    },
    [soundEnabled]
  );

  const handleSelectTab = (nextMode: TimerMode) => {
    setViewMode(nextMode);
    if (!timer.topicId) {
      onSetMode(nextMode);
    }
  };

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt),
    [curriculum.subjects, oabtEnabled]
  );

  const groupSubjects = useMemo(() => {
    return visibleSubjects
      .filter((s) => s.pool === pickerGroup)
      .sort((a, b) => a.order - b.order);
  }, [visibleSubjects, pickerGroup]);

  const effectiveSubjectId = useMemo(() => {
    if (groupSubjects.some((s) => s.id === selectedSubjectId)) return selectedSubjectId;
    return groupSubjects[0]?.id ?? '';
  }, [groupSubjects, selectedSubjectId]);

  const filteredTopics = useMemo(() => {
    return curriculum.topics
      .filter((t) => t.subjectId === effectiveSubjectId)
      .sort((a, b) => a.order - b.order);
  }, [curriculum.topics, effectiveSubjectId]);

  const effectiveTopicId = useMemo(() => {
    if (filteredTopics.some((topic) => topic.id === selectedTopicId)) {
      return selectedTopicId;
    }
    return filteredTopics[0]?.id ?? '';
  }, [filteredTopics, selectedTopicId]);

  const activeTimerTopic = timer.topicId
    ? curriculum.topics.find((t) => t.id === timer.topicId) ?? null
    : null;

  const isSessionInView = Boolean(timer.topicId) && timer.mode === viewMode;
  const hasOtherModeActive = Boolean(timer.topicId) && timer.mode !== viewMode;

  const targetPomoSeconds =
    (timer.pomodoroPhase === 'work' ? timer.pomodoroWorkMinutes : timer.pomodoroBreakMinutes) * 60;
  const pomoRemaining = isSessionInView
    ? Math.max(0, targetPomoSeconds - elapsedSeconds)
    : timer.pomodoroWorkMinutes * 60;
  const pomoComplete = viewMode === 'pomodoro' && isSessionInView && pomoRemaining === 0;
  const pomoRatio =
    isSessionInView && targetPomoSeconds > 0 ? Math.min(1, elapsedSeconds / targetPomoSeconds) : 0;

  const isBreakPhase = viewMode === 'pomodoro' && isSessionInView && timer.pomodoroPhase === 'break';

  const dialProgress =
    viewMode === 'pomodoro'
      ? isSessionInView
        ? pomoRatio
        : dailyCompletionRatio
      : isSessionInView
      ? (elapsedSeconds % 3600) / 3600
      : dailyCompletionRatio;

  const displayTime =
    viewMode === 'pomodoro'
      ? formatStopwatch(pomoRemaining)
      : formatStopwatch(isSessionInView ? elapsedSeconds : 0);

  const otherModeElapsedLabel =
    timer.mode === 'pomodoro'
      ? formatStopwatch(Math.max(0, targetPomoSeconds - elapsedSeconds))
      : formatStopwatch(elapsedSeconds);

  const moodLabel = reactionHint ?? getMascotMoodLabel(mascotMood);

  // Automatically trigger celebration + chime when a Pomodoro interval finishes
  useEffect(() => {
    if (pomoComplete && !prevPomoCompleteRef.current) {
      emitEffect('complete');
    }
    prevPomoCompleteRef.current = pomoComplete;
  }, [pomoComplete, emitEffect]);

  return (
    <>
      <section className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#e4dac8] bg-[#fffdf8] dark:border-[#302923] dark:bg-[#1f1a17]">
        {/* Mode bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ece3d3] px-3.5 py-2.5 sm:px-4 sm:py-3 dark:border-[#302923]">
          <div className="inline-flex items-center gap-1 rounded-xl bg-[#f1eadc] p-0.5 dark:bg-[#171310]">
            <button
              type="button"
              onClick={() => handleSelectTab('stopwatch')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                viewMode === 'stopwatch'
                  ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                  : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
              }`}
            >
              <Timer className="h-3.5 w-3.5" />
              Kronometre
              {timer.topicId && timer.mode === 'stopwatch' && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    timer.isRunning
                      ? viewMode === 'stopwatch'
                        ? 'bg-[#b84a27] dark:bg-[#151210]'
                        : 'bg-[#b84a27] dark:bg-[#e07a52]'
                      : 'bg-[#8b7f72]'
                  }`}
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('pomodoro')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                viewMode === 'pomodoro'
                  ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                  : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
              }`}
            >
              <Flame className="h-3.5 w-3.5" />
              Pomodoro
              {timer.topicId && timer.mode === 'pomodoro' && (
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    timer.isRunning
                      ? viewMode === 'pomodoro'
                        ? 'bg-[#b84a27] dark:bg-[#151210]'
                        : 'bg-[#b84a27] dark:bg-[#e07a52]'
                      : 'bg-[#8b7f72]'
                  }`}
                />
              )}
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            {viewMode === 'pomodoro' && (
              <div className="flex items-center gap-0.5">
                {POMODORO_PRESETS.map((p) => {
                  const active =
                    timer.pomodoroWorkMinutes === p.work && timer.pomodoroBreakMinutes === p.brk;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        onSetPomodoroPreset(p.work, p.brk);
                        emitEffect('clock_tap');
                      }}
                      className={`font-mono-tech rounded-lg px-2 py-1 text-[11px] font-medium transition whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#b84a27]/12 text-[#b84a27] dark:bg-[#e07a52]/18 dark:text-[#e07a52]'
                          : 'text-[#6c6358] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:text-[#f4ede3]'
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              onClick={() => setZenOpen(true)}
              aria-label="3D Tam Ekran Odak Modunu Aç"
              title="3D Tam Ekran Odak"
              className="inline-flex items-center gap-1 rounded-lg border border-[#e4dac8] px-2 py-1 text-[11px] font-semibold text-[#5a5147] transition hover:border-[#b84a27]/50 hover:text-[#b84a27] dark:border-[#3a312a] dark:text-[#b5a99a] dark:hover:border-[#e07a52]/50 dark:hover:text-[#e07a52] whitespace-nowrap shrink-0"
            >
              <Maximize2 className="h-3 w-3" />
              3D Zen
            </button>
          </div>
        </div>

        {/* Interactive 3D Walnut Chronometer + Animated Study Owl Stage (Zero backdrop-blur over WebGL) */}
        <div className="relative border-b border-[#ece3d3] bg-[#f6f1e7] dark:border-[#302923] dark:bg-[#1a1613]">
          <FocusDesk3D
            isRunning={isSessionInView && timer.isRunning}
            isBreak={isBreakPhase}
            progress={dialProgress}
            elapsedSeconds={isSessionInView ? elapsedSeconds : 0}
            dailyCompletionRatio={dailyCompletionRatio}
            cheerTrigger={cheerTrigger}
            effectEvent={effectEvent}
            theme={theme}
            onMoodChange={setMascotMood}
            onOwlTap={() => emitEffect('owl_tap', { skip3D: true })}
            onClockTap={() => emitEffect('clock_tap', { skip3D: true })}
            className="h-[192px] sm:h-[214px]"
          />

          <div className="pointer-events-none absolute right-3 bottom-2.5 left-3 flex items-center justify-between gap-2 text-[11px]">
            <span
              data-testid="mascot-status-label"
              className="truncate font-medium text-[#6c6358] dark:text-[#9c9082]"
            >
              Bilge Baykuş · {moodLabel}
            </span>
            <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={toggleSound}
                aria-label={soundEnabled ? 'Efekt seslerini kapat' : 'Efekt seslerini aç'}
                aria-pressed={soundEnabled}
                title={soundEnabled ? 'Ses açık (kapatmak için tıkla)' : 'Ses kapalı (açmak için tıkla)'}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                  soundEnabled
                    ? 'border-[#dfd4c1] bg-[#fffdf8] text-[#5a5147] hover:border-[#b84a27]/50 hover:text-[#b84a27] dark:border-[#3a312a] dark:bg-[#1f1a17] dark:text-[#d7ccbe] dark:hover:border-[#e07a52]/50 dark:hover:text-[#e07a52]'
                    : 'border-[#e4dac8] bg-[#f1eadc] text-[#8b7f72] hover:text-[#231f1b] dark:border-[#302923] dark:bg-[#171310] dark:text-[#84786b] dark:hover:text-[#d7ccbe]'
                }`}
              >
                {soundEnabled ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
                <span>{soundEnabled ? 'Ses' : 'Sessiz'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCheerTrigger((c) => c + 1);
                  emitEffect('owl_tap', { skip3D: true });
                }}
                aria-label="Baykuşu selamla"
                className="inline-flex items-center gap-1 rounded-lg border border-[#dfd4c1] bg-[#fffdf8] px-2 py-1 text-[11px] font-semibold text-[#5a5147] transition hover:border-[#b84a27]/50 hover:text-[#b84a27] dark:border-[#3a312a] dark:bg-[#1f1a17] dark:text-[#d7ccbe] dark:hover:border-[#e07a52]/50 dark:hover:text-[#e07a52] whitespace-nowrap shrink-0"
              >
                <Hand className="h-3 w-3" />
                Selamla
              </button>
            </div>
          </div>
        </div>

        {/* Digital Readout & Controls */}
        <div className="flex flex-1 flex-col justify-between p-4 sm:p-5">
          <div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-[#6c6358] dark:text-[#a69b8d]">
                  {viewMode === 'pomodoro'
                    ? isSessionInView
                      ? timer.pomodoroPhase === 'work'
                        ? `Odak Turu · ${timer.pomodoroCyclesCompleted + 1}. döngü`
                        : 'Mola Zamanı · Zihnini dinlendir'
                      : `Pomodoro (${timer.pomodoroWorkMinutes}/${timer.pomodoroBreakMinutes} dk) · Hazır`
                    : isSessionInView
                    ? 'Aktif Çalışma Süresi'
                    : 'Odak Kronometresi'}
                </div>
                <div
                  data-testid="timer-readout"
                  className={`font-mono-tech tabular-nums mt-1 text-3xl font-bold tracking-tight sm:text-4xl ${
                    isBreakPhase
                      ? 'text-[#2d6a4f] dark:text-[#52b788]'
                      : 'text-[#231f1b] dark:text-[#f4ede3]'
                  }`}
                >
                  {displayTime}
                </div>
              </div>

              {viewMode === 'pomodoro' && isSessionInView && (
                <button
                  type="button"
                  onClick={() => {
                    const nextPhase = timer.pomodoroPhase === 'work' ? 'break' : 'work';
                    onSwitchPomodoroPhase(nextPhase, timer.pomodoroPhase === 'work');
                    emitEffect(nextPhase === 'break' ? 'break' : 'start');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e4dac8] bg-[#f6f1e7] px-3 py-1.5 text-xs font-semibold text-[#231f1b] transition hover:border-[#b84a27] dark:border-[#3a312a] dark:bg-[#1a1613] dark:text-[#f4ede3] dark:hover:border-[#e07a52] whitespace-nowrap shrink-0"
                >
                  <Coffee className="h-3.5 w-3.5 text-[#b84a27] dark:text-[#e07a52]" />
                  {timer.pomodoroPhase === 'work' ? 'Molaya Geç' : 'Odağa Dön'}
                </button>
              )}
            </div>

            {viewMode === 'pomodoro' && (
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#ece3d3] dark:bg-[#2d2620]">
                <div
                  className={`h-full w-full origin-left rounded-full transition-transform duration-300 ${
                    timer.pomodoroPhase === 'work'
                      ? 'bg-[#b84a27] dark:bg-[#e07a52]'
                      : 'bg-[#2d6a4f] dark:bg-[#52b788]'
                  }`}
                  style={{ transform: `scaleX(${isSessionInView ? pomoRatio : 0})` }}
                />
              </div>
            )}

            {hasOtherModeActive && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#e4dac8] bg-[#f6f1e7] px-3 py-2 text-[11px] text-[#5a5147] dark:border-[#302923] dark:bg-[#1a1613] dark:text-[#b5a99a]">
                <span className="min-w-0 truncate">
                  {timer.mode === 'stopwatch' ? 'Kronometre' : 'Pomodoro'} aktif (
                  <span className="font-mono-tech font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                    {otherModeElapsedLabel}
                  </span>
                  ) · Bu mod başlamadı.
                </span>
                <button
                  type="button"
                  onClick={() => setViewMode(timer.mode)}
                  className="shrink-0 font-semibold text-[#b84a27] hover:underline dark:text-[#e07a52]"
                >
                  Geri dön
                </button>
              </div>
            )}

            {pomoComplete && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#b84a27]/30 bg-[#b84a27]/10 px-3 py-2 text-xs text-[#9d3c1e] dark:border-[#e07a52]/30 dark:bg-[#e07a52]/12 dark:text-[#f2a889]">
                <span>
                  {timer.pomodoroPhase === 'work'
                    ? 'Odak süresi doldu! Molaya geçebilirsin.'
                    : 'Mola bitti! Yeni tura hazırsın.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const nextPhase = timer.pomodoroPhase === 'work' ? 'break' : 'work';
                    onSwitchPomodoroPhase(nextPhase, timer.pomodoroPhase === 'work');
                    emitEffect(nextPhase === 'break' ? 'break' : 'start');
                  }}
                  className="rounded-lg bg-[#b84a27] px-2.5 py-1 font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210] whitespace-nowrap shrink-0"
                >
                  {timer.pomodoroPhase === 'work' ? 'Mola' : 'Odak'}
                </button>
              </div>
            )}
          </div>

          {/* Topic Selector OR Active Session Controls */}
          <div className="mt-4 border-t border-[#ece3d3] pt-4 dark:border-[#302923]">
            {!isSessionInView ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'common', label: 'Ortak' },
                      { id: 'ales', label: 'ALES' },
                      { id: 'ags', label: 'MEB-AGS' },
                    ] as Array<{ id: ExamPool; label: string }>
                  ).map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setPickerGroup(g.id)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                        pickerGroup === g.id
                          ? 'bg-[#b84a27]/12 text-[#b84a27] dark:bg-[#e07a52]/18 dark:text-[#e07a52]'
                          : 'text-[#6c6358] hover:bg-[#ebe2d2] hover:text-[#231f1b] dark:text-[#a69b8d] dark:hover:bg-[#29231e] dark:hover:text-[#f4ede3]'
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>

                {groupSubjects.length > 1 && (
                  <div className="flex flex-wrap gap-1">
                    {groupSubjects.map((subj) => (
                      <button
                        key={subj.id}
                        type="button"
                        onClick={() => setSelectedSubjectId(subj.id)}
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition whitespace-nowrap shrink-0 ${
                          effectiveSubjectId === subj.id
                            ? 'border-[#b84a27]/50 bg-[#b84a27]/10 text-[#b84a27] dark:border-[#e07a52]/50 dark:bg-[#e07a52]/12 dark:text-[#e07a52]'
                            : 'border-[#e4dac8] bg-[#f6f1e7] text-[#6c6358] hover:text-[#231f1b] dark:border-[#302923] dark:bg-[#1a1613] dark:text-[#a69b8d]'
                        }`}
                      >
                        {subj.name.split('(')[0].split('—')[0].trim()}
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center">
                  <label className="sr-only" htmlFor="focus-topic-select">
                    Çalışılacak konuyu seç
                  </label>
                  <select
                    id="focus-topic-select"
                    value={effectiveTopicId}
                    onChange={(e) => setSelectedTopicId(e.target.value)}
                    className="block w-full min-w-0 max-w-full flex-1 rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-3 py-2.5 text-xs text-[#231f1b] focus:border-[#b84a27] focus:outline-none sm:py-2 dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
                  >
                    {filteredTopics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      if (!effectiveTopicId) return;
                      onStartTimer(effectiveTopicId, viewMode);
                      emitEffect('start');
                    }}
                    className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-bold text-[#fffdf8] transition hover:bg-[#9d3c1e] active:scale-[0.99] sm:min-h-0 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Başlat
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#ece3d3] bg-[#f6f1e7] px-3 py-2 text-xs dark:border-[#302923] dark:bg-[#1a1613]">
                  <span className="flex items-center gap-2 truncate font-medium text-[#231f1b] dark:text-[#f4ede3]">
                    <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                    <span className="truncate">{activeTimerTopic?.title ?? 'Seçili Konu'}</span>
                  </span>
                  <span className="font-mono-tech tabular-nums shrink-0 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                    {formatDuration(
                      ((timer.topicId ? progressMap[timer.topicId]?.totalStudySeconds : 0) ?? 0) +
                        elapsedSeconds
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {timer.isRunning ? (
                    <button
                      type="button"
                      onClick={() => {
                        onPauseTimer();
                        emitEffect('pause');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#c9822b] px-3.5 py-2 text-xs font-bold text-[#fffdf8] transition hover:bg-[#b06f20] dark:bg-[#e2a34f] dark:text-[#151210] whitespace-nowrap shrink-0"
                    >
                      <Pause className="h-3.5 w-3.5" />
                      Duraklat
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onResumeTimer();
                        emitEffect('resume');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2d6a4f] px-3.5 py-2 text-xs font-bold text-[#fffdf8] transition hover:bg-[#23543e] dark:bg-[#52b788] dark:text-[#151210] whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Devam
                    </button>
                  )}

                  {timer.mode === 'stopwatch' && (
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <input
                        type="text"
                        value={lapLabel}
                        onChange={(e) => setLapLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            onAddLap(lapLabel);
                            setLapLabel('');
                            emitEffect('lap');
                          }
                        }}
                        placeholder="Tur etiketi..."
                        aria-label="Tur etiketi"
                        className="min-w-0 flex-1 rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-3 py-2 text-xs text-[#231f1b] focus:border-[#b84a27] focus:outline-none dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onAddLap(lapLabel);
                          setLapLabel('');
                          emitEffect('lap');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-2.5 py-2 text-xs font-semibold text-[#231f1b] transition hover:border-[#b84a27] dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#e3d9cb] dark:hover:border-[#e07a52] whitespace-nowrap shrink-0"
                      >
                        <Flag className="h-3.5 w-3.5 text-[#b84a27] dark:text-[#e07a52]" />
                        Tur
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onDiscardTimer();
                      emitEffect('reset');
                    }}
                    aria-label="Kronometreyi sıfırla"
                    className="rounded-xl border border-[#d7cab6] p-2 text-[#6c6358] transition hover:bg-[#ebe2d2] hover:text-[#231f1b] dark:border-[#3b322a] dark:text-[#a69b8d] dark:hover:bg-[#29231e] dark:hover:text-[#f4ede3] shrink-0"
                    title="Sıfırla"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={finishDesc}
                    onChange={(e) => setFinishDesc(e.target.value)}
                    placeholder="Oturum notu..."
                    aria-label="Oturum notu"
                    className="min-w-[110px] flex-1 rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-3 py-2 text-xs text-[#231f1b] focus:border-[#b84a27] focus:outline-none dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
                  />

                  <select
                    value={finishEval}
                    onChange={(e) => setFinishEval(e.target.value as StudyLogEntry['evaluation'])}
                    aria-label="Oturum verimliliği"
                    className="rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-2.5 py-2 text-xs text-[#231f1b] dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#f4ede3]"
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
                      emitEffect('finish');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#231f1b] px-3.5 py-2 text-xs font-bold text-[#fffdf8] transition hover:bg-[#3a332c] dark:bg-[#f4ede3] dark:text-[#151210] dark:hover:bg-[#e5dccf] whitespace-nowrap shrink-0"
                  >
                    <Square className="h-3 w-3" />
                    Kaydet
                  </button>
                </div>

                {timer.mode === 'stopwatch' && timer.laps.length > 0 && (
                  <div className="max-h-24 space-y-1 overflow-y-auto rounded-xl border border-[#ece3d3] bg-[#f6f1e7] p-2 dark:border-[#2d2620] dark:bg-[#151210]">
                    {timer.laps.map((lap) => (
                      <div
                        key={lap.id}
                        className="flex items-center justify-between px-2 py-0.5 text-[11px]"
                      >
                        <span className="truncate text-[#231f1b] dark:text-[#e3d9cb]">
                          <span className="font-mono-tech mr-2 text-[#b84a27] dark:text-[#e07a52]">
                            #{lap.index}
                          </span>
                          {lap.label}
                        </span>
                        <span className="font-mono-tech tabular-nums shrink-0 text-[#6c6358] dark:text-[#a69b8d]">
                          +{formatStopwatch(lap.lapSeconds)} · {formatStopwatch(lap.totalSeconds)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Full-Viewport 3D Zen Focus Studio (100vw x 100vh + Collapsible Bottom Dock, zero backdrop-filter over WebGL) */}
      {zenOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="3D Zen Odak Stüdyosu"
          className="fixed inset-0 z-50 h-screen w-screen overflow-hidden bg-[#f6f1e7] dark:bg-[#1a1613]"
        >
          <FocusDesk3D
            isRunning={isSessionInView && timer.isRunning}
            isBreak={isBreakPhase}
            progress={dialProgress}
            elapsedSeconds={isSessionInView ? elapsedSeconds : 0}
            dailyCompletionRatio={dailyCompletionRatio}
            cheerTrigger={cheerTrigger}
            effectEvent={effectEvent}
            theme={theme}
            onMoodChange={setMascotMood}
            onOwlTap={() => emitEffect('owl_tap', { skip3D: true })}
            onClockTap={() => emitEffect('clock_tap', { skip3D: true })}
            fullViewport
            className="h-full w-full"
          />

          {/* Minimal Top-Left Spec Header */}
          <div className="pointer-events-none fixed top-5 left-5 z-10">
            <div className="text-xs font-medium text-[#6c6358] dark:text-[#a69b8d]">
              3D Odak Stüdyosu · {activeTimerTopic?.title ?? 'Serbest Odak'} · {moodLabel}
            </div>
            <div className="font-mono-tech tabular-nums mt-0.5 text-3xl font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
              {displayTime}
            </div>
          </div>

          {/* Single Exit Button Top-Right */}
          <button
            type="button"
            onClick={() => setZenOpen(false)}
            aria-label="3D Zen modundan çık"
            className="fixed top-5 right-5 z-10 inline-flex items-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3.5 py-2 text-xs font-semibold text-[#231f1b] shadow-xs transition hover:bg-[#ebe2d2] dark:border-[#3b322a] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:bg-[#29231e]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            Küçült
          </button>

          {/* Unified Collapsible Bottom Control Dock (Zero backdrop-filter over WebGL) */}
          <div className="fixed bottom-5 left-1/2 z-10 flex w-[min(780px,94vw)] -translate-x-1/2 flex-col items-center">
            <button
              type="button"
              onClick={() => setZenDockCollapsed((v) => !v)}
              className="mb-1.5 inline-flex items-center gap-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1 text-[11px] font-semibold text-[#5a5147] dark:border-[#3b322a] dark:bg-[#1f1a17] dark:text-[#b5a99a]"
            >
              {zenDockCollapsed ? (
                <>
                  <ChevronUp className="h-3.5 w-3.5" /> Kontrolleri Göster
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5" /> Kontrolleri Gizle
                </>
              )}
            </button>

            {!zenDockCollapsed && (
              <div className="flex w-full flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#d7cab6] bg-[#fffdf8] px-4 py-3 shadow-sm dark:border-[#3b322a] dark:bg-[#1f1a17]">
                <div className="inline-flex items-center gap-1 rounded-xl bg-[#f1eadc] p-0.5 dark:bg-[#171310]">
                  <button
                    type="button"
                    onClick={() => handleSelectTab('stopwatch')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      viewMode === 'stopwatch'
                        ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                        : 'text-[#6c6358] dark:text-[#a69b8d]'
                    }`}
                  >
                    Kronometre
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectTab('pomodoro')}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                      viewMode === 'pomodoro'
                        ? 'bg-[#fffdf8] text-[#231f1b] shadow-xs dark:bg-[#e07a52] dark:text-[#151210]'
                        : 'text-[#6c6358] dark:text-[#a69b8d]'
                    }`}
                  >
                    Pomodoro
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={toggleSound}
                    aria-label={soundEnabled ? 'Efekt seslerini kapat' : 'Efekt seslerini aç'}
                    aria-pressed={soundEnabled}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-3 py-2 text-xs font-semibold text-[#5a5147] transition hover:border-[#b84a27] hover:text-[#b84a27] dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#d7ccbe] dark:hover:border-[#e07a52] dark:hover:text-[#e07a52] whitespace-nowrap shrink-0"
                  >
                    {soundEnabled ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5" />
                    )}
                    {soundEnabled ? 'Ses Açık' : 'Sessiz'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCheerTrigger((c) => c + 1);
                      emitEffect('owl_tap', { skip3D: true });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#f6f1e7] px-3 py-2 text-xs font-semibold text-[#5a5147] transition hover:border-[#b84a27] hover:text-[#b84a27] dark:border-[#3b322a] dark:bg-[#1a1613] dark:text-[#d7ccbe] dark:hover:border-[#e07a52] dark:hover:text-[#e07a52] whitespace-nowrap shrink-0"
                  >
                    <Hand className="h-3.5 w-3.5" />
                    Baykuşu Selamla
                  </button>

                  {!isSessionInView ? (
                    <button
                      type="button"
                      onClick={() => {
                        if (!effectiveTopicId) return;
                        onStartTimer(effectiveTopicId, viewMode);
                        emitEffect('start');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-bold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210] whitespace-nowrap shrink-0"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Odağı Başlat
                    </button>
                  ) : (
                    <>
                      {timer.isRunning ? (
                        <button
                          type="button"
                          onClick={() => {
                            onPauseTimer();
                            emitEffect('pause');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#c9822b] px-3.5 py-2 text-xs font-bold text-[#fffdf8] dark:bg-[#e2a34f] dark:text-[#151210] whitespace-nowrap shrink-0"
                        >
                          <Pause className="h-3.5 w-3.5" />
                          Duraklat
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            onResumeTimer();
                            emitEffect('resume');
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#2d6a4f] px-3.5 py-2 text-xs font-bold text-[#fffdf8] dark:bg-[#52b788] dark:text-[#151210] whitespace-nowrap shrink-0"
                        >
                          <Play className="h-3.5 w-3.5" />
                          Devam
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          onFinishTimer(finishDesc.trim() || '3D Odak oturumu', finishEval);
                          emitEffect('finish');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#231f1b] px-3.5 py-2 text-xs font-bold text-[#fffdf8] dark:bg-[#f4ede3] dark:text-[#151210] whitespace-nowrap shrink-0"
                      >
                        <Square className="h-3 w-3" />
                        Kaydet
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
};
