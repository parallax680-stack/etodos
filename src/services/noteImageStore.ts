import Dexie, { type Table } from 'dexie';
import type { TopicNoteImage } from '../types';

const AUTO_EXTRACT_PREF_KEY = 'ales_ags_kokpit_auto_extract_note_images_v1';

class KokpitNotesDatabase extends Dexie {
  topicNoteImages!: Table<TopicNoteImage, string>;

  constructor() {
    super('KokpitNotesDB');
    this.version(1).stores({
      topicNoteImages: 'id, topicId, createdAt, updatedAt',
    });
  }
}

const notesDb = new KokpitNotesDatabase();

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
    const rows = await notesDb.topicNoteImages.toArray();
    rows.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    return rows;
  } catch {
    return [];
  }
}

export async function saveLocalNoteImage(item: TopicNoteImage): Promise<void> {
  await notesDb.topicNoteImages.put(item);
}

export async function bulkPutLocalNoteImages(items: TopicNoteImage[]): Promise<void> {
  if (items.length === 0) return;
  await notesDb.topicNoteImages.bulkPut(items);
}

export async function deleteLocalNoteImage(id: string): Promise<void> {
  await notesDb.topicNoteImages.delete(id);
}

export async function clearAllLocalNoteImages(): Promise<void> {
  await notesDb.topicNoteImages.clear();
}
