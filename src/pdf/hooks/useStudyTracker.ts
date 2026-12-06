import { useEffect, useRef, useState } from 'react';
import { db, enqueueSync } from '../db/database';
import { getDateKey } from '../utils/studyLogic';

const IDLE_TIMEOUT_MS = 3 * 60 * 1000; // 3 minutes inactivity auto-pause
const FLUSH_INTERVAL_SECONDS = 15;

export interface ActiveStudyState {
  sessionSeconds: number;
  isPaused: boolean;
  pauseReason: 'idle' | 'hidden' | null;
}

/**
 * Automatic study timer per active PDF and subject.
 * Pauses automatically when tab is hidden/backgrounded or after 3 minutes of inactivity.
 * Writes aggregated seconds to Dexie studyDays in batched 15s intervals.
 */
export function useStudyTracker(pdfId: string | null, subject: string | null): ActiveStudyState {
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [pauseReason, setPauseReason] = useState<'idle' | 'hidden' | null>(null);
  const lastActivityRef = useRef<number>(Date.now());
  const unflushedSecondsRef = useRef<number>(0);

  useEffect(() => {
    setSessionSeconds(0);
    unflushedSecondsRef.current = 0;
    lastActivityRef.current = Date.now();
  }, [pdfId]);

  useEffect(() => {
    if (!pdfId || !subject) return;

    const markActive = () => {
      lastActivityRef.current = Date.now();
    };

    const flushToDb = async (secondsToFlush: number) => {
      if (secondsToFlush <= 0) return;
      const dateKey = getDateKey(new Date());
      const dayId = `day_${dateKey}`;
      const existing = await db.studyDays.get(dayId);
      const nextByPdf = { ...(existing?.byPdf ?? {}) };
      const nextBySubject = { ...(existing?.bySubject ?? {}) };
      nextByPdf[pdfId] = (nextByPdf[pdfId] ?? 0) + secondsToFlush;
      nextBySubject[subject] = (nextBySubject[subject] ?? 0) + secondsToFlush;

      await db.studyDays.put({
        id: dayId,
        dateKey,
        totalSeconds: Math.min(86400, (existing?.totalSeconds ?? 0) + secondsToFlush),
        byPdf: nextByPdf,
        bySubject: nextBySubject,
        questionsSolved: existing?.questionsSolved ?? 0,
        deleted: false,
        clientUpdatedAt: Date.now(),
      });
      await enqueueSync('studyDays', dayId);
    };

    const events = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'];
    events.forEach((evt) => window.addEventListener(evt, markActive, { passive: true }));

    const handleVisibility = () => {
      if (document.hidden) {
        setPauseReason('hidden');
        const pending = unflushedSecondsRef.current;
        unflushedSecondsRef.current = 0;
        void flushToDb(pending);
      } else {
        lastActivityRef.current = Date.now();
        setPauseReason(null);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const timer = window.setInterval(() => {
      if (document.hidden) {
        setPauseReason('hidden');
        return;
      }
      if (Date.now() - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        setPauseReason('idle');
        return;
      }
      setPauseReason(null);
      setSessionSeconds((s) => s + 1);
      unflushedSecondsRef.current += 1;

      if (unflushedSecondsRef.current >= FLUSH_INTERVAL_SECONDS) {
        const batch = unflushedSecondsRef.current;
        unflushedSecondsRef.current = 0;
        void flushToDb(batch);
      }
    }, 1000);

    return () => {
      window.clearInterval(timer);
      events.forEach((evt) => window.removeEventListener(evt, markActive));
      document.removeEventListener('visibilitychange', handleVisibility);
      const remaining = unflushedSecondsRef.current;
      unflushedSecondsRef.current = 0;
      void flushToDb(remaining);
    };
  }, [pdfId, subject]);

  return {
    sessionSeconds,
    isPaused: pauseReason !== null,
    pauseReason,
  };
}
