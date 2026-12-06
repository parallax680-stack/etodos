import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crop,
  Eraser,
  ExternalLink,
  Grid,
  History,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  ScanText,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, enqueueSync } from '../db/database';
import type {
  AnswerOption,
  PdfMeta,
  StudyTest,
  TestAttempt,
  WrongPenaltyRule,
} from '../types/models';
import { createSyncId } from '../utils/hash';
import { buildAiHeaders, hasUserGeminiApiKey } from '../utils/aiSettingsClient';
import {
  extractPageText,
  renderPageToPngBase64,
  type PDFDocumentProxy,
} from '../utils/pdfEngine';
import {
  buildAnswerKeyCandidatePages,
  calculateTestScore,
  getDateKey,
  parseAnswerKeyText,
  selectBestAnswerKeyFromPages,
  validateTestForm,
} from '../utils/studyLogic';

const OPTIONS: AnswerOption[] = ['A', 'B', 'C', 'D', 'E'];

interface TestSolverPanelProps {
  pdf: PdfMeta;
  pdfDoc?: PDFDocumentProxy | null;
  rotation?: number;
  allPdfs: PdfMeta[];
  tests: StudyTest[];
  attempts: TestAttempt[];
  currentPage: number;
  wrongPerRight: WrongPenaltyRule;
  selectedTestId?: string;
  onSelectTestId?: (testId: string) => void;
  answers?: Record<string, AnswerOption>;
  onChangeAnswers?: (
    updater:
      | Record<string, AnswerOption>
      | ((prev: Record<string, AnswerOption>) => Record<string, AnswerOption>),
    overrideTestId?: string
  ) => void;
  onClearTestDraft?: (testId: string) => void;
  onJumpToPage: (page: number) => void;
  onSetAnswerKeyPage: (page: number, silent?: boolean) => void;
  onJumpToTopic: (topicPdfId: string, topicPage: number) => void;
  onStartCropWrongQuestion: (prefill: {
    testId: string;
    questionNumber: number;
    correctAnswer: AnswerOption | '';
    userAnswer: AnswerOption | '';
    topicPdfId: string;
    topicPage: number;
  }) => void;
  onNotify?: (msg: string) => void;
  onDataChanged: () => void | Promise<void>;
  onClose: () => void;
  isDrawMode?: boolean;
  isCompactLandscape?: boolean;
}

export const TestSolverPanel: React.FC<TestSolverPanelProps> = ({
  pdf,
  pdfDoc = null,
  rotation = 0,
  allPdfs,
  tests,
  attempts,
  currentPage,
  wrongPerRight,
  selectedTestId: controlledTestId,
  onSelectTestId,
  answers: controlledAnswers,
  onChangeAnswers,
  onClearTestDraft,
  onJumpToPage,
  onSetAnswerKeyPage,
  onJumpToTopic,
  onStartCropWrongQuestion,
  onNotify,
  onDataChanged,
  onClose,
  isDrawMode = false,
  isCompactLandscape = false,
}) => {
  const pdfTests = useMemo(
    () => tests.filter((t) => !t.deleted && t.pdfId === pdf.id),
    [tests, pdf.id]
  );

  const topicPdfs = useMemo(
    () => allPdfs.filter((p) => !p.deleted && p.pdfType === 'konu'),
    [allPdfs]
  );

  const [internalTestId, setInternalTestId] = useState<string>(pdfTests[0]?.id || '');
  const [internalAnswers, setInternalAnswers] = useState<Record<string, AnswerOption>>({});

  const selectedTestId = controlledTestId !== undefined ? controlledTestId : internalTestId;
  const setSelectedTestId = (nextId: string) => {
    if (onSelectTestId) {
      onSelectTestId(nextId);
    } else {
      setInternalTestId(nextId);
    }
  };

  const answers = controlledAnswers !== undefined ? controlledAnswers : internalAnswers;
  const setAnswers = (
    updater:
      | Record<string, AnswerOption>
      | ((prev: Record<string, AnswerOption>) => Record<string, AnswerOption>),
    overrideTestId?: string
  ) => {
    if (onChangeAnswers) {
      onChangeAnswers(updater, overrideTestId);
    } else {
      setInternalAnswers(updater);
    }
  };

  const [activeQuestion, setActiveQuestion] = useState<number>(1);
  const [autoAdvanceMobile, setAutoAdvanceMobile] = useState<boolean>(true);
  const [isFinishing, setIsFinishing] = useState<boolean>(false);

  // Clean separate overlays/modals
  const [showMobileOverview, setShowMobileOverview] = useState(false);
  const [showTestModal, setShowTestModal] = useState(false);
  const [editingTestId, setEditingTestId] = useState<string | null>(null);
  const [showKeyStrip, setShowKeyStrip] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [activeResultAttempt, setActiveResultAttempt] = useState<TestAttempt | null>(null);
  const [recalcTargetAttempt, setRecalcTargetAttempt] = useState<TestAttempt | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  // Answer key rapid entry + background remote-page auto-read + bulk paste state
  const [keyDraft, setKeyDraft] = useState<Record<string, AnswerOption>>({});
  const [activeKeyQuestion, setActiveKeyQuestion] = useState<number>(1);
  const [bulkKeyInput, setBulkKeyInput] = useState<string>('');
  const [keySourcePageInput, setKeySourcePageInput] = useState<string>(() =>
    String(pdf.answerKeyPage > 0 ? pdf.answerKeyPage : Math.max(1, pdf.pageCount))
  );
  const [isReadingKeyPage, setIsReadingKeyPage] = useState<boolean>(false);
  const [keyStatusMsg, setKeyStatusMsg] = useState<string | null>(null);
  const [keySavedFlash, setKeySavedFlash] = useState(false);

  // Create / Edit test form
  const [title, setTitle] = useState('');
  const [startPage, setStartPage] = useState(String(currentPage));
  const [endPage, setEndPage] = useState(String(Math.min(pdf.pageCount, currentPage + 1)));
  const [startQuestion, setStartQuestion] = useState('1');
  const [endQuestion, setEndQuestion] = useState('10');
  const [topicPdfId, setTopicPdfId] = useState(topicPdfs[0]?.id ?? '');
  const [topicPage, setTopicPage] = useState('1');
  const [modalKeyPage, setModalKeyPage] = useState(
    pdf.answerKeyPage > 0 ? String(pdf.answerKeyPage) : ''
  );
  const [modalKeyText, setModalKeyText] = useState('');
  const [isSavingTest, setIsSavingTest] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (pdf.answerKeyPage > 0) {
      setKeySourcePageInput(String(pdf.answerKeyPage));
    }
  }, [pdf.answerKeyPage]);

  const selectedTest = useMemo(
    () => pdfTests.find((t) => t.id === selectedTestId) ?? null,
    [pdfTests, selectedTestId]
  );

  const testAttempts = useMemo(
    () =>
      attempts
        .filter((a) => !a.deleted && a.testId === selectedTestId)
        .sort((a, b) => b.completedAt - a.completedAt),
    [attempts, selectedTestId]
  );

  const latestAttempt = testAttempts[0] ?? null;

  // Keep local question cursor and keyDraft in sync when switching test or when answerKey updates
  const selectedKeySignature = selectedTest ? JSON.stringify(selectedTest.answerKey || {}) : '';
  useEffect(() => {
    if (selectedTest) {
      setActiveQuestion((prev) =>
        prev >= selectedTest.startQuestion && prev <= selectedTest.endQuestion
          ? prev
          : selectedTest.startQuestion
      );
      setKeyDraft({ ...(selectedTest.answerKey || {}) });
      setActiveKeyQuestion(selectedTest.startQuestion);
      setConfirmDeleteOpen(false);
    }
  }, [selectedTest?.id, selectedKeySignature]);

  // Rapid keyboard A-E entry while Answer Key Strip is open
  useEffect(() => {
    if (!showKeyStrip || !selectedTest) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      const upper = e.key.toUpperCase();
      if (OPTIONS.includes(upper as AnswerOption)) {
        e.preventDefault();
        setKeyDraft((prev) => ({ ...prev, [String(activeKeyQuestion)]: upper as AnswerOption }));
        setActiveKeyQuestion((q) => Math.min(selectedTest.endQuestion, q + 1));
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        setKeyDraft((prev) => {
          const copy = { ...prev };
          delete copy[String(activeKeyQuestion)];
          return copy;
        });
        setActiveKeyQuestion((q) => Math.max(selectedTest.startQuestion, q - 1));
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showKeyStrip, selectedTest, activeKeyQuestion]);

  const questionNumbers = useMemo(() => {
    if (!selectedTest) return [];
    const list: number[] = [];
    for (let q = selectedTest.startQuestion; q <= selectedTest.endQuestion; q++) {
      list.push(q);
    }
    return list;
  }, [selectedTest]);

  const handleToggleAnswer = (qNum: number, opt: AnswerOption, fromMobileStrip = false) => {
    const key = String(qNum);
    const willSelect = answers[key] !== opt;
    setAnswers((prev) => {
      const next = { ...prev };
      if (next[key] === opt) {
        delete next[key];
      } else {
        next[key] = opt;
      }
      return next;
    });
    if (
      fromMobileStrip &&
      willSelect &&
      autoAdvanceMobile &&
      selectedTest &&
      qNum < selectedTest.endQuestion
    ) {
      window.setTimeout(
        () => setActiveQuestion((q) => Math.min(selectedTest.endQuestion, q + 1)),
        160
      );
    }
  };

  /**
   * Background answer-key extractor: pulls answers from an explicit page (e.g. Page 100)
   * OR automatically scans the end of the PDF (last 12 pages) WITHOUT ever navigating the
   * user away from their current question page! Supports both text-layer PDFs and scanned photos.
   */
  const extractAnswerKeyInBackground = async (opts: {
    explicitPage?: number;
    startQuestion: number;
    endQuestion: number;
    testTitle: string;
    onProgress?: (msg: string) => void;
  }): Promise<{ page: number; answers: Record<string, AnswerOption>; viaOcr: boolean } | null> => {
    if (!pdfDoc) return null;
    const total = pdfDoc.numPages || pdf.pageCount || 1;
    const { explicitPage, startQuestion: sq, endQuestion: eq, testTitle, onProgress } = opts;

    const tryVisionOcrOnPage = async (pageNum: number): Promise<Record<string, AnswerOption>> => {
      onProgress?.(`Sayfa ${pageNum} görsel olarak taranıyor (sayfanızdan ayrılmadan)...`);
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 12000);
      if (!hasUserGeminiApiKey()) return {};
      try {
        const dataUrl = await renderPageToPngBase64(pdfDoc, pageNum, rotation);
        if (!dataUrl) return {};
        const res = await fetch('/api/answer-key/extract', {
          method: 'POST',
          headers: buildAiHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            imageBase64: dataUrl,
            startQuestion: sq,
            endQuestion: eq,
            testTitle,
          }),
        });
        if (!res.ok) return {};
        const payload = (await res.json()) as { answers?: Record<string, AnswerOption> };
        return payload.answers ?? {};
      } catch {
        return {};
      } finally {
        window.clearTimeout(timeoutId);
      }
    };

    // Case 1: User specified an exact page (e.g. 100 or 101) — pull directly from it in background
    if (explicitPage && explicitPage >= 1 && explicitPage <= total) {
      onProgress?.(`Sayfa ${explicitPage} arka planda okunuyor...`);
      try {
        const rawText = await extractPageText(pdfDoc, explicitPage);
        if (rawText) {
          const parsed = parseAnswerKeyText(rawText, sq, eq, testTitle);
          if (Object.keys(parsed).length > 0) {
            return { page: explicitPage, answers: parsed, viaOcr: false };
          }
        }
      } catch {
        // fall through to OCR
      }
      const ocrAnswers = await tryVisionOcrOnPage(explicitPage);
      if (Object.keys(ocrAnswers).length > 0) {
        return { page: explicitPage, answers: ocrAnswers, viaOcr: true };
      }
      return null;
    }

    // Case 2: Automatic scan of saved answerKeyPage + last 12 pages at the end of the book
    const preferred = pdf.answerKeyPage > 0 ? pdf.answerKeyPage : undefined;
    const candidatePages = buildAnswerKeyCandidatePages(total, preferred, 12);
    onProgress?.('Kitap sonundaki cevap anahtarı sayfaları arka planda taranıyor...');

    const extracted: Array<{ page: number; text: string }> = [];
    const textLengthByPage = new Map<number, number>();
    for (const p of candidatePages) {
      try {
        const t = await extractPageText(pdfDoc, p);
        textLengthByPage.set(p, t.length);
        if (t) extracted.push({ page: p, text: t });
      } catch {
        textLengthByPage.set(p, 0);
      }
    }

    const bestTextMatch = selectBestAnswerKeyFromPages(extracted, sq, eq, testTitle);
    if (bestTextMatch && Object.keys(bestTextMatch.answers).length > 0) {
      return {
        page: bestTextMatch.page,
        answers: bestTextMatch.answers,
        viaOcr: false,
      };
    }

    // Fallback to offscreen Vision OCR when the answer key page is a scanned image or graphic table
    // (even if other pages in the PDF have selectable text!)
    const ocrTargets: number[] = [];
    const pushOcr = (p: number) => {
      if (p >= 1 && p <= total && !ocrTargets.includes(p)) {
        ocrTargets.push(p);
      }
    };
    if (preferred) pushOcr(preferred);
    for (const p of candidatePages) {
      if ((textLengthByPage.get(p) ?? 0) < 40) {
        pushOcr(p);
      }
      if (ocrTargets.length >= 3) break;
    }
    pushOcr(total);
    if (total > 1) pushOcr(total - 1);

    for (const p of ocrTargets.slice(0, 2)) {
      const ocrAnswers = await tryVisionOcrOnPage(p);
      if (Object.keys(ocrAnswers).length > 0) {
        return { page: p, answers: ocrAnswers, viaOcr: true };
      }
    }

    return null;
  };

  const openCreateModal = () => {
    setEditingTestId(null);
    setTitle('');
    setStartPage(String(currentPage));
    setEndPage(String(Math.min(pdf.pageCount, currentPage + 1)));
    setStartQuestion('1');
    setEndQuestion('10');
    setTopicPdfId(topicPdfs[0]?.id ?? '');
    setTopicPage('1');
    setModalKeyPage(pdf.answerKeyPage > 0 ? String(pdf.answerKeyPage) : '');
    setModalKeyText('');
    setFormError(null);
    setShowMobileOverview(false);
    setShowTestModal(true);
  };

  const openEditModal = () => {
    if (!selectedTest) return;
    setEditingTestId(selectedTest.id);
    setTitle(selectedTest.title);
    setStartPage(String(selectedTest.startPage));
    setEndPage(String(selectedTest.endPage));
    setStartQuestion(String(selectedTest.startQuestion));
    setEndQuestion(String(selectedTest.endQuestion));
    setTopicPdfId(selectedTest.topicPdfId || '');
    setTopicPage(String(selectedTest.topicPage || 1));
    setModalKeyPage(pdf.answerKeyPage > 0 ? String(pdf.answerKeyPage) : '');
    const existingPairs: string[] = [];
    for (let q = selectedTest.startQuestion; q <= selectedTest.endQuestion; q++) {
      const ans = selectedTest.answerKey?.[String(q)];
      if (ans) existingPairs.push(`${q}-${ans}`);
    }
    setModalKeyText(existingPairs.join(' '));
    setFormError(null);
    setShowMobileOverview(false);
    setShowTestModal(true);
  };

  const handleSaveTestForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingTest) return;
    const sp = Number(startPage);
    const ep = Number(endPage);
    const sq = Number(startQuestion);
    const eq = Number(endQuestion);

    const err = validateTestForm({
      title,
      startPage: sp,
      endPage: ep,
      startQuestion: sq,
      endQuestion: eq,
      maxPages: pdf.pageCount,
    });
    if (err) {
      setFormError(err);
      return;
    }

    const parsedExplicitKeyPage = modalKeyPage.trim() ? parseInt(modalKeyPage, 10) : NaN;
    const maxPages = pdfDoc?.numPages || pdf.pageCount || 1;
    if (
      modalKeyPage.trim() &&
      (!Number.isInteger(parsedExplicitKeyPage) ||
        parsedExplicitKeyPage < 1 ||
        parsedExplicitKeyPage > maxPages)
    ) {
      setFormError(`Cevap anahtarı sayfası 1 ile ${maxPages} arasında olmalıdır.`);
      return;
    }

    setIsSavingTest(true);
    setFormError(null);
    try {
      const now = Date.now();
      const trimmedTitle = title.trim();

      let resolvedAnswerKey: Record<string, AnswerOption> = {};
      let extractedFromPage: number | null = null;

      if (modalKeyText.trim()) {
        resolvedAnswerKey = parseAnswerKeyText(modalKeyText, sq, eq, trimmedTitle);
      } else if (editingTestId && selectedTest && !modalKeyPage.trim()) {
        for (let q = sq; q <= eq; q++) {
          const prev = selectedTest.answerKey?.[String(q)];
          if (prev) resolvedAnswerKey[String(q)] = prev;
        }
      }

      // If no manual key was pasted (or explicit key page was given), pull in background WITHOUT moving pages!
      if (Object.keys(resolvedAnswerKey).length === 0 && pdfDoc) {
        const bg = await extractAnswerKeyInBackground({
          explicitPage: Number.isInteger(parsedExplicitKeyPage) ? parsedExplicitKeyPage : undefined,
          startQuestion: sq,
          endQuestion: eq,
          testTitle: trimmedTitle,
        });
        if (bg && Object.keys(bg.answers).length > 0) {
          resolvedAnswerKey = bg.answers;
          extractedFromPage = bg.page;
          setKeySourcePageInput(String(bg.page));
          if (pdf.answerKeyPage !== bg.page) {
            onSetAnswerKeyPage(bg.page, true);
          }
        } else if (Number.isInteger(parsedExplicitKeyPage) && pdf.answerKeyPage !== parsedExplicitKeyPage) {
          onSetAnswerKeyPage(parsedExplicitKeyPage, true);
        }
      }

      if (editingTestId && selectedTest) {
        const updatedTest: StudyTest = {
          ...selectedTest,
          title: trimmedTitle,
          startPage: sp,
          endPage: ep,
          startQuestion: sq,
          endQuestion: eq,
          answerKey: resolvedAnswerKey,
          topicPdfId: topicPdfId || '',
          topicPage: topicPdfId ? Math.max(1, Number(topicPage) || 1) : 0,
          clientUpdatedAt: now,
        };
        await db.tests.put(updatedTest);
        await enqueueSync('tests', updatedTest.id);
        setKeyDraft(resolvedAnswerKey);
        setActiveQuestion(sq);
        setShowTestModal(false);
        await onDataChanged();
        onNotify?.(
          extractedFromPage
            ? `Test güncellendi · Sayfa ${extractedFromPage}'den ${Object.keys(resolvedAnswerKey).length} cevap arka planda çekildi.`
            : 'Test bilgileri güncellendi.'
        );
        return;
      }

      const newTest: StudyTest = {
        id: createSyncId('test'),
        pdfId: pdf.id,
        title: trimmedTitle,
        subject: pdf.subject,
        startPage: sp,
        endPage: ep,
        startQuestion: sq,
        endQuestion: eq,
        answerKey: resolvedAnswerKey,
        topicPdfId: topicPdfId || '',
        topicPage: topicPdfId ? Math.max(1, Number(topicPage) || 1) : 0,
        deleted: false,
        clientUpdatedAt: now,
      };

      await db.tests.put(newTest);
      await enqueueSync('tests', newTest.id);
      await onDataChanged();
      setSelectedTestId(newTest.id);
      setAnswers({}, newTest.id);
      setActiveQuestion(sq);
      setKeyDraft(resolvedAnswerKey);
      setActiveKeyQuestion(sq);
      setActiveResultAttempt(null);
      setFormError(null);
      setShowTestModal(false);

      const autoKeyCount = Object.keys(resolvedAnswerKey).length;
      if (autoKeyCount > 0) {
        onNotify?.(
          modalKeyText.trim()
            ? `"${trimmedTitle}" oluşturuldu (${autoKeyCount} cevap anahtarı eklendi).`
            : `"${trimmedTitle}" oluşturuldu · Sayfa ${extractedFromPage}'den ${autoKeyCount} cevap anahtarı otomatik çekildi.`
        );
      } else {
        onNotify?.(`"${trimmedTitle}" oluşturuldu.`);
      }
    } finally {
      setIsSavingTest(false);
    }
  };

  const handleDeleteCurrentTest = async () => {
    if (!selectedTest) return;
    const deletingId = selectedTest.id;
    const deletingTitle = selectedTest.title;
    const nextRemaining = pdfTests.find((t) => t.id !== deletingId);
    const now = Date.now();

    await db.tests.put({
      ...selectedTest,
      deleted: true,
      clientUpdatedAt: now,
    });
    await enqueueSync('tests', deletingId);

    const relatedAttempts = await db.attempts.where('testId').equals(deletingId).toArray();
    for (const att of relatedAttempts) {
      if (!att.deleted) {
        await db.attempts.put({
          ...att,
          deleted: true,
          clientUpdatedAt: now,
        });
        await enqueueSync('attempts', att.id);
      }
    }

    onClearTestDraft?.(deletingId);
    setConfirmDeleteOpen(false);
    setActiveResultAttempt(null);
    setRecalcTargetAttempt(null);
    setShowKeyStrip(false);
    setShowHistoryModal(false);
    setShowMobileOverview(false);
    setSelectedTestId(nextRemaining?.id ?? '');
    await onDataChanged();
    onNotify?.(`"${deletingTitle}" testi tamamen kaldırıldı.`);
  };

  const handleFinishTest = async () => {
    if (!selectedTest || isFinishing) return;
    setIsFinishing(true);
    try {
      let activeKey = selectedTest.answerKey || {};
      let autoFetchedPage: number | null = null;

      // If answer key wasn't loaded yet, automatically pull it from the end of the PDF in background!
      if (Object.keys(activeKey).length === 0 && pdfDoc) {
        const bg = await extractAnswerKeyInBackground({
          startQuestion: selectedTest.startQuestion,
          endQuestion: selectedTest.endQuestion,
          testTitle: selectedTest.title,
        });
        if (bg && Object.keys(bg.answers).length > 0) {
          activeKey = bg.answers;
          autoFetchedPage = bg.page;
          const nowKey = Date.now();
          await db.tests.put({
            ...selectedTest,
            answerKey: activeKey,
            clientUpdatedAt: nowKey,
          });
          await enqueueSync('tests', selectedTest.id);
          setKeyDraft(activeKey);
          setKeySourcePageInput(String(bg.page));
          if (pdf.answerKeyPage !== bg.page) {
            onSetAnswerKeyPage(bg.page, true);
          }
        }
      }

      const summary = calculateTestScore(
        answers,
        activeKey,
        selectedTest.startQuestion,
        selectedTest.endQuestion,
        wrongPerRight
      );

      const now = Date.now();
      const attempt: TestAttempt = {
        id: createSyncId('att'),
        testId: selectedTest.id,
        pdfId: pdf.id,
        subject: selectedTest.subject,
        answers: { ...answers },
        correctCount: summary.correctCount,
        wrongCount: summary.wrongCount,
        blankCount: summary.blankCount,
        netScore: summary.netScore,
        wrongPerRight,
        completedAt: now,
        deleted: false,
        clientUpdatedAt: now,
      };

      await db.attempts.put(attempt);
      await enqueueSync('attempts', attempt.id);

      const answeredCount = Object.keys(answers).length;
      const solvedCount =
        summary.correctCount + summary.wrongCount > 0
          ? summary.correctCount + summary.wrongCount
          : answeredCount;

      if (solvedCount > 0) {
        const dateKey = getDateKey(new Date());
        const dayId = `day_${dateKey}`;
        const existingDay = await db.studyDays.get(dayId);
        await db.studyDays.put({
          id: dayId,
          dateKey,
          totalSeconds: existingDay?.totalSeconds ?? 0,
          byPdf: existingDay?.byPdf ?? {},
          bySubject: existingDay?.bySubject ?? {},
          questionsSolved: (existingDay?.questionsSolved ?? 0) + solvedCount,
          deleted: false,
          clientUpdatedAt: now,
        });
        await enqueueSync('studyDays', dayId);
      }

      await onDataChanged();
      setShowMobileOverview(false);
      setActiveResultAttempt(attempt);

      if (summary.unkeyedCount > 0) {
        onNotify?.('Test kaydedildi. Doğru/net hesabı için cevap anahtarı sayfasını girin.');
      } else if (autoFetchedPage) {
        onNotify?.(
          `Sayfa ${autoFetchedPage}'den cevap anahtarı otomatik çekildi: ${summary.correctCount}D ${summary.wrongCount}Y · ${summary.netScore} net`
        );
      } else {
        onNotify?.(
          `Test tamamlandı: ${summary.correctCount}D ${summary.wrongCount}Y · ${summary.netScore} net`
        );
      }
    } catch (err) {
      console.error('Test bitirme hatası:', err);
      onNotify?.('Test kaydedilirken bir hata oluştu.');
    } finally {
      setIsFinishing(false);
    }
  };

  const handleApplyBulkKey = () => {
    if (!selectedTest || !bulkKeyInput.trim()) return;
    const parsed = parseAnswerKeyText(
      bulkKeyInput,
      selectedTest.startQuestion,
      selectedTest.endQuestion,
      selectedTest.title
    );
    const count = Object.keys(parsed).length;
    if (count === 0) {
      setKeyStatusMsg('Geçerli şık bulunamadı. Örn: CACCCBCCBB veya 1-C 2-A 3-B yazın.');
      return;
    }
    setKeyDraft((prev) => ({ ...prev, ...parsed }));
    setBulkKeyInput('');
    setKeyStatusMsg(`${count} sorunun anahtarı dolduruldu. Kaydet'e basın.`);
  };

  const handleAutoReadPageKey = async (mode: 'specific' | 'book-end' = 'specific') => {
    if (!selectedTest || !pdfDoc || isReadingKeyPage) return;
    const total = pdfDoc.numPages || pdf.pageCount || 1;
    const parsedPage = parseInt(keySourcePageInput, 10);
    const explicitPage =
      mode === 'specific'
        ? Number.isInteger(parsedPage) && parsedPage >= 1 && parsedPage <= total
          ? parsedPage
          : total
        : undefined;

    setIsReadingKeyPage(true);
    setKeyStatusMsg(null);
    try {
      const result = await extractAnswerKeyInBackground({
        explicitPage,
        startQuestion: selectedTest.startQuestion,
        endQuestion: selectedTest.endQuestion,
        testTitle: selectedTest.title,
        onProgress: (msg) => setKeyStatusMsg(msg),
      });

      if (result && Object.keys(result.answers).length > 0) {
        const foundCount = Object.keys(result.answers).length;
        setKeyDraft((prev) => ({ ...prev, ...result.answers }));
        setKeySourcePageInput(String(result.page));
        setKeyStatusMsg(
          `Sayfanızdan ayrılmadan Sayfa ${result.page}'den ${foundCount} sorunun anahtarı çekildi! Kaydet'e basın.`
        );
        if (pdf.answerKeyPage !== result.page) {
          onSetAnswerKeyPage(result.page, true);
        }
      } else {
        setKeyStatusMsg(
          explicitPage
            ? `Sayfa ${explicitPage}'de "${selectedTest.title}" için anahtar bulunamadı. Sayfa numarasını değiştirip tekrar deneyin veya aşağıya yapıştırın.`
            : `Kitap sonundaki sayfalarda "${selectedTest.title}" için anahtar bulunamadı. Yukarıdaki kutuya tam sayfa numarasını (örn. ${total}) yazıp "Çek"e basın.`
        );
      }
    } catch (err) {
      console.error('Sayfadan cevap anahtarı okuma hatası:', err);
      setKeyStatusMsg('Sayfa okunamadı. Şıkları hızlı kutuya yapıştırarak girebilirsiniz.');
    } finally {
      setIsReadingKeyPage(false);
    }
  };

  const handleSaveAnswerKey = async () => {
    if (!selectedTest) return;
    const now = Date.now();
    const cleanedKey: Record<string, AnswerOption> = {};
    for (let q = selectedTest.startQuestion; q <= selectedTest.endQuestion; q++) {
      const val = keyDraft[String(q)];
      if (val && OPTIONS.includes(val)) {
        cleanedKey[String(q)] = val;
      }
    }

    const updated: StudyTest = {
      ...selectedTest,
      answerKey: cleanedKey,
      clientUpdatedAt: now,
    };
    await db.tests.put(updated);
    await enqueueSync('tests', updated.id);

    // If opened from an unkeyed Result Modal, immediately create a recalculated scored attempt
    // and soft-delete the old unkeyed attempt (keeps firestore.rules 100% valid!)
    if (recalcTargetAttempt && recalcTargetAttempt.testId === selectedTest.id) {
      const recalcSummary = calculateTestScore(
        recalcTargetAttempt.answers,
        cleanedKey,
        selectedTest.startQuestion,
        selectedTest.endQuestion,
        recalcTargetAttempt.wrongPerRight
      );

      await db.attempts.put({
        ...recalcTargetAttempt,
        deleted: true,
        clientUpdatedAt: now,
      });
      await enqueueSync('attempts', recalcTargetAttempt.id);

      const scoredAttempt: TestAttempt = {
        id: createSyncId('att'),
        testId: selectedTest.id,
        pdfId: pdf.id,
        subject: selectedTest.subject,
        answers: { ...recalcTargetAttempt.answers },
        correctCount: recalcSummary.correctCount,
        wrongCount: recalcSummary.wrongCount,
        blankCount: recalcSummary.blankCount,
        netScore: recalcSummary.netScore,
        wrongPerRight: recalcTargetAttempt.wrongPerRight,
        completedAt: recalcTargetAttempt.completedAt,
        deleted: false,
        clientUpdatedAt: now + 1,
      };
      await db.attempts.put(scoredAttempt);
      await enqueueSync('attempts', scoredAttempt.id);
      await onDataChanged();

      setRecalcTargetAttempt(null);
      setShowKeyStrip(false);
      setKeyStatusMsg(null);
      setActiveResultAttempt(scoredAttempt);
      onNotify?.(
        `Anahtar kaydedildi ve test hesaplandı: ${recalcSummary.correctCount}D ${recalcSummary.wrongCount}Y · ${recalcSummary.netScore} net`
      );
      return;
    }

    await onDataChanged();
    setKeySavedFlash(true);
    onNotify?.(`${Object.keys(cleanedKey).length} soruluk cevap anahtarı kaydedildi.`);
    window.setTimeout(() => {
      setKeySavedFlash(false);
      setKeyStatusMsg(null);
      setShowKeyStrip(false);
    }, 700);
  };

  const openAnswerKeyMode = (attemptToRecalc?: TestAttempt | null) => {
    setShowMobileOverview(false);
    setActiveResultAttempt(null);
    setRecalcTargetAttempt(attemptToRecalc ?? null);
    setKeyStatusMsg(null);
    setKeySourcePageInput(
      String(pdf.answerKeyPage > 0 ? pdf.answerKeyPage : Math.max(1, pdfDoc?.numPages || pdf.pageCount))
    );
    if (selectedTest) {
      setKeyDraft({ ...(selectedTest.answerKey || {}) });
      setActiveKeyQuestion(selectedTest.startQuestion);
    }
    // Stay on the user's current question page! Never force-jump them to the end of the book.
    setShowKeyStrip(true);
  };

  const resultSummary = useMemo(() => {
    if (!selectedTest || !activeResultAttempt) return null;
    return calculateTestScore(
      activeResultAttempt.answers,
      selectedTest.answerKey || {},
      selectedTest.startQuestion,
      selectedTest.endQuestion,
      activeResultAttempt.wrongPerRight
    );
  }, [selectedTest, activeResultAttempt]);

  const markedCount = Object.keys(answers).length;
  const keyCount = selectedTest
    ? questionNumbers.filter((q) => Boolean(selectedTest.answerKey?.[String(q)])).length
    : 0;

  return (
    <>
      {/* 1. DESKTOP & PHONE LANDSCAPE: Narrow Right-Side Optical Form (0px vertical height stolen!) */}
      <aside
        aria-label="Optik cevap formu"
        data-testid="optical-side-rail"
        className={
          isCompactLandscape
            ? 'flex h-full w-[216px] shrink-0 flex-col border-l border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900'
            : 'hidden lg:flex lg:h-full lg:w-[264px] lg:shrink-0 lg:flex-col lg:border-l lg:border-neutral-200 lg:bg-white dark:lg:border-neutral-800 dark:lg:bg-neutral-900'
        }
      >
        <div className="flex items-center justify-between gap-1 border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
          {pdfTests.length > 0 ? (
            <select
              aria-label="Aktif test seçimi"
              value={selectedTestId}
              onChange={(e) => {
                setSelectedTestId(e.target.value);
                setActiveResultAttempt(null);
                setRecalcTargetAttempt(null);
              }}
              className="min-w-0 flex-1 truncate rounded-lg bg-transparent py-1 text-xs font-semibold text-slate-900 focus:outline-none dark:text-white"
            >
              {pdfTests.map((t) => (
                <option
                  key={t.id}
                  value={t.id}
                  className="bg-white text-slate-900 dark:bg-slate-900 dark:text-white"
                >
                  {t.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
              Optik Form
            </span>
          )}

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={openCreateModal}
              aria-label="Yeni test oluştur"
              title="Yeni test oluştur"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-blue-700 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/60"
            >
              <Plus className="h-4 w-4" />
            </button>
            {selectedTest && (
              <>
                <button
                  type="button"
                  onClick={openEditModal}
                  aria-label="Testi düzenle"
                  title="Testi düzenle"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteOpen((v) => !v)}
                  aria-label="Testi sil"
                  title="Testi sil"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Optik formu kapat"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Inline Delete Confirmation Banner */}
        {confirmDeleteOpen && selectedTest && (
          <div className="border-b border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900/60 dark:bg-red-950/40">
            <p className="text-[11px] font-medium text-red-800 dark:text-red-200">
              &ldquo;{selectedTest.title}&rdquo; testi ve deneme geçmişi silinsin mi?
            </p>
            <div className="mt-2 flex items-center justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteCurrentTest()}
                className="rounded-lg bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
              >
                Evet, Sil
              </button>
            </div>
          </div>
        )}

        {selectedTest ? (
          <>
            <div className="border-b border-slate-100 px-3.5 py-2 space-y-1.5 dark:border-slate-800">
              <div className="flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                <span>
                  {markedCount} / {questionNumbers.length} işaretli
                </span>
                <button
                  type="button"
                  onClick={() => openAnswerKeyMode()}
                  className={`font-medium transition-colors ${
                    keyCount === 0
                      ? 'text-amber-600 hover:underline dark:text-amber-400'
                      : 'text-emerald-700 hover:underline dark:text-emerald-400'
                  }`}
                >
                  Anahtar: {keyCount}/{questionNumbers.length}
                </button>
              </div>

              {(latestAttempt || markedCount > 0) && (
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  {latestAttempt ? (
                    <button
                      type="button"
                      onClick={() => setActiveResultAttempt(latestAttempt)}
                      className="truncate font-mono font-semibold text-blue-700 hover:underline tabular-nums dark:text-blue-400"
                    >
                      Son: {latestAttempt.correctCount}D {latestAttempt.wrongCount}Y ({latestAttempt.netScore} net)
                    </button>
                  ) : (
                    <span className="text-slate-400">Henüz bitirilmedi</span>
                  )}

                  {markedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setAnswers({});
                        setActiveQuestion(selectedTest.startQuestion);
                        onNotify?.('İşaretler temizlendi.');
                      }}
                      className="inline-flex items-center gap-1 text-slate-500 hover:text-red-600 shrink-0 dark:text-slate-400 dark:hover:text-red-400"
                    >
                      <Eraser className="h-3 w-3" />
                      <span>Temizle</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Spacious Real Optical Bubbles */}
            <div className="flex-1 overflow-y-auto px-3 py-2.5 space-y-1">
              {questionNumbers.map((qNum) => {
                const chosen = answers[String(qNum)];
                return (
                  <div
                    key={qNum}
                    className="flex items-center justify-between gap-1.5 rounded-lg px-1.5 py-1 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <span className="w-6 font-mono text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                      {String(qNum).padStart(2, '0')}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {OPTIONS.map((opt) => {
                        const active = chosen === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => handleToggleAnswer(qNum, opt)}
                            aria-label={`Soru ${qNum} şık ${opt}`}
                            aria-pressed={active}
                            className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors ${
                              active
                                ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                                : 'border-slate-300 bg-white text-slate-600 hover:border-blue-500 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                            }`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Clean 2-Row Footer */}
            <div className="border-t border-slate-200 p-3 space-y-2 dark:border-slate-800">
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => openAnswerKeyMode()}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    keyCount === 0
                      ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5 shrink-0" />
                  <span>Anahtar</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(true)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <History className="h-3.5 w-3.5 shrink-0" />
                  <span>Geçmiş ({testAttempts.length})</span>
                </button>
              </div>
              <button
                type="button"
                disabled={isFinishing}
                onClick={() => void handleFinishTest()}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {isFinishing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                <span>{isFinishing ? 'Hesaplanıyor...' : 'Testi Bitir'}</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-5 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Bu kitapta henüz tanımlı test yok.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-blue-700 px-4 text-xs font-medium text-white hover:bg-blue-800"
            >
              <Plus className="h-4 w-4" />
              <span>Test Oluştur</span>
            </button>
          </div>
        )}
      </aside>

      {/* 2. MOBILE (< lg): Single-Row Floating Non-Blocking Optical Strip (lifts cleanly above mobile draw bar!) */}
      {!showKeyStrip && !isCompactLandscape && (
        <div
          aria-label="Mobil tek satır optik şerit"
          className={`fixed left-2 right-2 z-30 flex items-center justify-between gap-1 rounded-2xl border border-slate-200 bg-white/95 px-1.5 py-1.5 shadow-xl backdrop-blur-md transition-[bottom] lg:hidden dark:border-slate-700 dark:bg-slate-900/95 ${
            isDrawMode ? 'bottom-[88px] md:bottom-[48px]' : 'bottom-[46px]'
          }`}
        >
          {selectedTest ? (
            <>
              <div className="flex shrink-0 items-center">
                <button
                  type="button"
                  aria-label="Önceki soru"
                  disabled={activeQuestion <= selectedTest.startQuestion}
                  onClick={() =>
                    setActiveQuestion((q) => Math.max(selectedTest.startQuestion, q - 1))
                  }
                  className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-[22px] text-center font-mono text-[11px] font-bold text-slate-900 tabular-nums dark:text-white">
                  {activeQuestion}.
                </span>
              </div>

              <div className="flex min-w-0 flex-1 items-center justify-center gap-1">
                {OPTIONS.map((opt) => {
                  const active = answers[String(activeQuestion)] === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handleToggleAnswer(activeQuestion, opt, true)}
                      aria-label={`Mobil Soru ${activeQuestion} şık ${opt}`}
                      aria-pressed={active}
                      className={`flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-bold transition-colors sm:h-9 sm:w-9 sm:text-xs ${
                        active
                          ? 'border-blue-700 bg-blue-700 text-white'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {opt}
                    </button>
                  );
                })}
              </div>

              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Sonraki soru"
                  disabled={activeQuestion >= selectedTest.endQuestion}
                  onClick={() =>
                    setActiveQuestion((q) => Math.min(selectedTest.endQuestion, q + 1))
                  }
                  className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowMobileOverview(true)}
                  aria-label="Tüm sorular ve test işlemleri"
                  className="inline-flex h-8 items-center gap-1 rounded-xl bg-slate-900 px-2 text-[11px] font-semibold text-white dark:bg-blue-600"
                >
                  <Grid className="h-3.5 w-3.5" />
                  <span className="font-mono tabular-nums">
                    {markedCount}/{questionNumbers.length}
                  </span>
                </button>
              </div>
            </>
          ) : (
            <div className="flex w-full items-center justify-between px-2 py-1">
              <span className="text-xs text-slate-600 dark:text-slate-300">Tanımlı test yok</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="rounded-xl bg-blue-700 px-3 py-2 text-xs font-medium text-white"
                >
                  Yeni Test
                </button>
                <button
                  type="button"
                  aria-label="Test şeridini kapat"
                  onClick={onClose}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. MOBILE OVERVIEW SHEET */}
      {showMobileOverview && selectedTest && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Test özeti"
        >
          <div className="w-full max-h-[85vh] flex flex-col rounded-t-3xl border-t border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700" />
            <div className="flex items-center justify-between gap-2">
              <select
                aria-label="Mobil test seçimi"
                value={selectedTestId}
                onChange={(e) => {
                  setSelectedTestId(e.target.value);
                  setActiveResultAttempt(null);
                  setRecalcTargetAttempt(null);
                }}
                className="min-h-[40px] min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                {pdfTests.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Testi düzenle"
                onClick={openEditModal}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Testi sil"
                onClick={() => setConfirmDeleteOpen((v) => !v)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-200 text-red-600 dark:border-red-900 dark:text-red-400"
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Özeti kapat"
                onClick={() => setShowMobileOverview(false)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {confirmDeleteOpen && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5 dark:border-red-900/60 dark:bg-red-950/40">
                <span className="text-xs font-medium text-red-800 dark:text-red-200">
                  Bu test kalıcı olarak silinsin mi?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteOpen(false)}
                    className="rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCurrentTest()}
                    className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Evet, Sil
                  </button>
                </div>
              </div>
            )}

            <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>
                Anahtar: {keyCount}/{questionNumbers.length}
              </span>
              {markedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setAnswers({});
                    setActiveQuestion(selectedTest.startQuestion);
                    onNotify?.('İşaretler temizlendi.');
                  }}
                  className="inline-flex items-center gap-1 font-medium text-red-600 dark:text-red-400"
                >
                  <Eraser className="h-3.5 w-3.5" />
                  <span>İşaretleri Temizle</span>
                </button>
              )}
            </div>

            <div className="mt-3 flex-1 overflow-y-auto">
              <div className="grid grid-cols-5 gap-2">
                {questionNumbers.map((qNum) => {
                  const val = answers[String(qNum)];
                  const isCur = activeQuestion === qNum;
                  return (
                    <button
                      key={qNum}
                      type="button"
                      onClick={() => {
                        setActiveQuestion(qNum);
                        setShowMobileOverview(false);
                      }}
                      className={`flex h-12 flex-col items-center justify-center rounded-xl border font-mono text-xs tabular-nums ${
                        val
                          ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                          : isCur
                          ? 'border-slate-900 bg-slate-100 text-slate-900 dark:border-white dark:bg-slate-800 dark:text-white'
                          : 'border-slate-200 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="text-[10px] opacity-70">{qNum}</span>
                      <span className="font-bold">{val || '—'}</span>
                    </button>
                  );
                })}
              </div>

              <label className="mt-4 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={autoAdvanceMobile}
                  onChange={(e) => setAutoAdvanceMobile(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
                <span>Şık işaretleyince sonraki soruya otomatik geç</span>
              </label>
            </div>

            <div className="mt-4 space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => openAnswerKeyMode()}
                  className="min-h-[42px] rounded-xl border border-slate-200 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Anahtar ({keyCount})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileOverview(false);
                    setShowHistoryModal(true);
                  }}
                  className="min-h-[42px] rounded-xl border border-slate-200 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
                >
                  Geçmiş ({testAttempts.length})
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="min-h-[42px] rounded-xl border border-slate-200 text-xs font-medium text-blue-700 dark:border-slate-700 dark:text-blue-400"
                >
                  + Yeni Test
                </button>
              </div>
              <button
                type="button"
                disabled={isFinishing}
                onClick={() => void handleFinishTest()}
                className="min-h-[46px] w-full rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {isFinishing ? 'Hesaplanıyor...' : 'Testi Bitir ve Hesapla'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. RAPID ANSWER KEY FLOATING BAR (Auto-Read + Bulk Paste + Keyboard A-E) */}
      {showKeyStrip && selectedTest && (
        <div
          role="region"
          aria-label="Hızlı cevap anahtarı girişi"
          className="fixed bottom-16 left-3 right-3 z-40 mx-auto max-w-3xl rounded-2xl border border-slate-300 bg-white/95 p-3.5 shadow-2xl backdrop-blur-md lg:bottom-18 dark:border-slate-700 dark:bg-slate-900/95"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-blue-700 dark:text-blue-400" />
              <span className="text-xs font-semibold text-slate-900 dark:text-white">
                Cevap Anahtarı · {selectedTest.title} (Soru {activeKeyQuestion}/{selectedTest.endQuestion})
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {pdfDoc && (
                <>
                  <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
                    <label
                      htmlFor="key-source-page-input"
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    >
                      Anahtar S.:
                    </label>
                    <input
                      id="key-source-page-input"
                      type="number"
                      min={1}
                      max={pdfDoc.numPages || pdf.pageCount}
                      value={keySourcePageInput}
                      onChange={(e) => setKeySourcePageInput(e.target.value)}
                      className="w-12 rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none dark:border-slate-600 dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={isReadingKeyPage}
                    onClick={() => void handleAutoReadPageKey('specific')}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                  >
                    {isReadingKeyPage ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ScanText className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {isReadingKeyPage
                        ? 'Çekiliyor...'
                        : `Sayfa ${keySourcePageInput || pdf.pageCount}'den Çek`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={isReadingKeyPage}
                    onClick={() => void handleAutoReadPageKey('book-end')}
                    className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 disabled:opacity-60 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300 dark:hover:bg-blue-950"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Kitap Sonundan Bul</span>
                  </button>
                  <button
                    type="button"
                    title="İsterseniz bu sayfaya göz atmak için gidin"
                    onClick={() => {
                      const p = parseInt(keySourcePageInput, 10);
                      if (Number.isInteger(p) && p >= 1 && p <= (pdfDoc.numPages || pdf.pageCount)) {
                        onJumpToPage(p);
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    <ExternalLink className="h-3 w-3" />
                    <span>Git</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => {
                  setShowKeyStrip(false);
                  setRecalcTargetAttempt(null);
                  setKeyStatusMsg(null);
                }}
                aria-label="Anahtar girişini kapat"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {keyStatusMsg && (
            <p className="mt-2 rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-blue-800 dark:bg-blue-950/50 dark:text-blue-200">
              {keyStatusMsg}
            </p>
          )}

          {/* Quick Bulk Paste / Type Row */}
          <div className="mt-2.5 flex items-center gap-1.5">
            <input
              type="text"
              aria-label="Toplu cevap anahtarı yapıştır"
              value={bulkKeyInput}
              onChange={(e) => setBulkKeyInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleApplyBulkKey();
                }
              }}
              placeholder="Toplu yapıştır veya yaz: CACCCBCCBB veya 1-C 2-A 3-B..."
              className="h-9 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <button
              type="button"
              onClick={handleApplyBulkKey}
              disabled={!bulkKeyInput.trim()}
              className="h-9 rounded-xl border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-800 hover:bg-slate-200 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              Uygula
            </button>
          </div>

          {/* Single-Question A-E Buttons + Preview Strip + Save */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Önceki anahtar sorusu"
                onClick={() =>
                  setActiveKeyQuestion((q) => Math.max(selectedTest.startQuestion, q - 1))
                }
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              {OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setKeyDraft((prev) => ({ ...prev, [String(activeKeyQuestion)]: opt }));
                    setActiveKeyQuestion((q) => Math.min(selectedTest.endQuestion, q + 1));
                  }}
                  className={`h-9 w-9 rounded-lg border text-xs font-bold transition-colors ${
                    keyDraft[String(activeKeyQuestion)] === opt
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                  }`}
                >
                  {opt}
                </button>
              ))}
              <button
                type="button"
                aria-label="Sonraki anahtar sorusu"
                onClick={() =>
                  setActiveKeyQuestion((q) => Math.min(selectedTest.endQuestion, q + 1))
                }
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-x-auto">
              <div className="flex items-center gap-1">
                {questionNumbers.map((qNum) => (
                  <button
                    key={qNum}
                    type="button"
                    onClick={() => setActiveKeyQuestion(qNum)}
                    className={`min-w-[34px] rounded-md border px-1.5 py-1 font-mono text-[11px] tabular-nums ${
                      activeKeyQuestion === qNum
                        ? 'border-blue-600 bg-blue-50 font-bold text-blue-700 dark:border-blue-400 dark:bg-blue-950/70 dark:text-blue-200'
                        : keyDraft[String(qNum)]
                        ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400'
                    }`}
                  >
                    {qNum}:{keyDraft[String(qNum)] || '·'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveAnswerKey()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Check className="h-4 w-4" />
              <span>
                {keySavedFlash
                  ? 'Kaydedildi'
                  : recalcTargetAttempt
                  ? 'Kaydet ve Hesapla'
                  : 'Kaydet'}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* 5. SPACIOUS RESULT MODAL (Clear scoring + instant missing-key fix) */}
      {activeResultAttempt && selectedTest && resultSummary && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="result-modal-title"
        >
          <div className="flex max-h-[88vh] w-full max-w-xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4 dark:border-slate-800">
              <div>
                <h2
                  id="result-modal-title"
                  className="text-lg font-bold text-slate-900 dark:text-white"
                >
                  {selectedTest.title} · Sonuç
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {activeResultAttempt.wrongPerRight > 0
                    ? `${activeResultAttempt.wrongPerRight} yanlış 1 doğruyu götürür`
                    : 'Yanlış doğruyu götürmez'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Sonuç penceresini kapat"
                onClick={() => setActiveResultAttempt(null)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto">
              {/* Prominent Missing Answer Key Action Alert */}
              {resultSummary.unkeyedCount > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-950/50">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="flex-1">
                      <p className="text-sm font-semibold text-amber-900 dark:text-amber-200">
                        {resultSummary.unkeyedCount} sorunun cevap anahtarı girilmemiş
                      </p>
                      <p className="mt-1 text-xs text-amber-800 dark:text-amber-300">
                        İşaretlediğiniz cevaplar kaydedildi. Doğru, yanlış ve netinizin otomatik hesaplanması için cevap anahtarını sayfadan okutun veya yapıştırın.
                      </p>
                      <button
                        type="button"
                        onClick={() => openAnswerKeyMode(activeResultAttempt)}
                        className="mt-3 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-amber-600 px-3.5 text-xs font-semibold text-white hover:bg-amber-700"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        <span>Cevap Anahtarını Gir / Oku ve Hesapla</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-4 gap-3 text-center">
                <div className="rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/50">
                  <div className="font-mono text-2xl font-bold text-emerald-700 tabular-nums dark:text-emerald-300">
                    {resultSummary.correctCount}
                  </div>
                  <div className="mt-0.5 text-xs text-emerald-800 dark:text-emerald-200">Doğru</div>
                </div>
                <div className="rounded-xl bg-red-50 p-3 dark:bg-red-950/50">
                  <div className="font-mono text-2xl font-bold text-red-700 tabular-nums dark:text-red-300">
                    {resultSummary.wrongCount}
                  </div>
                  <div className="mt-0.5 text-xs text-red-800 dark:text-red-200">Yanlış</div>
                </div>
                <div className="rounded-xl bg-slate-100 p-3 dark:bg-slate-800">
                  <div className="font-mono text-2xl font-bold text-slate-700 tabular-nums dark:text-slate-200">
                    {resultSummary.blankCount}
                  </div>
                  <div className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">Boş</div>
                </div>
                <div className="rounded-xl bg-blue-50 p-3 dark:bg-blue-950/60">
                  <div className="font-mono text-2xl font-bold text-blue-700 tabular-nums dark:text-blue-300">
                    {resultSummary.netScore}
                  </div>
                  <div className="mt-0.5 text-xs text-blue-800 dark:text-blue-200">Net</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                {selectedTest.topicPdfId && selectedTest.topicPage > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveResultAttempt(null);
                      onJumpToTopic(selectedTest.topicPdfId, selectedTest.topicPage);
                    }}
                    className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap"
                  >
                    <BookOpen className="h-4 w-4 shrink-0" />
                    <span>Konuya Dön (S.{selectedTest.topicPage})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setAnswers({});
                    setActiveQuestion(selectedTest.startQuestion);
                    setActiveResultAttempt(null);
                    onNotify?.('Form temizlendi, yeni denemeye hazırsınız.');
                  }}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <RotateCcw className="h-4 w-4 shrink-0" />
                  <span>Tekrar Çöz (Temizle)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveResultAttempt(null)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800 whitespace-nowrap dark:bg-slate-700 dark:hover:bg-slate-600"
                >
                  <span>Tamam</span>
                </button>
              </div>

              <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 dark:border-slate-800 dark:divide-slate-800">
                {resultSummary.details.map((d) => (
                  <div
                    key={d.questionNumber}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <div className="flex items-center gap-3 font-mono tabular-nums">
                      <span className="w-7 font-semibold text-slate-400">{d.questionNumber}.</span>
                      <span
                        className={
                          d.status === 'correct'
                            ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                            : d.status === 'wrong'
                            ? 'font-semibold text-red-600 dark:text-red-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {d.userAnswer || 'Boş'}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600">/</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        {d.correctAnswer ? `Doğru: ${d.correctAnswer}` : 'Anahtar girilmedi'}
                      </span>
                    </div>

                    {d.status === 'wrong' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveResultAttempt(null);
                          onStartCropWrongQuestion({
                            testId: selectedTest.id,
                            questionNumber: d.questionNumber,
                            correctAnswer: d.correctAnswer,
                            userAnswer: d.userAnswer,
                            topicPdfId: selectedTest.topicPdfId,
                            topicPage: selectedTest.topicPage,
                          });
                        }}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100 whitespace-nowrap dark:border-red-900 dark:bg-red-950/60 dark:text-red-300"
                      >
                        <Crop className="h-3.5 w-3.5" />
                        <span>Yanlış Defterine Kırp</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. CREATE / EDIT TEST MODAL */}
      {showTestModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-test-title"
        >
          <form
            onSubmit={(e) => void handleSaveTestForm(e)}
            className="max-h-[90vh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between">
              <h2
                id="create-test-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                {editingTestId ? 'Testi Düzenle' : 'Yeni Test Tanımla'}
              </h2>
              <button
                type="button"
                aria-label="Test penceresini kapat"
                onClick={() => setShowTestModal(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label
                htmlFor="test-title"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Test Adı
              </label>
              <input
                id="test-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Örn: Test 02 · Üslü Sayılar"
                className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="test-sp"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Başlangıç Sayfası
                </label>
                <input
                  id="test-sp"
                  type="number"
                  min={1}
                  max={pdf.pageCount}
                  value={startPage}
                  onChange={(e) => setStartPage(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="test-ep"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Bitiş Sayfası
                </label>
                <input
                  id="test-ep"
                  type="number"
                  min={1}
                  max={pdf.pageCount}
                  value={endPage}
                  onChange={(e) => setEndPage(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="test-sq"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  İlk Soru No
                </label>
                <input
                  id="test-sq"
                  type="number"
                  min={1}
                  value={startQuestion}
                  onChange={(e) => setStartQuestion(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="test-eq"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Son Soru No
                </label>
                <input
                  id="test-eq"
                  type="number"
                  min={1}
                  value={endQuestion}
                  onChange={(e) => setEndQuestion(e.target.value)}
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-blue-100 bg-blue-50/50 p-3 dark:border-blue-900/50 dark:bg-blue-950/30">
              <div>
                <label
                  htmlFor="test-answer-key-page"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Cevap Anahtarı Sayfası (İsteğe Bağlı)
                </label>
                <input
                  id="test-answer-key-page"
                  type="number"
                  min={1}
                  max={pdfDoc?.numPages || pdf.pageCount}
                  value={modalKeyPage}
                  onChange={(e) => setModalKeyPage(e.target.value)}
                  placeholder={`Örn: ${pdfDoc?.numPages || pdf.pageCount} (boşsa kitap sonundan otomatik arar)`}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
                  Olduğunuz sayfadan hiç ayrılmadan belirtilen sayfadan (veya boş bırakırsanız kitap sonundan) otomatik çekilir.
                </p>
              </div>

              <div>
                <label
                  htmlFor="test-bulk-key"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Veya Elle Yapıştır (İsteğe Bağlı)
                </label>
                <input
                  id="test-bulk-key"
                  type="text"
                  value={modalKeyText}
                  onChange={(e) => setModalKeyText(e.target.value)}
                  placeholder="Örn: CACCCBCCBB veya 1-C 2-A 3-B..."
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {topicPdfs.length > 0 && (
              <div className="space-y-2 rounded-xl border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                  Konuya Dön Bağlantısı (İsteğe Bağlı)
                </p>
                <select
                  aria-label="Bağlı konu PDF'i"
                  value={topicPdfId}
                  onChange={(e) => setTopicPdfId(e.target.value)}
                  className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Konu PDF bağlantısı yok</option>
                  {topicPdfs.map((tp) => (
                    <option key={tp.id} value={tp.id}>
                      {tp.title}
                    </option>
                  ))}
                </select>
                {topicPdfId && (
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="topic-page-num"
                      className="text-xs text-slate-600 dark:text-slate-300"
                    >
                      Konu Sayfası:
                    </label>
                    <input
                      id="topic-page-num"
                      type="number"
                      min={1}
                      value={topicPage}
                      onChange={(e) => setTopicPage(e.target.value)}
                      className="min-h-[36px] w-20 rounded-lg border border-slate-300 bg-white px-2 text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                )}
              </div>
            )}

            {formError && (
              <p role="alert" className="text-xs font-medium text-red-600 dark:text-red-400">
                {formError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowTestModal(false)}
                className="min-h-[42px] rounded-xl border border-slate-300 px-4 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                disabled={isSavingTest}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-700 px-5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {isSavingTest && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {isSavingTest
                    ? 'Anahtar çekiliyor...'
                    : editingTestId
                    ? 'Değişiklikleri Kaydet'
                    : 'Testi Kaydet'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* 7. PAST ATTEMPTS HISTORY MODAL */}
      {showHistoryModal && selectedTest && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="history-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between">
              <h2
                id="history-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Deneme Geçmişi · {selectedTest.title}
              </h2>
              <button
                type="button"
                aria-label="Geçmiş penceresini kapat"
                onClick={() => setShowHistoryModal(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 max-h-80 space-y-2 overflow-y-auto">
              {testAttempts.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Henüz tamamlanmış deneme yok.
                </p>
              ) : (
                testAttempts.map((att, idx) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => {
                      setShowHistoryModal(false);
                      setActiveResultAttempt(att);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-slate-200 p-3.5 text-left hover:border-blue-500 dark:border-slate-800"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        Deneme #{testAttempts.length - idx}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        {new Date(att.completedAt).toLocaleDateString('tr-TR', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {' · '}
                        {att.correctCount}D / {att.wrongCount}Y / {att.blankCount}B
                      </p>
                    </div>
                    <span className="font-mono text-sm font-bold text-blue-700 tabular-nums dark:text-blue-400">
                      {att.netScore} net
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
