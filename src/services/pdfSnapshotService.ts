import { db as pdfDb } from '../pdf/db/database';
import type { PdfWorkspaceSnapshot } from '../types';

/**
 * Reads local Çalışma Defteri (PDF) IndexedDB data so the AI Coach can see
 * PDF study time, test scores, unlearned wrong questions, and pinned page notes
 * across all workspaces without extra network round-trips.
 */
export async function loadLocalPdfWorkspaceSnapshot(): Promise<PdfWorkspaceSnapshot | null> {
  try {
    const [pdfs, annotations, tests, attempts, wrongs, studyDays] = await Promise.all([
      pdfDb.pdfs.toArray(),
      pdfDb.pageAnnotations.toArray(),
      pdfDb.tests.toArray(),
      pdfDb.attempts.toArray(),
      pdfDb.wrongQuestions.toArray(),
      pdfDb.studyDays.toArray(),
    ]);

    const activePdfs = pdfs.filter((p) => !p.deleted);
    const pdfById = new Map(activePdfs.map((p) => [p.id, p]));
    const activeTests = tests.filter((t) => !t.deleted);
    const testById = new Map(activeTests.map((t) => [t.id, t]));

    const activeAttempts = attempts
      .filter((a) => !a.deleted)
      .sort((a, b) => (b.completedAt || 0) - (a.completedAt || 0));

    const activeWrongs = wrongs.filter((w) => !w.deleted);
    const unlearnedWrongs = activeWrongs
      .filter((w) => !w.learned)
      .sort((a, b) => (b.clientUpdatedAt || 0) - (a.clientUpdatedAt || 0));

    let totalPdfSeconds = 0;
    let totalSolvedQuestions = 0;
    for (const day of studyDays) {
      if (day.deleted) continue;
      totalPdfSeconds += Number(day.totalSeconds) || 0;
      totalSolvedQuestions += Number(day.questionsSolved) || 0;
    }

    const pinnedNotes: PdfWorkspaceSnapshot['pinnedNotes'] = [];
    const activeAnnotations = annotations
      .filter((a) => !a.deleted)
      .sort((a, b) => (b.clientUpdatedAt || 0) - (a.clientUpdatedAt || 0));

    for (const ann of activeAnnotations) {
      const pdf = pdfById.get(ann.pdfId);
      const pdfTitle = pdf?.title || 'PDF Notu';
      const subject = pdf?.subject || 'Genel';

      if (ann.note?.trim()) {
        pinnedNotes.push({
          pdfTitle,
          subject,
          page: ann.page,
          text: ann.note.trim().slice(0, 320),
        });
      }
      for (const pin of ann.notes ?? []) {
        if (pin.text?.trim()) {
          pinnedNotes.push({
            pdfTitle,
            subject,
            page: ann.page,
            text: pin.text.trim().slice(0, 320),
          });
        }
        if (pinnedNotes.length >= 30) break;
      }
      if (pinnedNotes.length >= 30) break;
    }

    if (
      activePdfs.length === 0 &&
      activeAttempts.length === 0 &&
      unlearnedWrongs.length === 0 &&
      pinnedNotes.length === 0 &&
      totalPdfSeconds === 0
    ) {
      return null;
    }

    return {
      activePdfCount: activePdfs.length,
      totalAttempts: activeAttempts.length,
      totalPdfSeconds,
      totalSolvedQuestions,
      unlearnedWrongCount: unlearnedWrongs.length,
      recentAttempts: activeAttempts.slice(0, 12).map((a) => {
        const test = testById.get(a.testId);
        return {
          testTitle: test?.title || 'PDF Testi',
          subject: a.subject || test?.subject || 'Genel',
          correct: Number(a.correctCount) || 0,
          wrong: Number(a.wrongCount) || 0,
          blank: Number(a.blankCount) || 0,
          net: Number(a.netScore) || 0,
          completedAt: Number(a.completedAt) || 0,
        };
      }),
      unlearnedWrongs: unlearnedWrongs.slice(0, 20).map((w) => ({
        subject: w.subject || 'Genel',
        questionNumber: Number(w.questionNumber) || 0,
        page: Number(w.page) || 1,
        correctAnswer: w.correctAnswer || '?',
        userAnswer: w.userAnswer || '-',
        note: (w.note || '').trim().slice(0, 240),
      })),
      pinnedNotes,
    };
  } catch {
    return null;
  }
}
