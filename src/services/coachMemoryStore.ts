import type {
  CoachChatMessageRecord,
  CoachDigestMeta,
  CoachMemoryCategory,
  CoachMemoryItem,
  DailyBriefingCache,
} from '../types';
import { kokpitDb } from './kokpitDb';

const LEGACY_CHAT_STORAGE_KEY = 'ales_ags_kokpit_coach_chat_v1';
const AUTO_DAILY_BRIEFING_KEY = 'ales_ags_kokpit_auto_daily_briefing_v1';

export const MEMORY_CATEGORY_LABELS: Record<CoachMemoryCategory, string> = {
  habit: 'Alışkanlık / Tempo',
  strategy: 'Çalışma Taktiği',
  weakness: 'Eksik / Dikkat Noktası',
  goal: 'Hedef / Öncelik',
  rule: 'Koç Kuralı',
};

export function getAutoDailyBriefingPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUTO_DAILY_BRIEFING_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoDailyBriefingPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_DAILY_BRIEFING_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export async function listCoachMemories(): Promise<CoachMemoryItem[]> {
  try {
    const rows = await kokpitDb.coachMemories.toArray();
    rows.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    return rows;
  } catch {
    return [];
  }
}

export async function saveCoachMemory(item: CoachMemoryItem): Promise<void> {
  await kokpitDb.coachMemories.put(item);
}

export async function deleteCoachMemory(id: string): Promise<void> {
  await kokpitDb.coachMemories.delete(id);
}

export async function clearAllCoachMemories(): Promise<void> {
  await kokpitDb.coachMemories.clear();
}

export async function listCoachMessagesWithLegacyMigration(): Promise<CoachChatMessageRecord[]> {
  try {
    let rows = await kokpitDb.coachMessages.toArray();
    if (rows.length === 0 && typeof window !== 'undefined') {
      const legacyRaw = window.localStorage.getItem(LEGACY_CHAT_STORAGE_KEY);
      if (legacyRaw) {
        try {
          const parsed = JSON.parse(legacyRaw) as Array<Partial<CoachChatMessageRecord>>;
          if (Array.isArray(parsed) && parsed.length > 0) {
            const baseMs = Date.now() - parsed.length * 1000;
            const migrated: CoachChatMessageRecord[] = parsed
              .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
              .map((m, idx) => ({
                id: m.id || `legacy-${baseMs + idx}`,
                role: m.role as 'user' | 'assistant',
                text: m.text as string,
                imageCount: m.imageCount,
                attachedNoteIds: m.attachedNoteIds,
                suggestions: m.suggestions,
                pendingPlanBatch: m.pendingPlanBatch,
                pendingPlanLabels: m.pendingPlanLabels,
                calendarStatus: m.calendarStatus,
                calendarWarning: m.calendarWarning,
                createdAt: m.createdAt || new Date(baseMs + idx * 1000).toISOString(),
              }));
            if (migrated.length > 0) {
              await kokpitDb.coachMessages.bulkPut(migrated);
              rows = migrated;
            }
          }
        } catch {
          // ignore malformed legacy payload
        }
      }
    }
    rows.sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '') || a.id.localeCompare(b.id));
    return rows;
  } catch {
    return [];
  }
}

export async function saveCoachMessages(items: CoachChatMessageRecord[]): Promise<void> {
  if (items.length === 0) return;
  await kokpitDb.coachMessages.bulkPut(items);
}

export async function clearAllCoachMessagesAndDigest(): Promise<void> {
  await kokpitDb.coachMessages.clear();
  await kokpitDb.coachMeta.delete('digest');
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(LEGACY_CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
}

export async function getCoachDigest(): Promise<CoachDigestMeta | null> {
  try {
    const entry = await kokpitDb.coachMeta.get('digest');
    return entry && entry.key === 'digest' ? entry : null;
  } catch {
    return null;
  }
}

export async function saveCoachDigest(meta: CoachDigestMeta): Promise<void> {
  await kokpitDb.coachMeta.put(meta);
}

export async function getDailyBriefingCache(): Promise<DailyBriefingCache | null> {
  try {
    const entry = await kokpitDb.coachMeta.get('dailyBriefing');
    return entry && entry.key === 'dailyBriefing' ? entry : null;
  } catch {
    return null;
  }
}

export async function saveDailyBriefingCache(cache: DailyBriefingCache): Promise<void> {
  await kokpitDb.coachMeta.put(cache);
}
