import {
  ActivityEvent,
  CurriculumData,
  PdfWorkspaceSnapshot,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicTestRecord,
  WeeklyPlanItem,
} from '../types';
import { addDaysISO, getTodayISO } from './dateUtils';
import { isTopicCompleted } from './progressStats';

export interface ParsedCoachReply {
  replyText: string;
  suggestions: string[];
}

const START_MARKER = '<<<ONERI_SORULAR>>>';
const END_MARKER = '<<<BITIS>>>';

function sanitizeSuggestion(text: string): string {
  return text
    .replace(/^[-•*\d.)\s]+/, '')
    .replace(/^["'«»]+|["'«»]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function normalizeSuggestions(rawItems: unknown[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawItems) {
    if (typeof item !== 'string') continue;
    const cleaned = sanitizeSuggestion(item);
    if (cleaned.length < 6) continue;
    const key = cleaned.toLocaleLowerCase('tr-TR');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 4) break;
  }
  return out;
}

/**
 * Extracts and strips the structured <<<ONERI_SORULAR>>> ... <<<BITIS>>> suggestion
 * block from an AI Coach response so the chat bubble stays clean Markdown while
 * exposing 3-4 one-click follow-up prompts.
 */
export function parseCoachReplyWithSuggestions(rawText: string): ParsedCoachReply {
  const input = (rawText ?? '').trim();
  if (!input) return { replyText: '', suggestions: [] };

  const startIdx = input.indexOf(START_MARKER);
  if (startIdx === -1) {
    return { replyText: input, suggestions: [] };
  }

  const afterStart = input.slice(startIdx + START_MARKER.length);
  const endIdx = afterStart.indexOf(END_MARKER);
  const blockContent = (endIdx === -1 ? afterStart : afterStart.slice(0, endIdx)).trim();
  const trailing = endIdx === -1 ? '' : afterStart.slice(endIdx + END_MARKER.length).trim();

  const replyText = [input.slice(0, startIdx).trim(), trailing].filter(Boolean).join('\n\n').trim();

  // Strip optional markdown code fence around JSON
  const unfenced = blockContent
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let suggestions: string[] = [];
  try {
    const parsed = JSON.parse(unfenced);
    if (Array.isArray(parsed)) {
      suggestions = normalizeSuggestions(parsed);
    }
  } catch {
    // Fallback: extract bracketed array or split lines
    const arrMatch = unfenced.match(/\[[\s\S]*\]/);
    if (arrMatch) {
      try {
        const parsed = JSON.parse(arrMatch[0]);
        if (Array.isArray(parsed)) {
          suggestions = normalizeSuggestions(parsed);
        }
      } catch {
        // fall through to line split
      }
    }
    if (suggestions.length === 0) {
      suggestions = normalizeSuggestions(unfenced.split('\n'));
    }
  }

  return {
    replyText: replyText || input,
    suggestions,
  };
}

export interface ContextualSuggestionInput {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  recentActivities?: ActivityEvent[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  oabtEnabled: boolean;
  todayISO?: string;
}

/**
 * Builds dynamic, data-grounded one-click prompt suggestions based on the user's
 * real notes, studied-but-unnoted topics, test records, recent activities, and plans.
 */
export function buildContextualCoachSuggestions(
  input: ContextualSuggestionInput
): string[] {
  const todayISO = input.todayISO ?? getTodayISO();
  const visibleSubjectIds = new Set(
    input.curriculum.subjects
      .filter((s) => input.oabtEnabled || !s.isOabt)
      .map((s) => s.id)
  );
  const visibleTopics = input.curriculum.topics.filter((t) =>
    visibleSubjectIds.has(t.subjectId)
  );
  const topicById = new Map(visibleTopics.map((t) => [t.id, t]));

  const topicsWithImages = new Set((input.noteImages ?? []).map((img) => img.topicId));
  const notedTopics = visibleTopics
    .filter((t) => Boolean(input.progressMap[t.id]?.note?.trim()) || topicsWithImages.has(t.id))
    .sort((a, b) =>
      (input.progressMap[b.id]?.updatedAt ?? '').localeCompare(
        input.progressMap[a.id]?.updatedAt ?? ''
      )
    );

  const unnotedStudied = visibleTopics.filter((t) => {
    const p = input.progressMap[t.id];
    if (!p || p.note?.trim() || topicsWithImages.has(t.id)) return false;
    return (
      p.totalStudySeconds > 0 ||
      p.status === 'in_progress' ||
      isTopicCompleted(p) ||
      (p.completedSubtopics?.length ?? 0) > 0
    );
  });

  const latestTest = [...input.testRecords].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  )[0];

  const todayPendingPlans = input.weeklyPlans.filter(
    (p) => !p.completed && addDaysISO(p.weekStart, p.dayIndex) === todayISO
  );

  const suggestions: string[] = [];

  if ((input.pdfWorkspace?.unlearnedWrongCount ?? 0) > 0) {
    suggestions.push(
      `PDF Yanlış Defterimdeki ${input.pdfWorkspace?.unlearnedWrongCount} öğrenilmemiş soruyu ve hatalarımı inceleyip tekrar brifingi ver`
    );
  } else if (notedTopics.length > 0) {
    suggestions.push(
      `${notedTopics[0].title} dahil tüm notlarıma ve defter fotoğraflarıma göre bana net bir çalışma planı çıkar`
    );
  } else {
    suggestions.push('Mevcut durumuma göre bugün ilk hangi konudan ve nasıl başlamalıyım?');
  }

  if (unnotedStudied.length > 0) {
    suggestions.push(
      `Çalıştığım ama not almadığım ${unnotedStudied[0].title} konusunda hangi eksikleri kapatmalıyım?`
    );
  } else {
    suggestions.push('Hangi konulara not almışım, hangilerinde eksik veya boşluk var?');
  }

  if (latestTest) {
    const testTopic = topicById.get(latestTest.topicId)?.title ?? 'son testim';
    suggestions.push(`${testTopic} test sonucuma göre nasıl bir tekrar yapmalıyım?`);
  } else if (todayPendingPlans.length > 0) {
    suggestions.push('Bugünkü plan görevlerimi en verimli hangi sırayla bitirmeliyim?');
  } else if ((input.recentActivities?.length ?? 0) > 0) {
    suggestions.push('Son yaptığım işlemlere göre sıradaki en mantıklı adım ne?');
  } else {
    suggestions.push('Bu hafta için öncelik sırasına göre gerçekçi bir plan öner');
  }

  suggestions.push('Bu gece uyumadan önce bugün çalıştıklarım için 15 dakikalık tekrar çıkar');

  return normalizeSuggestions(suggestions);
}
