import { ActivityCategory, ActivityEvent } from '../types';

const ACTIVITY_LOG_STORAGE_KEY = 'ales_ags_kokpit_activity_log_v1';
const MAX_ACTIVITY_EVENTS = 80;
const COALESCE_WINDOW_MS = 2 * 60 * 1000; // 2 minutes for repeated edits on same target

export function appendActivityEvent(
  prev: ActivityEvent[],
  input: {
    category: ActivityCategory;
    summary: string;
    targetKey?: string;
    timestamp?: string;
  }
): ActivityEvent[] {
  const nowIso = input.timestamp ?? new Date().toISOString();
  const cleanSummary = input.summary.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[GİZLİ]').trim().slice(0, 220);
  if (!cleanSummary) return prev;

  const latest = prev[0];
  if (
    latest &&
    input.targetKey &&
    latest.targetKey === input.targetKey &&
    latest.category === input.category
  ) {
    const prevMs = Date.parse(latest.timestamp);
    const nextMs = Date.parse(nowIso);
    if (Number.isFinite(prevMs) && Number.isFinite(nextMs) && Math.abs(nextMs - prevMs) <= COALESCE_WINDOW_MS) {
      return [
        {
          ...latest,
          timestamp: nowIso,
          summary: cleanSummary,
        },
        ...prev.slice(1),
      ];
    }
  }

  const nextEvent: ActivityEvent = {
    id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowIso,
    category: input.category,
    summary: cleanSummary,
    targetKey: input.targetKey,
  };

  return [nextEvent, ...prev].slice(0, MAX_ACTIVITY_EVENTS);
}

export function loadActivityLog(): ActivityEvent[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ACTIVITY_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is ActivityEvent =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.timestamp === 'string' &&
          typeof item.category === 'string' &&
          typeof item.summary === 'string'
      )
      .slice(0, MAX_ACTIVITY_EVENTS);
  } catch {
    return [];
  }
}

export function saveActivityLog(events: ActivityEvent[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      ACTIVITY_LOG_STORAGE_KEY,
      JSON.stringify(events.slice(0, MAX_ACTIVITY_EVENTS))
    );
  } catch {
    // ignore storage quota errors
  }
}

export function clearActivityLogStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(ACTIVITY_LOG_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}
