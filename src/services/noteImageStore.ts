import type { TopicNoteImage } from '../types';
import { kokpitDb } from './kokpitDb';

const AUTO_EXTRACT_PREF_KEY = 'ales_ags_kokpit_auto_extract_note_images_v1';

export function getAutoExtractNotesPref(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(AUTO_EXTRACT_PREF_KEY);
    if (raw === null) return true;
    return raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoExtractNotesPref(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_EXTRACT_PREF_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage quota errors
  }
}

export async function listAllLocalNoteImages(): Promise<TopicNoteImage[]> {
  try {
    const rows = await kokpitDb.topicNoteImages.toArray();
    rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return rows;
  } catch {
    return [];
  }
}

export async function saveLocalNoteImage(item: TopicNoteImage): Promise<void> {
  await kokpitDb.topicNoteImages.put(item);
}

export async function bulkPutLocalNoteImages(items: TopicNoteImage[]): Promise<void> {
  if (items.length === 0) return;
  await kokpitDb.topicNoteImages.bulkPut(items);
}

export async function deleteLocalNoteImage(id: string): Promise<void> {
  await kokpitDb.topicNoteImages.delete(id);
}

export async function clearAllLocalNoteImages(): Promise<void> {
  await kokpitDb.topicNoteImages.clear();
}
