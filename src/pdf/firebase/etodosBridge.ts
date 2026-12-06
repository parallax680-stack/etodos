import { getApp } from 'firebase/app';
import { collection, doc, getDoc, getDocs, getFirestore } from 'firebase/firestore';

const ETODOS_DATABASE_ID = 'ai-studio-ssade-d96f47dd-0713-431c-8166-75a2d2a3d892';

export interface EtodosTodayItem {
  id: string;
  title: string;
  plannedMinutes: number;
  completed: boolean;
  note: string;
}

export interface EtodosCockpitSummary {
  connected: boolean;
  alesDate: string;
  agsDate: string;
  dailyTargetMinutes: number;
  todayItems: EtodosTodayItem[];
  totalWeekItems: number;
  errorMessage?: string;
}

function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysISO(baseISO: string, days: number): string {
  const [y, m, d] = baseISO.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

export async function fetchEtodosCockpitSummary(uid: string): Promise<EtodosCockpitSummary | null> {
  if (!uid) return null;
  try {
    const etodosDb = getFirestore(getApp(), ETODOS_DATABASE_ID);
    const [metaSnap, plansSnap] = await Promise.all([
      getDoc(doc(etodosDb, 'users', uid)),
      getDocs(collection(etodosDb, 'users', uid, 'weeklyPlans')),
    ]);

    if (!metaSnap.exists()) {
      return null;
    }

    const meta = metaSnap.data() as {
      settings?: { alesDate?: string; agsDate?: string; dailyTargetMinutes?: number };
      curriculum?: { topics?: Array<{ id?: string; title?: string }> };
    };

    const topicTitleById = new Map<string, string>();
    for (const t of meta.curriculum?.topics ?? []) {
      if (t?.id && t?.title) {
        topicTitleById.set(t.id, t.title);
      }
    }

    const todayISO = getTodayISO();
    const todayItems: EtodosTodayItem[] = [];
    let totalWeekItems = 0;

    for (const d of plansSnap.docs) {
      const p = d.data() as {
        weekStart?: string;
        dayIndex?: number;
        topicId?: string;
        plannedMinutes?: number;
        completed?: boolean;
        note?: string;
      };
      totalWeekItems += 1;
      if (p.weekStart && typeof p.dayIndex === 'number') {
        const itemDate = addDaysISO(p.weekStart, p.dayIndex);
        if (itemDate === todayISO) {
          todayItems.push({
            id: d.id,
            title: topicTitleById.get(p.topicId ?? '') ?? p.topicId ?? 'Konu',
            plannedMinutes: Number(p.plannedMinutes) || 60,
            completed: Boolean(p.completed),
            note: typeof p.note === 'string' ? p.note : '',
          });
        }
      }
    }

    return {
      connected: true,
      alesDate: meta.settings?.alesDate ?? '2027-04-18',
      agsDate: meta.settings?.agsDate ?? '2027-05-08',
      dailyTargetMinutes: Number(meta.settings?.dailyTargetMinutes) || 180,
      todayItems,
      totalWeekItems,
    };
  } catch (err) {
    return {
      connected: false,
      alesDate: '2027-04-18',
      agsDate: '2027-05-08',
      dailyTargetMinutes: 180,
      todayItems: [],
      totalWeekItems: 0,
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
