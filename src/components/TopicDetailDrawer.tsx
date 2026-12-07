import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Clock,
  Send,
  Copy,
  FilePlus2,
  Trash2,
  Eye,
  Edit3,
  Play,
  AlertCircle,
  CheckSquare,
  Square,
  Plus,
  MoonStar,
  CalendarCheck,
  Check,
  ImagePlus,
  Bot,
} from 'lucide-react';
import {
  AppSettings,
  CurriculumSubject,
  CurriculumTopic,
  TopicAiMessage,
  TopicNoteImage,
  TopicProgress,
  TopicReviews,
  TopicStatus,
  TopicTestRecord,
} from '../types';
import { formatDuration, formatTurkishDate, getTodayISO } from '../utils/dateUtils';
import { computeTopicTestStats } from '../utils/priorityEngine';
import {
  buildImageDataUrl,
  extractClipboardImageFiles,
  PreparedQuestionImage,
  prepareQuestionImage,
} from '../utils/imageUtils';
import { MarkdownView } from './MarkdownView';
import { ConfirmModal } from './ConfirmModal';
import { TopicNotePhotoGallery } from './TopicNotePhotoGallery';
import { sendTopicChatMessage } from '../services/geminiService';

interface TopicDetailDrawerProps {
  topic: CurriculumTopic | null;
  subject: CurriculumSubject | null;
  progress: TopicProgress | null;
  testRecords: TopicTestRecord[];
  noteImages: TopicNoteImage[];
  cloudRulesMissing?: boolean;
  settings: AppSettings;
  isTimerActiveHere: boolean;
  onClose: () => void;
  onUpdateStatus: (topicId: string, status: TopicStatus) => void;
  onToggleReview: (topicId: string, stage: keyof TopicReviews) => void;
  onToggleEndOfDayReview: (topicId: string) => void;
  onUpdateReviewDate: (topicId: string, stage: keyof TopicReviews, date: string) => void;
  onToggleSubtopic: (topicId: string, subtopicId: string) => void;
  onUpdateNote: (topicId: string, note: string) => void;
  onAddNoteImage: (item: TopicNoteImage) => void;
  onUpdateNoteImage: (id: string, patch: Partial<TopicNoteImage>) => void;
  onDeleteNoteImage: (id: string) => void;
  onAppendChatMessages: (topicId: string, messages: TopicAiMessage[]) => void;
  onClearChatHistory: (topicId: string) => void;
  onAddTestRecord: (entry: Omit<TopicTestRecord, 'id' | 'createdAt'>) => void;
  onDeleteTestRecord: (id: string) => void;
  onStartTimer: (topicId: string) => void;
  onApiError: (msg: string | null) => void;
}

const SIMPLE_STATES: Array<{ value: TopicStatus; label: string }> = [
  { value: 'not_started', label: 'Sırada' },
  { value: 'in_progress', label: 'Çalışıyorum' },
  { value: 'completed_pending_review', label: 'Tamamlandı' },
];

export const TopicDetailDrawer: React.FC<TopicDetailDrawerProps> = ({
  topic,
  subject,
  progress,
  testRecords,
  noteImages,
  cloudRulesMissing = false,
  settings,
  isTimerActiveHere,
  onClose,
  onUpdateStatus,
  onToggleReview,
  onToggleEndOfDayReview,
  onUpdateReviewDate,
  onToggleSubtopic,
  onUpdateNote,
  onAddNoteImage,
  onUpdateNoteImage,
  onDeleteNoteImage,
  onAppendChatMessages,
  onClearChatHistory,
  onAddTestRecord,
  onDeleteTestRecord,
  onStartTimer,
  onApiError,
}) => {
  const [drawerTab, setDrawerTab] = useState<'overview' | 'tests' | 'notes' | 'ai'>('overview');
  const [noteMode, setNoteMode] = useState<'edit' | 'preview'>('edit');
  const [chatInput, setChatInput] = useState('');
  const [attachedImages, setAttachedImages] = useState<PreparedQuestionImage[]>([]);
  const [selectedNoteImageIds, setSelectedNoteImageIds] = useState<string[]>([]);
  const [sendingChat, setSendingChat] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClearNote, setConfirmClearNote] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Quick test form state
  const [correct, setCorrect] = useState<string>('15');
  const [wrong, setWrong] = useState<string>('3');
  const [blank, setBlank] = useState<string>('2');
  const [testNote, setTestNote] = useState<string>('');

  const attachedImagesRef = useRef<PreparedQuestionImage[]>([]);
  attachedImagesRef.current = attachedImages;

  useEffect(() => {
    return () => {
      for (const img of attachedImagesRef.current) {
        URL.revokeObjectURL(img.previewUrl);
      }
    };
  }, []);

  // Reset per-topic transient image selections when switching topic
  useEffect(() => {
    setSelectedNoteImageIds([]);
    setLocalError(null);
  }, [topic?.id]);

  useEffect(() => {
    if (drawerTab === 'ai') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [drawerTab, progress?.aiChatHistory?.length]);

  if (!topic || !progress) return null;

  const today = getTodayISO();
  const examLabel =
    topic.pool === 'common'
      ? 'ALES + MEB-AGS Ortak'
      : topic.pool === 'ales'
      ? 'ALES Özel'
      : 'MEB-AGS Özel';

  const completedSubtopics = progress.completedSubtopics ?? [];
  const topicTests = testRecords.filter((t) => t.topicId === topic.id);
  const testStats = computeTopicTestStats(topic.id, testRecords);
  const chatHistory = progress.aiChatHistory ?? [];
  const normalizedStatus: TopicStatus =
    progress.status === 'mastered' ? 'completed_pending_review' : progress.status;
  const reviewedTonight = progress.endOfDayReviewedAt === today;

  const topicImages = noteImages.filter((img) => img.topicId === topic.id);
  const topicImageMap = new Map(topicImages.map((img) => [img.id, img]));
  const activeSelectedGalleryImages = selectedNoteImageIds
    .map((id) => topicImageMap.get(id))
    .filter((img): img is TopicNoteImage => Boolean(img));

  const handleAttachChatFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setLocalError(null);
    const remainingSlots = Math.max(0, 4 - (attachedImages.length + activeSelectedGalleryImages.length));
    if (remainingSlots === 0) {
      setLocalError('Tek mesajda en fazla 4 görsel gönderebilirsin.');
      return;
    }

    for (const file of files.slice(0, remainingSlots)) {
      try {
        const prepared = await prepareQuestionImage(file);
        setAttachedImages((prev) => [...prev, prepared]);
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Görsel yüklenemedi.');
      }
    }
  };

  const handleAttachImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    await handleAttachChatFiles(files);
  };

  const handleToggleGalleryImage = (id: string) => {
    setLocalError(null);
    setSelectedNoteImageIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length + attachedImages.length >= 4) {
        setLocalError('Tek mesajda en fazla 4 görsel seçebilirsin.');
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    const totalImages = activeSelectedGalleryImages.length + attachedImages.length;
    if ((!trimmed && totalImages === 0) || sendingChat) return;

    setLocalError(null);
    setSendingChat(true);

    const testSummary = topicTests
      .slice(0, 6)
      .map((r) => `${r.date}: ${r.correct}D/${r.wrong}Y/${r.blank}B${r.note ? ` (${r.note})` : ''}`)
      .join(' | ');

    const notePhotoDigest = topicImages
      .filter((img) => img.extractedText?.trim())
      .map(
        (img, idx) =>
          `[Fotoğraf #${idx + 1}: ${img.caption || 'Defter Notu'}]\n${img.extractedText.trim()}`
      )
      .join('\n\n---\n\n');

    const combinedImages = [
      ...activeSelectedGalleryImages.map((img) => ({
        mimeType: img.mimeType,
        data: img.dataBase64,
      })),
      ...attachedImages.map((img) => ({
        mimeType: img.mimeType,
        data: img.data,
      })),
    ].slice(0, 4);

    const res = await sendTopicChatMessage(
      {
        topicTitle: topic.title,
        subjectName: subject?.name ?? '',
        subtopics: topic.subtopics.map((s) => s.title),
        examLabel,
        userNote: progress.note,
        notePhotoDigest,
        testSummary,
        history: chatHistory.map((m) => ({ role: m.role, text: m.text })),
        message: trimmed,
        images: combinedImages,
      },
      settings.geminiModels.summary
    );

    setSendingChat(false);

    if (!res.ok) {
      setLocalError(res.message);
      onApiError(res.message);
      return;
    }

    onApiError(null);
    const now = new Date().toISOString();
    const userMsg: TopicAiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text:
        trimmed ||
        (combinedImages.length > 1
          ? `Seçilen ${combinedImages.length} not/soru görselini analiz et.`
          : 'Eklenen görseli incele ve yorumla.'),
      hasImage: combinedImages.length > 0,
      attachedImageIds:
        activeSelectedGalleryImages.length > 0
          ? activeSelectedGalleryImages.map((x) => x.id)
          : undefined,
      createdAt: now,
    };
    const aiMsg: TopicAiMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: res.data,
      createdAt: now,
    };
    onAppendChatMessages(topic.id, [userMsg, aiMsg]);
    setChatInput('');
    for (const img of attachedImages) {
      URL.revokeObjectURL(img.previewUrl);
    }
    setAttachedImages([]);
    setSelectedNoteImageIds([]);
  };

  const handleAddTest = (e: React.FormEvent) => {
    e.preventDefault();
    const c = Math.max(0, Number(correct) || 0);
    const w = Math.max(0, Number(wrong) || 0);
    const b = Math.max(0, Number(blank) || 0);
    if (c + w + b === 0) return;

    onAddTestRecord({
      topicId: topic.id,
      date: today,
      correct: c,
      wrong: w,
      blank: b,
      note: testNote.trim() || undefined,
    });
    setTestNote('');
  };

  const copyText = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const appendToNotes = (text: string) => {
    const prefix = progress.note.trim() ? `${progress.note.trim()}\n\n---\n\n` : '';
    onUpdateNote(topic.id, `${prefix}${text}`);
    setDrawerTab('notes');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-[#121110]/50" onClick={onClose} />
      <div className="animate-drawer-in relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[var(--line)] bg-[var(--card)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--line)] px-6 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
              <span className="font-semibold text-[var(--accent)]">
                {examLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{subject?.name ?? ''}</span>
            </div>
            <h2 className="font-editorial mt-1 text-lg font-semibold tracking-tight text-[var(--ink)]">
              {topic.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            aria-label="Kapat"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Clean 4-tab bar */}
        <div className="flex gap-1 overflow-x-auto border-b border-[var(--line)] bg-[var(--surface)] px-6 py-2">
          {[
            { id: 'overview', label: 'Konu & Tekrar' },
            { id: 'tests', label: `Testler (${topicTests.length})` },
            {
              id: 'notes',
              label: `Notlarım${topicImages.length > 0 ? ` (${topicImages.length} görsel)` : progress.note.trim() ? ' ·' : ''}`,
            },
            { id: 'ai', label: `AI Asistan${chatHistory.length > 0 ? ` (${Math.ceil(chatHistory.length / 2)})` : ''}` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setDrawerTab(t.id as typeof drawerTab)}
              className={`btn-tactile rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                drawerTab === t.id
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5">
          {drawerTab === 'overview' && (
            <div className="space-y-5">
              {/* Simple 3-state progress + Timer button */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-4">
                <div className="inline-flex rounded-lg border border-[var(--line)] bg-[var(--surface)] p-1">
                  {SIMPLE_STATES.map((st) => {
                    const active = normalizedStatus === st.value;
                    return (
                      <button
                        key={st.value}
                        type="button"
                        onClick={() => onUpdateStatus(topic.id, st.value)}
                        className={`btn-tactile rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                          active
                            ? st.value === 'completed_pending_review'
                              ? 'bg-[var(--sage)] text-white dark:text-[#121110]'
                              : 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                            : 'text-[var(--muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono-tech tabular-nums inline-flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                    {formatDuration(progress.totalStudySeconds)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onStartTimer(topic.id)}
                    disabled={isTimerActiveHere}
                    className="btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                    {isTimerActiveHere ? 'Kronometre Aktif' : 'Odaklan'}
                  </button>
                </div>
              </div>

              {/* Subtopics checklist */}
              {topic.subtopics.length > 0 && (
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                      Alt Başlıklar
                    </h3>
                    <span className="font-mono-tech tabular-nums text-xs font-semibold text-[#2d6a4f] dark:text-[#52b788]">
                      {completedSubtopics.length}/{topic.subtopics.length}
                    </span>
                  </div>
                  <ul className="mt-2.5 space-y-2">
                    {topic.subtopics.map((st) => {
                      const checked = completedSubtopics.includes(st.id);
                      return (
                        <li key={st.id}>
                          <button
                            type="button"
                            onClick={() => onToggleSubtopic(topic.id, st.id)}
                            className="flex w-full items-start gap-2.5 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] px-3 py-2.5 text-left text-sm transition hover:border-[#b84a27]/50 dark:border-[#302923] dark:bg-[#181411] dark:hover:border-[#e07a52]/50"
                          >
                            {checked ? (
                              <CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-[#2d6a4f] dark:text-[#52b788]" />
                            ) : (
                              <Square className="mt-0.5 h-4 w-4 shrink-0 text-[#8b7f72] dark:text-[#7d7266]" />
                            )}
                            <span
                              className={
                                checked
                                  ? 'line-through text-[#8b7f72] dark:text-[#7d7266]'
                                  : 'text-[#231f1b] dark:text-[#f4ede3]'
                              }
                            >
                              {st.title}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {/* Simplified Review Controls: Bedtime Quick Recap + Weekly +7-day Review */}
              <div className="space-y-3 border-t border-[#e4dac8] pt-4 dark:border-[#302923]">
                <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  Tekrar Düzeni
                </h3>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 dark:border-[#302923] dark:bg-[#181411]">
                  <div className="flex items-start gap-2.5">
                    <MoonStar className="mt-0.5 h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                    <div>
                      <div className="text-sm font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                        Gün Sonu Hızlı Tekrarı (Uyumadan Önce)
                      </div>
                      <p className="text-xs text-[#6c6358] dark:text-[#a69b8d]">
                        {reviewedTonight
                          ? 'Bu gece için kısa tekrar yapıldı.'
                          : 'Bugün çalıştıysan uyumadan önce notuna göz atıp işaretle.'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleEndOfDayReview(topic.id)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                      reviewedTonight
                        ? 'bg-[#2d6a4f]/15 text-[#2d6a4f] dark:bg-[#52b788]/20 dark:text-[#52b788]'
                        : 'bg-[#231f1b] text-[#fffdf8] hover:bg-[#3a332d] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]'
                    }`}
                  >
                    {reviewedTonight ? 'Yapıldı' : 'Tekrar Ettim'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 dark:border-[#302923] dark:bg-[#181411]">
                  <div className="flex items-start gap-2.5">
                    <CalendarCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                    <div>
                      <div className="text-sm font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                        Haftalık Tekrar (+7 Gün)
                      </div>
                      <p className="text-xs text-[#6c6358] dark:text-[#a69b8d]">
                        {progress.reviews.r2.completed && progress.reviews.r2.completedAt
                          ? `Son haftalık tekrar: ${formatTurkishDate(progress.reviews.r2.completedAt)}`
                          : '1 hafta sonra konu tekrarı ve test kontrolü.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label="Haftalık tekrar tarihi"
                      value={progress.reviews.r2.dueDate ?? ''}
                      onChange={(e) => onUpdateReviewDate(topic.id, 'r2', e.target.value)}
                      className="font-mono-tech rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2 py-1 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                    />
                    <button
                      type="button"
                      onClick={() => onToggleReview(topic.id, 'r2')}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                        progress.reviews.r2.completed
                          ? 'bg-[#2d6a4f]/15 text-[#2d6a4f] dark:bg-[#52b788]/20 dark:text-[#52b788]'
                          : 'bg-[#231f1b] text-[#fffdf8] hover:bg-[#3a332d] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]'
                      }`}
                    >
                      {progress.reviews.r2.completed ? 'Tamam' : 'İşaretle'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {drawerTab === 'tests' && (
            <div className="space-y-5">
              {/* Summary strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 dark:border-[#302923] dark:bg-[#181411]">
                  <div className="text-xs text-[#6c6358] dark:text-[#a69b8d]">Son Başarı</div>
                  <div className="font-mono-tech tabular-nums mt-1 text-xl font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    {testStats.latestAccuracy !== null ? `%${testStats.latestAccuracy}` : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 dark:border-[#302923] dark:bg-[#181411]">
                  <div className="text-xs text-[#6c6358] dark:text-[#a69b8d]">Son Net</div>
                  <div className="font-mono-tech tabular-nums mt-1 text-xl font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    {testStats.latestNet !== null ? testStats.latestNet : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 dark:border-[#302923] dark:bg-[#181411]">
                  <div className="text-xs text-[#6c6358] dark:text-[#a69b8d]">Çözülen Test</div>
                  <div className="font-mono-tech tabular-nums mt-1 text-xl font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    {topicTests.length}
                  </div>
                </div>
              </div>

              {/* Add test form */}
              <form
                onSubmit={handleAddTest}
                className="space-y-3 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-4 dark:border-[#302923] dark:bg-[#181411]"
              >
                <div className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  Konu Test Sonucu Ekle
                </div>
                <p className="text-xs text-[#6c6358] dark:text-[#a69b8d]">
                  Doğru, yanlış ve boş sayılarını kaydet; AI Asistan bu sonuçları görerek seni yönlendirir.
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label
                      htmlFor="drawer-correct"
                      className="block text-xs font-medium text-[#2d6a4f] dark:text-[#52b788]"
                    >
                      Doğru
                    </label>
                    <input
                      id="drawer-correct"
                      type="number"
                      min={0}
                      value={correct}
                      onChange={(e) => setCorrect(e.target.value)}
                      className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-sm text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="drawer-wrong"
                      className="block text-xs font-medium text-rose-700 dark:text-rose-400"
                    >
                      Yanlış
                    </label>
                    <input
                      id="drawer-wrong"
                      type="number"
                      min={0}
                      value={wrong}
                      onChange={(e) => setWrong(e.target.value)}
                      className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-sm text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="drawer-blank"
                      className="block text-xs font-medium text-[#6c6358] dark:text-[#a69b8d]"
                    >
                      Boş
                    </label>
                    <input
                      id="drawer-blank"
                      type="number"
                      min={0}
                      value={blank}
                      onChange={(e) => setBlank(e.target.value)}
                      className="font-mono-tech tabular-nums mt-1 w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-sm text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                    />
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={testNote}
                    onChange={(e) => setTestNote(e.target.value)}
                    placeholder="Hangi test / takıldığın soru tipi? (isteğe bağlı)"
                    className="flex-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#231f1b] placeholder:text-[#8b7f72] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder:text-[#7d7266]"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#b84a27] px-4 py-1.5 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68] whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Kaydet
                  </button>
                </div>
              </form>

              {/* History */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]">
                  Test Geçmişi ({topicTests.length})
                </h4>
                {topicTests.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#d7cab6] py-6 text-center text-xs text-[#6c6358] dark:border-[#3e352d] dark:text-[#a69b8d]">
                    Bu konu için henüz test sonucu girilmedi.
                  </p>
                ) : (
                  topicTests.map((rec) => {
                    const tot = rec.correct + rec.wrong + rec.blank;
                    const acc = tot > 0 ? Math.round((rec.correct / tot) * 100) : 0;
                    const net = Math.round((rec.correct - rec.wrong / 4) * 100) / 100;
                    return (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] px-3.5 py-2.5 text-xs dark:border-[#302923] dark:bg-[#181411]"
                      >
                        <div>
                          <div className="font-mono-tech tabular-nums font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                            {rec.correct}D · {rec.wrong}Y · {rec.blank}B — %{acc} ({net} net)
                          </div>
                          <div className="mt-0.5 text-[#6c6358] dark:text-[#a69b8d]">
                            {formatTurkishDate(rec.date)}
                            {rec.note ? ` · ${rec.note}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteTestRecord(rec.id)}
                          aria-label="Test kaydını sil"
                          className="rounded-lg p-1.5 text-[#8b7f72] hover:bg-rose-500/10 hover:text-rose-600 dark:text-[#7d7266] dark:hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {drawerTab === 'notes' && (
            <div className="space-y-4">
              <TopicNotePhotoGallery
                topicId={topic.id}
                topicTitle={topic.title}
                subjectName={subject?.name ?? ''}
                images={topicImages}
                model={settings.geminiModels.summary}
                cloudRulesMissing={cloudRulesMissing}
                onAddImage={onAddNoteImage}
                onUpdateImage={onUpdateNoteImage}
                onDeleteImage={onDeleteNoteImage}
                onAppendToMarkdownNote={(snippet) => appendToNotes(snippet)}
                onAskAiWithImage={(imageId) => {
                  setSelectedNoteImageIds([imageId]);
                  setDrawerTab('ai');
                }}
                onApiError={onApiError}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div>
                  <h3 className="text-sm font-bold text-[var(--ink)]">
                    Kişisel Ders Notum (Markdown)
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    Otomatik kaydedilir; Konu Asistanı ve Genel Koç AI hem yazılı notunu hem fotoğraf metinlerini okur.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNoteMode('edit')}
                    className={`btn-tactile inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      noteMode === 'edit'
                        ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                        : 'text-[var(--muted)] hover:bg-[var(--hover)]'
                    }`}
                  >
                    <Edit3 className="h-3.5 w-3.5" /> Düzenle
                  </button>
                  <button
                    type="button"
                    onClick={() => setNoteMode('preview')}
                    className={`btn-tactile inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 ${
                      noteMode === 'preview'
                        ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                        : 'text-[var(--muted)] hover:bg-[var(--hover)]'
                    }`}
                  >
                    <Eye className="h-3.5 w-3.5" /> Önizle
                  </button>
                  {progress.note && (
                    <button
                      type="button"
                      onClick={() => setConfirmClearNote(true)}
                      className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      aria-label="Notu sil"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {noteMode === 'edit' ? (
                <textarea
                  rows={12}
                  value={progress.note}
                  onChange={(e) => onUpdateNote(topic.id, e.target.value)}
                  placeholder="Konuyla ilgili formülleri, kısa özetleri ve kendi ipuçlarını buraya yaz..."
                  className="w-full rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] p-3.5 text-sm text-[var(--ink)] placeholder:text-[var(--subtle)] focus:border-[var(--accent)] focus:outline-none"
                />
              ) : (
                <div className="min-h-[240px] rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
                  {progress.note.trim() ? (
                    <MarkdownView content={progress.note} />
                  ) : (
                    <p className="text-sm italic text-[var(--muted)]">Henüz kişisel not eklenmemiş.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {drawerTab === 'ai' && (
            <div className="flex h-full min-h-[420px] flex-col justify-between gap-4">
              {/* Top context bar */}
              <div className="flex items-center justify-between gap-2 border-b border-[#e4dac8] pb-3 dark:border-[#302923]">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-[#b84a27] dark:text-[#e07a52]" />
                  <div>
                    <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                      Konu AI Sohbeti
                    </h3>
                    <p className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                      İstediğini yaz, bilgi öğret veya soru fotoğrafı yükle — bu konuya özel hafızada kalır.
                    </p>
                  </div>
                </div>
                {chatHistory.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onClearChatHistory(topic.id)}
                    className="rounded-lg px-2 py-1 text-xs text-[#6c6358] hover:bg-rose-500/10 hover:text-rose-600 dark:text-[#a69b8d] dark:hover:text-rose-400 whitespace-nowrap shrink-0"
                  >
                    Sohbeti Temizle
                  </button>
                )}
              </div>

              {/* Chat messages */}
              <div className="flex-1 space-y-3 overflow-y-auto pr-1">
                {chatHistory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#d7cab6] bg-[#f8f3e9] p-5 text-center dark:border-[#3e352d] dark:bg-[#181411]">
                    <p className="text-xs font-medium text-[#231f1b] dark:text-[#f4ede3]">
                      "{topic.title}" için özel AI alanın hazır.
                    </p>
                    <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">
                      Buraya kendi bilgilerini/kurallarını yazabilir, takıldığın yeri sorabilir ya da soru fotoğrafı ekleyip çözüm mantığını ve soru tarzını analiz ettirebilirsin.
                    </p>
                  </div>
                ) : (
                  chatHistory.map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-xl p-3.5 text-xs ${
                        msg.role === 'user'
                          ? 'ml-8 bg-[#231f1b] text-[#fffdf8] dark:bg-[#29231e] dark:text-[#f4ede3]'
                          : 'mr-4 border border-[#e4dac8] bg-[#f8f3e9] dark:border-[#302923] dark:bg-[#181411]'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <div>
                          {msg.hasImage && (
                            <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                              <span className="inline-block rounded bg-[#fffdf8]/15 px-1.5 py-0.5 text-[10px] font-medium">
                                Görsel eklendi
                              </span>
                              {msg.attachedImageIds?.map((id) => {
                                const refImg = topicImageMap.get(id);
                                if (!refImg) return null;
                                return (
                                  <img
                                    key={id}
                                    src={buildImageDataUrl(refImg.mimeType, refImg.dataBase64)}
                                    alt={refImg.caption}
                                    className="h-8 w-8 rounded border border-white/20 object-cover"
                                  />
                                );
                              })}
                            </div>
                          )}
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.text}</p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <MarkdownView content={msg.text} />
                          <div className="flex items-center justify-end gap-2 border-t border-[#e4dac8] pt-2 dark:border-[#302923]">
                            <button
                              type="button"
                              onClick={() => copyText(msg.text, msg.id)}
                              className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#6c6358] hover:bg-[#fffdf8] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
                            >
                              <Copy className="h-3 w-3" />
                              {copiedId === msg.id ? 'Kopyalandı' : 'Kopyala'}
                            </button>
                            <button
                              type="button"
                              onClick={() => appendToNotes(msg.text)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#b84a27] px-2.5 py-1 text-[11px] font-medium text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
                            >
                              <FilePlus2 className="h-3 w-3" /> Notlarıma Ekle
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))
                )}

                {sendingChat && (
                  <div className="mr-4 rounded-xl border border-[#e4dac8] bg-[#f8f3e9] p-3.5 text-xs text-[#6c6358] dark:border-[#302923] dark:bg-[#181411] dark:text-[#a69b8d]">
                    AI yanıt hazırlıyor...
                  </div>
                )}
                <div ref={chatEndRef} />
              </div>

              {localError && (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{localError}</span>
                </div>
              )}

              {/* Message + optional gallery / uploaded photo composer */}
              <form
                onSubmit={handleSendChat}
                className="space-y-2.5 border-t border-[var(--line)] pt-3"
              >
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={handleAttachImage}
                  className="hidden"
                  aria-label="Soru veya not fotoğrafı ekle"
                />

                {topicImages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span>Konu Defter Fotoğrafları (seçtiklerine AI doğrudan bakar):</span>
                      {selectedNoteImageIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedNoteImageIds([])}
                          className="text-[10px] font-medium text-[var(--accent)] hover:underline"
                        >
                          Seçimi temizle ({selectedNoteImageIds.length})
                        </button>
                      )}
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-1">
                      {topicImages.map((img) => {
                        const selected = selectedNoteImageIds.includes(img.id);
                        return (
                          <button
                            key={img.id}
                            type="button"
                            onClick={() => handleToggleGalleryImage(img.id)}
                            className={`relative flex shrink-0 items-center gap-1.5 rounded-lg border p-1 pr-2 text-left text-[11px] transition ${
                              selected
                                ? 'border-[var(--sage)] bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <img
                              src={buildImageDataUrl(img.mimeType, img.dataBase64)}
                              alt={img.caption}
                              className="h-7 w-7 rounded object-cover"
                            />
                            <span className="max-w-[96px] truncate font-medium">
                              {img.caption || 'Defter Notu'}
                            </span>
                            {selected && <Check className="h-3 w-3 shrink-0 text-[var(--sage)]" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {attachedImages.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {attachedImages.map((img, idx) => (
                      <div
                        key={`${img.fileName}-${idx}`}
                        className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs"
                      >
                        <img
                          src={img.previewUrl}
                          alt="Ekli görsel"
                          className="h-8 w-8 rounded object-cover"
                        />
                        <span className="max-w-[120px] truncate text-[var(--ink)]">
                          {img.fileName}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(img.previewUrl);
                            setAttachedImages((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          aria-label="Ekli görseli kaldır"
                          className="rounded p-0.5 text-[var(--muted)] hover:text-[var(--danger)]"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    title="Yeni soru veya not fotoğrafı ekle"
                    aria-label="Yeni soru veya not fotoğrafı ekle"
                    className="rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] p-2.5 text-[var(--muted)] transition hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <ImagePlus className="h-4 w-4" />
                  </button>

                  <textarea
                    rows={2}
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onPaste={(e) => {
                      const files = extractClipboardImageFiles(e.clipboardData);
                      if (files.length > 0) {
                        e.preventDefault();
                        void handleAttachChatFiles(files);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendChat(e);
                      }
                    }}
                    placeholder="Mesaj yaz, fotoğraf seç veya Ctrl+V ile ekran görüntüsü yapıştır..."
                    className="min-w-0 flex-1 resize-none rounded-xl border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--subtle)] focus:border-[var(--accent)] focus:outline-none"
                  />

                  <button
                    type="submit"
                    disabled={
                      sendingChat ||
                      (!chatInput.trim() &&
                        attachedImages.length === 0 &&
                        activeSelectedGalleryImages.length === 0)
                    }
                    aria-label="Gönder"
                    className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    Gönder
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmClearNote}
        title="Kişisel not silinsin mi?"
        message="Bu konuya yazdığın Markdown notu kalıcı olarak temizlenecek."
        confirmLabel="Notu Sil"
        danger
        onCancel={() => setConfirmClearNote(false)}
        onConfirm={() => {
          onUpdateNote(topic.id, '');
          setConfirmClearNote(false);
        }}
      />
    </div>
  );
};
