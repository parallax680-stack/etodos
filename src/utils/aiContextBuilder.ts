import {
  ActiveTimerState,
  ActivityEvent,
  AppSettings,
  CoachMemoryItem,
  CurriculumData,
  CurriculumTopic,
  PdfWorkspaceSnapshot,
  SolvedQuestionRecord,
  StudyLogEntry,
  TopicNoteImage,
  TopicProgress,
  TopicStatus,
  TopicTestRecord,
  WeeklyDayConfig,
  WeeklyPlanItem,
} from '../types';
import {
  TURKISH_WEEKDAYS,
  addDaysISO,
  daysUntil,
  formatDuration,
  formatLocalDateTime,
  formatTurkishDate,
  getLocalTimeHM,
  getTodayISO,
} from './dateUtils';
import {
  getPhaseProgressList,
  getSubjectPhase,
  getWeakAndWeeklyReviewQueue,
} from './priorityEngine';
import { calculateExamStats, isTopicCompleted } from './progressStats';

export interface FullCockpitContextInput {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  logs: StudyLogEntry[];
  testRecords: TopicTestRecord[];
  weeklyPlans: WeeklyPlanItem[];
  weeklyDayConfigs?: Record<string, WeeklyDayConfig>;
  recentActivities?: ActivityEvent[];
  noteImages?: TopicNoteImage[];
  pdfWorkspace?: PdfWorkspaceSnapshot | null;
  coachMemories?: CoachMemoryItem[];
  solvedQuestions?: SolvedQuestionRecord[];
  conversationDigest?: string;
  timer?: ActiveTimerState;
  elapsedTimerSeconds?: number;
  settings: AppSettings;
  todayISO?: string;
  nowTimeHM?: string;
  maxChars?: number;
}

export interface FullCockpitContextStats {
  visibleTopicsCount: number;
  completedTopicsCount: number;
  inProgressTopicsCount: number;
  notedTopicsCount: number;
  unnotedTopicsCount: number;
  unnotedStudiedTopicsCount: number;
  noteImagesCount: number;
  pdfUnlearnedWrongCount: number;
  coachMemoriesCount: number;
  solvedQuestionsCount: number;
  testRecordsCount: number;
  logsCount: number;
  weeklyPlansCount: number;
  topicChatsCount: number;
  activitiesCount: number;
  charCount: number;
  truncated: boolean;
}

export interface FullCockpitContextResult {
  contextText: string;
  stats: FullCockpitContextStats;
}

const DEFAULT_MAX_CHARS = 250_000;

function scrubSensitiveTokens(text: string): string {
  return text.replace(/AIza[0-9A-Za-z_-]{10,}/g, '[GİZLİ]');
}

function cleanInlineText(text: string, maxLen: number): string {
  const scrubbed = scrubSensitiveTokens(text).replace(/\r\n/g, '\n').trim();
  if (scrubbed.length <= maxLen) return scrubbed;
  return `${scrubbed.slice(0, maxLen).trimEnd()}…`;
}

function formatTopicStatusTR(status?: TopicStatus): string {
  switch (status) {
    case 'mastered':
      return 'Pekiştirildi';
    case 'completed_pending_review':
      return 'Bitti (Tekrar Bekliyor)';
    case 'in_progress':
      return 'Devam Ediyor';
    case 'not_started':
    default:
      return 'Başlanmadı';
  }
}

function poolLabel(pool: CurriculumTopic['pool']): string {
  if (pool === 'common') return 'Ortak';
  if (pool === 'ales') return 'ALES';
  return 'MEB-AGS';
}

function formatReviewSummary(progress?: TopicProgress): string {
  if (!progress) return 'Tekrar yok';
  const parts: string[] = [];
  if (progress.reviews.r2.completed) {
    parts.push(`Haftalık tekrar yapıldı (${progress.reviews.r2.completedAt ?? '-'})`);
  } else if (progress.reviews.r2.dueDate) {
    parts.push(`Haftalık tekrar hedefi: ${progress.reviews.r2.dueDate}`);
  }
  if (progress.reviews.r3.completed) {
    parts.push(`Aylık tekrar yapıldı (${progress.reviews.r3.completedAt ?? '-'})`);
  } else if (progress.reviews.r3.dueDate) {
    parts.push(`Aylık tekrar hedefi: ${progress.reviews.r3.dueDate}`);
  }
  if (progress.endOfDayReviewedAt) {
    parts.push(`Son gün sonu tekrar: ${progress.endOfDayReviewedAt}`);
  }
  return parts.length > 0 ? parts.join(' | ') : 'Tekrar planı yok';
}

/**
 * Serializes the ENTIRE live study cockpit (every visible subject & topic, statuses,
 * subtopics done vs remaining, ALL personal notes & which topics lack notes, topic AI
 * chat traces, ALL test records, study logs with descriptions, weekly/daily plans & day
 * notes, and active timer state) into a clean Turkish Markdown briefing for the AI Coach.
 */
export function buildFullCockpitContext(
  input: FullCockpitContextInput
): FullCockpitContextResult {
  const {
    curriculum,
    progressMap,
    logs,
    testRecords,
    weeklyPlans,
    weeklyDayConfigs = {},
    recentActivities = [],
    noteImages = [],
    pdfWorkspace = null,
    coachMemories = [],
    solvedQuestions = [],
    conversationDigest = '',
    timer,
    elapsedTimerSeconds = 0,
    settings,
    maxChars = DEFAULT_MAX_CHARS,
  } = input;

  const imagesByTopicId = new Map<string, TopicNoteImage[]>();
  for (const img of noteImages) {
    if (!img?.topicId) continue;
    const arr = imagesByTopicId.get(img.topicId) ?? [];
    arr.push(img);
    imagesByTopicId.set(img.topicId, arr);
  }

  const todayISO = input.todayISO ?? getTodayISO();
  const nowTimeHM = input.nowTimeHM ?? getLocalTimeHM();
  const tomorrowISO = addDaysISO(todayISO, 1);
  const sevenDaysAgoISO = addDaysISO(todayISO, -6);

  const visibleSubjects = curriculum.subjects
    .filter((s) => settings.oabtEnabled || !s.isOabt)
    .sort((a, b) => a.order - b.order);

  const visibleSubjectIds = new Set(visibleSubjects.map((s) => s.id));
  const subjectById = new Map(visibleSubjects.map((s) => [s.id, s]));

  const visibleTopics = curriculum.topics
    .filter((t) => visibleSubjectIds.has(t.subjectId))
    .sort((a, b) => a.order - b.order);

  const topicById = new Map(curriculum.topics.map((t) => [t.id, t]));
  const stats = calculateExamStats(curriculum, progressMap, settings.oabtEnabled);
  const phases = getPhaseProgressList(curriculum, progressMap, settings.oabtEnabled);
  const weakQueue = getWeakAndWeeklyReviewQueue(
    curriculum,
    progressMap,
    testRecords,
    todayISO,
    settings.oabtEnabled
  );

  // Counters
  let completedTopicsCount = 0;
  let inProgressTopicsCount = 0;
  const notedTopicsDetailed: Array<{
    subjectName: string;
    topicTitle: string;
    note: string;
    photoTranscripts: string[];
    rawPhotoCount: number;
  }> = [];
  const unnotedTopicTitles: string[] = [];
  const unnotedStudiedTopicTitles: string[] = [];
  let topicChatsCount = 0;

  const testsByTopicId = new Map<string, TopicTestRecord[]>();
  for (const rec of testRecords) {
    const arr = testsByTopicId.get(rec.topicId) ?? [];
    arr.push(rec);
    testsByTopicId.set(rec.topicId, arr);
  }

  for (const t of visibleTopics) {
    const prog = progressMap[t.id];
    const trimmedNote = prog?.note?.trim() ?? '';
    const topicImgs = imagesByTopicId.get(t.id) ?? [];
    const readyTranscripts = topicImgs
      .filter((img) => img.extractedText?.trim())
      .map((img, idx) => {
        const cap = img.caption?.trim() ? ` (${cleanInlineText(img.caption, 80)})` : '';
        return `[Defter Fotoğrafı #${idx + 1}${cap}]: ${cleanInlineText(img.extractedText, 1800)}`;
      });
    const hasNote = Boolean(trimmedNote) || topicImgs.length > 0;
    const hasStudy =
      (prog?.totalStudySeconds ?? 0) > 0 ||
      prog?.status === 'in_progress' ||
      isTopicCompleted(prog) ||
      (prog?.completedSubtopics?.length ?? 0) > 0;

    if (isTopicCompleted(prog)) completedTopicsCount += 1;
    else if (prog?.status === 'in_progress') inProgressTopicsCount += 1;

    if (hasNote) {
      notedTopicsDetailed.push({
        subjectName: subjectById.get(t.subjectId)?.name ?? '',
        topicTitle: t.title,
        note: cleanInlineText(trimmedNote, 4000),
        photoTranscripts: readyTranscripts,
        rawPhotoCount: topicImgs.length,
      });
    } else {
      unnotedTopicTitles.push(t.title);
      if (hasStudy) {
        unnotedStudiedTopicTitles.push(t.title);
      }
    }

    if (prog?.aiChatHistory && prog.aiChatHistory.length > 0) {
      topicChatsCount += 1;
    }
  }

  // Study duration totals
  const totalAllTimeSeconds = logs.reduce((acc, l) => acc + (l.durationSeconds || 0), 0);
  const todaySeconds = logs
    .filter((l) => l.date === todayISO)
    .reduce((acc, l) => acc + (l.durationSeconds || 0), 0);
  const last7DaysSeconds = logs
    .filter((l) => l.date >= sevenDaysAgoISO && l.date <= todayISO)
    .reduce((acc, l) => acc + (l.durationSeconds || 0), 0);

  const sections: string[] = [];

  // 1. Genel Durum & Sınav Takvimi
  const phaseLine = phases
    .map((p) => `${p.label}: %${p.percent} (${p.completed}/${p.total})`)
    .join(' | ');

  sections.push(
    [
      '### 1. GENEL DURUM & SINAV TAKVİMİ',
      `- Bugün: ${formatTurkishDate(todayISO)} (${todayISO}) · Yerel Saat: ${nowTimeHM}`,
      `- ALES/1: ${settings.alesDate} (${daysUntil(settings.alesDate)} gün kaldı) · Tamamlama: %${stats.alesPercent}`,
      `- MEB-AGS-P1: ${settings.agsDate} (${daysUntil(settings.agsDate)} gün kaldı) · Ağırlıklı Tamamlama: %${stats.agsWeightedPercent}`,
      `- ÖABT Durumu: ${settings.oabtEnabled ? `Açık (${settings.oabtBranchName || 'Branş'})` : 'Kapalı (ÖABT yok)'}`,
      `- Günlük Hedef Süre: ${settings.dailyTargetMinutes} dk`,
      `- Aşama İlerlemesi: ${phaseLine}`,
      `- Konu Özeti: Toplam ${visibleTopics.length} konu | ${completedTopicsCount} bitti | ${inProgressTopicsCount} devam ediyor | ${visibleTopics.length - completedTopicsCount - inProgressTopicsCount} başlanmadı`,
      `- Odak Süreleri: Bugün ${formatDuration(todaySeconds)} | Son 7 gün ${formatDuration(last7DaysSeconds)} | Tüm zamanlar ${formatDuration(totalAllTimeSeconds)} (${logs.length} oturum)`,
    ].join('\n')
  );

  // Kalıcı Koç Belleği & Özetlenmiş Geçmiş (Varsa)
  if (coachMemories.length > 0 || conversationDigest.trim()) {
    const memoryLines = [`### KALICI KOÇ BELLEĞİ & HAFIZA (${coachMemories.length} kalıcı kural)`];
    for (const mem of coachMemories.slice(0, 60)) {
      memoryLines.push(`- [${mem.category}] ${cleanInlineText(mem.content, 240)}`);
    }
    if (conversationDigest.trim()) {
      memoryLines.push(`- **Önceki Konuşmaların Özeti:** ${cleanInlineText(conversationDigest, 2500)}`);
    }
    sections.push(memoryLines.join('\n'));
  }

  // 2. Aktif Kronometre / Pomodoro
  if (timer?.topicId) {
    const activeTopic = topicById.get(timer.topicId);
    const modeLabel = timer.mode === 'pomodoro' ? `Pomodoro (${timer.pomodoroWorkMinutes}/${timer.pomodoroBreakMinutes} dk, faz: ${timer.pomodoroPhase})` : 'Kronometre';
    const stateLabel = timer.isRunning ? 'ŞU AN ÇALIŞIYOR' : 'Duraklatılmış';
    const lapSummary =
      timer.laps.length > 0
        ? ` | Turlar: ${timer.laps.map((l) => `#${l.index} ${cleanInlineText(l.label, 40)} (+${formatDuration(l.lapSeconds)})`).join(', ')}`
        : '';
    sections.push(
      [
        '### 2. AKTİF ODAK OTURUMU',
        `- Konu: ${activeTopic?.title ?? timer.topicId} | Mod: ${modeLabel} | Durum: ${stateLabel} | Geçen: ${formatDuration(elapsedTimerSeconds)}${lapSummary}`,
      ].join('\n')
    );
  }

  // 3. Aldığın Tüm Kişisel Notlar & Defter Fotoğrafları (Tam Metin)
  const noteSectionLines: string[] = [
    `### 3. ALDIĞIN TÜM KİŞİSEL NOTLAR VE DEFTER FOTOĞRAFLARI (${notedTopicsDetailed.length}/${visibleTopics.length} konu notlu · ${noteImages.length} fotoğraf)`,
  ];
  if (notedTopicsDetailed.length > 0) {
    for (const item of notedTopicsDetailed) {
      const subjSuffix = item.subjectName ? ` [${item.subjectName}]` : '';
      const photoSuffix = item.rawPhotoCount > 0 ? ` (${item.rawPhotoCount} defter fotoğrafı)` : '';
      noteSectionLines.push(`- **${item.topicTitle}${subjSuffix}${photoSuffix}:**`);
      if (item.note) {
        noteSectionLines.push(`  ${item.note.replace(/\n/g, '\n  ')}`);
      }
      for (const tr of item.photoTranscripts) {
        noteSectionLines.push(`  • ${tr.replace(/\n/g, '\n    ')}`);
      }
      if (item.rawPhotoCount > item.photoTranscripts.length) {
        const unreadCount = item.rawPhotoCount - item.photoTranscripts.length;
        noteSectionLines.push(`  • (${unreadCount} fotoğraf henüz metne çevrilmedi; sohbetten görsel olarak seçilebilir)`);
      }
    }
  } else {
    noteSectionLines.push('- Henüz hiçbir konuya kişisel not veya not fotoğrafı eklenmemiş.');
  }
  noteSectionLines.push(
    `- Çalışılmış Ama Henüz Not Alınmamış Konular (${unnotedStudiedTopicTitles.length}): ${unnotedStudiedTopicTitles.length > 0 ? unnotedStudiedTopicTitles.join(', ') : 'Yok'}`
  );
  noteSectionLines.push(
    `- Hiç Not Alınmamış Tüm Konular (${unnotedTopicTitles.length}): ${unnotedTopicTitles.length > 0 ? unnotedTopicTitles.join(', ') : 'Yok (tüm konularda not var)'}`
  );
  sections.push(noteSectionLines.join('\n'));

  // 4. Tekrar & Öncelik Kuyruğu
  if (weakQueue.length > 0) {
    sections.push(
      [
        `### 4. TEKRAR & DİKKAT KUYRUĞU (${weakQueue.length} konu)`,
        ...weakQueue.map(
          (w) =>
            `- ${w.topic.title} [${w.subjectName}] — Sebep: ${w.reasonLabel}${w.dueDate ? ` (Tarih: ${w.dueDate})` : ''}`
        ),
      ].join('\n')
    );
  } else {
    sections.push('### 4. TEKRAR & DİKKAT KUYRUĞU\n- Şu an geciken veya acil tekrar bekleyen konu yok.');
  }

  // 5. TÜM MÜFREDAT KONULARI, ALT BAŞLIKLAR & KİŞİSEL NOTLAR
  const curriculumLines: string[] = ['### 5. TÜM MÜFREDAT KONULARI, İLERLEME, ALT BAŞLIKLAR VE KİŞİSEL NOTLAR'];
  for (const subj of visibleSubjects) {
    const subjTopics = visibleTopics.filter((t) => t.subjectId === subj.id);
    const doneCount = subjTopics.filter((t) => isTopicCompleted(progressMap[t.id])).length;
    const subjSeconds = logs
      .filter((l) => l.subjectId === subj.id)
      .reduce((acc, l) => acc + (l.durationSeconds || 0), 0);
    const phase = getSubjectPhase(subj);
    const weightInfo = subj.weightPercent ? `, AGS ağırlık %${subj.weightPercent}` : '';
    curriculumLines.push(
      `\n#### [Aşama ${phase} · ${poolLabel(subj.pool)}] ${subj.name} (${doneCount}/${subjTopics.length} bitti, ${formatDuration(subjSeconds)}${weightInfo})`
    );

    for (const topic of subjTopics) {
      const prog = progressMap[topic.id];
      const statusText = formatTopicStatusTR(prog?.status);
      const studySec = prog?.totalStudySeconds ?? 0;
      const doneSubIds = new Set(prog?.completedSubtopics ?? []);
      const doneSubs = topic.subtopics.filter((s) => doneSubIds.has(s.id)).map((s) => s.title);
      const remainingSubs = topic.subtopics.filter((s) => !doneSubIds.has(s.id)).map((s) => s.title);
      const topicTests = testsByTopicId.get(topic.id) ?? [];

      const topicImgsCount = (imagesByTopicId.get(topic.id) ?? []).length;
      const metaParts = [
        `Durum: ${statusText}`,
        `Süre: ${formatDuration(studySec)}`,
        `Alt başlık: ${doneSubs.length}/${topic.subtopics.length}`,
      ];
      if (topicImgsCount > 0) metaParts.push(`Defter Fotoğrafı: ${topicImgsCount} adet`);
      if (prog?.completedAt) metaParts.push(`Bitiş: ${prog.completedAt}`);
      if (topicTests.length > 0) metaParts.push(`Test: ${topicTests.length} adet`);
      else if (studySec > 0 || prog?.status !== 'not_started') metaParts.push('Test: Henüz çözülmedi');

      const reviewText = formatReviewSummary(prog);
      if (reviewText !== 'Tekrar planı yok') metaParts.push(reviewText);

      curriculumLines.push(`- **${topic.title}** (${metaParts.join(' | ')})`);

      // Subtopic breakdown whenever partially completed or actively studied
      if (doneSubs.length > 0 && remainingSubs.length > 0) {
        curriculumLines.push(`  • Biten alt başlıklar: ${doneSubs.join(', ')}`);
        curriculumLines.push(`  • Kalan alt başlıklar: ${remainingSubs.join(', ')}`);
      } else if (prog?.status === 'in_progress' && remainingSubs.length > 0) {
        curriculumLines.push(`  • Kalan alt başlıklar: ${remainingSubs.join(', ')}`);
      }

      // Personal note reference (full text already included prominently in Section 3)
      const rawNote = prog?.note?.trim();
      if (rawNote || topicImgsCount > 0) {
        curriculumLines.push(
          `  • Kişisel Not & Fotoğraf: Mevcut (3. bölümde tam metni paylaşıldı${
            topicImgsCount > 0 ? ` · ${topicImgsCount} fotoğraf` : ''
          })`
        );
      } else {
        curriculumLines.push('  • Kişisel Not: (Not alınmamış)');
      }

      // Topic AI summary / simple explanation / chat highlights if any exist
      if (prog?.aiSummary?.trim()) {
        curriculumLines.push(`  • Kayıtlı Konu Özeti: ${cleanInlineText(prog.aiSummary, 500)}`);
      }
      if (prog?.aiSimpleExplanation?.trim()) {
        curriculumLines.push(`  • Kayıtlı Sade Anlatım: ${cleanInlineText(prog.aiSimpleExplanation, 500)}`);
      }
      if (prog?.aiChatHistory && prog.aiChatHistory.length > 0) {
        const recentTopicMsgs = prog.aiChatHistory.slice(-4);
        const formattedMsgs = recentTopicMsgs
          .map(
            (m) =>
              `${m.role === 'user' ? 'Aday' : 'Asistan'}: ${cleanInlineText(m.text, 220)}${m.hasImage ? ' [Soru fotoğrafı]' : ''}`
          )
          .join(' || ');
        curriculumLines.push(`  • Konu İçi AI Sohbet Özeti (${prog.aiChatHistory.length} mesaj): ${formattedMsgs}`);
      }
    }
  }
  sections.push(curriculumLines.join('\n'));

  // 6. TÜM KONU TEST KAYITLARI
  const sortedTests = [...testRecords].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  if (sortedTests.length > 0) {
    const testLines = [`### 6. TÜM KONU TESTİ KAYITLARI (${sortedTests.length} kayıt)`];
    for (const rec of sortedTests.slice(0, 80)) {
      const topic = topicById.get(rec.topicId);
      const subj = topic ? subjectById.get(topic.subjectId) : undefined;
      const total = rec.correct + rec.wrong + rec.blank;
      const net = Number((rec.correct - rec.wrong / 4).toFixed(2));
      const pct = total > 0 ? Math.round((rec.correct / total) * 100) : 0;
      const noteSuffix = rec.note?.trim() ? ` | Not: ${cleanInlineText(rec.note, 240)}` : '';
      testLines.push(
        `- ${rec.date} · ${topic?.title ?? rec.topicId}${subj ? ` [${subj.name}]` : ''}: ${rec.correct}D ${rec.wrong}Y ${rec.blank}B (Toplam ${total}, Net ${net}, %${pct})${noteSuffix}`
      );
    }
    sections.push(testLines.join('\n'));
  } else {
    sections.push('### 6. TÜM KONU TESTİ KAYITLARI\n- Henüz kaydedilmiş konu testi yok.');
  }

  // 7. ÇALIŞMA GÜNLÜĞÜ & OTURUM KAYITLARI
  const sortedLogs = [...logs].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '') || (b.createdAt || '').localeCompare(a.createdAt || '')
  );
  if (sortedLogs.length > 0) {
    const logLines = [`### 7. ÇALIŞMA GÜNLÜĞÜ VE OTURUM KAYITLARI (Toplam ${sortedLogs.length} oturum)`];
    for (const l of sortedLogs.slice(0, 80)) {
      const desc = l.description?.trim() ? ` | Not: ${cleanInlineText(l.description, 260)}` : '';
      const src = l.source === 'timer' ? 'Kronometre' : 'Manuel';
      logLines.push(
        `- ${l.date} · [${l.exam}] ${l.topicTitle} (${l.subjectName}): ${formatDuration(l.durationSeconds)} | ${l.evaluation} | ${src}${desc}`
      );
    }
    sections.push(logLines.join('\n'));
  } else {
    sections.push('### 7. ÇALIŞMA GÜNLÜĞÜ VE OTURUM KAYITLARI\n- Henüz çalışma oturumu kaydı yok.');
  }

  // 8. HAFTALIK & GÜNLÜK PLANLAR + GÜN NOTLARI
  const enrichedPlans = weeklyPlans
    .map((p) => ({
      ...p,
      isoDate: addDaysISO(p.weekStart, p.dayIndex),
      topicTitle: topicById.get(p.topicId)?.title ?? p.topicId,
    }))
    .sort((a, b) => a.isoDate.localeCompare(b.isoDate));

  const planLines: string[] = [`### 8. HAFTALIK VE GÜNLÜK ÇALIŞMA PLANLARI (${enrichedPlans.length} görev)`];
  if (enrichedPlans.length > 0) {
    const overduePending = enrichedPlans.filter((p) => p.isoDate < todayISO && !p.completed);
    const todayPlans = enrichedPlans.filter((p) => p.isoDate === todayISO);
    const tomorrowPlans = enrichedPlans.filter((p) => p.isoDate === tomorrowISO);
    const upcomingPlans = enrichedPlans.filter((p) => p.isoDate > tomorrowISO);
    const pastCompleted = enrichedPlans.filter((p) => p.isoDate < todayISO && p.completed);

    const fmtPlan = (p: (typeof enrichedPlans)[number]) => {
      const dayName = TURKISH_WEEKDAYS[p.dayIndex] ?? '';
      const note = p.note?.trim() ? ` | Görev Notu: ${cleanInlineText(p.note, 180)}` : '';
      return `  • ${p.isoDate} (${dayName}) [${p.completed ? 'Tamamlandı' : 'Bekliyor'}] ${p.topicTitle} (${p.plannedMinutes} dk)${note}`;
    };

    if (todayPlans.length > 0) {
      planLines.push('- **Bugünün Görevleri:**');
      todayPlans.forEach((p) => planLines.push(fmtPlan(p)));
    } else {
      planLines.push('- **Bugünün Görevleri:** Boş');
    }

    if (tomorrowPlans.length > 0) {
      planLines.push('- **Yarının Görevleri:**');
      tomorrowPlans.forEach((p) => planLines.push(fmtPlan(p)));
    } else {
      planLines.push('- **Yarının Görevleri:** Boş');
    }

    if (overduePending.length > 0) {
      planLines.push(`- **Geçmişten Tamamlanmayan / Ertelenen Görevler (${overduePending.length}):**`);
      overduePending.slice(-20).forEach((p) => planLines.push(fmtPlan(p)));
    }

    if (upcomingPlans.length > 0) {
      planLines.push(`- **İleri Tarihli Planlanan Görevler (${upcomingPlans.length}):**`);
      upcomingPlans.slice(0, 35).forEach((p) => planLines.push(fmtPlan(p)));
    }

    if (pastCompleted.length > 0) {
      planLines.push(`- **Geçmişte Tamamlanan Plan Görevleri (${pastCompleted.length}):**`);
      pastCompleted.slice(-20).forEach((p) => planLines.push(fmtPlan(p)));
    }
  } else {
    planLines.push('- Henüz haftalık/günlük plan eklenmemiş.');
  }

  // Daily custom notes from weeklyDayConfigs
  const dayConfigEntries = Object.values(weeklyDayConfigs)
    .filter((cfg) => cfg && (cfg.note?.trim() || cfg.targetMinutes > 0))
    .map((cfg) => ({
      ...cfg,
      isoDate: addDaysISO(cfg.weekStart, cfg.dayIndex),
    }))
    .sort((a, b) => b.isoDate.localeCompare(a.isoDate))
    .slice(0, 21);

  if (dayConfigEntries.length > 0) {
    planLines.push('- **Günlük Özel Notlar ve Hedefler:**');
    for (const cfg of dayConfigEntries) {
      const noteText = cfg.note?.trim() ? ` | Not: ${cleanInlineText(cfg.note, 220)}` : '';
      planLines.push(`  • ${cfg.isoDate} (${TURKISH_WEEKDAYS[cfg.dayIndex] ?? ''}): Hedef ${cfg.targetMinutes} dk${noteText}`);
    }
  }
  sections.push(planLines.join('\n'));

  // 9. PDF ÇALIŞMA DEFTERİ & YANLIŞ DEFTERİ (Tüm Çalışma Alanları Senkronu)
  if (pdfWorkspace) {
    const pdfLines: string[] = [
      `### 9. PDF ÇALIŞMA DEFTERİ & YANLIŞ DEFTERİ (${pdfWorkspace.activePdfCount} PDF · ${pdfWorkspace.totalSolvedQuestions} soru · ${formatDuration(pdfWorkspace.totalPdfSeconds)} PDF odak · ${pdfWorkspace.unlearnedWrongCount} öğrenilmemiş yanlış)`,
    ];
    if (pdfWorkspace.recentAttempts.length > 0) {
      pdfLines.push('- **Son PDF Test Denemeleri:**');
      for (const att of pdfWorkspace.recentAttempts.slice(0, 10)) {
        pdfLines.push(
          `  • [${att.subject}] ${cleanInlineText(att.testTitle, 100)}: ${att.correct}D ${att.wrong}Y ${att.blank}B (Net ${att.net})`
        );
      }
    }
    if (pdfWorkspace.unlearnedWrongs.length > 0) {
      pdfLines.push(`- **Öğrenilmemiş Yanlış Sorular (İlk ${Math.min(pdfWorkspace.unlearnedWrongs.length, 15)} kayıt):**`);
      for (const wr of pdfWorkspace.unlearnedWrongs.slice(0, 15)) {
        const noteText = wr.note ? ` | Not: ${cleanInlineText(wr.note, 180)}` : '';
        pdfLines.push(
          `  • [${wr.subject}] Soru #${wr.questionNumber} (s.${wr.page}): İşaretlenen ${wr.userAnswer} → Doğru ${wr.correctAnswer}${noteText}`
        );
      }
    }
    if (pdfWorkspace.pinnedNotes.length > 0) {
      pdfLines.push(`- **PDF Sayfa İğne Notları (Son ${Math.min(pdfWorkspace.pinnedNotes.length, 15)}):**`);
      for (const pn of pdfWorkspace.pinnedNotes.slice(0, 15)) {
        pdfLines.push(
          `  • ${cleanInlineText(pn.pdfTitle, 80)} [${pn.subject}] s.${pn.page}: ${cleanInlineText(pn.text, 240)}`
        );
      }
    }
    sections.push(pdfLines.join('\n'));
  }

  // 10. SON UYGULAMA İŞLEMLERİ (CANLI AKTİVİTE AKIŞI)
  if (recentActivities.length > 0) {
    const activityLines = [
      `### 10. SON UYGULAMA İŞLEMLERİ — CANLI AKTİVİTE AKIŞI (Son ${Math.min(recentActivities.length, 40)} işlem)`,
    ];
    for (const act of recentActivities.slice(0, 40)) {
      const dt = formatLocalDateTime(act.timestamp);
      activityLines.push(`- ${dt} · ${cleanInlineText(act.summary, 200)}`);
    }
    sections.push(activityLines.join('\n'));
  }

  // 11. AI ÇÖZÜLEN SORULAR ARŞİVİ (Kompakt Özet — Kota Dostu)
  if (solvedQuestions.length > 0) {
    const sortedSolved = [...solvedQuestions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt)
    );
    const subjectCounts = new Map<string, number>();
    for (const q of sortedSolved) {
      const key = cleanInlineText(q.subject || 'Genel', 50) || 'Genel';
      subjectCounts.set(key, (subjectCounts.get(key) ?? 0) + 1);
    }
    const breakdown = Array.from(subjectCounts.entries())
      .map(([subj, count]) => `${subj}: ${count}`)
      .join(' · ');

    const solvedLines = [
      `### 11. AI İLE ÇÖZÜLEN SORULAR ARŞİVİ (Toplam ${sortedSolved.length} soru | ${breakdown} — Son ${Math.min(sortedSolved.length, 12)} özet)`,
    ];
    for (const q of sortedSolved.slice(0, 12)) {
      const dt = formatLocalDateTime(q.createdAt);
      const src = q.source === 'pdf' ? 'PDF' : 'Fotoğraf';
      const topicPart = q.topicTitle ? ` / ${cleanInlineText(q.topicTitle, 55)}` : '';
      const pagePart = q.page ? ` (s.${q.page})` : '';
      const ansPart = q.correctAnswer ? ` | Doğru: ${cleanInlineText(q.correctAnswer, 20)}` : '';
      const userQPart = q.userQuestion?.trim()
        ? ` | Soru Notu: ${cleanInlineText(q.userQuestion, 70)}`
        : '';
      const summaryText = cleanInlineText(
        q.explanation.replace(/[#*_`>\n]+/g, ' '),
        170
      );
      solvedLines.push(
        `- ${dt} · [${src}] ${cleanInlineText(q.subject || 'Genel', 45)}${topicPart}${pagePart}${ansPart}${userQPart} — ${summaryText}`
      );
    }
    sections.push(solvedLines.join('\n'));
  }

  let contextText = sections.join('\n\n');
  let truncated = false;
  if (contextText.length > maxChars) {
    contextText = `${contextText.slice(0, maxChars - 80).trimEnd()}\n\n[Not: Çok uzun kayıt nedeniyle eski satırların bir kısmı kırpıldı.]`;
    truncated = true;
  }

  return {
    contextText,
    stats: {
      visibleTopicsCount: visibleTopics.length,
      completedTopicsCount,
      inProgressTopicsCount,
      notedTopicsCount: notedTopicsDetailed.length,
      unnotedTopicsCount: unnotedTopicTitles.length,
      unnotedStudiedTopicsCount: unnotedStudiedTopicTitles.length,
      noteImagesCount: noteImages.length,
      pdfUnlearnedWrongCount: pdfWorkspace?.unlearnedWrongCount ?? 0,
      coachMemoriesCount: coachMemories.length,
      solvedQuestionsCount: solvedQuestions.length,
      testRecordsCount: testRecords.length,
      logsCount: logs.length,
      weeklyPlansCount: weeklyPlans.length,
      topicChatsCount,
      activitiesCount: recentActivities.length,
      charCount: contextText.length,
      truncated,
    },
  };
}
