import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  GripVertical,
  Heart,
  HelpCircle,
  Loader2,
  MessageSquare,
  Minus,
  Plus,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  acquirePdfRenderSlot,
  extractPageOptionHotspots,
  getAutoUprightCorrection,
  type PDFDocumentProxy,
} from '../utils/pdfEngine';
import type {
  AnswerOption,
  NormalizedPoint,
  NormalizedRect,
  OcclusionBand,
  PageColorFilter,
  PinnedNote,
  ShapeAnnotation,
  ShapeKind,
  StampAnnotation,
  StampKind,
  StrokeAnnotation,
  StudyTest,
} from '../types/models';
import {
  clampStampSize,
  computeEffectivePageRotation,
  computeSafeCanvasDpr,
  computeStrokesBoundingBox,
  hitTestPageAnnotation,
  isPointNearPinOrStamp,
  isPointNearShape,
  isPointNearStroke,
  normalizePoint,
  normalizeRect,
  smoothStrokePoints,
  translatePointItem,
  translateRectBox,
  translateShape,
  translateStroke,
  type DetectedOptionHotspot,
  type SelectableAnnotationRef,
} from '../utils/studyLogic';
import {
  recognizeHandwritingStrokes,
  type DraftHandwritingStroke,
} from '../utils/handwritingClient';
import { createSyncId } from '../utils/hash';

const CHOICE_OPTIONS: AnswerOption[] = ['A', 'B', 'C', 'D', 'E'];

export interface ManualOptionMark {
  page: number;
  x: number;
  y: number;
  option: AnswerOption;
}

export type ActiveDrawTool =
  | 'pan'
  | 'move'
  | 'option-pick'
  | 'highlighter'
  | 'pen'
  | 'smart-write'
  | 'shape'
  | 'band'
  | 'pin'
  | 'textbox'
  | 'stamp'
  | 'eraser'
  | 'snapshot'
  | 'wrong-box';

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  rotation: number;
  colorFilter: PageColorFilter;
  maxBaseWidth?: number;
  renderPriority?: number;
  isDrawMode: boolean;
  isHandPanning: boolean;
  activeTool: ActiveDrawTool;
  shapeKind: ShapeKind;
  stampKind: StampKind;
  stampSize: number;
  strokeColor: string;
  strokeWidthScale: number;
  strokes: StrokeAnnotation[];
  bands: OcclusionBand[];
  shapes: ShapeAnnotation[];
  notes: PinnedNote[];
  stamps: StampAnnotation[];
  onAddStroke: (stroke: StrokeAnnotation) => void;
  onUpdateStroke: (stroke: StrokeAnnotation) => void;
  onDeleteStroke: (strokeId: string) => void;
  onAddBand: (band: OcclusionBand) => void;
  onUpdateBand: (band: OcclusionBand) => void;
  onDeleteBand: (bandId: string) => void;
  onAddShape: (shape: ShapeAnnotation) => void;
  onUpdateShape: (shape: ShapeAnnotation) => void;
  onDeleteShape: (shapeId: string) => void;
  onAddNote: (note: PinnedNote) => void;
  onUpdateNote: (note: PinnedNote) => void;
  onDeleteNote: (noteId: string) => void;
  onAddStamp: (stamp: StampAnnotation) => void;
  onUpdateStamp: (stamp: StampAnnotation) => void;
  onDeleteStamp: (stampId: string) => void;
  onPushUndoSnapshot: () => void;
  onEraseAtPoint: (pt: NormalizedPoint) => void;
  onWrongBoxSelected: (rect: NormalizedRect) => void;
  onSnapshotSelected: (rect: NormalizedRect) => void;
  onDoubleTapColumn: (side: 'left' | 'right') => void;
  activeTest?: StudyTest | null;
  isAnswerKeyPage?: boolean;
  testAnswers?: Record<string, AnswerOption>;
  manualOptionMarks?: Record<string, ManualOptionMark>;
  onToggleTestAnswer?: (
    questionNumber: number,
    option: AnswerOption,
    manualSpot?: { page: number; x: number; y: number }
  ) => void;
  subjectHint?: string;
  onStatusNotice?: (msg: string) => void;
}

const FILTER_CLASSES: Record<PageColorFilter, string> = {
  normal: '',
  sepia: 'sepia-[0.26] brightness-[0.97] contrast-[0.97]',
  night: 'invert-[0.88] hue-rotate-180 contrast-[0.94]',
};

export const PdfPageCanvas: React.FC<PdfPageCanvasProps> = ({
  pdfDoc,
  pageNumber,
  zoom,
  rotation,
  colorFilter,
  maxBaseWidth = 860,
  renderPriority = 0,
  isDrawMode,
  isHandPanning,
  activeTool,
  shapeKind,
  stampKind,
  stampSize,
  strokeColor,
  strokeWidthScale,
  strokes,
  bands,
  shapes,
  notes,
  stamps,
  onAddStroke,
  onUpdateStroke,
  onDeleteStroke,
  onAddBand,
  onUpdateBand,
  onDeleteBand,
  onAddShape,
  onUpdateShape,
  onDeleteShape,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
  onAddStamp,
  onUpdateStamp,
  onDeleteStamp,
  onPushUndoSnapshot,
  onEraseAtPoint,
  onWrongBoxSelected,
  onSnapshotSelected,
  onDoubleTapColumn,
  activeTest = null,
  isAnswerKeyPage = false,
  testAnswers = {},
  manualOptionMarks = {},
  onToggleTestAnswer,
  subjectHint,
  onStatusNotice,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const [pageAspect, setPageAspect] = useState<number>(1.414);
  const [appliedRotation, setAppliedRotation] = useState<number>(0);
  const [rendering, setRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const hasRenderedOnceRef = useRef(false);
  const renderPriorityRef = useRef(renderPriority);
  renderPriorityRef.current = renderPriority;
  const [revealedBandIds, setRevealedBandIds] = useState<Record<string, boolean>>({});
  const [openPinId, setOpenPinId] = useState<string | null>(null);
  const [detectedHotspots, setDetectedHotspots] = useState<DetectedOptionHotspot[]>([]);
  const [manualPicker, setManualPicker] = useState<{
    x: number;
    y: number;
    questionNumber: number;
  } | null>(null);

  // Move / Select annotation state (allows moving ANY drawn or written item freely anywhere on page)
  const [selectedRef, setSelectedRef] = useState<SelectableAnnotationRef | null>(null);
  const [liveDragDelta, setLiveDragDelta] = useState<{ dx: number; dy: number } | null>(null);
  const moveDragRef = useRef<{
    ref: SelectableAnnotationRef;
    startPt: NormalizedPoint;
    moved: boolean;
    pointerId: number;
  } | null>(null);

  // Clear selection when leaving move tool or draw mode
  useEffect(() => {
    if (!isDrawMode || (activeTool !== 'move' && activeTool !== 'stamp')) {
      setSelectedRef(null);
      setLiveDragDelta(null);
      moveDragRef.current = null;
    }
  }, [isDrawMode, activeTool]);

  // Cancel any in-progress single-finger draft stroke/shape/move if a 2nd finger lands anywhere
  // (e.g. starting a 2-finger pan or pinch-zoom while Pen/Highlighter is selected)
  useEffect(() => {
    if (!isDrawMode || isHandPanning || activeTool === 'pan') return;
    const onMultiTouchStart = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      isPointerDownRef.current = false;
      moveDragRef.current = null;
      setLiveDragDelta(null);
      setDraftPoints(null);
      setDraftBox(null);
      const overlay = overlayRef.current;
      if (overlay) {
        activeTouchPointersRef.current.forEach((pid) => {
          try {
            if (overlay.hasPointerCapture(pid)) {
              overlay.releasePointerCapture(pid);
            }
          } catch {
            // ignore
          }
        });
      }
    };
    window.addEventListener('touchstart', onMultiTouchStart, { passive: true });
    return () => window.removeEventListener('touchstart', onMultiTouchStart);
  }, [isDrawMode, isHandPanning, activeTool]);

  // Live drawing states
  const [draftPoints, setDraftPoints] = useState<NormalizedPoint[] | null>(null);
  const [draftBox, setDraftBox] = useState<{ start: NormalizedPoint; current: NormalizedPoint } | null>(null);
  const [smartStrokes, setSmartStrokes] = useState<DraftHandwritingStroke[]>([]);
  const [isConvertingHandwriting, setIsConvertingHandwriting] = useState(false);
  const smartStrokesRef = useRef<DraftHandwritingStroke[]>([]);
  const smartTimerRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);
  const activeTouchPointersRef = useRef<Set<number>>(new Set());
  const lastTapRef = useRef<{ time: number; cx: number; cy: number } | null>(null);
  const pendingTapRef = useRef<{ cx: number; cy: number; relX: number } | null>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 860
  );

  // Derive exact CSS dimensions synchronously from zoom + viewportWidth + pageAspect
  // so scroll-anchoring during zoom NEVER measures stale pre-render heights!
  const horizontalGutter = viewportWidth < 640 ? 8 : 16;
  const syncedContainerMax = Math.max(260, Math.min(viewportWidth - horizontalGutter, maxBaseWidth));
  const dimensions = {
    width: Math.max(1, Math.round(syncedContainerMax * zoom)),
    height: Math.max(1, Math.round(syncedContainerMax * zoom * pageAspect)),
  };

  useEffect(() => {
    smartStrokesRef.current = smartStrokes;
  }, [smartStrokes]);

  const clearSmartTimer = () => {
    if (smartTimerRef.current !== null) {
      window.clearTimeout(smartTimerRef.current);
      smartTimerRef.current = null;
    }
  };

  useEffect(() => {
    if (!isDrawMode || activeTool !== 'smart-write') {
      clearSmartTimer();
    }
    return () => {
      clearSmartTimer();
    };
  }, [isDrawMode, activeTool]);

  const handleConvertSmartStrokes = async (strokesOverride?: DraftHandwritingStroke[]) => {
    clearSmartTimer();
    const list = strokesOverride ?? smartStrokesRef.current;
    if (list.length === 0 || isConvertingHandwriting) return;

    setIsConvertingHandwriting(true);
    try {
      const result = await recognizeHandwritingStrokes(
        list,
        dimensions.width,
        dimensions.height,
        subjectHint
      );
      if (result.text.trim()) {
        const cleaned = result.text.trim();
        setSmartStrokes([]);
        smartStrokesRef.current = [];
        onAddNote({
          id: createSyncId('note'),
          kind: 'textbox',
          x: Math.min(0.8, Math.max(0.02, result.bbox.x)),
          y: Math.min(0.88, Math.max(0.02, result.bbox.y)),
          text: cleaned,
          color: strokeColor,
        });
        onStatusNotice?.(`"${cleaned}" olarak düzeltildi.`);
      } else {
        onStatusNotice?.('Yazı okunamadı; tekrar deneyebilir veya çizim olarak tutabilirsiniz.');
      }
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : 'El yazısı düzeltilemedi. İnternet bağlantınızı kontrol edip tekrar deneyin.';
      onStatusNotice?.(msg);
    } finally {
      setIsConvertingHandwriting(false);
    }
  };

  const handleKeepSmartStrokesAsPen = () => {
    clearSmartTimer();
    const list = smartStrokesRef.current;
    for (const s of list) {
      if (s.points.length >= 2) {
        onAddStroke({
          id: createSyncId('stk'),
          tool: 'pen',
          color: strokeColor,
          width: 0.0045,
          opacity: 0.95,
          points: s.points,
        });
      }
    }
    setSmartStrokes([]);
    smartStrokesRef.current = [];
    onStatusNotice?.('El yazısı çizim olarak kaydedildi.');
  };

  const handleCancelSmartStrokes = () => {
    clearSmartTimer();
    setSmartStrokes([]);
    smartStrokesRef.current = [];
  };

  useEffect(() => {
    let timer: number | undefined;
    const onResize = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const nextW = window.innerWidth;
        // Ignore mobile address-bar show/hide height-only resizes so scrolling never flashes/blanks pages!
        setViewportWidth((prev) => (prev === nextW ? prev : nextW));
      }, 150);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  // Release GPU canvas backing store ONLY when this page actually unmounts (leaves the scroll window)
  useEffect(() => {
    return () => {
      const c = canvasRef.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let queueHandle: { promise: Promise<() => void>; cancel: () => void } | null = null;
    let releaseSlot: (() => void) | null = null;

    const renderPage = async (attempt = 0): Promise<void> => {
      setRenderError(null);
      if (!hasRenderedOnceRef.current) {
        setRendering(true);
      }

      queueHandle = acquirePdfRenderSlot(renderPriorityRef.current);
      try {
        releaseSlot = await queueHandle.promise;
        if (cancelled) {
          releaseSlot();
          releaseSlot = null;
          return;
        }

        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;

        const autoCorrection = await getAutoUprightCorrection(pdfDoc, pageNumber);
        if (cancelled) return;
        const effectiveRotation = computeEffectivePageRotation(page.rotate, rotation + autoCorrection);
        setAppliedRotation((prev) => (prev === effectiveRotation ? prev : effectiveRotation));

        const baseViewport = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const actualAspect = baseViewport.width > 0 ? baseViewport.height / baseViewport.width : 1.414;
        setPageAspect((prev) => (Math.abs(prev - actualAspect) > 0.002 ? actualAspect : prev));
        const gutter = viewportWidth < 640 ? 8 : 16;
        const containerMax = Math.max(260, Math.min(viewportWidth - gutter, maxBaseWidth));
        const fitScale = (containerMax / Math.max(1, baseViewport.width)) * zoom;
        const viewport = page.getViewport({ scale: fitScale, rotation: effectiveRotation });
        const cssW = Math.max(1, Math.round(viewport.width));
        const cssH = Math.max(1, Math.round(viewport.height));

        const maxCanvasPixels = viewportWidth < 768 ? 2_200_000 : 4_200_000;
        const safeDpr = computeSafeCanvasDpr(cssW, cssH, window.devicePixelRatio || 1, maxCanvasPixels);
        const hiDpiViewport = page.getViewport({
          scale: fitScale * safeDpr,
          rotation: effectiveRotation,
        });
        const pixelW = Math.max(1, Math.ceil(hiDpiViewport.width));
        const pixelH = Math.max(1, Math.ceil(hiDpiViewport.height));

        const targetCanvas = canvasRef.current;
        if (!targetCanvas || cancelled) return;

        // If already rendered once (e.g. zoom/resize), draw to an offscreen scratch canvas first
        // so the visible page NEVER flashes blank white while re-rendering!
        const useDoubleBuffer = hasRenderedOnceRef.current;
        const drawCanvas = useDoubleBuffer ? document.createElement('canvas') : targetCanvas;
        drawCanvas.width = pixelW;
        drawCanvas.height = pixelH;

        const ctx = drawCanvas.getContext('2d', { alpha: false });
        if (!ctx) {
          if (!cancelled) {
            setRendering(false);
            setRenderError('Canvas bağlamı başlatılamadı.');
          }
          return;
        }

        // Always paint crisp paper background first so transparent PDFs/scans render cleanly
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, pixelW, pixelH);

        renderTask = page.render({
          canvas: drawCanvas,
          canvasContext: ctx,
          viewport: hiDpiViewport,
        }) as unknown as { cancel: () => void; promise: Promise<void> };

        await renderTask.promise;
        if (cancelled) {
          if (useDoubleBuffer) {
            drawCanvas.width = 0;
            drawCanvas.height = 0;
          }
          return;
        }

        if (useDoubleBuffer && canvasRef.current) {
          const liveCanvas = canvasRef.current;
          liveCanvas.width = pixelW;
          liveCanvas.height = pixelH;
          const liveCtx = liveCanvas.getContext('2d', { alpha: false });
          if (liveCtx) {
            liveCtx.drawImage(drawCanvas, 0, 0);
          }
          drawCanvas.width = 0;
          drawCanvas.height = 0;
        }

        hasRenderedOnceRef.current = true;
        setRendering(false);
        setRenderError(null);
      } catch (err) {
        const errName = (err as { name?: string })?.name;
        if (cancelled) return;
        if (attempt < 1) {
          // Transient cancellation or decoder warmup — retry once automatically so pages never stick white!
          if (releaseSlot) {
            releaseSlot();
            releaseSlot = null;
          }
          await new Promise((r) => window.setTimeout(r, 220));
          if (!cancelled) {
            await renderPage(attempt + 1);
          }
          return;
        }
        if (errName !== 'RenderingCancelledException') {
          console.error(`PDF sayfa ${pageNumber} çizim hatası:`, err);
        }
        setRendering(false);
        setRenderError('Bu sayfa çizilemedi.');
      } finally {
        if (releaseSlot) {
          releaseSlot();
          releaseSlot = null;
        }
      }
    };

    void renderPage(0);

    return () => {
      cancelled = true;
      queueHandle?.cancel();
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
      if (releaseSlot) {
        releaseSlot();
        releaseSlot = null;
      }
    };
  }, [pdfDoc, pageNumber, zoom, rotation, maxBaseWidth, viewportWidth, retryTick]);

  // Auto-detect clickable A-E choice hotspots ONLY AFTER the visual page canvas finishes rendering
  useEffect(() => {
    let cancelled = false;
    if (!activeTest || isAnswerKeyPage || rendering) {
      if (!activeTest || isAnswerKeyPage) {
        setDetectedHotspots([]);
      }
      return;
    }
    const run = async () => {
      try {
        const list = await extractPageOptionHotspots(pdfDoc, pageNumber, rotation, {
          start: activeTest.startQuestion,
          end: activeTest.endQuestion,
        });
        if (!cancelled) {
          setDetectedHotspots(list);
        }
      } catch {
        if (!cancelled) setDetectedHotspots([]);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [
    pdfDoc,
    pageNumber,
    rotation,
    rendering,
    activeTest?.id,
    activeTest?.startQuestion,
    activeTest?.endQuestion,
    isAnswerKeyPage,
  ]);

  const getNormalizedFromEvent = (e: React.PointerEvent<HTMLDivElement>): NormalizedPoint => {
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return normalizePoint(e.clientX - rect.left, e.clientY - rect.top, rect.width, rect.height);
  };

  const effectiveHandPanning = isHandPanning || activeTool === 'pan';
  const canDraw = isDrawMode && !effectiveHandPanning;

  const startDraggingAnnotation = (
    ref: SelectableAnnotationRef,
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const pt = getNormalizedFromEvent(e as unknown as React.PointerEvent<HTMLDivElement>);
    setSelectedRef(ref);
    setLiveDragDelta({ dx: 0, dy: 0 });
    moveDragRef.current = {
      ref,
      startPt: pt,
      moved: false,
      pointerId: e.pointerId,
    };
    try {
      overlayRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture fails
    }
  };

  const commitDragTranslation = (ref: SelectableAnnotationRef, dx: number, dy: number) => {
    if (Math.hypot(dx, dy) < 0.002) return;
    onPushUndoSnapshot();
    if (ref.type === 'stroke') {
      const target = strokes.find((s) => s.id === ref.id);
      if (target) onUpdateStroke(translateStroke(target, dx, dy));
    } else if (ref.type === 'shape') {
      const target = shapes.find((s) => s.id === ref.id);
      if (target) onUpdateShape(translateShape(target, dx, dy));
    } else if (ref.type === 'band') {
      const target = bands.find((b) => b.id === ref.id);
      if (target) onUpdateBand(translateRectBox(target, dx, dy));
    } else if (ref.type === 'note') {
      const target = notes.find((n) => n.id === ref.id);
      if (target) onUpdateNote(translatePointItem(target, dx, dy));
    } else if (ref.type === 'stamp') {
      const target = stamps.find((st) => st.id === ref.id);
      if (target) onUpdateStamp(translatePointItem(target, dx, dy));
    }
  };

  const handleDeleteSelected = () => {
    if (!selectedRef) return;
    if (selectedRef.type === 'stroke') onDeleteStroke(selectedRef.id);
    else if (selectedRef.type === 'shape') onDeleteShape(selectedRef.id);
    else if (selectedRef.type === 'band') onDeleteBand(selectedRef.id);
    else if (selectedRef.type === 'note') onDeleteNote(selectedRef.id);
    else if (selectedRef.type === 'stamp') onDeleteStamp(selectedRef.id);
    setSelectedRef(null);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Allow Hand/Pan tool, Space+Left-Click, or Middle-Click panning to bubble straight to the scroll container
    if (effectiveHandPanning || e.button === 1) {
      return;
    }

    if (!canDraw) {
      const rect = overlayRef.current?.getBoundingClientRect();
      if (rect) {
        const relX = (e.clientX - rect.left) / rect.width;
        pendingTapRef.current = { cx: e.clientX, cy: e.clientY, relX };
      }
      return;
    }

    e.preventDefault();
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.add(e.pointerId);
      if (activeTouchPointersRef.current.size >= 2) {
        // 2-finger pinch-to-zoom active: immediately cancel any in-progress stroke/drag
        isPointerDownRef.current = false;
        moveDragRef.current = null;
        setLiveDragDelta(null);
        setDraftPoints(null);
        setDraftBox(null);
        return;
      }
    }

    e.stopPropagation();
    const pt = getNormalizedFromEvent(e);

    if (activeTool === 'move') {
      const hit = hitTestPageAnnotation(pt.x, pt.y, strokes, shapes, bands, notes, stamps);
      if (hit) {
        startDraggingAnnotation(hit, e);
      } else {
        setSelectedRef(null);
      }
      return;
    }

    // Universal Şık İşaretle: works on EVERY page of EVERY PDF — with OR without an active test!
    if (activeTool === 'option-pick') {
      let nextQ = activeTest ? activeTest.startQuestion : 1;
      if (activeTest) {
        for (let q = activeTest.startQuestion; q <= activeTest.endQuestion; q++) {
          if (!testAnswers[String(q)]) {
            nextQ = q;
            break;
          }
        }
      }
      setManualPicker({ x: pt.x, y: pt.y, questionNumber: nextQ });
      return;
    }

    if (activeTool === 'pin' || activeTool === 'textbox') {
      const id = createSyncId('note');
      onAddNote({
        id,
        kind: activeTool,
        x: pt.x,
        y: pt.y,
        text: activeTool === 'textbox' ? 'Notunuzu yazın...' : '',
        color: strokeColor || (activeTool === 'pin' ? '#f59e0b' : '#1d4ed8'),
      });
      setOpenPinId(id);
      return;
    }

    if (activeTool === 'stamp') {
      const newId = createSyncId('stp');
      onAddStamp({
        id: newId,
        kind: stampKind,
        x: pt.x,
        y: pt.y,
        size: clampStampSize(stampSize),
      });
      setSelectedRef({ type: 'stamp', id: newId });
      return;
    }

    e.currentTarget.setPointerCapture(e.pointerId);
    isPointerDownRef.current = true;

    if (activeTool === 'eraser') {
      onEraseAtPoint(pt);
      return;
    }

    if (
      activeTool === 'band' ||
      activeTool === 'wrong-box' ||
      activeTool === 'snapshot' ||
      activeTool === 'shape'
    ) {
      setDraftBox({ start: pt, current: pt });
      return;
    }

    if (activeTool === 'smart-write') {
      clearSmartTimer();
      setDraftPoints([pt]);
      return;
    }

    setDraftPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' && activeTouchPointersRef.current.size >= 2) {
      return;
    }
    if (moveDragRef.current && moveDragRef.current.pointerId === e.pointerId) {
      e.preventDefault();
      const pt = getNormalizedFromEvent(e);
      const dx = pt.x - moveDragRef.current.startPt.x;
      const dy = pt.y - moveDragRef.current.startPt.y;
      if (Math.hypot(dx, dy) > 0.002) {
        moveDragRef.current.moved = true;
      }
      setLiveDragDelta({ dx, dy });
      return;
    }

    if (!canDraw || !isPointerDownRef.current) return;
    e.preventDefault();
    const pt = getNormalizedFromEvent(e);

    if (activeTool === 'eraser') {
      onEraseAtPoint(pt);
      return;
    }

    if (
      activeTool === 'band' ||
      activeTool === 'wrong-box' ||
      activeTool === 'snapshot' ||
      activeTool === 'shape'
    ) {
      setDraftBox((prev) => (prev ? { ...prev, current: pt } : null));
      return;
    }

    setDraftPoints((prev) => {
      if (!prev) return [pt];
      const last = prev[prev.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.0025) return prev;
      return [...prev, pt];
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch') {
      activeTouchPointersRef.current.delete(e.pointerId);
    }
    if (moveDragRef.current && moveDragRef.current.pointerId === e.pointerId) {
      const drag = moveDragRef.current;
      moveDragRef.current = null;
      const pt = getNormalizedFromEvent(e);
      const dx = pt.x - drag.startPt.x;
      const dy = pt.y - drag.startPt.y;
      setLiveDragDelta(null);
      if (overlayRef.current?.hasPointerCapture(e.pointerId)) {
        try {
          overlayRef.current.releasePointerCapture(e.pointerId);
        } catch {
          // ignore
        }
      }
      if (drag.moved) {
        commitDragTranslation(drag.ref, dx, dy);
      }
      return;
    }

    if (!canDraw) {
      const pending = pendingTapRef.current;
      pendingTapRef.current = null;
      if (pending && e.type === 'pointerup') {
        const moved = Math.hypot(e.clientX - pending.cx, e.clientY - pending.cy);
        if (moved <= 8) {
          const now = Date.now();
          if (
            lastTapRef.current &&
            now - lastTapRef.current.time < 300 &&
            Math.hypot(e.clientX - lastTapRef.current.cx, e.clientY - lastTapRef.current.cy) < 28
          ) {
            onDoubleTapColumn(pending.relX < 0.5 ? 'left' : 'right');
            lastTapRef.current = null;
          } else {
            lastTapRef.current = { time: now, cx: e.clientX, cy: e.clientY };
          }
        } else {
          lastTapRef.current = null;
        }
      } else {
        lastTapRef.current = null;
      }
      return;
    }
    if (!isPointerDownRef.current) return;
    isPointerDownRef.current = false;

    if (draftPoints && draftPoints.length >= 2 && (activeTool === 'highlighter' || activeTool === 'pen')) {
      const finalPoints = activeTool === 'pen' ? smoothStrokePoints(draftPoints) : draftPoints;
      const baseWidth = activeTool === 'highlighter' ? 0.024 : 0.0045;
      onAddStroke({
        id: createSyncId('stk'),
        tool: activeTool,
        color: strokeColor,
        width: Number((baseWidth * strokeWidthScale).toFixed(5)),
        opacity: activeTool === 'highlighter' ? 0.36 : 0.95,
        points: finalPoints,
      });
    } else if (draftPoints && draftPoints.length >= 2 && activeTool === 'smart-write') {
      const smoothed = smoothStrokePoints(draftPoints);
      const nextList = [...smartStrokesRef.current, { points: smoothed }];
      smartStrokesRef.current = nextList;
      setSmartStrokes(nextList);
      clearSmartTimer();
      smartTimerRef.current = window.setTimeout(() => {
        void handleConvertSmartStrokes(smartStrokesRef.current);
      }, 1500);
    }

    if (draftBox) {
      if (activeTool === 'shape') {
        const dist = Math.hypot(draftBox.current.x - draftBox.start.x, draftBox.current.y - draftBox.start.y);
        if (dist >= 0.015) {
          onAddShape({
            id: createSyncId('shp'),
            kind: shapeKind,
            x1: draftBox.start.x,
            y1: draftBox.start.y,
            x2: draftBox.current.x,
            y2: draftBox.current.y,
            color: strokeColor,
            width: Number((0.0042 * strokeWidthScale).toFixed(5)),
          });
        }
      } else if (activeTool === 'band' || activeTool === 'wrong-box' || activeTool === 'snapshot') {
        const rect = normalizeRect(
          draftBox.start.x * 1000,
          draftBox.start.y * 1000,
          draftBox.current.x * 1000,
          draftBox.current.y * 1000,
          1000,
          1000
        );
        if (rect.w >= 0.025 && rect.h >= 0.015) {
          if (activeTool === 'band') {
            onAddBand({
              id: createSyncId('bnd'),
              x: rect.x,
              y: rect.y,
              w: rect.w,
              h: rect.h,
              color: '#1e293b',
            });
          } else if (activeTool === 'wrong-box') {
            onWrongBoxSelected(rect);
          } else {
            onSnapshotSelected(rect);
          }
        }
      }
    }

    setDraftPoints(null);
    setDraftBox(null);
  };

  const pointsToSvgPath = (pts: NormalizedPoint[]): string => {
    if (pts.length === 0) return '';
    return pts
      .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${(p.x * 1000).toFixed(1)} ${(p.y * 1000).toFixed(1)}`)
      .join(' ');
  };

  const renderShapeSvg = (sh: ShapeAnnotation, isDraft = false) => {
    const x1 = sh.x1 * 1000;
    const y1 = sh.y1 * 1000;
    const x2 = sh.x2 * 1000;
    const y2 = sh.y2 * 1000;
    const minX = Math.min(x1, x2);
    const maxX = Math.max(x1, x2);
    const minY = Math.min(y1, y2);
    const maxY = Math.max(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const sw = Math.max(2, sh.width * 1000);
    const dash = isDraft ? '6 4' : sh.kind === 'dashed' ? '12 7' : undefined;

    if (sh.kind === 'rect') {
      return (
        <rect
          key={sh.id}
          x={minX}
          y={minY}
          width={w}
          height={h}
          fill="none"
          stroke={sh.color}
          strokeWidth={sw}
          strokeDasharray={dash}
          rx={4}
        />
      );
    }

    if (sh.kind === 'circle') {
      return (
        <ellipse
          key={sh.id}
          cx={cx}
          cy={cy}
          rx={Math.max(1, w / 2)}
          ry={Math.max(1, h / 2)}
          fill="none"
          stroke={sh.color}
          strokeWidth={sw}
          strokeDasharray={dash}
        />
      );
    }

    if (sh.kind === 'triangle') {
      const pts = `${cx},${minY} ${maxX},${maxY} ${minX},${maxY}`;
      return (
        <polygon
          key={sh.id}
          points={pts}
          fill="none"
          stroke={sh.color}
          strokeWidth={sw}
          strokeLinejoin="round"
          strokeDasharray={dash}
        />
      );
    }

    if (sh.kind === 'diamond') {
      const pts = `${cx},${minY} ${maxX},${cy} ${cx},${maxY} ${minX},${cy}`;
      return (
        <polygon
          key={sh.id}
          points={pts}
          fill="none"
          stroke={sh.color}
          strokeWidth={sw}
          strokeLinejoin="round"
          strokeDasharray={dash}
        />
      );
    }

    if (sh.kind === 'star') {
      const rx = Math.max(2, w / 2);
      const ry = Math.max(2, h / 2);
      const innerRx = rx * 0.42;
      const innerRy = ry * 0.42;
      const starPts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const radX = i % 2 === 0 ? rx : innerRx;
        const radY = i % 2 === 0 ? ry : innerRy;
        starPts.push(`${(cx + radX * Math.cos(angle)).toFixed(1)},${(cy + radY * Math.sin(angle)).toFixed(1)}`);
      }
      return (
        <polygon
          key={sh.id}
          points={starPts.join(' ')}
          fill="none"
          stroke={sh.color}
          strokeWidth={sw}
          strokeLinejoin="round"
          strokeDasharray={dash}
        />
      );
    }

    if (sh.kind === 'arrow' || sh.kind === 'double-arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = 18;
      const ax1 = x2 - headLen * Math.cos(angle - Math.PI / 6);
      const ay1 = y2 - headLen * Math.sin(angle - Math.PI / 6);
      const ax2 = x2 - headLen * Math.cos(angle + Math.PI / 6);
      const ay2 = y2 - headLen * Math.sin(angle + Math.PI / 6);

      const bx1 = x1 + headLen * Math.cos(angle - Math.PI / 6);
      const by1 = y1 + headLen * Math.sin(angle - Math.PI / 6);
      const bx2 = x1 + headLen * Math.cos(angle + Math.PI / 6);
      const by2 = y1 + headLen * Math.sin(angle + Math.PI / 6);

      return (
        <g key={sh.id} stroke={sh.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round">
          <line x1={x1} y1={y1} x2={x2} y2={y2} strokeDasharray={dash} />
          <polyline points={`${ax1},${ay1} ${x2},${y2} ${ax2},${ay2}`} fill="none" />
          {sh.kind === 'double-arrow' && (
            <polyline points={`${bx1},${by1} ${x1},${y1} ${bx2},${by2}`} fill="none" />
          )}
        </g>
      );
    }

    return (
      <line
        key={sh.id}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={sh.color}
        strokeWidth={sw}
        strokeLinecap="round"
        strokeDasharray={dash}
      />
    );
  };

  const toggleBandReveal = (bandId: string) => {
    if (canDraw && activeTool === 'eraser') {
      const target = bands.find((b) => b.id === bandId);
      if (target) {
        onEraseAtPoint({ x: target.x + target.w / 2, y: target.y + target.h / 2 });
      }
      return;
    }
    if (canDraw) return;
    setRevealedBandIds((prev) => ({ ...prev, [bandId]: !prev[bandId] }));
  };

  const draftRectPreview =
    draftBox && activeTool !== 'shape'
      ? normalizeRect(
          draftBox.start.x * 1000,
          draftBox.start.y * 1000,
          draftBox.current.x * 1000,
          draftBox.current.y * 1000,
          1000,
          1000
        )
      : null;

  // Apply live 60fps drag delta to whichever annotation is currently being moved
  const activeDragRef = liveDragDelta ? moveDragRef.current?.ref ?? null : null;
  const displayStrokes =
    activeDragRef?.type === 'stroke' && liveDragDelta
      ? strokes.map((s) =>
          s.id === activeDragRef.id ? translateStroke(s, liveDragDelta.dx, liveDragDelta.dy) : s
        )
      : strokes;
  const displayShapes =
    activeDragRef?.type === 'shape' && liveDragDelta
      ? shapes.map((sh) =>
          sh.id === activeDragRef.id ? translateShape(sh, liveDragDelta.dx, liveDragDelta.dy) : sh
        )
      : shapes;
  const displayBands =
    activeDragRef?.type === 'band' && liveDragDelta
      ? bands.map((b) =>
          b.id === activeDragRef.id ? translateRectBox(b, liveDragDelta.dx, liveDragDelta.dy) : b
        )
      : bands;
  const displayNotes =
    activeDragRef?.type === 'note' && liveDragDelta
      ? notes.map((n) =>
          n.id === activeDragRef.id ? translatePointItem(n, liveDragDelta.dx, liveDragDelta.dy) : n
        )
      : notes;
  const displayStamps =
    activeDragRef?.type === 'stamp' && liveDragDelta
      ? stamps.map((st) =>
          st.id === activeDragRef.id ? translatePointItem(st, liveDragDelta.dx, liveDragDelta.dy) : st
        )
      : stamps;

  // Compute bounding anchor for floating mini action bar (resize stamp / delete selected)
  const selectedBounds = (() => {
    if (!selectedRef) return null;
    if (selectedRef.type === 'stamp') {
      const st = displayStamps.find((item) => item.id === selectedRef.id);
      if (!st) return null;
      return { x: st.x, y: st.y, stamp: st };
    }
    if (selectedRef.type === 'note') {
      const n = displayNotes.find((item) => item.id === selectedRef.id);
      if (!n) return null;
      return { x: n.x, y: n.y, stamp: null };
    }
    if (selectedRef.type === 'band') {
      const b = displayBands.find((item) => item.id === selectedRef.id);
      if (!b) return null;
      return { x: b.x + b.w / 2, y: b.y, stamp: null };
    }
    if (selectedRef.type === 'shape') {
      const sh = displayShapes.find((item) => item.id === selectedRef.id);
      if (!sh) return null;
      return { x: (sh.x1 + sh.x2) / 2, y: Math.min(sh.y1, sh.y2), stamp: null };
    }
    if (selectedRef.type === 'stroke') {
      const s = displayStrokes.find((item) => item.id === selectedRef.id);
      if (!s || s.points.length === 0) return null;
      const box = computeStrokesBoundingBox([{ points: s.points }]);
      if (!box) return null;
      return { x: box.x + box.w / 2, y: box.y, stamp: null };
    }
    return null;
  })();

  return (
    <div
      data-testid={`pdf-page-${pageNumber}`}
      data-effective-rotation={appliedRotation}
      className="relative mx-auto shrink-0 overflow-visible rounded-lg border border-slate-300 bg-white shadow-sm dark:border-slate-700"
      style={{ width: dimensions.width, height: dimensions.height }}
    >
      <canvas
        ref={canvasRef}
        className={`block h-full w-full select-none rounded-lg ${FILTER_CLASSES[colorFilter]}`}
      />

      {rendering && (
        <div className="absolute inset-0 flex items-center justify-center rounded-lg bg-slate-100/80 dark:bg-slate-900/80">
          <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 dark:text-slate-300">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            Sayfa {pageNumber} hazırlanıyor...
          </span>
        </div>
      )}

      {!rendering && renderError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 rounded-lg bg-white/95 p-4 text-center dark:bg-slate-900/95">
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
            Sayfa {pageNumber} yüklenemedi.
          </span>
          <button
            type="button"
            onClick={() => {
              hasRenderedOnceRef.current = false;
              setRetryTick((t) => t + 1);
            }}
            className="inline-flex h-8 items-center rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"
          >
            Tekrar Dene
          </button>
        </div>
      )}

      {/* Normalized 0-1 SVG Layer for Strokes & Shapes */}
      <svg
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        {displayStrokes.map((s) => {
          const isSelected = selectedRef?.type === 'stroke' && selectedRef.id === s.id;
          return (
            <g key={s.id}>
              {isSelected && (
                <path
                  d={pointsToSvgPath(s.points)}
                  fill="none"
                  stroke="#2563eb"
                  strokeOpacity={0.35}
                  strokeWidth={s.width * 1000 + 10}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <path
                d={pointsToSvgPath(s.points)}
                fill="none"
                stroke={s.color}
                strokeOpacity={s.opacity}
                strokeWidth={s.width * 1000}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </g>
          );
        })}
        {draftPoints &&
          draftPoints.length > 1 &&
          (activeTool === 'highlighter' || activeTool === 'pen' || activeTool === 'smart-write') && (
            <path
              d={pointsToSvgPath(draftPoints)}
              fill="none"
              stroke={activeTool === 'smart-write' ? '#1d4ed8' : strokeColor}
              strokeOpacity={activeTool === 'highlighter' ? 0.36 : 0.95}
              strokeWidth={
                (activeTool === 'highlighter' ? 0.024 : 0.0048) * strokeWidthScale * 1000
              }
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

        {smartStrokes.map((s, idx) => (
          <path
            key={`smart_${idx}`}
            d={pointsToSvgPath(s.points)}
            fill="none"
            stroke="#1d4ed8"
            strokeOpacity={isConvertingHandwriting ? 0.45 : 0.9}
            strokeWidth={4.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ))}

        {displayShapes.map((sh) => {
          const isSelected = selectedRef?.type === 'shape' && selectedRef.id === sh.id;
          const minX = Math.min(sh.x1, sh.x2) * 1000;
          const minY = Math.min(sh.y1, sh.y2) * 1000;
          const w = Math.abs(sh.x2 - sh.x1) * 1000;
          const h = Math.abs(sh.y2 - sh.y1) * 1000;
          return (
            <g key={sh.id}>
              {renderShapeSvg(sh)}
              {isSelected && (
                <rect
                  x={minX - 6}
                  y={minY - 6}
                  width={Math.max(12, w + 12)}
                  height={Math.max(12, h + 12)}
                  fill="none"
                  stroke="#2563eb"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                  rx={4}
                />
              )}
            </g>
          );
        })}
        {draftBox &&
          activeTool === 'shape' &&
          renderShapeSvg(
            {
              id: 'draft_shape',
              kind: shapeKind,
              x1: draftBox.start.x,
              y1: draftBox.start.y,
              x2: draftBox.current.x,
              y2: draftBox.current.y,
              color: strokeColor,
              width: 0.0042 * strokeWidthScale,
            },
            true
          )}
      </svg>

      {/* Interactive Pointer Layer */}
      <div
        ref={overlayRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`absolute inset-0 ${
          effectiveHandPanning
            ? 'cursor-grab active:cursor-grabbing'
            : canDraw
            ? activeTool === 'move'
              ? 'cursor-move touch-none'
              : 'cursor-crosshair touch-none'
            : 'cursor-grab active:cursor-grabbing'
        }`}
      >
        {/* Floating Mini Selection Bar (Move / Resize Stamp / Delete Selected) */}
        {selectedBounds && canDraw && (
          <div
            data-testid="selected-annotation-bar"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute z-30 flex -translate-x-1/2 -translate-y-full items-center gap-1 rounded-xl border border-blue-200 bg-white/95 px-2 py-1 shadow-lg backdrop-blur-sm dark:border-blue-800 dark:bg-slate-900/95"
            style={{
              left: `${Math.min(86, Math.max(14, selectedBounds.x * 100))}%`,
              top: `${Math.max(8, selectedBounds.y * 100 - 3)}%`,
            }}
          >
            {selectedBounds.stamp && (
              <>
                <button
                  type="button"
                  aria-label="Seçili damgayı küçült"
                  onClick={() => {
                    const st = selectedBounds.stamp!;
                    onPushUndoSnapshot();
                    onUpdateStamp({
                      ...st,
                      size: clampStampSize((st.size ?? 1) - 0.25),
                    });
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Minus className="h-3 w-3" />
                </button>
                <span className="px-1 font-mono text-[10px] font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                  %{Math.round(clampStampSize(selectedBounds.stamp.size ?? 1) * 100)}
                </span>
                <button
                  type="button"
                  aria-label="Seçili damgayı büyüt"
                  onClick={() => {
                    const st = selectedBounds.stamp!;
                    onPushUndoSnapshot();
                    onUpdateStamp({
                      ...st,
                      size: clampStampSize((st.size ?? 1) + 0.25),
                    });
                  }}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Plus className="h-3 w-3" />
                </button>
                <span className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-700" />
              </>
            )}
            <button
              type="button"
              aria-label="Seçili öğeyi sil"
              onClick={handleDeleteSelected}
              className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/60"
            >
              <Trash2 className="h-3 w-3" />
              <span>Sil</span>
            </button>
            <button
              type="button"
              aria-label="Seçimi kapat"
              onClick={() => setSelectedRef(null)}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Smart Handwriting Live Bounding Box + Action Bar */}
        {smartStrokes.length > 0 && (() => {
          const smartBox = computeStrokesBoundingBox(smartStrokes);
          if (!smartBox) return null;
          const boxLeft = Math.max(0.01, smartBox.x - 0.012);
          const boxTop = Math.max(0.01, smartBox.y - 0.012);
          const boxW = Math.min(0.98 - boxLeft, Math.max(0.06, smartBox.w + 0.024));
          const boxH = Math.min(0.96 - boxTop, Math.max(0.04, smartBox.h + 0.024));
          const barTop = Math.min(0.91, boxTop + boxH + 0.012);
          const barLeft = Math.min(0.56, boxLeft);
          return (
            <>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute rounded-lg border-2 border-dashed border-blue-500/80 bg-blue-500/5"
                style={{
                  left: `${boxLeft * 100}%`,
                  top: `${boxTop * 100}%`,
                  width: `${boxW * 100}%`,
                  height: `${boxH * 100}%`,
                }}
              />
              <div
                data-testid="smart-write-bar"
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute z-30 flex items-center gap-1.5 rounded-xl border border-blue-200 bg-white/95 px-2 py-1 shadow-lg backdrop-blur-sm dark:border-blue-800 dark:bg-slate-900/95"
                style={{
                  left: `${barLeft * 100}%`,
                  top: `${barTop * 100}%`,
                }}
              >
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 whitespace-nowrap dark:text-blue-300">
                  {isConvertingHandwriting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Düzeltiliyor...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>Otomatik düzeltilecek</span>
                    </>
                  )}
                </span>
                <button
                  type="button"
                  disabled={isConvertingHandwriting}
                  onClick={() => void handleConvertSmartStrokes()}
                  className="inline-flex h-7 items-center rounded-lg bg-blue-700 px-2.5 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                >
                  Düzelt
                </button>
                <button
                  type="button"
                  disabled={isConvertingHandwriting}
                  onClick={handleKeepSmartStrokesAsPen}
                  title="Metne çevirmeden normal kalem çizimi olarak tut"
                  className="inline-flex h-7 items-center rounded-lg border border-slate-200 px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Çizim Tut
                </button>
                <button
                  type="button"
                  disabled={isConvertingHandwriting}
                  onClick={handleCancelSmartStrokes}
                  aria-label="El yazısını iptal et"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/50"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </>
          );
        })()}

        {/* Draft Box Preview for Band / Wrong Question / Snapshot */}
        {draftRectPreview && (
          <div
            className={`pointer-events-none absolute rounded-md border-2 ${
              activeTool === 'wrong-box'
                ? 'border-red-600 bg-red-500/15'
                : activeTool === 'snapshot'
                ? 'border-blue-600 bg-blue-500/15 border-dashed'
                : 'border-slate-900 bg-slate-900/75'
            }`}
            style={{
              left: `${draftRectPreview.x * 100}%`,
              top: `${draftRectPreview.y * 100}%`,
              width: `${draftRectPreview.w * 100}%`,
              height: `${draftRectPreview.h * 100}%`,
            }}
          />
        )}

        {/* Resizable & Movable Exam Stamps (✓, ✗, ?, ★, !, ♥, and standalone A–E choice badges) */}
        {displayStamps.map((st) => {
          const scale = clampStampSize(st.size ?? 1);
          const diameter = Math.round(28 * scale);
          const iconPx = Math.round(16 * scale);
          const isSelected = selectedRef?.type === 'stamp' && selectedRef.id === st.id;

          const styleMap: Record<
            StampKind,
            { bg: string; label: string; icon: React.ReactNode }
          > = {
            check: {
              bg: 'bg-emerald-600 text-white border-emerald-700',
              label: 'Doğru / Çözüldü damgası',
              icon: <Check style={{ width: iconPx, height: iconPx }} strokeWidth={2.75} />,
            },
            cross: {
              bg: 'bg-red-600 text-white border-red-700',
              label: 'Yanlış damgası',
              icon: <X style={{ width: iconPx, height: iconPx }} strokeWidth={2.75} />,
            },
            question: {
              bg: 'bg-amber-500 text-white border-amber-600',
              label: 'Tekrar et damgası',
              icon: <HelpCircle style={{ width: iconPx, height: iconPx }} strokeWidth={2.5} />,
            },
            star: {
              bg: 'bg-blue-700 text-white border-blue-800',
              label: 'Önemli damgası',
              icon: <Star style={{ width: iconPx, height: iconPx }} className="fill-current" />,
            },
            alert: {
              bg: 'bg-orange-600 text-white border-orange-700',
              label: 'Dikkat damgası',
              icon: <AlertTriangle style={{ width: iconPx, height: iconPx }} strokeWidth={2.5} />,
            },
            heart: {
              bg: 'bg-pink-600 text-white border-pink-700',
              label: 'Favori damgası',
              icon: <Heart style={{ width: iconPx, height: iconPx }} className="fill-current" />,
            },
            choice: {
              bg: 'bg-blue-700 text-white border-blue-800',
              label: `Şık işareti ${st.label || ''}`,
              icon: (
                <span
                  className="font-mono font-bold leading-none"
                  style={{ fontSize: `${Math.max(10, Math.round(12 * scale))}px` }}
                >
                  {st.label || 'A'}
                </span>
              ),
            },
          };
          const cfg = styleMap[st.kind] ?? styleMap.check;
          const stampInteractive =
            !isHandPanning && (!canDraw || activeTool === 'eraser' || activeTool === 'move' || activeTool === 'stamp');
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`pdf-stamp-${st.id}`}
              aria-label={cfg.label}
              onPointerDown={(e) => {
                if (canDraw && (activeTool === 'move' || activeTool === 'stamp')) {
                  startDraggingAnnotation({ type: 'stamp', id: st.id }, e);
                }
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (canDraw && activeTool === 'eraser') {
                  onDeleteStamp(st.id);
                } else if (canDraw && (activeTool === 'move' || activeTool === 'stamp')) {
                  setSelectedRef({ type: 'stamp', id: st.id });
                }
              }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full border shadow-sm transition-shadow ${
                cfg.bg
              } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-2' : ''}`}
              style={{
                left: `${st.x * 100}%`,
                top: `${st.y * 100}%`,
                width: `${diameter}px`,
                height: `${diameter}px`,
                backgroundColor: st.kind === 'choice' && st.color ? st.color : undefined,
                borderColor: st.kind === 'choice' && st.color ? st.color : undefined,
                pointerEvents: stampInteractive ? 'auto' : 'none',
                cursor: canDraw && (activeTool === 'move' || activeTool === 'stamp') ? 'move' : 'pointer',
              }}
            >
              {cfg.icon}
            </button>
          );
        })}

        {/* Pinned Sticky Notes & Inline Text Boxes (always draggable via grip handle or Taşı tool!) */}
        {displayNotes.map((n) => {
          const isOpen = openPinId === n.id;
          const isSelected = selectedRef?.type === 'note' && selectedRef.id === n.id;
          if (n.kind === 'textbox') {
            const lineCount = Math.max(
              1,
              Math.min(5, Math.max(n.text.split('\n').length, Math.ceil(n.text.length / 26)))
            );
            const interactive =
              !isHandPanning &&
              (!canDraw || activeTool === 'eraser' || activeTool === 'move' || activeTool === 'textbox' || isOpen);
            return (
              <div
                key={n.id}
                data-testid="pdf-textbox-note"
                onPointerDown={(e) => {
                  if (canDraw && activeTool === 'move') {
                    startDraggingAnnotation({ type: 'note', id: n.id }, e);
                    return;
                  }
                  e.stopPropagation();
                }}
                className={`absolute z-10 min-w-[126px] max-w-[290px] rounded-lg border bg-white/95 px-1.5 py-1.5 shadow-sm dark:bg-slate-900/95 ${
                  isSelected
                    ? 'border-blue-600 ring-2 ring-blue-500/40'
                    : 'border-blue-300/90 dark:border-blue-700'
                }`}
                style={{
                  left: `${Math.min(82, n.x * 100)}%`,
                  top: `${Math.min(88, n.y * 100)}%`,
                  pointerEvents: interactive ? 'auto' : 'none',
                }}
              >
                <div className="flex items-start gap-1">
                  <button
                    type="button"
                    aria-label="Metin kutusunu taşı"
                    title="Tut ve istediğin yere sürükle"
                    onPointerDown={(e) => startDraggingAnnotation({ type: 'note', id: n.id }, e)}
                    className="mt-0.5 inline-flex h-5 w-4 shrink-0 cursor-move items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <GripVertical className="h-3.5 w-3.5" />
                  </button>
                  <textarea
                    rows={lineCount}
                    aria-label="Sayfa üstü metin kutusu"
                    value={n.text}
                    onChange={(e) => onUpdateNote({ ...n, text: e.target.value })}
                    className="w-full resize-none bg-transparent text-xs font-semibold leading-snug text-slate-900 focus:outline-none dark:text-slate-100"
                    style={{
                      color: n.color && n.color !== '#0f172a' ? n.color : undefined,
                    }}
                  />
                  <button
                    type="button"
                    aria-label="Metin kutusunu sil"
                    onClick={() => onDeleteNote(n.id)}
                    className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/60"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={n.id}
              onPointerDown={(e) => {
                if (canDraw && activeTool === 'move') {
                  startDraggingAnnotation({ type: 'note', id: n.id }, e);
                  return;
                }
                e.stopPropagation();
              }}
              className="absolute z-10"
              style={{
                left: `${n.x * 100}%`,
                top: `${n.y * 100}%`,
                pointerEvents:
                  !isHandPanning && (!canDraw || activeTool === 'eraser' || activeTool === 'move' || isOpen)
                    ? 'auto'
                    : 'none',
              }}
            >
              <button
                type="button"
                aria-label="Yapışkan notu aç veya kapat"
                onClick={(e) => {
                  e.stopPropagation();
                  if (canDraw && activeTool === 'eraser') {
                    onDeleteNote(n.id);
                    return;
                  }
                  if (canDraw && activeTool === 'move') {
                    setSelectedRef({ type: 'note', id: n.id });
                    return;
                  }
                  setOpenPinId(isOpen ? null : n.id);
                }}
                className={`flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-amber-500 bg-amber-400 text-amber-950 shadow-md hover:bg-amber-300 ${
                  isSelected ? 'ring-2 ring-blue-500 ring-offset-2' : ''
                }`}
              >
                <MessageSquare className="h-4 w-4" />
              </button>

              {isOpen && (
                <div className="absolute left-3 top-3 z-20 w-60 rounded-xl border border-amber-300 bg-amber-50 p-3 shadow-xl dark:border-amber-700 dark:bg-slate-900">
                  <div className="mb-1.5 flex items-center justify-between">
                    <button
                      type="button"
                      aria-label="İğneli notu taşı"
                      title="Tut ve sürükle"
                      onPointerDown={(e) => startDraggingAnnotation({ type: 'note', id: n.id }, e)}
                      className="inline-flex cursor-move items-center gap-1 text-[11px] font-semibold text-amber-900 dark:text-amber-300"
                    >
                      <GripVertical className="h-3.5 w-3.5 opacity-70" />
                      <span>İğneli Not</span>
                    </button>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="İğneli notu sil"
                        onClick={() => {
                          onDeleteNote(n.id);
                          setOpenPinId(null);
                        }}
                        className="rounded p-1 text-slate-500 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-950"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        aria-label="İğneli not penceresini kapat"
                        onClick={() => setOpenPinId(null)}
                        className="rounded p-1 text-slate-500 hover:bg-amber-200/70 dark:hover:bg-slate-800"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    autoFocus
                    aria-label="İğneli not içeriği"
                    placeholder="Kısa not yaz..."
                    value={n.text}
                    onChange={(e) => onUpdateNote({ ...n, text: e.target.value })}
                    className="w-full rounded-lg border border-amber-200 bg-white p-2 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* Occlusion Bands (Kapatma Bandı) */}
        {displayBands.map((band) => {
          const isRevealed = Boolean(revealedBandIds[band.id]);
          const isSelected = selectedRef?.type === 'band' && selectedRef.id === band.id;
          return (
            <button
              key={band.id}
              type="button"
              onPointerDown={(e) => {
                if (canDraw && activeTool === 'move') {
                  startDraggingAnnotation({ type: 'band', id: band.id }, e);
                  return;
                }
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (canDraw && activeTool === 'move') {
                  setSelectedRef({ type: 'band', id: band.id });
                  return;
                }
                toggleBandReveal(band.id);
              }}
              aria-label={isRevealed ? 'Kapatma bandını tekrar kapat' : 'Kapatma bandını aç'}
              aria-pressed={isRevealed}
              className={`absolute flex items-center justify-center rounded-md border transition-opacity ${
                isRevealed
                  ? 'border-dashed border-blue-600 bg-blue-500/10 text-blue-800 hover:bg-blue-500/20'
                  : 'border-slate-700 bg-slate-900/95 text-slate-100 hover:bg-slate-800'
              } ${isSelected ? 'ring-2 ring-blue-500 ring-offset-1' : ''}`}
              style={{
                left: `${band.x * 100}%`,
                top: `${band.y * 100}%`,
                width: `${band.w * 100}%`,
                height: `${band.h * 100}%`,
                pointerEvents:
                  !isHandPanning && (!canDraw || activeTool === 'eraser' || activeTool === 'move')
                    ? 'auto'
                    : 'none',
                cursor: canDraw && activeTool === 'move' ? 'move' : 'pointer',
              }}
            >
              <span className="flex items-center gap-1.5 px-2 text-xs font-medium truncate">
                {isRevealed ? <EyeOff className="h-3.5 w-3.5 shrink-0" /> : <Eye className="h-3.5 w-3.5 shrink-0" />}
                <span className="truncate">
                  {isRevealed ? 'Gizle' : band.label || 'Görmek için dokun'}
                </span>
              </span>
            </button>
          );
        })}

        {/* Auto-Detected Clickable A-E Choice Hotspots (direct on-PDF solving even with Test panel closed!) */}
        {activeTest &&
          onToggleTestAnswer &&
          !isAnswerKeyPage &&
          detectedHotspots.map((h) => {
            const isSelected = testAnswers[String(h.questionNumber)] === h.option;
            const hotspotInteractive = !isHandPanning && (!canDraw || activeTool === 'option-pick');
            return (
              <button
                key={h.id}
                type="button"
                aria-label={`PDF Soru ${h.questionNumber} şık ${h.option}`}
                aria-pressed={isSelected}
                title={`Soru ${h.questionNumber} · ${h.option} şıkkını işaretle`}
                onPointerDown={(e) => {
                  if (!hotspotInteractive) return;
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  if (!hotspotInteractive) return;
                  e.stopPropagation();
                  onToggleTestAnswer(h.questionNumber, h.option);
                }}
                className={`absolute flex items-center justify-end rounded-lg transition-all ${
                  isSelected
                    ? 'border-2 border-blue-600 bg-blue-600/14 shadow-xs'
                    : 'border border-transparent hover:border-blue-500/50 hover:bg-blue-500/10'
                }`}
                style={{
                  left: `${h.x * 100}%`,
                  top: `${h.y * 100}%`,
                  width: `${h.w * 100}%`,
                  height: `${h.h * 100}%`,
                  pointerEvents: hotspotInteractive ? 'auto' : 'none',
                  cursor: hotspotInteractive ? 'pointer' : 'default',
                }}
              >
                {isSelected && (
                  <span className="pointer-events-none absolute -right-2 -top-2 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white shadow-sm ring-2 ring-white dark:ring-slate-900">
                    <Check className="h-2.5 w-2.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}

        {/* Manual Scanned-PDF Option Marks placed via "Şık İşaretle" tool */}
        {activeTest &&
          onToggleTestAnswer &&
          Object.entries(manualOptionMarks)
            .filter(([, mark]) => mark.page === pageNumber)
            .map(([qKey, mark]) => {
              const qNum = Number(qKey);
              const currentAns = testAnswers[qKey];
              if (!currentAns || currentAns !== mark.option) return null;
              return (
                <button
                  key={`manual-mark-${qKey}`}
                  type="button"
                  aria-label={`Soru ${qNum} işareti ${mark.option} (kaldırmak için tıkla)`}
                  title={`Soru ${qNum}: ${mark.option} — Kaldırmak için tıklayın`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleTestAnswer(qNum, mark.option);
                  }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 inline-flex h-7 min-w-[28px] items-center justify-center gap-0.5 rounded-full border-2 border-blue-700 bg-blue-600/90 px-1.5 font-mono text-[11px] font-bold text-white shadow-md hover:bg-blue-700"
                  style={{
                    left: `${mark.x * 100}%`,
                    top: `${mark.y * 100}%`,
                    pointerEvents: !isHandPanning ? 'auto' : 'none',
                  }}
                >
                  <span className="opacity-80">{qNum}</span>
                  <span>{mark.option}</span>
                </button>
              );
            })}

        {/* Universal Floating Choice Picker Bubble ("Şık İşaretle" works EVERYWHERE, with or without a test!) */}
        {manualPicker && (
          <div
            role="dialog"
            aria-label="Hızlı şık işaretleme"
            data-testid="universal-option-picker"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="absolute z-30 -translate-x-1/2 -translate-y-full rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-2xl backdrop-blur-md dark:border-slate-700 dark:bg-slate-900/95"
            style={{
              left: `${Math.min(82, Math.max(18, manualPicker.x * 100))}%`,
              top: `${Math.max(14, manualPicker.y * 100 - 2)}%`,
            }}
          >
            <div className="mb-1.5 flex items-center justify-between gap-2">
              {activeTest ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Önceki soru"
                    onClick={() =>
                      setManualPicker((p) =>
                        p
                          ? {
                              ...p,
                              questionNumber: Math.max(activeTest.startQuestion, p.questionNumber - 1),
                            }
                          : null
                      )
                    }
                    className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="px-1 font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-white">
                    Soru {manualPicker.questionNumber}
                  </span>
                  <button
                    type="button"
                    aria-label="Sonraki soru"
                    onClick={() =>
                      setManualPicker((p) =>
                        p
                          ? {
                              ...p,
                              questionNumber: Math.min(activeTest.endQuestion, p.questionNumber + 1),
                            }
                          : null
                      )
                    }
                    className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <span className="px-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Şık İşaretle
                </span>
              )}
              <button
                type="button"
                aria-label="Seçiciyi kapat"
                onClick={() => setManualPicker(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex items-center gap-1">
              {CHOICE_OPTIONS.map((opt) => {
                const active = activeTest ? testAnswers[String(manualPicker.questionNumber)] === opt : false;
                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => {
                      if (activeTest && onToggleTestAnswer) {
                        onToggleTestAnswer(manualPicker.questionNumber, opt, {
                          page: pageNumber,
                          x: manualPicker.x,
                          y: manualPicker.y,
                        });
                      } else {
                        const id = createSyncId('stp');
                        onAddStamp({
                          id,
                          kind: 'choice',
                          label: opt,
                          color: strokeColor && strokeColor !== '#fde047' ? strokeColor : '#1d4ed8',
                          size: clampStampSize(stampSize),
                          x: manualPicker.x,
                          y: manualPicker.y,
                        });
                        onStatusNotice?.(`${opt} şıkkı sayfaya işaretlendi.`);
                      }
                      setManualPicker(null);
                    }}
                    className={`flex h-8 w-8 items-center justify-center rounded-full border text-xs font-bold transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-700 text-white'
                        : 'border-slate-300 bg-white text-slate-800 hover:border-blue-600 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                    }`}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export function eraseAnnotationAtPoint(
  strokes: StrokeAnnotation[],
  bands: OcclusionBand[],
  shapes: ShapeAnnotation[],
  notes: PinnedNote[],
  stamps: StampAnnotation[],
  pt: NormalizedPoint
): {
  nextStrokes: StrokeAnnotation[];
  nextBands: OcclusionBand[];
  nextShapes: ShapeAnnotation[];
  nextNotes: PinnedNote[];
  nextStamps: StampAnnotation[];
  changed: boolean;
} {
  const nextStrokes = strokes.filter((s) => !isPointNearStroke(pt.x, pt.y, s, 0.028));
  const nextBands = bands.filter(
    (b) => !(pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h)
  );
  const nextShapes = shapes.filter((sh) => !isPointNearShape(pt.x, pt.y, sh, 0.026));
  const nextNotes = notes.filter((n) => !isPointNearPinOrStamp(pt.x, pt.y, n, 0.036));
  const nextStamps = stamps.filter((st) => !isPointNearPinOrStamp(pt.x, pt.y, st, 0.034));

  const changed =
    nextStrokes.length !== strokes.length ||
    nextBands.length !== bands.length ||
    nextShapes.length !== shapes.length ||
    nextNotes.length !== notes.length ||
    nextStamps.length !== stamps.length;

  return { nextStrokes, nextBands, nextShapes, nextNotes, nextStamps, changed };
}
