import { getApp } from 'firebase/app';
import { collection, getDocs, getFirestore } from 'firebase/firestore';

const CALISMADEFTERI_DATABASE_ID = 'ai-studio-cf3ab22b-6546-4849-8afa-44f5b8d2fd2d';

export interface PdfRecentAttempt {
  id: string;
  testTitle: string;
  subject: string;
  correct: number;
  wrong: number;
  blank: number;
  net: number;
  finishedAt: number;
}

export interface CalismaDefteriSummary {
  connected: boolean;
  totalPdfMinutes: number;
  totalSolvedQuestions: number;
  unlearnedWrongCount: number;
  activePdfCount: number;
  recentAttempts: PdfRecentAttempt[];
  errorMessage?: string;
}

export async function fetchCalismaDefteriSummary(
  uid: string
): Promise<CalismaDefteriSummary | null> {
  if (!uid) return null;
  try {
    const pdfDb = getFirestore(getApp(), CALISMADEFTERI_DATABASE_ID);
    const [daysSnap, attemptsSnap, wrongsSnap, pdfsSnap, testsSnap] = await Promise.all([
      getDocs(collection(pdfDb, 'users', uid, 'studyDays')),
      getDocs(collection(pdfDb, 'users', uid, 'attempts')),
      getDocs(collection(pdfDb, 'users', uid, 'wrongQuestions')),
      getDocs(collection(pdfDb, 'users', uid, 'pdfs')),
      getDocs(collection(pdfDb, 'users', uid, 'tests')),
    ]);

    let totalPdfMinutes = 0;
    let totalSolvedQuestions = 0;
    for (const d of daysSnap.docs) {
      const row = d.data() as {
        minutesStudied?: number;
        questionsSolved?: number;
        deleted?: boolean;
      };
      if (row.deleted) continue;
      totalPdfMinutes += Number(row.minutesStudied) || 0;
      totalSolvedQuestions += Number(row.questionsSolved) || 0;
    }

    let unlearnedWrongCount = 0;
    for (const d of wrongsSnap.docs) {
      const row = d.data() as { deleted?: boolean; learned?: boolean };
      if (!row.deleted && !row.learned) unlearnedWrongCount += 1;
    }

    let activePdfCount = 0;
    for (const d of pdfsSnap.docs) {
      const row = d.data() as { deleted?: boolean };
      if (!row.deleted) activePdfCount += 1;
    }

    const testMetaById = new Map<string, { title: string; subject: string }>();
    for (const d of testsSnap.docs) {
      const t = d.data() as { title?: string; subject?: string; deleted?: boolean };
      if (!t.deleted) {
        testMetaById.set(d.id, {
          title: t.title || 'PDF Testi',
          subject: t.subject || 'Genel',
        });
      }
    }

    const attemptsList: PdfRecentAttempt[] = [];
    for (const d of attemptsSnap.docs) {
      const a = d.data() as {
        testId?: string;
        correct?: number;
        wrong?: number;
        blank?: number;
        net?: number;
        finishedAt?: number;
        deleted?: boolean;
      };
      if (a.deleted) continue;
      const meta = testMetaById.get(a.testId ?? '');
      attemptsList.push({
        id: d.id,
        testTitle: meta?.title ?? 'PDF Testi',
        subject: meta?.subject ?? 'Genel',
        correct: Number(a.correct) || 0,
        wrong: Number(a.wrong) || 0,
        blank: Number(a.blank) || 0,
        net: Number(a.net) || 0,
        finishedAt: Number(a.finishedAt) || 0,
      });
    }

    attemptsList.sort((a, b) => b.finishedAt - a.finishedAt);

    return {
      connected: true,
      totalPdfMinutes,
      totalSolvedQuestions,
      unlearnedWrongCount,
      activePdfCount,
      recentAttempts: attemptsList.slice(0, 5),
    };
  } catch (err) {
    return {
      connected: false,
      totalPdfMinutes: 0,
      totalSolvedQuestions: 0,
      unlearnedWrongCount: 0,
      activePdfCount: 0,
      recentAttempts: [],
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
