import { kokpitDb } from './kokpitDb';
import type { SolvedQuestionRecord } from '../types';

const SOLVED_ARCHIVE_CHANGED_EVENT = 'kokpit:solved-questions-changed';

function notifySolvedArchiveChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SOLVED_ARCHIVE_CHANGED_EVENT));
  }
}

export async function listSolvedQuestions(): Promise<SolvedQuestionRecord[]> {
  try {
    const rows = await kokpitDb.solvedQuestions.orderBy('createdAt').reverse().toArray();
    return rows;
  } catch {
    return [];
  }
}

export async function saveSolvedQuestion(record: SolvedQuestionRecord): Promise<void> {
  try {
    await kokpitDb.solvedQuestions.put(record);
    notifySolvedArchiveChanged();
  } catch {
    // Ignore storage quota or private mode failures gracefully
  }
}

export async function deleteSolvedQuestion(id: string): Promise<void> {
  try {
    await kokpitDb.solvedQuestions.delete(id);
    notifySolvedArchiveChanged();
  } catch {
    // Ignore
  }
}

export async function clearAllSolvedQuestions(): Promise<void> {
  try {
    await kokpitDb.solvedQuestions.clear();
    notifySolvedArchiveChanged();
  } catch {
    // Ignore
  }
}

export function subscribeSolvedQuestionsChanged(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = () => listener();
  window.addEventListener(SOLVED_ARCHIVE_CHANGED_EVENT, handler);
  return () => window.removeEventListener(SOLVED_ARCHIVE_CHANGED_EVENT, handler);
}
