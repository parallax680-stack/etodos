import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Copy,
  Crop,
  Download,
  FileText,
  Hand,
  LayoutGrid,
  ListChecks,
  Lock,
  Maximize2,
  Minimize2,
  PenTool,
  Printer,
  RotateCw,
  ScrollText,
  Search,
  SlidersHorizontal,
  Sparkles,
  StickyNote,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { db, enqueueSync } from '../db/database';
import type {
  AnswerOption,
  NormalizedPoint,
  NormalizedRect,
  OcclusionBand,
  PageAnnotation,
  PageColorFilter,
  PdfMeta,
  PinnedNote,
  ReaderViewMode,
  ShapeAnnotation,
  ShapeKind,
  StampAnnotation,
  StampKind,
  StrokeAnnotation,
  StudyTest,
  TestAttempt,
  WrongPenaltyRule,
  WrongQuestion,
} from '../types/models';
import { createSyncId } from '../utils/hash';
import {
  extractPageText,
  getAutoUprightCorrection,
  loadPdfDocumentFromBlob,
  ocrPdfPagesBatch,
  ocrSinglePageLocally,
  PdfPasswordRequiredError,
  renderSnapshotPngBlob,
  searchPdfText,
  type PDFDocumentProxy,
  type PdfSearchMatch,
} from '../utils/pdfEngine';
import {
  buildOcrBatchOrder,
  computeActivePageFromScroll,
  computeColumnZoomState,
  computeDynamicRenderRadius,
  computeEffectivePageRotation,
  computePageRenderPriority,
  computePinchZoomResult,
  computeRestoredScrollTop,
  computeViewportPanResult,
  computeZoomAnchorFromSlots,
  detectCompactLandscape,
  findMatchesInPageTexts,
  formatDurationTurkish,
  getVisiblePageWindow,
  isDrawPanActive,
  nextRotationDegrees,
  type ZoomScrollAnchor,
} from '../utils/studyLogic';
import { useStudyTracker } from '../hooks/useStudyTracker';
import {
  eraseAnnotationAtPoint,
  PdfPageCanvas,
  type ActiveDrawTool,
  type ManualOptionMark,
} from './PdfPageCanvas';
import { DrawToolSidebar } from './DrawToolSidebar';
import { PdfThumbnailStrip } from './PdfThumbnailStrip';
import { TestSolverPanel } from './TestSolverPanel';
import { AiQuestionTutorModal } from './AiQuestionTutorModal';
import {
  QUICK_AI_MODEL_PRESETS,
  getPreferredAiModel,
  openInGoogleAiMode,
  setPreferredAiModel,
} from '../utils/aiSettingsClient';

const DEFAULT_HIGHLIGHT_COLOR = '#fde047';
const DEFAULT_INK_COLOR = '#0f172a';

interface AnnotationSnapshot {
  page: number;
  strokes: StrokeAnnotation[];
  bands: OcclusionBand[];
  shapes: ShapeAnnotation[];
  notes: PinnedNote[];
  stamps: StampAnnotation[];
}

interface SnapshotPreviewState {
  page: number;
  rect: NormalizedRect;
  blob: Blob;
  dataUrl: string;
}

interface PdfReaderViewProps {
  pdf: PdfMeta;
  allPdfs: PdfMeta[];
  tests: StudyTest[];
  attempts: TestAttempt[];
  initialPage?: number;
  initialTestId?: string | null;
  wrongPerRight: WrongPenaltyRule;
  onBack: () => void;
  onJumpToTopic: (topicPdfId: string, topicPage: number) => void;
  onDataChanged: () => void | Promise<void>;
}

export const PdfReaderView: React.FC<PdfReaderViewProps> = ({
  pdf,
  allPdfs,
  tests,
  attempts,
  initialPage,
  initialTestId = null,
  wrongPerRight,
  onBack,
  onJumpToTopic,
  onDataChanged,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pageSlotRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const programmaticScrollUntilRef = useRef<number>(0);
  const pendingZoomAnchorRef = useRef<ZoomScrollAnchor | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const panDragRef = useRef<{
    active: boolean;
    dragging: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    originScrollTop: number;
  } | null>(null);

  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [passwordSubmitTick, setPasswordSubmitTick] = useState(0);

  const [currentPage, setCurrentPage] = useState<number>(
    Math.max(1, Math.min(pdf.pageCount || 1, initialPage || pdf.lastPage || 1))
  );
  const [pageJumpInput, setPageJumpInput] = useState<string>(String(currentPage));
  const [zoom, setZoom] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const [pageRotations, setPageRotations] = useState<Record<number, number>>(() => {
    try {
      const raw = window.localStorage.getItem(`calismadefteri_page_rotations_${pdf.id}`);
      if (!raw) return {};
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clean: Record<number, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const p = Number(k);
        const deg = Number(v);
        if (Number.isInteger(p) && p >= 1 && (deg === 90 || deg === 180 || deg === 270)) {
          clean[p] = deg;
        }
      }
      return clean;
    } catch {
      return {};
    }
  });
  const [viewMode, setViewMode] = useState<ReaderViewMode>('continuous');
  const [colorFilter, setColorFilter] = useState<PageColorFilter>('normal');
  const [columnMode, setColumnMode] = useState<'full' | 'left' | 'right'>('full');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [snapshotAiModel, setSnapshotAiModel] = useState<string>(() => getPreferredAiModel());

  // Responsive viewport dimensions + PDF page aspect ratio for Adobe Reader continuous stacking
  const [windowSize, setWindowSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [basePageAspect, setBasePageAspect] = useState<number>(1.414);
  const initialScrollAppliedRef = useRef<boolean>(false);

  useEffect(() => {
    let orientTimer: number | undefined;
    const measure = () => {
      const vv = window.visualViewport;
      const w = Math.round(vv?.width || window.innerWidth);
      const h = Math.round(vv?.height || window.innerHeight);
      setWindowSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    const onOrientation = () => {
      measure();
      window.clearTimeout(orientTimer);
      orientTimer = window.setTimeout(measure, 90);
    };
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', onOrientation);
    window.visualViewport?.addEventListener('resize', measure);
    return () => {
      window.clearTimeout(orientTimer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', onOrientation);
      window.visualViewport?.removeEventListener('resize', measure);
    };
  }, []);

  const enterFullscreen = useCallback(() => {
    setIsFullscreen(true);
    try {
      const el = document.documentElement;
      if (el.requestFullscreen && !document.fullscreenElement) {
        void el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
          void el.requestFullscreen().catch(() => {});
        });
      }
    } catch {
      // ignore if unsupported or blocked in iframe
    }
  }, []);

  const exitFullscreen = useCallback(() => {
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement && document.exitFullscreen) {
        void document.exitFullscreen().catch(() => {});
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const [isDrawMode, setIsDrawMode] = useState<boolean>(false);
  const [showTestPanel, setShowTestPanel] = useState<boolean>(Boolean(initialTestId));
  const [pinchLiveZoom, setPinchLiveZoom] = useState<number | null>(null);
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    lastZoom: number;
    startMidX: number;
    startMidY: number;
    originX: number;
    originY: number;
    originPanX: number;
    originPanY: number;
    originScrollTop: number;
    livePanX: number;
    livePanY: number;
    didZoom: boolean;
    lastDx: number;
    lastDy: number;
    anchor: ZoomScrollAnchor | null;
  } | null>(null);

  // Unlimited free-canvas horizontal/vertical pan state (works at ANY zoom level, 30% to 400%)
  const [panOffset, setPanOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const panOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const zoomRef = useRef<number>(zoom);
  const viewModeRef = useRef<ReaderViewMode>(viewMode);
  const currentPageRef = useRef<number>(currentPage);
  const [isSpaceHeld, setIsSpaceHeld] = useState<boolean>(false);
  const [isDraggingPan, setIsDraggingPan] = useState<boolean>(false);

  useEffect(() => {
    panOffsetRef.current = panOffset;
  }, [panOffset]);

  useEffect(() => {
    zoomRef.current = zoom;
  }, [zoom]);

  useEffect(() => {
    viewModeRef.current = viewMode;
  }, [viewMode]);

  useEffect(() => {
    currentPageRef.current = currentPage;
  }, [currentPage]);

  const isCompactLandscape = detectCompactLandscape(windowSize.width, windowSize.height);
  const readerMaxBaseWidth =
    viewMode === 'double'
      ? 540
      : isCompactLandscape
      ? Math.max(
          260,
          Math.min(860, windowSize.width - (isDrawMode ? 52 : 0) - (showTestPanel ? 224 : 0) - 12)
        )
      : 860;

  // Exact page slot geometry matching PdfPageCanvas.tsx
  const continuousContainerMax = Math.max(
    260,
    Math.min(windowSize.width - (windowSize.width < 640 ? 8 : 16), readerMaxBaseWidth)
  );
  const continuousSlotWidth = Math.round(continuousContainerMax * zoom);
  const continuousSlotHeight = Math.round(continuousSlotWidth * basePageAspect);
  const continuousPageStride = continuousSlotHeight + (isCompactLandscape ? 26 : 38);

  // Scroll the real Adobe Reader container directly to any 1-based page slot
  const scrollToPageSlot = useCallback(
    (targetPage: number, behavior: ScrollBehavior = 'auto') => {
      const container = scrollContainerRef.current;
      if (!container) return;
      programmaticScrollUntilRef.current = Date.now() + 220;
      const slot = pageSlotRefs.current.get(targetPage);
      let nextTop = (targetPage - 1) * continuousPageStride;
      if (slot) {
        const containerRect = container.getBoundingClientRect();
        const slotRect = slot.getBoundingClientRect();
        nextTop = container.scrollTop + (slotRect.top - containerRect.top) - 12;
      }
      container.scrollTo({ top: Math.max(0, Math.round(nextTop)), behavior });
    },
    [continuousPageStride]
  );

  // Capture exact page & intra-page fraction under focalOffsetY (viewport center or pinch/wheel point)
  const captureScrollAnchor = useCallback((focalOffsetY?: number): ZoomScrollAnchor | null => {
    if (viewModeRef.current !== 'continuous') return null;
    const container = scrollContainerRef.current;
    if (!container) return null;
    const focal =
      typeof focalOffsetY === 'number' && Number.isFinite(focalOffsetY)
        ? Math.max(0, Math.min(container.clientHeight, focalOffsetY))
        : container.clientHeight * 0.5;
    const containerRect = container.getBoundingClientRect();
    const slotBounds: Array<{ page: number; top: number; height: number }> = [];
    pageSlotRefs.current.forEach((slotEl, pageNum) => {
      const r = slotEl.getBoundingClientRect();
      slotBounds.push({
        page: pageNum,
        top: r.top - containerRect.top,
        height: r.height,
      });
    });
    const anchor = computeZoomAnchorFromSlots(slotBounds, focal, currentPageRef.current);
    pendingZoomAnchorRef.current = anchor;
    return anchor;
  }, []);

  // Persist per-page rotation overrides for this PDF so fixed pages stay upright across sessions
  useEffect(() => {
    try {
      const key = `calismadefteri_page_rotations_${pdf.id}`;
      if (Object.keys(pageRotations).length === 0) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, JSON.stringify(pageRotations));
      }
    } catch {
      // ignore storage quota errors
    }
  }, [pageRotations, pdf.id]);

  const getPageExtraRotation = useCallback(
    (pageNum: number): number => (rotation + (pageRotations[pageNum] ?? 0)) % 360,
    [rotation, pageRotations]
  );

  const handleRotateSinglePage = useCallback((pageNum: number) => {
    setPageRotations((prev) => {
      const nextDeg = nextRotationDegrees(prev[pageNum] ?? 0);
      const next = { ...prev };
      if (nextDeg === 0) {
        delete next[pageNum];
      } else {
        next[pageNum] = nextDeg;
      }
      return next;
    });
  }, []);

  // Measure actual page 1 aspect ratio once PDF loads (or rotates) & scroll cleanly to initialPage once
  useEffect(() => {
    if (!pdfDoc) return;
    let cancelled = false;
    // Allow immediate scroll detection if opening at page 1
    if (!initialScrollAppliedRef.current && currentPageRef.current <= 1) {
      initialScrollAppliedRef.current = true;
    }
    void Promise.all([pdfDoc.getPage(1), getAutoUprightCorrection(pdfDoc, 1)])
      .then(([page, autoCorrection]) => {
        if (cancelled) return;
        const effectiveRot = computeEffectivePageRotation(
          page.rotate,
          rotation + autoCorrection
        );
        const vp = page.getViewport({ scale: 1, rotation: effectiveRot });
        const aspect = vp.width > 0 ? vp.height / vp.width : 1.414;
        setBasePageAspect(aspect);
        if (!initialScrollAppliedRef.current) {
          initialScrollAppliedRef.current = true;
          if (viewModeRef.current === 'continuous' && currentPageRef.current > 1) {
            const target = currentPageRef.current;
            window.requestAnimationFrame(() => {
              window.requestAnimationFrame(() => {
                if (!cancelled) {
                  scrollToPageSlot(target, 'auto');
                }
              });
            });
          }
        }
      })
      .catch(() => {
        if (!cancelled && !initialScrollAppliedRef.current) {
          initialScrollAppliedRef.current = true;
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, rotation, scrollToPageSlot]);

  // Restore exact vertical anchor synchronously BEFORE browser paint after zoom or viewMode changes
  useLayoutEffect(() => {
    const anchor = pendingZoomAnchorRef.current;
    if (!anchor || viewMode !== 'continuous' || !pdfDoc) return;
    pendingZoomAnchorRef.current = null;
    const container = scrollContainerRef.current;
    const slot = pageSlotRefs.current.get(anchor.page);
    if (!container || !slot) return;
    programmaticScrollUntilRef.current = Date.now() + 350;
    const containerRect = container.getBoundingClientRect();
    const slotRect = slot.getBoundingClientRect();
    const newSlotDocTop = container.scrollTop + (slotRect.top - containerRect.top);
    const targetTop = computeRestoredScrollTop(newSlotDocTop, slotRect.height, anchor);
    container.scrollTop = targetTop;
    if (currentPageRef.current !== anchor.page) {
      setCurrentPage(anchor.page);
    }
  }, [zoom, viewMode, pdfDoc]);

  // Drawing tools state (isDrawMode declared above for landscape width sync)
  const [activeTool, setActiveTool] = useState<ActiveDrawTool>('highlighter');
  const [shapeKind, setShapeKind] = useState<ShapeKind>('arrow');
  const [stampKind, setStampKind] = useState<StampKind>('check');
  const [stampSize, setStampSize] = useState<number>(1);
  const [strokeColor, setStrokeColor] = useState<string>(DEFAULT_HIGHLIGHT_COLOR);
  const [strokeWidthScale, setStrokeWidthScale] = useState<number>(1);
  const [showColorPanel, setShowColorPanel] = useState<boolean>(false);
  const [recentColors, setRecentColors] = useState<string[]>([]);

  const handleChangeStrokeColor = useCallback((hex: string) => {
    const normalized = hex.toLowerCase();
    setStrokeColor(normalized);
    setRecentColors((prev) => [normalized, ...prev.filter((c) => c !== normalized)].slice(0, 8));
  }, []);

  const handleSelectDrawTool = useCallback((tool: ActiveDrawTool) => {
    setActiveTool(tool);
    if (tool === 'highlighter') {
      setStrokeColor((prev) => (prev.toLowerCase() === DEFAULT_INK_COLOR ? DEFAULT_HIGHLIGHT_COLOR : prev));
    } else if (tool === 'pen' || tool === 'smart-write' || tool === 'shape' || tool === 'textbox') {
      setStrokeColor((prev) => (prev.toLowerCase() === DEFAULT_HIGHLIGHT_COLOR ? DEFAULT_INK_COLOR : prev));
    }
  }, []);

  // Panels & popovers
  const [showThumbnails, setShowThumbnails] = useState<boolean>(false);
  const [showViewMenu, setShowViewMenu] = useState<boolean>(false);
  const [showSearchBar, setShowSearchBar] = useState<boolean>(false);
  const [showNoteDrawer, setShowNoteDrawer] = useState<boolean>(false);

  // Shared active test & live answers (persists in localStorage even if PDF closes or refreshes!)
  const DRAFT_ANSWERS_KEY = 'calisma_defteri_draft_answers_v1';
  const pdfTests = useMemo(
    () => tests.filter((t) => !t.deleted && t.pdfId === pdf.id),
    [tests, pdf.id]
  );
  const initialTestAppliedRef = useRef<boolean>(false);
  const [activeTestId, setActiveTestId] = useState<string>(
    () => initialTestId || tests.find((t) => !t.deleted && t.pdfId === pdf.id)?.id || ''
  );
  const [answersByTestId, setAnswersByTestId] = useState<
    Record<string, Record<string, AnswerOption>>
  >(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_ANSWERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, Record<string, AnswerOption>>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return {};
  });
  const [manualMarksByTestId, setManualMarksByTestId] = useState<
    Record<string, Record<string, ManualOptionMark>>
  >({});

  useEffect(() => {
    try {
      window.localStorage.setItem(DRAFT_ANSWERS_KEY, JSON.stringify(answersByTestId));
    } catch {
      // ignore storage quota errors
    }
  }, [answersByTestId]);

  useEffect(() => {
    // Apply initialTestId at most ONCE when opening from Library; never hijack user selection afterwards!
    if (!initialTestAppliedRef.current && initialTestId && pdfTests.some((t) => t.id === initialTestId)) {
      initialTestAppliedRef.current = true;
      setActiveTestId(initialTestId);
      return;
    }
    if (pdfTests.length === 0) {
      if (activeTestId !== '') setActiveTestId('');
      return;
    }
    // Only auto-select first test when no test is selected yet
    if (!activeTestId) {
      setActiveTestId(pdfTests[0].id);
    }
  }, [initialTestId, pdfTests, activeTestId]);

  const activeTest = useMemo(
    () => pdfTests.find((t) => t.id === activeTestId) ?? null,
    [pdfTests, activeTestId]
  );

  const activeTestAnswers = useMemo(
    () => (activeTestId ? answersByTestId[activeTestId] ?? {} : {}),
    [activeTestId, answersByTestId]
  );

  const activeManualMarks = useMemo(
    () => (activeTestId ? manualMarksByTestId[activeTestId] ?? {} : {}),
    [activeTestId, manualMarksByTestId]
  );

  const activeTestTotalQuestions = activeTest
    ? Math.max(1, activeTest.endQuestion - activeTest.startQuestion + 1)
    : 0;
  const activeTestMarkedCount = Object.keys(activeTestAnswers).length;

  // In-document PDF search (native text layer + progressive cached Gemini OCR for scanned PDFs)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchLoading, setSearchLoading] = useState<boolean>(false);
  const [searchMatches, setSearchMatches] = useState<PdfSearchMatch[]>([]);
  const [searchHasTextLayer, setSearchHasTextLayer] = useState<boolean>(true);
  const [searchRan, setSearchRan] = useState<boolean>(false);
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);
  const [ocrProgress, setOcrProgress] = useState<{ scanned: number; total: number } | null>(null);
  const [ocrCachedCount, setOcrCachedCount] = useState<number>(0);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let cancelled = false;
    db.ocrPageTexts
      .where('sha256')
      .equals(pdf.sha256)
      .count()
      .then((count) => {
        if (!cancelled) setOcrCachedCount(count);
      })
      .catch(() => {
        // ignore IndexedDB count errors
      });
    return () => {
      cancelled = true;
      ocrAbortRef.current?.abort();
      ocrAbortRef.current = null;
    };
  }, [pdf.sha256]);

  // Read out loud & Print state
  const [isReadingAloud, setIsReadingAloud] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  // Snapshot modal state + AI Question Tutor toggle
  const [snapshotPreview, setSnapshotPreview] = useState<SnapshotPreviewState | null>(null);
  const [showAiTutorForSnapshot, setShowAiTutorForSnapshot] = useState<boolean>(false);

  // Page Annotations state (keyed by page number) + Undo/Redo
  const [annotationsByPage, setAnnotationsByPage] = useState<Record<number, PageAnnotation>>({});
  const [undoStack, setUndoStack] = useState<AnnotationSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<AnnotationSnapshot[]>([]);

  // Pending wrong question crop dialog
  const [wrongCropPrefill, setWrongCropPrefill] = useState<{
    testId: string;
    questionNumber: number;
    correctAnswer: AnswerOption | '';
    userAnswer: AnswerOption | '';
    topicPdfId: string;
    topicPage: number;
  } | null>(null);
  const [pendingWrongRect, setPendingWrongRect] = useState<{
    page: number;
    rect: NormalizedRect;
  } | null>(null);
  const [wqQuestionNum, setWqQuestionNum] = useState<string>('1');
  const [wqCorrect, setWqCorrect] = useState<AnswerOption | ''>('');
  const [wqUser, setWqUser] = useState<AnswerOption | ''>('');
  const [wqNote, setWqNote] = useState<string>('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const studyTracker = useStudyTracker(pdf.id, pdf.subject);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2600);
  }, []);

  const handleChangeActiveTestAnswers = useCallback(
    (
      updater:
        | Record<string, AnswerOption>
        | ((prev: Record<string, AnswerOption>) => Record<string, AnswerOption>),
      overrideTestId?: string
    ) => {
      const tid = overrideTestId ?? activeTestId;
      if (!tid) return;
      setAnswersByTestId((prev) => {
        const current = prev[tid] ?? {};
        const next = typeof updater === 'function' ? updater(current) : updater;
        if (Object.keys(next).length === 0) {
          setManualMarksByTestId((m) => {
            const copy = { ...m };
            delete copy[tid];
            return copy;
          });
        }
        return { ...prev, [tid]: next };
      });
    },
    [activeTestId]
  );

  const handleClearTestDraft = useCallback((testIdToClear: string) => {
    setAnswersByTestId((prev) => {
      const copy = { ...prev };
      delete copy[testIdToClear];
      return copy;
    });
    setManualMarksByTestId((prev) => {
      const copy = { ...prev };
      delete copy[testIdToClear];
      return copy;
    });
  }, []);

  const handleToggleDirectPdfAnswer = useCallback(
    (
      questionNumber: number,
      option: AnswerOption,
      manualSpot?: { page: number; x: number; y: number }
    ) => {
      if (!activeTest) return;
      const tid = activeTest.id;
      const qKey = String(questionNumber);
      const current = answersByTestId[tid] ?? {};
      const removing = current[qKey] === option;
      const nextAnswers = { ...current };
      if (removing) {
        delete nextAnswers[qKey];
      } else {
        nextAnswers[qKey] = option;
      }
      setAnswersByTestId((prev) => ({ ...prev, [tid]: nextAnswers }));

      setManualMarksByTestId((prev) => {
        const curMarks = { ...(prev[tid] ?? {}) };
        if (removing) {
          delete curMarks[qKey];
        } else if (manualSpot) {
          curMarks[qKey] = {
            page: manualSpot.page,
            x: manualSpot.x,
            y: manualSpot.y,
            option,
          };
        }
        return { ...prev, [tid]: curMarks };
      });

      if (!showTestPanel) {
        const totalQ = Math.max(1, activeTest.endQuestion - activeTest.startQuestion + 1);
        const count = Object.keys(nextAnswers).length;
        showToast(
          removing
            ? `Soru ${questionNumber} işareti kaldırıldı (${count}/${totalQ})`
            : `Soru ${questionNumber}: ${option} işaretlendi (${count}/${totalQ})`
        );
      }
    },
    [activeTest, answersByTestId, showTestPanel, showToast]
  );

  // Load local PDF binary from Dexie IndexedDB (supports password-protected PDFs)
  useEffect(() => {
    let activeHandle: { destroy: () => Promise<void> } | null = null;
    let cancelled = false;

    const load = async () => {
      setLoadError(null);
      setPdfDoc(null);
      const blobRec = await db.pdfBlobs.get(pdf.sha256);
      if (!blobRec) {
        setLoadError('Bu PDF dosyası bu cihazda bulunamadı. Lütfen kütüphaneden "Dosyayı ekle" ile seçin.');
        return;
      }
      try {
        const handle = await loadPdfDocumentFromBlob(blobRec.blob, pdfPassword || undefined);
        if (cancelled) {
          await handle.destroy();
          return;
        }
        activeHandle = handle;
        setNeedsPassword(false);
        setPdfDoc(handle.doc);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof PdfPasswordRequiredError) {
          setNeedsPassword(true);
          setLoadError(err.incorrect ? err.message : null);
        } else {
          console.error('PDF açma hatası:', err);
          setLoadError('PDF dosyası açılamadı.');
        }
      }
    };

    void load();

    return () => {
      cancelled = true;
      if (activeHandle) {
        void activeHandle.destroy();
      }
    };
  }, [pdf.sha256, passwordSubmitTick]);

  // Load all saved annotations for this PDF
  useEffect(() => {
    const loadAnns = async () => {
      const rows = await db.pageAnnotations.where('pdfId').equals(pdf.id).toArray();
      const map: Record<number, PageAnnotation> = {};
      rows
        .filter((r) => !r.deleted)
        .forEach((r) => {
          map[r.page] = {
            ...r,
            strokes: r.strokes ?? [],
            bands: r.bands ?? [],
            shapes: r.shapes ?? [],
            notes: r.notes ?? [],
            stamps: r.stamps ?? [],
          };
        });
      setAnnotationsByPage(map);
    };
    void loadAnns();
  }, [pdf.id]);

  // Stop speech synthesis on unmount or page switch
  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [currentPage]);

  // Sync current page jump input & persist lastPage to Dexie
  useEffect(() => {
    setPageJumpInput(String(currentPage));
    setIsReadingAloud(false);
    const timer = window.setTimeout(async () => {
      const latest = await db.pdfs.get(pdf.id);
      if (latest) {
        await db.pdfs.put({
          ...latest,
          lastPage: currentPage,
          lastOpenedAt: Date.now(),
          clientUpdatedAt: Date.now(),
        });
        await enqueueSync('pdfs', pdf.id);
        onDataChanged();
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [currentPage, pdf.id]);

  const totalPages = pdfDoc?.numPages ?? pdf.pageCount ?? 1;

  // Explicit page navigation helper: updates currentPage AND scrolls smoothly directly to the page slot
  const jumpToPage = useCallback(
    (targetPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, Math.round(targetPage)));
      setCurrentPage(clamped);
      setPanOffset({ x: 0, y: 0 });
      if (viewModeRef.current === 'continuous') {
        scrollToPageSlot(clamped, 'auto');
      }
    },
    [totalPages, scrollToPageSlot]
  );

  // Zoom helper that preserves the exact page & focal reading offset without page drift
  const applyZoom = useCallback(
    (
      updater: number | ((prev: number) => number),
      options?: { focalOffsetY?: number; preserveExistingAnchor?: boolean; panDeltaX?: number }
    ) => {
      const prevZoom = zoomRef.current;
      const rawNext = typeof updater === 'function' ? updater(prevZoom) : updater;
      const nextZoom = Math.max(0.3, Math.min(4.0, Math.round(rawNext * 100) / 100));
      if (nextZoom === prevZoom) return;
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
      programmaticScrollUntilRef.current = Date.now() + 400;
      if (!options?.preserveExistingAnchor) {
        captureScrollAnchor(options?.focalOffsetY);
      }
      setZoom(nextZoom);
      if (viewModeRef.current === 'continuous') {
        const xRatio = nextZoom / prevZoom;
        const deltaX = options?.panDeltaX ?? 0;
        setPanOffset((prev) => ({
          x: Math.round(prev.x * xRatio + deltaX),
          y: 0,
        }));
      }
    },
    [captureScrollAnchor]
  );

  // Real-time Adobe Reader scroll listener: measures exact viewport-relative page positions
  const handleContainerScroll = useCallback(() => {
    if (viewModeRef.current !== 'continuous' || !pdfDoc || !initialScrollAppliedRef.current) return;
    if (Date.now() < programmaticScrollUntilRef.current) return;
    if (scrollRafRef.current !== null) return;

    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (Date.now() < programmaticScrollUntilRef.current) return;
      const container = scrollContainerRef.current;
      if (!container) return;

      const containerTop = container.getBoundingClientRect().top;
      const scrollTop = container.scrollTop;
      const slotTops: number[] = [];
      for (let p = 1; p <= totalPages; p++) {
        const slot = pageSlotRefs.current.get(p);
        if (slot) {
          slotTops.push(slot.getBoundingClientRect().top - containerTop + scrollTop);
        } else {
          slotTops.push((p - 1) * continuousPageStride);
        }
      }

      const visiblePage = computeActivePageFromScroll(
        scrollTop,
        container.clientHeight,
        slotTops
      );
      if (visiblePage !== currentPageRef.current) {
        setCurrentPage(visiblePage);
      }
    });
  }, [pdfDoc, totalPages, continuousPageStride]);

  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
    };
  }, []);

  const getPageAnnotation = useCallback(
    (page: number): PageAnnotation => {
      const existing = annotationsByPage[page];
      if (existing) {
        return {
          ...existing,
          strokes: existing.strokes ?? [],
          bands: existing.bands ?? [],
          shapes: existing.shapes ?? [],
          notes: existing.notes ?? [],
          stamps: existing.stamps ?? [],
        };
      }
      return {
        id: `${pdf.id}_p${page}`,
        pdfId: pdf.id,
        page,
        strokes: [],
        bands: [],
        shapes: [],
        notes: [],
        stamps: [],
        note: '',
        bookmarked: false,
        deleted: false,
        clientUpdatedAt: Date.now(),
      };
    },
    [annotationsByPage, pdf.id]
  );

  const savePageAnnotation = useCallback(
    async (page: number, next: PageAnnotation) => {
      const stamped: PageAnnotation = {
        ...next,
        id: `${pdf.id}_p${page}`,
        pdfId: pdf.id,
        page,
        strokes: next.strokes ?? [],
        bands: next.bands ?? [],
        shapes: next.shapes ?? [],
        notes: next.notes ?? [],
        stamps: next.stamps ?? [],
        deleted: false,
        clientUpdatedAt: Date.now(),
      };
      setAnnotationsByPage((prev) => ({ ...prev, [page]: stamped }));
      await db.pageAnnotations.put(stamped);
      await enqueueSync('pageAnnotations', stamped.id);
    },
    [pdf.id]
  );

  const pushUndoSnapshot = useCallback((page: number, ann: PageAnnotation) => {
    setUndoStack((prev) => [
      ...prev.slice(-29),
      {
        page,
        strokes: ann.strokes,
        bands: ann.bands,
        shapes: ann.shapes,
        notes: ann.notes,
        stamps: ann.stamps,
      },
    ]);
    setRedoStack([]);
  }, []);

  const currentAnn = getPageAnnotation(currentPage);

  const bookmarkedPages = useMemo(() => {
    return Object.values(annotationsByPage)
      .filter((a) => !a.deleted && a.bookmarked)
      .map((a) => a.page)
      .sort((a, b) => a - b);
  }, [annotationsByPage]);

  const bookmarkedSet = useMemo(() => new Set(bookmarkedPages), [bookmarkedPages]);

  const handlePushUndoForPage = (page: number) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
  };

  const handleAddStroke = (page: number, stroke: StrokeAnnotation) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      strokes: [...ann.strokes.slice(-299), stroke],
    });
  };

  const handleUpdateStroke = (page: number, updated: StrokeAnnotation) => {
    const ann = getPageAnnotation(page);
    void savePageAnnotation(page, {
      ...ann,
      strokes: ann.strokes.map((s) => (s.id === updated.id ? updated : s)),
    });
  };

  const handleDeleteStroke = (page: number, strokeId: string) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      strokes: ann.strokes.filter((s) => s.id !== strokeId),
    });
  };

  const handleAddBand = (page: number, band: OcclusionBand) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      bands: [...ann.bands.slice(-99), band],
    });
    showToast('Kapatma bandı eklendi. Görmek için kaydırma modunda dokunun.');
  };

  const handleUpdateBand = (page: number, updated: OcclusionBand) => {
    const ann = getPageAnnotation(page);
    void savePageAnnotation(page, {
      ...ann,
      bands: ann.bands.map((b) => (b.id === updated.id ? updated : b)),
    });
  };

  const handleDeleteBand = (page: number, bandId: string) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      bands: ann.bands.filter((b) => b.id !== bandId),
    });
  };

  const handleAddShape = (page: number, shape: ShapeAnnotation) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      shapes: [...ann.shapes.slice(-149), shape],
    });
  };

  const handleUpdateShape = (page: number, updated: ShapeAnnotation) => {
    const ann = getPageAnnotation(page);
    void savePageAnnotation(page, {
      ...ann,
      shapes: ann.shapes.map((sh) => (sh.id === updated.id ? updated : sh)),
    });
  };

  const handleDeleteShape = (page: number, shapeId: string) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      shapes: ann.shapes.filter((sh) => sh.id !== shapeId),
    });
  };

  const handleAddNote = (page: number, note: PinnedNote) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      notes: [...ann.notes.slice(-99), note],
    });
  };

  const handleUpdateNote = (page: number, updated: PinnedNote) => {
    const ann = getPageAnnotation(page);
    void savePageAnnotation(page, {
      ...ann,
      notes: ann.notes.map((n) => (n.id === updated.id ? updated : n)),
    });
  };

  const handleDeleteNote = (page: number, noteId: string) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      notes: ann.notes.filter((n) => n.id !== noteId),
    });
  };

  const handleAddStamp = (page: number, stamp: StampAnnotation) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      stamps: [...ann.stamps.slice(-149), stamp],
    });
  };

  const handleUpdateStamp = (page: number, updated: StampAnnotation) => {
    const ann = getPageAnnotation(page);
    void savePageAnnotation(page, {
      ...ann,
      stamps: ann.stamps.map((st) => (st.id === updated.id ? updated : st)),
    });
  };

  const handleDeleteStamp = (page: number, stampId: string) => {
    const ann = getPageAnnotation(page);
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      stamps: ann.stamps.filter((st) => st.id !== stampId),
    });
  };

  const handleEraseAtPoint = (page: number, pt: NormalizedPoint) => {
    const ann = getPageAnnotation(page);
    const {
      nextStrokes,
      nextBands,
      nextShapes,
      nextNotes,
      nextStamps,
      changed,
    } = eraseAnnotationAtPoint(
      ann.strokes,
      ann.bands,
      ann.shapes,
      ann.notes,
      ann.stamps,
      pt
    );
    if (!changed) return;
    pushUndoSnapshot(page, ann);
    void savePageAnnotation(page, {
      ...ann,
      strokes: nextStrokes,
      bands: nextBands,
      shapes: nextShapes,
      notes: nextNotes,
      stamps: nextStamps,
    });
  };

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      const last = prev[prev.length - 1];
      if (!last) return prev;
      const ann = getPageAnnotation(last.page);
      setRedoStack((r) => [
        ...r.slice(-29),
        {
          page: last.page,
          strokes: ann.strokes,
          bands: ann.bands,
          shapes: ann.shapes,
          notes: ann.notes,
          stamps: ann.stamps,
        },
      ]);
      void savePageAnnotation(last.page, {
        ...ann,
        strokes: last.strokes,
        bands: last.bands,
        shapes: last.shapes,
        notes: last.notes,
        stamps: last.stamps,
      });
      return prev.slice(0, -1);
    });
  }, [getPageAnnotation, savePageAnnotation]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      const next = prev[prev.length - 1];
      if (!next) return prev;
      const ann = getPageAnnotation(next.page);
      setUndoStack((u) => [
        ...u.slice(-29),
        {
          page: next.page,
          strokes: ann.strokes,
          bands: ann.bands,
          shapes: ann.shapes,
          notes: ann.notes,
          stamps: ann.stamps,
        },
      ]);
      void savePageAnnotation(next.page, {
        ...ann,
        strokes: next.strokes,
        bands: next.bands,
        shapes: next.shapes,
        notes: next.notes,
        stamps: next.stamps,
      });
      return prev.slice(0, -1);
    });
  }, [getPageAnnotation, savePageAnnotation]);

  // Global keyboard shortcuts & Spacebar Hand Pan
  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowViewMenu(false);
        setShowSearchBar(false);
        setShowColorPanel(false);
        setSnapshotPreview(null);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setShowSearchBar(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 40);
        return;
      }

      if (isTypingTarget(e.target)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpaceHeld(true);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const lower = e.key.toLowerCase();
      if (lower === 'v') {
        setIsDrawMode(true);
        setActiveTool('move');
      } else if (lower === 'h') {
        setIsDrawMode(true);
        handleSelectDrawTool('highlighter');
      } else if (lower === 'p') {
        setIsDrawMode(true);
        handleSelectDrawTool('pen');
      } else if (lower === 'e') {
        setIsDrawMode(true);
        setActiveTool('eraser');
      } else if (lower === 'b') {
        setIsDrawMode(true);
        setActiveTool('band');
      } else if (e.key === 'ArrowLeft') {
        const step = viewMode === 'double' ? 2 : 1;
        jumpToPage(currentPageRef.current - step);
      } else if (e.key === 'ArrowRight') {
        const step = viewMode === 'double' ? 2 : 1;
        jumpToPage(currentPageRef.current + step);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false);
        setIsDraggingPan(false);
        panDragRef.current = null;
      }
    };

    const onBlur = () => {
      setIsSpaceHeld(false);
      setIsDraggingPan(false);
      panDragRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleRedo, handleSelectDrawTool, handleUndo, jumpToPage, viewMode]);

  // Wheel handler: Ctrl/Meta+Wheel zooms freely (30%–400%), Shift+Wheel pans horizontally;
  // in continuous mode normal vertical wheel uses native Adobe Reader smooth scrolling!
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.15 : 0.15;
        const focalOffsetY = e.clientY - el.getBoundingClientRect().top;
        setColumnMode('full');
        applyZoom((z) => z + delta, { focalOffsetY });
        return;
      }

      if (viewModeRef.current === 'continuous') {
        const horizontalDelta = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
        if (horizontalDelta !== 0) {
          e.preventDefault();
          setPanOffset((prev) => ({
            x: Math.round(prev.x - horizontalDelta),
            y: prev.y,
          }));
          if (e.shiftKey) return;
        }
        // Let native vertical scrolling glide through all stacked pages; gently clear vertical overscroll
        if (panOffsetRef.current.y !== 0) {
          setPanOffset((prev) => ({ x: prev.x, y: 0 }));
        }
        return;
      }

      e.preventDefault();
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && e.deltaX === 0 ? 0 : e.deltaY;
      setPanOffset((prev) => ({
        x: Math.round(prev.x - dx),
        y: Math.round(prev.y - dy),
      }));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [applyZoom]);

  // Two-finger touch pinch-to-zoom (works in BOTH Scroll/Hand mode and Draw mode on mobile!)
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const getTouchMetrics = (t1: Touch, t2: Touch) => ({
      dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
      midX: (t1.clientX + t2.clientX) / 2,
      midY: (t1.clientY + t2.clientY) / 2,
    });

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        // Cancel any active single-finger pan or queued scroll detection immediately
        panDragRef.current = null;
        setIsDraggingPan(false);
        if (scrollRafRef.current !== null) {
          window.cancelAnimationFrame(scrollRafRef.current);
          scrollRafRef.current = null;
        }
        programmaticScrollUntilRef.current = Date.now() + 10000;
        const { dist, midX, midY } = getTouchMetrics(e.touches[0], e.touches[1]);
        const containerRect = el.getBoundingClientRect();
        const stageRect = stageRef.current?.getBoundingClientRect();
        const focalOffsetY = midY - containerRect.top;
        const anchor = captureScrollAnchor(focalOffsetY);
        const originX = stageRect ? midX - stageRect.left : el.clientWidth * 0.5;
        const originY = stageRect ? midY - stageRect.top : el.scrollTop + focalOffsetY;
        pinchStateRef.current = {
          startDist: Math.max(dist, 1),
          startZoom: zoomRef.current,
          lastZoom: zoomRef.current,
          startMidX: midX,
          startMidY: midY,
          originX,
          originY,
          originPanX: panOffsetRef.current.x,
          originPanY: panOffsetRef.current.y,
          originScrollTop: el.scrollTop,
          livePanX: panOffsetRef.current.x,
          livePanY: panOffsetRef.current.y,
          didZoom: false,
          lastDx: 0,
          lastDy: 0,
          anchor,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const pinch = pinchStateRef.current;
      if (!pinch || e.touches.length < 2) return;
      e.preventDefault();
      programmaticScrollUntilRef.current = Date.now() + 10000;
      const { dist, midX, midY } = getTouchMetrics(e.touches[0], e.touches[1]);
      const nextZoom = computePinchZoomResult(pinch.startZoom, pinch.startDist, dist, 0.3, 3.5);
      pinch.lastZoom = nextZoom;

      const isZoomGesture = Math.abs(nextZoom - pinch.startZoom) >= 0.025;
      if (isZoomGesture && !pinch.didZoom) {
        // Transitioning smoothly from 2-finger pan into pinch-zoom: re-anchor at current scroll/pan
        pinch.didZoom = true;
        pinch.originPanX = pinch.livePanX;
        pinch.originPanY = pinch.livePanY;
        pinch.originScrollTop = el.scrollTop;
        pinch.startMidX = midX;
        pinch.startMidY = midY;
        const containerRect = el.getBoundingClientRect();
        const stageRect = stageRef.current?.getBoundingClientRect();
        const focalOffsetY = midY - containerRect.top;
        pinch.anchor = captureScrollAnchor(focalOffsetY);
        pinch.originX = stageRect ? midX - stageRect.left : el.clientWidth * 0.5;
        pinch.originY = stageRect ? midY - stageRect.top : el.scrollTop + focalOffsetY;
      }

      const dx = Math.round(midX - pinch.startMidX);
      const dy = Math.round(midY - pinch.startMidY);
      pinch.lastDx = dx;
      pinch.lastDy = dy;

      if (pinch.didZoom) {
        const previewScale = nextZoom / pinch.startZoom;
        if (stageRef.current) {
          stageRef.current.style.transformOrigin = `${Math.round(pinch.originX)}px ${Math.round(pinch.originY)}px`;
          stageRef.current.style.transform = `translate3d(${pinch.originPanX + dx}px, ${pinch.originPanY + dy}px, 0) scale(${previewScale})`;
        }
        setPinchLiveZoom(nextZoom);
      } else {
        // Pure 2-finger pan/scroll (works seamlessly while Pen/Highlighter is active in Draw Mode!)
        const nextPan = computeViewportPanResult({
          viewMode: viewModeRef.current,
          originScrollTop: pinch.originScrollTop,
          maxScrollTop: Math.max(0, el.scrollHeight - el.clientHeight),
          originPanX: pinch.originPanX,
          originPanY: pinch.originPanY,
          dx,
          dy,
        });
        if (viewModeRef.current === 'continuous') {
          el.scrollTop = nextPan.scrollTop;
        }
        pinch.livePanX = nextPan.panX;
        pinch.livePanY = nextPan.panY;
        if (stageRef.current) {
          stageRef.current.style.transformOrigin = '';
          stageRef.current.style.transform = `translate3d(${nextPan.panX}px, ${nextPan.panY}px, 0)`;
        }
      }
    };

    const finishPinch = (e: TouchEvent) => {
      const pinch = pinchStateRef.current;
      if (!pinch || e.touches.length >= 2) return;
      pinchStateRef.current = null;
      setPinchLiveZoom(null);

      if (pinch.didZoom && Math.abs(pinch.lastZoom - pinch.startZoom) >= 0.02) {
        if (stageRef.current) {
          stageRef.current.style.transformOrigin = '';
          stageRef.current.style.transform = `translate3d(${pinch.originPanX}px, ${pinch.originPanY}px, 0)`;
        }
        if (pinch.anchor) {
          pendingZoomAnchorRef.current = {
            ...pinch.anchor,
            focalOffsetY: Math.max(0, Math.min(el.clientHeight, pinch.anchor.focalOffsetY + pinch.lastDy)),
          };
        }
        setColumnMode('full');
        const totalDeltaX = pinch.originPanX - panOffsetRef.current.x + pinch.lastDx;
        applyZoom(pinch.lastZoom, {
          preserveExistingAnchor: Boolean(pinch.anchor),
          panDeltaX: totalDeltaX,
        });
      } else {
        pendingZoomAnchorRef.current = null;
        programmaticScrollUntilRef.current = 0;
        const nextOffset = { x: pinch.livePanX, y: pinch.livePanY };
        panOffsetRef.current = nextOffset;
        if (stageRef.current) {
          stageRef.current.style.transformOrigin = '';
          stageRef.current.style.transform = `translate3d(${nextOffset.x}px, ${nextOffset.y}px, 0)`;
        }
        setPanOffset(nextOffset);
        if (viewModeRef.current === 'continuous') {
          el.dispatchEvent(new Event('scroll'));
        }
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', finishPinch, { passive: true });
    el.addEventListener('touchcancel', finishPinch, { passive: true });
    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', finishPinch);
      el.removeEventListener('touchcancel', finishPinch);
    };
  }, [applyZoom, captureScrollAnchor]);

  // Unlimited 4-way Free-Canvas Pan (Left-Click/Touch drag in Scroll mode or Draw Mode's Sayfayı Kaydır tool, Space+Drag, or Middle-Click)
  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchStateRef.current) return;
    // On mobile touchscreens at normal zoom in continuous reading mode, let native hardware-accelerated
    // inertial scrolling handle vertical glides cleanly without pointer-capture fighting touch-pan-y.
    if (
      e.pointerType === 'touch' &&
      !isDrawMode &&
      !isSpaceHeld &&
      viewModeRef.current === 'continuous' &&
      zoomRef.current <= 1.05
    ) {
      return;
    }
    const isMiddleClick = e.button === 1;
    const isPrimaryDrag = e.button === 0;
    const canPrimaryPan = isDrawPanActive(isDrawMode, activeTool, isSpaceHeld);
    const canHandPan = isMiddleClick || (canPrimaryPan && isPrimaryDrag);
    if (!canHandPan) return;

    // Ignore secondary touches when multi-touching
    if (panDragRef.current?.active) return;

    const container = scrollContainerRef.current;
    // Allow clicking directly on the native right scrollbar without hijacking pointer events
    if (container && e.clientX >= container.getBoundingClientRect().right - 16) {
      return;
    }

    const target = e.target as HTMLElement | null;
    if (!isSpaceHeld && !isMiddleClick && target?.closest('button, input, textarea, select, a')) {
      return;
    }

    if (isSpaceHeld || isMiddleClick) {
      e.preventDefault();
    }

    panDragRef.current = {
      active: true,
      dragging: false,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: panOffsetRef.current.x,
      originY: panOffsetRef.current.y,
      originScrollTop: container?.scrollTop ?? 0,
    };
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    const container = scrollContainerRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId || !container) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;

    if (!drag.dragging) {
      if (Math.hypot(dx, dy) < 3) return;
      drag.dragging = true;
      try {
        container.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer already ended
      }
      setIsDraggingPan(true);
    }

    e.preventDefault();
    const nextPan = computeViewportPanResult({
      viewMode: viewModeRef.current,
      originScrollTop: drag.originScrollTop,
      maxScrollTop: Math.max(0, container.scrollHeight - container.clientHeight),
      originPanX: drag.originX,
      originPanY: drag.originY,
      dx,
      dy,
    });
    if (viewModeRef.current === 'continuous') {
      container.scrollTop = nextPan.scrollTop;
    }
    setPanOffset({ x: nextPan.panX, y: nextPan.panY });
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = panDragRef.current;
    const container = scrollContainerRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (container && container.hasPointerCapture(e.pointerId)) {
      try {
        container.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
    panDragRef.current = null;
    setIsDraggingPan(false);
  };

  const handleToggleBookmark = () => {
    const nextVal = !currentAnn.bookmarked;
    void savePageAnnotation(currentPage, { ...currentAnn, bookmarked: nextVal });
    showToast(nextVal ? `Sayfa ${currentPage} yer imlerine eklendi.` : 'Yer imi kaldırıldı.');
  };

  const handleApplyColumnMode = (side: 'full' | 'left' | 'right') => {
    const targetSide = columnMode === side && side !== 'full' ? 'full' : side;
    setColumnMode(targetSide);
    const container = scrollContainerRef.current;
    const vw = container?.clientWidth || window.innerWidth;
    const basePageWidth = Math.min(window.innerWidth - 32, 860);
    const { scale } = computeColumnZoomState(targetSide, vw, basePageWidth);
    if (scale !== zoomRef.current) {
      programmaticScrollUntilRef.current = Date.now() + 400;
      captureScrollAnchor();
      setZoom(scale);
    }
    if (targetSide === 'full') {
      setPanOffset({ x: 0, y: 0 });
    } else {
      const scaledWidth = basePageWidth * scale;
      const shiftX = Math.round(scaledWidth * 0.24);
      setPanOffset({ x: targetSide === 'left' ? shiftX : -shiftX, y: 0 });
    }
  };

  const handleFitWidth = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const basePageWidth = Math.min(window.innerWidth - 32, viewMode === 'double' ? 540 : 860);
    const targetWidth = Math.max(280, container.clientWidth - 48);
    const ratio = viewMode === 'double' ? targetWidth / (basePageWidth * 2 + 16) : targetWidth / basePageWidth;
    const nextZoom = Math.max(0.3, Math.min(4.0, Math.round(ratio * 100) / 100));
    setColumnMode('full');
    if (nextZoom !== zoomRef.current) {
      programmaticScrollUntilRef.current = Date.now() + 400;
      captureScrollAnchor();
      setZoom(nextZoom);
    }
    setPanOffset({ x: 0, y: 0 });
    setShowViewMenu(false);
  };

  const handleFitPage = () => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const targetHeight = Math.max(320, container.clientHeight - 56);
    const basePageWidth = Math.min(window.innerWidth - 32, viewMode === 'double' ? 540 : 860);
    const approxHeight = basePageWidth * basePageAspect;
    const ratio = targetHeight / approxHeight;
    const nextZoom = Math.max(0.3, Math.min(4.0, Math.round(ratio * 100) / 100));
    setColumnMode('full');
    if (nextZoom !== zoomRef.current) {
      programmaticScrollUntilRef.current = Date.now() + 400;
      captureScrollAnchor();
      setZoom(nextZoom);
    }
    setPanOffset({ x: 0, y: 0 });
    setShowViewMenu(false);
  };

  const handlePageJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const n = parseInt(pageJumpInput, 10);
    if (!Number.isNaN(n)) {
      jumpToPage(n);
    }
  };

  const handleCancelOcrSearch = () => {
    ocrAbortRef.current?.abort();
    ocrAbortRef.current = null;
    setOcrProgress(null);
    setSearchLoading(false);
  };

  const handleRunSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedQuery = searchQuery.trim();
    if (!pdfDoc || !trimmedQuery) return;

    ocrAbortRef.current?.abort();
    const controller = new AbortController();
    ocrAbortRef.current = controller;

    setSearchLoading(true);
    setSearchRan(true);
    setOcrError(null);
    setOcrProgress(null);

    try {
      const cachedRows = await db.ocrPageTexts.where('sha256').equals(pdf.sha256).toArray();
      if (controller.signal.aborted) return;

      const cachedMap = new Map<number, string>();
      for (const row of cachedRows) {
        cachedMap.set(row.page, row.text);
      }
      setOcrCachedCount(cachedMap.size);

      const initialResult = await searchPdfText(pdfDoc, trimmedQuery, cachedMap);
      if (controller.signal.aborted) return;

      setSearchMatches(initialResult.matches);
      setSearchHasTextLayer(initialResult.hasTextLayer);
      setActiveMatchIdx(0);

      let jumpedToFirst = false;
      if (initialResult.matches.length > 0) {
        jumpedToFirst = true;
        jumpToPage(initialResult.matches[0].page);
      }

      // If this is a scanned PDF without an embedded text layer, run 100% local client-side
      // Turkish WebAssembly OCR page-by-page (zero API rate limits, works offline!), cache every
      // scanned page permanently in IndexedDB, and stream matches live.
      if (!initialResult.hasTextLayer) {
        const remainingPages = buildOcrBatchOrder(
          pdfDoc.numPages,
          currentPageRef.current,
          new Set(cachedMap.keys())
        );

        if (remainingPages.length > 0) {
          setOcrProgress({ scanned: cachedMap.size, total: pdfDoc.numPages });

          const commitOcrRows = async (rows: Array<{ page: number; text: string }>) => {
            const now = Date.now();
            const records = rows.map((row) => ({
              id: `${pdf.sha256}:${row.page}`,
              sha256: pdf.sha256,
              page: row.page,
              text: row.text,
              updatedAt: now,
            }));
            if (records.length > 0) {
              await db.ocrPageTexts.bulkPut(records);
              for (const rec of records) {
                cachedMap.set(rec.page, rec.text);
              }
            }

            const liveMatches = findMatchesInPageTexts(cachedMap, trimmedQuery);
            setSearchMatches(liveMatches);
            setOcrCachedCount(cachedMap.size);
            setOcrProgress({ scanned: cachedMap.size, total: pdfDoc.numPages });

            if (!jumpedToFirst && liveMatches.length > 0) {
              jumpedToFirst = true;
              setActiveMatchIdx(0);
              jumpToPage(liveMatches[0].page);
            }
          };

          let localFailedAtIndex = -1;
          for (let i = 0; i < remainingPages.length; i++) {
            if (controller.signal.aborted) break;
            const pageNum = remainingPages[i];
            try {
              const text = await ocrSinglePageLocally(
                pdfDoc,
                pageNum,
                getPageExtraRotation(pageNum),
                controller.signal
              );
              if (controller.signal.aborted) break;
              await commitOcrRows([{ page: pageNum, text }]);
            } catch (localErr) {
              if ((localErr as { name?: string })?.name === 'AbortError' || controller.signal.aborted) {
                throw localErr;
              }
              console.warn('Yerel WASM OCR başlatılamadı, sunucu yedeğine geçiliyor:', localErr);
              localFailedAtIndex = i;
              break;
            }
          }

          // Only if local WASM OCR fails to initialize on an unsupported environment, fall back to cloud OCR
          if (localFailedAtIndex >= 0 && !controller.signal.aborted) {
            const fallbackPages = remainingPages.slice(localFailedAtIndex);
            const BATCH_SIZE = 4;
            for (let i = 0; i < fallbackPages.length; i += BATCH_SIZE) {
              if (controller.signal.aborted) break;
              const batch = fallbackPages.slice(i, i + BATCH_SIZE);
              const ocrRows = await ocrPdfPagesBatch(
                pdfDoc,
                batch,
                getPageExtraRotation,
                controller.signal
              );
              if (controller.signal.aborted) break;
              await commitOcrRows(ocrRows);
            }
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      console.error('PDF arama / OCR hatası:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Arama sırasında bir hata oluştu.';
      setOcrError(message);
      showToast(message);
    } finally {
      if (ocrAbortRef.current === controller) {
        ocrAbortRef.current = null;
        setOcrProgress(null);
        setSearchLoading(false);
      }
    }
  };

  const handleStepMatch = (dir: -1 | 1) => {
    if (searchMatches.length === 0) return;
    const next = (activeMatchIdx + dir + searchMatches.length) % searchMatches.length;
    setActiveMatchIdx(next);
    jumpToPage(searchMatches[next].page);
  };

  const handleSnapshotSelected = async (page: number, rect: NormalizedRect) => {
    if (!pdfDoc) return;
    try {
      const { blob, dataUrl } = await renderSnapshotPngBlob(
        pdfDoc,
        page,
        rect,
        getPageExtraRotation(page)
      );
      setShowAiTutorForSnapshot(false);
      setSnapshotPreview({ page, rect, blob, dataUrl });
    } catch (err) {
      console.error('Anlık görüntü hatası:', err);
      showToast('Anlık görüntü oluşturulamadı.');
    }
  };

  const handleCopySnapshot = async () => {
    if (!snapshotPreview) return;
    try {
      if (navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': snapshotPreview.blob }),
        ]);
        showToast('Görüntü panoya kopyalandı.');
        return;
      }
      showToast('Tarayıcı pano kopyalamayı desteklemiyor; PNG olarak indirebilirsiniz.');
    } catch {
      showToast('Pano izni alınamadı; PNG İndir düğmesini kullanabilirsiniz.');
    }
  };

  const handleDownloadSnapshot = () => {
    if (!snapshotPreview) return;
    const link = document.createElement('a');
    link.href = snapshotPreview.dataUrl;
    link.download = `${pdf.title.slice(0, 32).replace(/\s+/g, '_')}-s${snapshotPreview.page}.png`;
    link.click();
    showToast('PNG dosyası indirildi.');
  };

  const handleToggleReadAloud = async () => {
    if (!pdfDoc) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      showToast('Bu tarayıcı sesli okumayı desteklemiyor.');
      return;
    }
    if (isReadingAloud) {
      window.speechSynthesis.cancel();
      setIsReadingAloud(false);
      return;
    }
    try {
      const text = await extractPageText(pdfDoc, currentPage);
      if (!text) {
        showToast('Bu sayfada sesli okunabilecek metin katmanı bulunamadı.');
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'tr-TR';
      utterance.onend = () => setIsReadingAloud(false);
      utterance.onerror = () => setIsReadingAloud(false);
      setIsReadingAloud(true);
      window.speechSynthesis.speak(utterance);
      setShowViewMenu(false);
    } catch {
      showToast('Sayfa metni okunamadı.');
    }
  };

  // Print current page + annotations via hidden iframe (never uses window.open)
  const handlePrintCurrentPage = async () => {
    if (!pdfDoc || isPrinting) return;
    setIsPrinting(true);
    setShowViewMenu(false);
    try {
      const page = await pdfDoc.getPage(currentPage);
      const autoCorrection = await getAutoUprightCorrection(pdfDoc, currentPage);
      const effectiveRot = computeEffectivePageRotation(
        page.rotate,
        getPageExtraRotation(currentPage) + autoCorrection
      );
      const viewport = page.getViewport({ scale: 2, rotation: effectiveRot });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const ann = getPageAnnotation(currentPage);

      // Composite strokes
      ann.strokes.forEach((s) => {
        if (s.points.length < 2) return;
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width * 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.globalAlpha = s.tool === 'highlighter' ? 0.35 : 1;
        s.points.forEach((pt, idx) => {
          const x = pt.x * canvas.width;
          const y = pt.y * canvas.height;
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      });

      // Composite shapes (all 9 geometric kinds)
      const drawArrowHead = (tipX: number, tipY: number, fromX: number, fromY: number) => {
        const angle = Math.atan2(tipY - fromY, tipX - fromX);
        const head = 18;
        ctx.beginPath();
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle - Math.PI / 6), tipY - head * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(tipX, tipY);
        ctx.lineTo(tipX - head * Math.cos(angle + Math.PI / 6), tipY - head * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      };

      ann.shapes.forEach((sh) => {
        const x1 = sh.x1 * canvas.width;
        const y1 = sh.y1 * canvas.height;
        const x2 = sh.x2 * canvas.width;
        const y2 = sh.y2 * canvas.height;
        const left = Math.min(x1, x2);
        const top = Math.min(y1, y2);
        const w = Math.abs(x2 - x1);
        const h = Math.abs(y2 - y1);
        const cx = left + w / 2;
        const cy = top + h / 2;

        ctx.save();
        ctx.strokeStyle = sh.color;
        ctx.lineWidth = Math.max(3, sh.width * 2);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (sh.kind === 'rect') {
          ctx.strokeRect(left, top, w, h);
        } else if (sh.kind === 'circle') {
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(2, w / 2), Math.max(2, h / 2), 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (sh.kind === 'triangle') {
          ctx.beginPath();
          ctx.moveTo(cx, top);
          ctx.lineTo(left + w, top + h);
          ctx.lineTo(left, top + h);
          ctx.closePath();
          ctx.stroke();
        } else if (sh.kind === 'diamond') {
          ctx.beginPath();
          ctx.moveTo(cx, top);
          ctx.lineTo(left + w, cy);
          ctx.lineTo(cx, top + h);
          ctx.lineTo(left, cy);
          ctx.closePath();
          ctx.stroke();
        } else if (sh.kind === 'star') {
          const rx = Math.max(4, w / 2);
          const ry = Math.max(4, h / 2);
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const r = i % 2 === 0 ? 1 : 0.42;
            const angle = -Math.PI / 2 + (i * Math.PI) / 5;
            const px = cx + rx * r * Math.cos(angle);
            const py = cy + ry * r * Math.sin(angle);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.stroke();
        } else {
          if (sh.kind === 'dashed') {
            ctx.setLineDash([14, 10]);
          }
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          ctx.setLineDash([]);
          if (sh.kind === 'arrow' || sh.kind === 'double-arrow') {
            drawArrowHead(x2, y2, x1, y1);
          }
          if (sh.kind === 'double-arrow') {
            drawArrowHead(x1, y1, x2, y2);
          }
        }
        ctx.restore();
      });

      // Composite stamps & textboxes (with proportional size scaling)
      ann.stamps.forEach((st) => {
        const scale = Math.max(0.6, Math.min(3, st.size ?? 1));
        const px = st.x * canvas.width;
        const py = st.y * canvas.height;
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (st.kind === 'choice') {
          const radius = Math.round(18 * scale);
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle = st.color || '#1d4ed8';
          ctx.fill();
          ctx.font = `bold ${Math.round(20 * scale)}px sans-serif`;
          ctx.fillStyle = '#ffffff';
          ctx.fillText(st.label || 'A', px, py + 1);
        } else {
          ctx.font = `bold ${Math.round(34 * scale)}px sans-serif`;
          ctx.fillStyle =
            st.color ||
            (st.kind === 'check'
              ? '#15803d'
              : st.kind === 'cross'
              ? '#dc2626'
              : st.kind === 'question'
              ? '#d97706'
              : st.kind === 'alert'
              ? '#ea580c'
              : st.kind === 'heart'
              ? '#db2777'
              : '#1d4ed8');
          const glyph =
            st.kind === 'check'
              ? '✓'
              : st.kind === 'cross'
              ? '✗'
              : st.kind === 'question'
              ? '?'
              : st.kind === 'alert'
              ? '!'
              : st.kind === 'heart'
              ? '♥'
              : '★';
          ctx.fillText(glyph, px, py);
        }
        ctx.restore();
      });

      ann.notes
        .filter((n) => n.kind === 'textbox' && n.text.trim())
        .forEach((n) => {
          ctx.save();
          ctx.font = '600 22px sans-serif';
          ctx.fillStyle = n.color || '#1d4ed8';
          ctx.fillText(n.text, n.x * canvas.width, n.y * canvas.height);
          ctx.restore();
        });

      const imgUrl = canvas.toDataURL('image/png');
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();

      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(
          '<!doctype html><html><head><style>@page{margin:8mm;}body{margin:0;display:flex;justify-content:center;align-items:center;}img{max-width:100%;max-height:98vh;height:auto;}</style></head><body></body></html>'
        );
        doc.close();
        doc.title = `${pdf.title} - Sayfa ${currentPage}`;
        const img = doc.createElement('img');
        img.src = imgUrl;
        doc.body.appendChild(img);
        window.setTimeout(() => {
          iframe.contentWindow?.focus();
          iframe.contentWindow?.print();
          window.setTimeout(() => iframe.remove(), 1200);
        }, 250);
      } else {
        iframe.remove();
      }
    } catch (err) {
      console.error('Yazdırma hatası:', err);
      showToast('Yazdırma penceresi hazırlanamadı.');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleSaveWrongQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingWrongRect) return;
    const now = Date.now();
    const wq: WrongQuestion = {
      id: createSyncId('wq'),
      pdfId: pdf.id,
      testId: wrongCropPrefill?.testId ?? '',
      subject: pdf.subject,
      questionNumber: Math.max(0, parseInt(wqQuestionNum, 10) || 0),
      page: pendingWrongRect.page,
      rectX: pendingWrongRect.rect.x,
      rectY: pendingWrongRect.rect.y,
      rectW: pendingWrongRect.rect.w,
      rectH: pendingWrongRect.rect.h,
      correctAnswer: wqCorrect,
      userAnswer: wqUser,
      note: wqNote.trim(),
      learned: false,
      topicPdfId: wrongCropPrefill?.topicPdfId ?? '',
      topicPage: wrongCropPrefill?.topicPage ?? 0,
      deleted: false,
      clientUpdatedAt: now,
    };
    await db.wrongQuestions.put(wq);
    await enqueueSync('wrongQuestions', wq.id);
    setPendingWrongRect(null);
    setWrongCropPrefill(null);
    setWqNote('');
    setIsDrawMode(false);
    onDataChanged();
    showToast('Soru Yanlış Defterine eklendi (yalnızca koordinat kaydedildi).');
  };

  const handleSetAnswerKeyPage = async (page: number, silent = false) => {
    const latest = await db.pdfs.get(pdf.id);
    if (!latest) return;
    await db.pdfs.put({
      ...latest,
      answerKeyPage: page,
      clientUpdatedAt: Date.now(),
    });
    await enqueueSync('pdfs', pdf.id);
    onDataChanged();
    if (!silent) {
      showToast(`Sayfa ${page} cevap anahtarı sayfası olarak işaretlendi.`);
    }
  };

  // Track pages physically near the scroll viewport via IntersectionObserver so scrolled pages
  // ALWAYS mount & render immediately even during fast momentum flings or mixed page heights.
  const [observedPages, setObservedPages] = useState<number[]>([]);

  useEffect(() => {
    if (viewMode !== 'continuous' || !pdfDoc) {
      setObservedPages([]);
      return;
    }
    const root = scrollContainerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;

    const visibleSet = new Set<number>();
    const observer = new IntersectionObserver(
      (entries) => {
        let changed = false;
        for (const entry of entries) {
          const pNum = Number((entry.target as HTMLElement).dataset.pageNum);
          if (!Number.isFinite(pNum) || pNum < 1) continue;
          if (entry.isIntersecting) {
            if (!visibleSet.has(pNum)) {
              visibleSet.add(pNum);
              changed = true;
            }
          } else if (visibleSet.delete(pNum)) {
            changed = true;
          }
        }
        if (changed) {
          const sorted = Array.from(visibleSet).sort((a, b) => a - b);
          setObservedPages(sorted);
        }
      },
      {
        root,
        rootMargin: windowSize.width < 768 ? '650px 0px' : '900px 0px',
        threshold: 0.01,
      }
    );

    const rafId = window.requestAnimationFrame(() => {
      pageSlotRefs.current.forEach((el) => {
        observer.observe(el);
      });
    });

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [pdfDoc, viewMode, totalPages, windowSize.width]);

  // Zoom-aware memory-safe mounted canvas list (capped tighter on mobile to protect GPU memory)
  const continuousRenderRadius = useMemo(
    () =>
      windowSize.width < 768
        ? computeDynamicRenderRadius(windowSize.height, continuousSlotHeight, 2, 4)
        : computeDynamicRenderRadius(windowSize.height, continuousSlotHeight, 3, 6),
    [windowSize.width, windowSize.height, continuousSlotHeight]
  );

  const renderedPages = useMemo(() => {
    if (viewMode === 'double') {
      const next = currentPage + 1 <= totalPages ? [currentPage, currentPage + 1] : [currentPage];
      return next;
    }
    if (viewMode === 'continuous') {
      return getVisiblePageWindow(currentPage, totalPages, continuousRenderRadius);
    }
    return [currentPage];
  }, [currentPage, totalPages, viewMode, continuousRenderRadius]);

  const mountedPagesSet = useMemo(() => {
    const set = new Set(renderedPages);
    if (viewMode === 'continuous') {
      // Cap total simultaneously mounted canvases on mobile to prevent GPU tile eviction
      const maxExtra = windowSize.width < 768 ? 8 : 14;
      for (const p of observedPages) {
        if (set.size >= maxExtra) break;
        set.add(p);
      }
    }
    return set;
  }, [renderedPages, observedPages, viewMode, windowSize.width]);

  // Continuous mode renders ALL 1..totalPages slots vertically; distant pages use exact-size placeholders
  const displayPages = useMemo(() => {
    if (viewMode === 'continuous') {
      return Array.from({ length: totalPages }, (_, idx) => idx + 1);
    }
    return renderedPages;
  }, [viewMode, totalPages, renderedPages]);

  const showCenterButton =
    Boolean(pdfDoc) && (Math.abs(panOffset.x) > 80 || Math.abs(panOffset.y) > 80);

  const isDrawPanTool = isDrawMode && activeTool === 'pan';
  const isPanCursor = isDrawPanActive(isDrawMode, activeTool, isSpaceHeld);

  return (
    <div className="fixed inset-0 z-40 flex h-dvh w-dvw flex-col bg-neutral-100 text-slate-900 dark:bg-neutral-950 dark:text-slate-100">
      {/* Compact Top Bar (34px single unified bar in phone landscape -> 0px bottom bar!, 40px portrait, 56px desktop) */}
      {!isFullscreen ? (
        <header
          data-testid="reader-top-header"
          className={`relative z-30 flex shrink-0 items-center justify-between border-b border-neutral-200 bg-white dark:border-neutral-800 dark:bg-neutral-900 ${
            isCompactLandscape
              ? 'h-[34px] gap-1 px-1'
              : 'h-10 gap-1 px-1.5 sm:h-14 sm:gap-2 sm:px-3.5'
          }`}
        >
          <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Kütüphaneye dön"
              className={`inline-flex shrink-0 items-center justify-center text-slate-700 hover:bg-neutral-100 dark:text-slate-200 dark:hover:bg-neutral-800 ${
                isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-10 sm:w-10'
              }`}
            >
              <ArrowLeft className={isCompactLandscape ? 'h-4 w-4' : 'h-4 w-4 sm:h-5 sm:w-5'} />
            </button>

            {!isCompactLandscape && (
              <button
                type="button"
                onClick={() => setShowThumbnails((v) => !v)}
                aria-label="Sayfa önizlemeleri"
                aria-pressed={showThumbnails}
                title="Sayfa önizlemeleri"
                className={`hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors sm:inline-flex ${
                  showThumbnails
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-neutral-100 dark:text-slate-300 dark:hover:bg-neutral-800'
                }`}
              >
                <LayoutGrid className="h-4 w-4" />
              </button>
            )}

            <div className="min-w-0 flex-1">
              <h1
                className={`truncate font-semibold text-slate-900 dark:text-white ${
                  isCompactLandscape ? 'text-[11px]' : 'text-[13px] sm:text-sm'
                }`}
              >
                {pdf.title}
              </h1>
              {!isCompactLandscape && (
                <p className="truncate text-[10px] text-slate-500 sm:text-[11px] dark:text-slate-400 tabular-nums">
                  {pdf.subject} · {formatDurationTurkish(studyTracker.sessionSeconds)}
                  {studyTracker.isPaused ? ' (Duraklatıldı)' : ''}
                </p>
              )}
            </div>
          </div>

          {/* Phone Landscape Unified Controls (moves bottom bar completely up here so 0px bottom chrome!) */}
          {isCompactLandscape && (
            <div className="flex shrink-0 items-center gap-1">
              <div
                role="group"
                aria-label="Etkileşim modu"
                className="flex items-center gap-0.5 rounded-lg bg-neutral-100 p-0.5 dark:bg-neutral-800"
              >
                <button
                  type="button"
                  aria-label="El / Kaydır"
                  onClick={() => {
                    setIsDrawMode(false);
                    setShowColorPanel(false);
                  }}
                  className={`inline-flex h-6 w-7 items-center justify-center rounded-md transition-colors ${
                    !isDrawMode
                      ? 'bg-white text-neutral-900 shadow-xs dark:bg-neutral-700 dark:text-white'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  <Hand className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Çizim"
                  onClick={() => {
                    setIsDrawMode(true);
                    setActiveTool((prev) => (prev === 'pan' ? 'pen' : prev));
                  }}
                  className={`inline-flex h-6 w-7 items-center justify-center rounded-md transition-colors ${
                    isDrawMode
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-neutral-500 dark:text-neutral-400'
                  }`}
                >
                  <PenTool className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  aria-label="Önceki sayfa"
                  disabled={currentPage <= 1}
                  onClick={() => jumpToPage(currentPage - (viewMode === 'double' ? 2 : 1))}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 disabled:opacity-35 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-0.5">
                  <label htmlFor="page-jump-input" className="sr-only">
                    Sayfa numarası
                  </label>
                  <input
                    id="page-jump-input"
                    type="number"
                    min={1}
                    max={totalPages}
                    value={pageJumpInput}
                    onChange={(e) => setPageJumpInput(e.target.value)}
                    onBlur={handlePageJumpSubmit}
                    className="h-6 w-8 rounded-md border border-neutral-200 bg-white text-center font-mono text-[11px] font-semibold tabular-nums dark:border-neutral-700 dark:bg-neutral-800 dark:text-white"
                  />
                  <span className="font-mono text-[10px] text-neutral-500 tabular-nums dark:text-neutral-400">
                    /{totalPages}
                  </span>
                </form>
                <button
                  type="button"
                  aria-label="Sonraki sayfa"
                  disabled={currentPage >= totalPages}
                  onClick={() => jumpToPage(currentPage + (viewMode === 'double' ? 2 : 1))}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 disabled:opacity-35 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    handleApplyColumnMode(
                      columnMode === 'left' ? 'right' : columnMode === 'right' ? 'full' : 'left'
                    )
                  }
                  aria-label="Sütun modunu değiştir"
                  title="Sütun yakınlaştırma"
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-md border ${
                    columnMode !== 'full'
                      ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'border-neutral-200 bg-white text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200'
                  }`}
                >
                  <Columns2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Uzaklaştır"
                  onClick={() => {
                    setColumnMode('full');
                    applyZoom((z) => z - 0.2);
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Yakınlaştır"
                  onClick={() => {
                    setColumnMode('full');
                    applyZoom((z) => z + 0.2);
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-700 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSearchBar((v) => {
                    const next = !v;
                    if (next) window.setTimeout(() => searchInputRef.current?.focus(), 40);
                    return next;
                  });
                }}
                aria-label="PDF içinde ara"
                aria-pressed={showSearchBar}
                title="PDF içinde ara"
                className={`inline-flex h-6 w-6 items-center justify-center rounded-md transition-colors ${
                  showSearchBar
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
            {!isCompactLandscape && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setShowSearchBar((v) => {
                      const next = !v;
                      if (next) window.setTimeout(() => searchInputRef.current?.focus(), 40);
                      return next;
                    });
                  }}
                  aria-label="PDF içinde ara"
                  aria-pressed={showSearchBar}
                  title="PDF içinde ara (Ctrl+F)"
                  className={`hidden h-10 w-10 items-center justify-center rounded-xl transition-colors sm:inline-flex ${
                    showSearchBar
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-neutral-100 dark:text-slate-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  <Search className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleToggleBookmark}
                  aria-label={currentAnn.bookmarked ? 'Yer imini kaldır' : 'Sayfaya yer imi ekle'}
                  aria-pressed={currentAnn.bookmarked}
                  title="Yer imi"
                  className={`hidden h-10 w-10 items-center justify-center rounded-xl transition-colors sm:inline-flex ${
                    currentAnn.bookmarked
                      ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400'
                      : 'text-slate-600 hover:bg-neutral-100 dark:text-slate-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  <Bookmark className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowNoteDrawer((v) => !v)}
                  aria-label="Sayfa notu ve yer imleri"
                  aria-expanded={showNoteDrawer}
                  title="Sayfa notu"
                  className={`hidden h-10 w-10 items-center justify-center rounded-xl transition-colors sm:inline-flex ${
                    showNoteDrawer || currentAnn.note.trim()
                      ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-neutral-100 dark:text-slate-300 dark:hover:bg-neutral-800'
                  }`}
                >
                  <StickyNote className="h-4 w-4" />
                </button>
              </>
            )}

            {/* View & Reader Options Popover Trigger */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowViewMenu((v) => !v)}
                aria-label="Görünüm ve okuma seçenekleri"
                aria-expanded={showViewMenu}
                title="Görünüm, arama, yer imi, döndürme, yazdır"
                className={`inline-flex items-center justify-center transition-colors ${
                  isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-10 sm:w-10'
                } ${
                  showViewMenu || colorFilter !== 'normal' || rotation !== 0
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <SlidersHorizontal className="h-4 w-4" />
              </button>

              {showViewMenu && (
                <div
                  role="dialog"
                  aria-label="Görünüm seçenekleri"
                  className={`absolute right-0 z-50 w-72 max-w-[calc(100vw-16px)] max-h-[calc(100dvh-56px)] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 ${
                    isCompactLandscape ? 'top-8' : 'top-10 sm:top-12'
                  }`}
                >
                  {/* Mobile & Landscape Quick Actions (keeps top bar ultra-clean!) */}
                  <div
                    className={`mb-3 grid grid-cols-4 gap-1 border-b border-neutral-100 pb-3 dark:border-neutral-800 ${
                      isCompactLandscape ? '' : 'sm:hidden'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowThumbnails((v) => !v);
                        setShowViewMenu(false);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium ${
                        showThumbnails
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <LayoutGrid className="h-4 w-4" />
                      <span>Sayfalar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowViewMenu(false);
                        setShowSearchBar(true);
                        window.setTimeout(() => searchInputRef.current?.focus(), 40);
                      }}
                      className="flex flex-col items-center gap-1 rounded-xl bg-slate-50 py-2 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Search className="h-4 w-4" />
                      <span>Ara</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleToggleBookmark();
                        setShowViewMenu(false);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium ${
                        currentAnn.bookmarked
                          ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300'
                          : 'bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Bookmark className="h-4 w-4" />
                      <span>Yer İmi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNoteDrawer((v) => !v);
                        setShowViewMenu(false);
                      }}
                      className={`flex flex-col items-center gap-1 rounded-xl py-2 text-[10px] font-medium ${
                        showNoteDrawer || currentAnn.note.trim()
                          ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'bg-slate-50 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <StickyNote className="h-4 w-4" />
                      <span>Not</span>
                    </button>
                  </div>

                  {/* View Mode */}
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Okuma Düzeni
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                      {(
                        [
                          { id: 'continuous', label: 'Sürekli', icon: ScrollText },
                          { id: 'single', label: 'Tek Sayfa', icon: FileText },
                          { id: 'double', label: 'İki Sayfa', icon: BookOpen },
                        ] as const
                      ).map((m) => {
                        const Icon = m.icon;
                        const active = viewMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setViewMode(m.id);
                              setColumnMode('full');
                              setPanOffset({ x: 0, y: 0 });
                              if (m.id === 'continuous') {
                                pendingZoomAnchorRef.current = {
                                  page: currentPage,
                                  fraction: 0,
                                  focalOffsetY: 12,
                                };
                              }
                            }}
                            className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                              active
                                ? 'bg-white text-blue-700 shadow-xs dark:bg-slate-700 dark:text-blue-300'
                                : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                            }`}
                          >
                            <Icon className="h-3.5 w-3.5" />
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Page Color Filter */}
                  <div className="mt-3">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Kağıt Rengi
                    </span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'normal', label: 'Normal' },
                          { id: 'sepia', label: 'Sepya' },
                          { id: 'night', label: 'Gece' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setColorFilter(f.id)}
                          className={`min-h-[34px] rounded-xl border text-xs font-medium transition-colors ${
                            colorFilter === f.id
                              ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                              : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Fit & Rotate */}
                  <div className="mt-3 grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={handleFitWidth}
                      className="min-h-[36px] rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Genişliğe Sığdır
                    </button>
                    <button
                      type="button"
                      onClick={handleFitPage}
                      className="min-h-[36px] rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      Sayfaya Sığdır
                    </button>
                    <button
                      type="button"
                      onClick={() => setRotation((r) => nextRotationDegrees(r))}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>Tümünü Döndür ({rotation}°)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowViewMenu(false);
                        setShowNoteDrawer((v) => !v);
                      }}
                      className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <StickyNote className="h-3.5 w-3.5" />
                      <span>Sayfa Notu</span>
                    </button>
                    {Object.keys(pageRotations).length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setPageRotations({});
                          showToast('Tekil sayfa döndürmeleri sıfırlandı.');
                        }}
                        className="col-span-2 inline-flex min-h-[34px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50/70 px-2.5 text-xs font-medium text-blue-700 hover:bg-blue-100/70 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                        <span>Sayfa Döndürmelerini Sıfırla ({Object.keys(pageRotations).length})</span>
                      </button>
                    )}
                  </div>

                  {/* Extras: Read Out Loud & Print */}
                  <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => void handleToggleReadAloud()}
                      className={`flex min-h-[36px] w-full items-center gap-2 rounded-xl px-2.5 text-xs font-medium transition-colors ${
                        isReadingAloud
                          ? 'bg-blue-700 text-white'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      {isReadingAloud ? (
                        <VolumeX className="h-4 w-4 shrink-0" />
                      ) : (
                        <Volume2 className="h-4 w-4 shrink-0" />
                      )}
                      <span>{isReadingAloud ? 'Sesli Okumayı Durdur' : 'Sayfayı Sesli Oku'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isPrinting}
                      onClick={() => void handlePrintCurrentPage()}
                      className="flex min-h-[36px] w-full items-center gap-2 rounded-xl px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Printer className="h-4 w-4 shrink-0" />
                      <span>{isPrinting ? 'Hazırlanıyor...' : 'Sayfayı Notlarla Yazdır'}</span>
                    </button>
                  </div>

                  <p className="mt-2.5 border-t border-slate-100 pt-2 text-[10px] leading-relaxed text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    İpucu: <strong>Space + Sol Tık</strong> ile çizim modunda bile sayfayı 4 yöne kaydırın. <strong>Ctrl + Tekerlek</strong> yakınlaştırır.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowTestPanel((v) => !v)}
              aria-label="Test ve cevap paneli"
              aria-expanded={showTestPanel}
              className={`inline-flex items-center gap-1 font-semibold transition-colors whitespace-nowrap ${
                isCompactLandscape
                  ? 'h-6 rounded-md px-1.5 text-[11px]'
                  : 'h-8 rounded-xl px-2 text-xs sm:h-10 sm:px-3'
              } ${
                showTestPanel
                  ? 'bg-blue-700 text-white'
                  : activeTestMarkedCount > 0
                  ? 'bg-blue-50 text-blue-800 hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-200'
                  : 'bg-neutral-100 text-slate-800 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-slate-100'
              }`}
            >
              <ListChecks className={isCompactLandscape ? 'h-3.5 w-3.5 shrink-0' : 'h-4 w-4 shrink-0'} />
              {!isCompactLandscape && <span className="hidden sm:inline">Optik Test</span>}
              {activeTestMarkedCount > 0 && activeTestTotalQuestions > 0 && (
                <span className="font-mono text-[10px] tabular-nums opacity-90 sm:text-[11px]">
                  {activeTestMarkedCount}/{activeTestTotalQuestions}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={enterFullscreen}
              aria-label="Tam ekran okuma modu"
              title="Tam ekran"
              className={`inline-flex items-center justify-center text-slate-600 hover:bg-neutral-100 dark:text-slate-300 dark:hover:bg-neutral-800 ${
                isCompactLandscape ? 'h-6 w-6 rounded-md' : 'h-8 w-8 rounded-xl sm:h-10 sm:w-10'
              }`}
            >
              <Maximize2 className={isCompactLandscape ? 'h-3.5 w-3.5' : 'h-4 w-4'} />
            </button>
          </div>
        </header>
      ) : (
        <button
          type="button"
          onClick={exitFullscreen}
          aria-label="Tam ekrandan çık"
          className="fixed right-2 top-2 z-50 inline-flex h-8 items-center gap-1 rounded-full border border-neutral-300/90 bg-white/85 px-2.5 text-[11px] font-semibold text-neutral-800 shadow-sm backdrop-blur-md hover:bg-white dark:border-neutral-700 dark:bg-neutral-900/85 dark:text-neutral-100"
        >
          <Minimize2 className="h-3.5 w-3.5" />
          <span>Çık</span>
        </button>
      )}

      {/* In-Document Search Bar (supports both native text PDFs and scanned PDFs via cached OCR) */}
      {showSearchBar && !isFullscreen && (
        <div
          data-testid="pdf-search-bar"
          className={`z-20 border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/95 ${
            isCompactLandscape ? 'px-2 py-1.5' : 'px-3 py-2'
          }`}
        >
          <form onSubmit={(e) => void handleRunSearch(e)} className="mx-auto flex max-w-3xl flex-wrap items-center gap-1.5 sm:gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="PDF içinde kelime veya cümle ara..."
                className={`w-full rounded-xl border border-slate-300 bg-white pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white ${
                  isCompactLandscape ? 'h-8' : 'min-h-[38px]'
                }`}
              />
            </div>

            {ocrProgress ? (
              <button
                type="button"
                onClick={handleCancelOcrSearch}
                className={`rounded-xl border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-800 hover:bg-amber-100 whitespace-nowrap dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200 ${
                  isCompactLandscape ? 'h-8' : 'min-h-[38px]'
                }`}
              >
                Durdur
              </button>
            ) : (
              <button
                type="submit"
                disabled={searchLoading || !searchQuery.trim()}
                className={`rounded-xl bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap ${
                  isCompactLandscape ? 'h-8' : 'min-h-[38px]'
                }`}
              >
                {searchLoading ? 'Aranıyor...' : 'Ara'}
              </button>
            )}

            {ocrProgress && (
              <span
                role="status"
                data-testid="ocr-search-progress"
                className="font-mono text-[11px] font-medium text-blue-700 tabular-nums dark:text-blue-300"
              >
                Taranıyor: {ocrProgress.scanned}/{ocrProgress.total}
              </span>
            )}

            {searchRan && (
              <div className="flex items-center gap-1 text-xs">
                {searchMatches.length > 0 ? (
                  <>
                    <span
                      data-testid="search-match-summary"
                      className="font-mono text-slate-700 tabular-nums dark:text-slate-200"
                    >
                      {activeMatchIdx + 1}/{searchMatches.length} (S.{searchMatches[activeMatchIdx]?.page})
                    </span>
                    <button
                      type="button"
                      onClick={() => handleStepMatch(-1)}
                      aria-label="Önceki sonuç"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepMatch(1)}
                      aria-label="Sonraki sonuç"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </>
                ) : !searchLoading && !ocrProgress && !ocrError ? (
                  <span className="text-slate-500 dark:text-slate-400">
                    {!searchHasTextLayer && ocrCachedCount < totalPages
                      ? `${ocrCachedCount}/${totalPages} sayfa tarandı · Eşleşme yok`
                      : 'Eşleşme yok'}
                  </span>
                ) : null}

                {!searchHasTextLayer && !searchLoading && !ocrProgress && ocrCachedCount < totalPages && (
                  <button
                    type="button"
                    onClick={() => void handleRunSearch()}
                    className="rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                  >
                    Kalanları Tara ({ocrCachedCount}/{totalPages})
                  </button>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                handleCancelOcrSearch();
                setShowSearchBar(false);
              }}
              aria-label="Aramayı kapat"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </form>

          {ocrError && (
            <p role="alert" className="mx-auto mt-1 max-w-3xl text-[11px] font-medium text-red-600 dark:text-red-400">
              {ocrError}
            </p>
          )}

          {searchRan && searchMatches.length > 0 && (
            <div
              data-testid="search-results-list"
              className="mx-auto mt-1.5 flex max-h-24 max-w-3xl flex-col gap-1 overflow-y-auto"
            >
              {searchMatches.map((m, idx) => {
                const isActive = idx === activeMatchIdx;
                return (
                  <button
                    key={`${m.page}-${idx}`}
                    type="button"
                    onClick={() => {
                      setActiveMatchIdx(idx);
                      jumpToPage(m.page);
                    }}
                    className={`flex w-full items-center gap-2 rounded-lg px-2 py-1 text-left text-[11px] transition-colors ${
                      isActive
                        ? 'bg-blue-100/90 text-blue-950 dark:bg-blue-950/70 dark:text-blue-100'
                        : 'text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="shrink-0 rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-blue-700 shadow-xs dark:bg-slate-900 dark:text-blue-300">
                      S.{m.page}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{m.snippet}</span>
                    {m.countOnPage > 1 && (
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">
                        ×{m.countOnPage}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Main Workspace */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Collapsible Lazy Thumbnail Sidebar */}
        {showThumbnails && pdfDoc && (
          <PdfThumbnailStrip
            pdfDoc={pdfDoc}
            currentPage={currentPage}
            bookmarkedPages={bookmarkedSet}
            onSelectPage={(p) => jumpToPage(p)}
            onClose={() => setShowThumbnails(false)}
          />
        )}

        {/* Dedicated Left Vertical Drawing Dock + Separate Color Spectrum Panel */}
        {isDrawMode && !isFullscreen && (
          <DrawToolSidebar
            activeTool={activeTool}
            onSelectTool={handleSelectDrawTool}
            shapeKind={shapeKind}
            onSelectShapeKind={setShapeKind}
            stampKind={stampKind}
            onSelectStampKind={setStampKind}
            stampSize={stampSize}
            onChangeStampSize={setStampSize}
            strokeColor={strokeColor}
            onChangeStrokeColor={handleChangeStrokeColor}
            recentColors={recentColors}
            strokeWidthScale={strokeWidthScale}
            onChangeStrokeWidthScale={setStrokeWidthScale}
            showColorPanel={showColorPanel}
            onToggleColorPanel={() => setShowColorPanel((v) => !v)}
            onCloseColorPanel={() => setShowColorPanel(false)}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onCloseDrawMode={() => {
              setIsDrawMode(false);
              setShowColorPanel(false);
            }}
            isCompactLandscape={isCompactLandscape}
          />
        )}

        {/* Adobe Reader Continuous Vertically Scrollable + Unlimited 4-Way Hand-Pannable + 2-Finger Pinch-Zoomable PDF Viewport */}
        <div
          ref={scrollContainerRef}
          data-testid="pdf-scroll-container"
          data-zoom={zoom}
          onScroll={handleContainerScroll}
          onPointerDown={handleViewportPointerDown}
          onPointerMove={handleViewportPointerMove}
          onPointerUp={handleViewportPointerUp}
          onPointerCancel={handleViewportPointerUp}
          onClick={() => {
            if (showViewMenu) setShowViewMenu(false);
            if (showColorPanel) setShowColorPanel(false);
          }}
          className={`relative flex-1 [overflow-anchor:none] ${
            isCompactLandscape ? 'p-0.5' : 'p-1 sm:p-4'
          } ${
            viewMode === 'continuous' ? 'overflow-y-auto overflow-x-hidden' : 'overflow-hidden'
          } ${
            !isDrawMode && !isSpaceHeld && zoom <= 1.05 ? 'touch-pan-y' : 'touch-none'
          } ${
            isDraggingPan
              ? 'cursor-grabbing select-none'
              : isPanCursor
              ? 'cursor-grab'
              : ''
          }`}
        >
          {showCenterButton && (
            <button
              type="button"
              onClick={() => setPanOffset({ x: 0, y: 0 })}
              aria-label="Sayfayı ortala"
              className="sticky top-2 float-right z-20 inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white/95 px-3 text-xs font-semibold text-slate-700 shadow-md backdrop-blur-xs hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <span>Sayfayı Ortala</span>
            </button>
          )}

          {needsPassword ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPasswordSubmitTick((t) => t + 1);
              }}
              className="mx-auto mt-12 max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center gap-2 text-slate-900 dark:text-white">
                <Lock className="h-5 w-5 text-blue-700 dark:text-blue-400" />
                <h2 className="text-base font-semibold">Parola Korumalı PDF</h2>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Bu belge şifrelenmiştir. Görüntülemek için parolasını girin.
              </p>
              <input
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="PDF parolası"
                autoComplete="off"
                className="mt-4 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {loadError && (
                <p role="alert" className="mt-2 text-xs font-medium text-red-600 dark:text-red-400">
                  {loadError}
                </p>
              )}
              <button
                type="submit"
                className="mt-4 min-h-[44px] w-full rounded-xl bg-blue-700 text-sm font-semibold text-white hover:bg-blue-800"
              >
                PDF&apos;i Aç
              </button>
            </form>
          ) : loadError ? (
            <div className="mx-auto mt-12 max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-6 text-center text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-100">
              {loadError}
            </div>
          ) : !pdfDoc ? (
            <div className="flex h-64 items-center justify-center text-sm text-slate-500 dark:text-slate-400">
              PDF yükleniyor...
            </div>
          ) : (
            <div
              ref={stageRef}
              data-testid="pdf-pan-stage"
              style={{ transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0)` }}
              className={`relative will-change-transform flex flex-col items-center ${
                isCompactLandscape
                  ? 'gap-2 pb-4'
                  : showTestPanel
                  ? 'gap-3 pb-32 sm:gap-5 lg:pb-16'
                  : 'gap-3 pb-16 sm:gap-5'
              }`}
            >
              <div
                className={
                  viewMode === 'double'
                    ? 'flex flex-col items-center justify-center gap-3 md:flex-row md:items-start'
                    : isCompactLandscape
                    ? 'flex flex-col items-center gap-2'
                    : 'flex flex-col items-center gap-3 sm:gap-5'
                }
              >
                {displayPages.map((pageNum) => {
                  const shouldMountCanvas =
                    viewMode !== 'continuous' || mountedPagesSet.has(pageNum);
                  const ann = shouldMountCanvas ? getPageAnnotation(pageNum) : null;
                  return (
                    <div
                      key={pageNum}
                      ref={(el) => {
                        if (el) pageSlotRefs.current.set(pageNum, el);
                        else pageSlotRefs.current.delete(pageNum);
                      }}
                      data-testid={`pdf-page-slot-${pageNum}`}
                      data-page-num={pageNum}
                      className="flex flex-col items-center gap-1"
                    >
                      <div className="flex h-5 items-center gap-1.5 sm:h-6">
                        {viewMode !== 'single' && (
                          <span className="font-mono text-[10px] font-medium text-slate-500 tabular-nums sm:text-[11px] dark:text-slate-400">
                            Sayfa {pageNum} / {totalPages}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRotateSinglePage(pageNum);
                          }}
                          onPointerDown={(e) => e.stopPropagation()}
                          aria-label={`Sayfa ${pageNum} döndür`}
                          title="Sadece bu sayfayı 90° döndür"
                          className={`inline-flex h-5 items-center gap-0.5 rounded-md px-1.5 text-[10px] font-medium transition-colors ${
                            pageRotations[pageNum]
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300'
                              : 'text-slate-400 hover:bg-slate-200/80 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                          }`}
                        >
                          <RotateCw className="h-3 w-3" />
                          {pageRotations[pageNum] ? (
                            <span className="font-mono tabular-nums">{pageRotations[pageNum]}°</span>
                          ) : null}
                        </button>
                      </div>
                      {shouldMountCanvas && ann ? (
                        <div
                          style={
                            viewMode === 'continuous'
                              ? {
                                  minWidth: continuousSlotWidth,
                                  minHeight: continuousSlotHeight,
                                }
                              : undefined
                          }
                          className="flex items-start justify-center"
                        >
                          <PdfPageCanvas
                            pdfDoc={pdfDoc}
                            pageNumber={pageNum}
                            zoom={zoom}
                            rotation={getPageExtraRotation(pageNum)}
                            colorFilter={colorFilter}
                            maxBaseWidth={readerMaxBaseWidth}
                            renderPriority={computePageRenderPriority(pageNum, currentPage)}
                            isDrawMode={isDrawMode}
                            isHandPanning={isSpaceHeld || isDrawPanTool}
                            activeTool={activeTool}
                            shapeKind={shapeKind}
                            stampKind={stampKind}
                            stampSize={stampSize}
                            strokeColor={strokeColor}
                            strokeWidthScale={strokeWidthScale}
                            strokes={ann.strokes}
                            bands={ann.bands}
                            shapes={ann.shapes}
                            notes={ann.notes}
                            stamps={ann.stamps}
                            onAddStroke={(s) => handleAddStroke(pageNum, s)}
                            onUpdateStroke={(s) => handleUpdateStroke(pageNum, s)}
                            onDeleteStroke={(id) => handleDeleteStroke(pageNum, id)}
                            onAddBand={(b) => handleAddBand(pageNum, b)}
                            onUpdateBand={(b) => handleUpdateBand(pageNum, b)}
                            onDeleteBand={(id) => handleDeleteBand(pageNum, id)}
                            onAddShape={(sh) => handleAddShape(pageNum, sh)}
                            onUpdateShape={(sh) => handleUpdateShape(pageNum, sh)}
                            onDeleteShape={(id) => handleDeleteShape(pageNum, id)}
                            onAddNote={(n) => handleAddNote(pageNum, n)}
                            onUpdateNote={(n) => handleUpdateNote(pageNum, n)}
                            onDeleteNote={(id) => handleDeleteNote(pageNum, id)}
                            onAddStamp={(st) => handleAddStamp(pageNum, st)}
                            onUpdateStamp={(st) => handleUpdateStamp(pageNum, st)}
                            onDeleteStamp={(id) => handleDeleteStamp(pageNum, id)}
                            onPushUndoSnapshot={() => handlePushUndoForPage(pageNum)}
                            onEraseAtPoint={(pt) => handleEraseAtPoint(pageNum, pt)}
                            onWrongBoxSelected={(rect) => {
                              setPendingWrongRect({ page: pageNum, rect });
                              setWqQuestionNum(String(wrongCropPrefill?.questionNumber ?? 1));
                              setWqCorrect(wrongCropPrefill?.correctAnswer ?? '');
                              setWqUser(wrongCropPrefill?.userAnswer ?? '');
                            }}
                            onSnapshotSelected={(rect) => void handleSnapshotSelected(pageNum, rect)}
                            onDoubleTapColumn={(side) => handleApplyColumnMode(side)}
                            activeTest={activeTest}
                            isAnswerKeyPage={pdf.answerKeyPage > 0 && pdf.answerKeyPage === pageNum}
                            testAnswers={activeTestAnswers}
                            manualOptionMarks={activeManualMarks}
                            onToggleTestAnswer={handleToggleDirectPdfAnswer}
                            subjectHint={pdf.subject}
                            onStatusNotice={showToast}
                          />
                        </div>
                      ) : (
                        <div
                          style={{
                            width: continuousSlotWidth,
                            height: continuousSlotHeight,
                          }}
                          className="flex flex-col items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white/85 text-slate-400 shadow-xs dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-500"
                        >
                          <FileText className="h-6 w-6 opacity-50" />
                          <span className="font-mono text-xs font-medium tabular-nums">
                            Sayfa {pageNum} / {totalPages}
                          </span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live 2-finger pinch-to-zoom percentage pill */}
          {pinchLiveZoom !== null && (
            <div
              role="status"
              data-testid="pinch-zoom-badge"
              className="pointer-events-none fixed left-1/2 top-11 z-50 -translate-x-1/2 rounded-full bg-slate-900/85 px-3 py-1 font-mono text-xs font-semibold text-white shadow-md backdrop-blur-xs tabular-nums"
            >
              %{Math.round(pinchLiveZoom * 100)}
            </div>
          )}

          {/* Subtle Space-pan active indicator badge */}
          {isSpaceHeld && (
            <div
              role="status"
              className="pointer-events-none fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg"
            >
              El Aracı Aktif — Sol tıkla sürükleyerek sayfayı hareket ettirin
            </div>
          )}
        </div>

        {/* Page Note & Bookmarks Slide-over Drawer */}
        {showNoteDrawer && (
          <aside
            aria-label="Sayfa notu ve yer imleri"
            className="fixed inset-y-14 right-0 z-30 flex w-full max-w-sm flex-col border-l border-slate-200 bg-white shadow-xl lg:static lg:inset-auto dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Sayfa {currentPage} Notu ve Yer İmleri
              </h2>
              <button
                type="button"
                aria-label="Not panelini kapat"
                onClick={() => setShowNoteDrawer(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 space-y-5 overflow-y-auto p-4">
              <div>
                <label
                  htmlFor="page-note-textarea"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Sayfa Notu
                </label>
                <textarea
                  id="page-note-textarea"
                  rows={6}
                  maxLength={4000}
                  value={currentAnn.note}
                  onChange={(e) =>
                    void savePageAnnotation(currentPage, { ...currentAnn, note: e.target.value })
                  }
                  placeholder="Bu sayfa için önemli formül, uyarı veya çözüm notu yazın..."
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Notlarınız otomatik olarak cihaza kaydedilir.
                </p>
              </div>

              <div>
                <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Yer İmleri ({bookmarkedPages.length})
                </h3>
                {bookmarkedPages.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                    Henüz yer imi eklenmemiş.
                  </p>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {bookmarkedPages.map((pNum) => (
                      <button
                        key={pNum}
                        type="button"
                        onClick={() => jumpToPage(pNum)}
                        className={`min-h-[38px] rounded-xl border px-3 text-xs font-mono font-medium tabular-nums ${
                          pNum === currentPage
                            ? 'border-blue-700 bg-blue-700 text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                        }`}
                      >
                        Sayfa {pNum}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </aside>
        )}

        {/* Redesigned Optical Test Panel (Desktop 264px Rail + Mobile Floating Single-Row Strip) */}
        {showTestPanel && (
          <TestSolverPanel
            pdf={pdf}
            pdfDoc={pdfDoc}
            rotation={rotation}
            allPdfs={allPdfs}
            tests={tests}
            attempts={attempts}
            currentPage={currentPage}
            wrongPerRight={wrongPerRight}
            selectedTestId={activeTestId}
            onSelectTestId={setActiveTestId}
            answers={activeTestAnswers}
            onChangeAnswers={handleChangeActiveTestAnswers}
            onClearTestDraft={handleClearTestDraft}
            onJumpToPage={(p) => jumpToPage(p)}
            onSetAnswerKeyPage={(p, silent) => void handleSetAnswerKeyPage(p, silent)}
            onJumpToTopic={onJumpToTopic}
            onStartCropWrongQuestion={(prefill) => {
              setWrongCropPrefill(prefill);
              setIsDrawMode(true);
              setActiveTool('wrong-box');
              showToast('Yanlış sorunun etrafına kutu çizin.');
            }}
            onNotify={showToast}
            onDataChanged={onDataChanged}
            onClose={() => setShowTestPanel(false)}
            isDrawMode={isDrawMode}
            isCompactLandscape={isCompactLandscape}
          />
        )}
      </div>

      {/* Slim Single-Row Bottom Toolbar (Portrait & Desktop ONLY — 100% REMOVED in Phone Landscape so 0px bottom space is wasted!) */}
      {!isFullscreen && !isCompactLandscape && (
        <footer
          data-testid="reader-bottom-footer"
          className="z-20 shrink-0 border-t border-neutral-200 bg-white px-1.5 py-1 pb-safe sm:px-2.5 sm:py-1.5 dark:border-neutral-800 dark:bg-neutral-900"
        >
          {/* Primary Navigation + Mode + Zoom Row (strictly single-row & roomy even at 360–393px phones) */}
          <div className="flex flex-nowrap items-center justify-between gap-1 sm:gap-2">
            {/* Scroll vs Draw Mode Switch */}
            <div
              role="group"
              aria-label="Etkileşim modu"
              className="flex shrink-0 items-center gap-0.5 rounded-xl bg-slate-100 p-0.5 dark:bg-slate-800"
            >
              <button
                type="button"
                aria-label="El / Kaydır"
                onClick={() => {
                  setIsDrawMode(false);
                  setShowColorPanel(false);
                }}
                className={`inline-flex items-center gap-1 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  isCompactLandscape
                    ? 'h-7 px-2 text-[11px]'
                    : 'h-8 px-2 text-xs sm:h-9 sm:px-2.5'
                } ${
                  !isDrawMode
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Hand className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">El / Kaydır</span>
              </button>
              <button
                type="button"
                aria-label="Çizim"
                onClick={() => {
                  setIsDrawMode(true);
                  setActiveTool((prev) => (prev === 'pan' ? 'pen' : prev));
                }}
                className={`inline-flex items-center gap-1 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  isCompactLandscape
                    ? 'h-7 px-2 text-[11px]'
                    : 'h-8 px-2 text-xs sm:h-9 sm:px-2.5'
                } ${
                  isDrawMode
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <PenTool className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Çizim</span>
              </button>
            </div>

            {/* Page Controls */}
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                aria-label="Önceki sayfa"
                disabled={currentPage <= 1}
                onClick={() => jumpToPage(currentPage - (viewMode === 'double' ? 2 : 1))}
                className={`inline-flex items-center justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${
                  isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-9 sm:w-9'
                }`}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <form onSubmit={handlePageJumpSubmit} className="flex items-center gap-0.5 sm:gap-1">
                <label htmlFor="page-jump-input" className="sr-only">
                  Sayfa numarası
                </label>
                <input
                  id="page-jump-input"
                  type="number"
                  min={1}
                  max={totalPages}
                  value={pageJumpInput}
                  onChange={(e) => setPageJumpInput(e.target.value)}
                  onBlur={handlePageJumpSubmit}
                  className={`border border-slate-200 bg-white text-center font-mono text-xs font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white ${
                    isCompactLandscape
                      ? 'h-7 w-9 rounded-lg'
                      : 'h-8 w-9 rounded-lg sm:h-9 sm:w-12 sm:rounded-xl'
                  }`}
                />
                <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap sm:text-xs dark:text-slate-400">
                  /{totalPages}
                </span>
              </form>

              <button
                type="button"
                aria-label="Sonraki sayfa"
                disabled={currentPage >= totalPages}
                onClick={() => jumpToPage(currentPage + (viewMode === 'double' ? 2 : 1))}
                className={`inline-flex items-center justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${
                  isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-9 sm:w-9'
                }`}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {/* Column Mode & Zoom Controls */}
            <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                onClick={() =>
                  handleApplyColumnMode(
                    columnMode === 'left' ? 'right' : columnMode === 'right' ? 'full' : 'left'
                  )
                }
                aria-label="Sütun modunu değiştir"
                title="Sütun yakınlaştırma (Sol / Sağ / Tam)"
                className={`inline-flex items-center justify-center gap-1 border font-medium whitespace-nowrap ${
                  isCompactLandscape
                    ? 'h-7 rounded-lg px-2 text-[11px]'
                    : 'h-8 w-8 rounded-xl text-xs sm:h-9 sm:w-auto sm:px-2.5'
                } ${
                  columnMode !== 'full'
                    ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">
                  {columnMode === 'left'
                    ? 'Sol Sütun'
                    : columnMode === 'right'
                    ? 'Sağ Sütun'
                    : 'Sütun'}
                </span>
              </button>

              <button
                type="button"
                aria-label="Uzaklaştır"
                onClick={() => {
                  setColumnMode('full');
                  applyZoom((z) => z - 0.2);
                }}
                className={`inline-flex items-center justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${
                  isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-9 sm:w-9'
                }`}
              >
                <ZoomOut className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </button>

              <span className="hidden w-10 text-center font-mono text-xs tabular-nums text-slate-600 sm:inline dark:text-slate-300">
                %{Math.round(zoom * 100)}
              </span>

              <button
                type="button"
                aria-label="Yakınlaştır"
                onClick={() => {
                  setColumnMode('full');
                  applyZoom((z) => z + 0.2);
                }}
                className={`inline-flex items-center justify-center border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${
                  isCompactLandscape ? 'h-7 w-7 rounded-lg' : 'h-8 w-8 rounded-xl sm:h-9 sm:w-9'
                }`}
              >
                <ZoomIn className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </button>
            </div>
          </div>
        </footer>
      )}

      {/* Toast Feedback */}
      {toastMsg && (
        <div
          role="status"
          className="fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-lg dark:bg-slate-100 dark:text-slate-900"
        >
          {toastMsg}
        </div>
      )}

      {/* Snapshot Preview Modal */}
      {snapshotPreview && !showAiTutorForSnapshot && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="snapshot-modal-title"
          data-testid="snapshot-preview-modal"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="snapshot-modal-title"
                className="text-base font-semibold text-slate-900 dark:text-white"
              >
                Anlık Görüntü (Sayfa {snapshotPreview.page})
              </h2>
              <button
                type="button"
                aria-label="Önizlemeyi kapat"
                onClick={() => {
                  setShowAiTutorForSnapshot(false);
                  setSnapshotPreview(null);
                }}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 flex max-h-[52vh] items-center justify-center overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
              <img
                src={snapshotPreview.dataUrl}
                alt={`Sayfa ${snapshotPreview.page} anlık görüntüsü`}
                className="max-h-[46vh] max-w-full rounded-lg object-contain shadow-xs"
              />
            </div>

            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/60">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Çözecek Model:
                </span>
                <select
                  value={snapshotAiModel}
                  aria-label="Soruyu çözecek model"
                  onChange={(e) => {
                    setSnapshotAiModel(e.target.value);
                    setPreferredAiModel(e.target.value);
                  }}
                  className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] font-medium text-slate-800 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {Array.from(new Set([snapshotAiModel, ...QUICK_AI_MODEL_PRESETS])).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                data-testid="snapshot-ask-ai-btn"
                onClick={() => setShowAiTutorForSnapshot(true)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-blue-800"
              >
                <Sparkles className="h-4 w-4" />
                <span>Yapay Zekaya Sor (Konu Özeti + Öğretmen Çözümü)</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void openInGoogleAiMode(
                    snapshotPreview.dataUrl,
                    `${pdf.subject ? pdf.subject + ' ' : ''}Bu soruyu adım adım çöz`
                  )
                }
                className="inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-4 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-950/70"
              >
                <span>Google AI&apos;da Ara (Doğrudan Gönder)</span>
              </button>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const snap = snapshotPreview;
                    setShowAiTutorForSnapshot(false);
                    setSnapshotPreview(null);
                    setPendingWrongRect({ page: snap.page, rect: snap.rect });
                    setWqQuestionNum('1');
                    setWqCorrect('');
                    setWqUser('');
                    setWqNote('');
                  }}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Crop className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Yanlış Defteri</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSnapshot}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">PNG İndir</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopySnapshot()}
                  className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-100 px-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-200 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  <Copy className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Kopyala</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Teacher Question Tutor Modal (launched from Snapshot Preview) */}
      {snapshotPreview && showAiTutorForSnapshot && (
        <AiQuestionTutorModal
          page={snapshotPreview.page}
          rect={snapshotPreview.rect}
          imageDataUrl={snapshotPreview.dataUrl}
          subject={pdf.subject}
          pdfTitle={pdf.title}
          onClose={() => {
            setShowAiTutorForSnapshot(false);
            setSnapshotPreview(null);
          }}
          onCopyImage={() => void handleCopySnapshot()}
          onDownloadImage={handleDownloadSnapshot}
          onSaveToWrongNotebook={(prefill) => {
            setShowAiTutorForSnapshot(false);
            setSnapshotPreview(null);
            setPendingWrongRect({ page: prefill.page, rect: prefill.rect });
            setWqQuestionNum('1');
            setWqCorrect(prefill.correctAnswer);
            setWqUser('');
            setWqNote(prefill.note);
          }}
        />
      )}

      {/* Save Cropped Wrong Question Modal */}
      {pendingWrongRect && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="save-wrong-title"
        >
          <form
            onSubmit={(e) => void handleSaveWrongQuestion(e)}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h2
              id="save-wrong-title"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              Yanlış Defterine Ekle
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Sayfa {pendingWrongRect.page} üzerinde seçilen alanın yalnızca koordinatları kaydedilir; görüntü bu cihazdaki PDF&apos;ten üretilir.
            </p>

            <div className="mt-4 grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="wq-num"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Soru No
                </label>
                <input
                  id="wq-num"
                  type="number"
                  min={0}
                  value={wqQuestionNum}
                  onChange={(e) => setWqQuestionNum(e.target.value)}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label
                  htmlFor="wq-correct"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Doğru Şık
                </label>
                <select
                  id="wq-correct"
                  value={wqCorrect}
                  onChange={(e) => setWqCorrect(e.target.value as AnswerOption | '')}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Seç</option>
                  {(['A', 'B', 'C', 'D', 'E'] as const).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="wq-user"
                  className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                >
                  Senin Şıkkın
                </label>
                <select
                  id="wq-user"
                  value={wqUser}
                  onChange={(e) => setWqUser(e.target.value as AnswerOption | '')}
                  className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">Boş</option>
                  {(['A', 'B', 'C', 'D', 'E'] as const).map((o) => (
                    <option key={o} value={o}>
                      {o}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-3">
              <label
                htmlFor="wq-note"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300"
              >
                Hata Notu (İsteğe Bağlı)
              </label>
              <textarea
                id="wq-note"
                rows={3}
                value={wqNote}
                onChange={(e) => setWqNote(e.target.value)}
                placeholder="Neden yanlış yaptım? Hangi kuralı unutmuşum?"
                className="mt-1 w-full rounded-xl border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingWrongRect(null)}
                className="min-h-[44px] rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-xl bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800"
              >
                Deftere Kaydet
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
