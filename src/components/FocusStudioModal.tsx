import React, { useEffect } from 'react';
import { X, Sparkles } from 'lucide-react';
import {
  ActiveTimerState,
  CurriculumData,
  PomodoroPhase,
  StudyLogEntry,
  ThemeMode,
  TimerMode,
  TopicProgress,
} from '../types';
import { FocusTimerCard } from './FocusTimerCard';

interface FocusStudioModalProps {
  open: boolean;
  onClose: () => void;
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

export const FocusStudioModal: React.FC<FocusStudioModalProps> = ({
  open,
  onClose,
  ...timerProps
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="3D Baykuş Odak Stüdyosu"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
    >
      <div className="fixed inset-0 bg-[#09090b]/60 backdrop-blur-[2px]" onClick={onClose} />
      <div className="animate-modal-in relative z-10 flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[var(--line-strong)] bg-[var(--card)]">
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              3D Baykuş Odak Stüdyosu
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Odak stüdyosunu kapat"
            className="btn-tactile flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto p-3 sm:p-4">
          <FocusTimerCard {...timerProps} />
        </div>
      </div>
    </div>
  );
};
