import type {
  AnswerOption,
  NormalizedPoint,
  NormalizedRect,
  PinnedNote,
  ShapeAnnotation,
  StampAnnotation,
  StrokeAnnotation,
  WrongPenaltyRule,
} from '../types/models';

export interface QuestionResultDetail {
  questionNumber: number;
  userAnswer: AnswerOption | '';
  correctAnswer: AnswerOption | '';
  status: 'correct' | 'wrong' | 'blank' | 'unkeyed';
}

export interface TestScoreSummary {
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  unkeyedCount: number;
  netScore: number;
  details: QuestionResultDetail[];
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function normalizePoint(
  px: number,
  py: number,
  width: number,
  height: number
): NormalizedPoint {
  if (width <= 0 || height <= 0) return { x: 0, y: 0 };
  return {
    x: Number(clamp01(px / width).toFixed(5)),
    y: Number(clamp01(py / height).toFixed(5)),
  };
}

export function normalizeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  height: number
): NormalizedRect {
  if (width <= 0 || height <= 0) return { x: 0, y: 0, w: 0, h: 0 };
  const left = clamp01(Math.min(x1, x2) / width);
  const top = clamp01(Math.min(y1, y2) / height);
  const right = clamp01(Math.max(x1, x2) / width);
  const bottom = clamp01(Math.max(y1, y2) / height);
  return {
    x: Number(left.toFixed(5)),
    y: Number(top.toFixed(5)),
    w: Number(Math.max(0, right - left).toFixed(5)),
    h: Number(Math.max(0, bottom - top).toFixed(5)),
  };
}

export function calculateTestScore(
  answers: Record<string, AnswerOption>,
  answerKey: Record<string, AnswerOption>,
  startQuestion: number,
  endQuestion: number,
  wrongPerRight: WrongPenaltyRule
): TestScoreSummary {
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let unkeyedCount = 0;
  const details: QuestionResultDetail[] = [];

  for (let q = startQuestion; q <= endQuestion; q++) {
    const key = String(q);
    const userAnswer = answers[key] ?? '';
    const correctAnswer = answerKey[key] ?? '';

    if (!correctAnswer) {
      unkeyedCount++;
      details.push({ questionNumber: q, userAnswer, correctAnswer: '', status: 'unkeyed' });
      continue;
    }

    if (!userAnswer) {
      blankCount++;
      details.push({ questionNumber: q, userAnswer: '', correctAnswer, status: 'blank' });
    } else if (userAnswer === correctAnswer) {
      correctCount++;
      details.push({ questionNumber: q, userAnswer, correctAnswer, status: 'correct' });
    } else {
      wrongCount++;
      details.push({ questionNumber: q, userAnswer, correctAnswer, status: 'wrong' });
    }
  }

  const penalty = wrongPerRight > 0 ? wrongCount / wrongPerRight : 0;
  const rawNet = correctCount - penalty;
  const netScore = Math.round(rawNet * 100) / 100;

  return {
    correctCount,
    wrongCount,
    blankCount,
    unkeyedCount,
    netScore,
    details,
  };
}

export function getVisiblePageWindow(
  currentPage: number,
  pageCount: number,
  radius = 1
): number[] {
  if (pageCount <= 0) return [];
  const safeCurrent = Math.max(1, Math.min(pageCount, Math.floor(currentPage)));
  const start = Math.max(1, safeCurrent - Math.max(0, radius));
  const end = Math.min(pageCount, safeCurrent + Math.max(0, radius));
  const pages: number[] = [];
  for (let p = start; p <= end; p++) {
    pages.push(p);
  }
  return pages;
}

/**
 * Computes which 1-based page is currently in focus inside the continuous vertical PDF stack
 * given the free-canvas panY offset, fixed pixel pageStride, viewport height, and totalPages.
 */
export function computeContinuousPageFromPan(
  panY: number,
  pageStride: number,
  viewportHeight: number,
  totalPages: number
): number {
  if (totalPages <= 1 || pageStride <= 0) return 1;
  const lookahead = Math.min(Math.max(0, viewportHeight) * 0.35, pageStride * 0.45);
  const docY = -panY + lookahead;
  const rawPage = Math.floor(docY / pageStride) + 1;
  return Math.max(1, Math.min(totalPages, rawPage));
}

/**
 * Computes how many pages above and below currentPage should keep live canvases mounted
 * so zooming out (e.g., 30%-60%) renders every visible page on screen without blank placeholders.
 */
export function computeDynamicRenderRadius(
  viewportHeight: number,
  slotHeight: number,
  minRadius = 3,
  maxRadius = 8
): number {
  const safeVh = Math.max(200, viewportHeight || 800);
  const safeSlot = Math.max(120, slotHeight || 600);
  const visibleCount = Math.ceil(safeVh / safeSlot);
  return Math.max(minRadius, Math.min(maxRadius, visibleCount + 2));
}

/**
 * Determines the 1-based active page in a real vertically scrolling continuous PDF container
 * given the container scrollTop, viewportHeight, and ordered array of page slot offsetTops.
 */
export function computeActivePageFromScroll(
  scrollTop: number,
  viewportHeight: number,
  slotTops: number[]
): number {
  const total = slotTops.length;
  if (total <= 1) return 1;
  const focalY = Math.max(0, scrollTop) + Math.min(Math.max(0, viewportHeight) * 0.35, 320);

  let lo = 0;
  let hi = total - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (slotTops[mid] <= focalY) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return Math.max(1, Math.min(total, best + 1));
}

export function computeColumnZoomState(
  side: 'left' | 'right' | 'full',
  viewportWidth: number,
  basePageWidth: number
): { scale: number; scrollLeftRatio: number } {
  if (side === 'full' || viewportWidth <= 0 || basePageWidth <= 0) {
    return { scale: 1, scrollLeftRatio: 0 };
  }
  const targetScale = Math.max(1.5, Math.min(2.6, (viewportWidth * 0.96) / (basePageWidth * 0.51)));
  const roundedScale = Math.round(targetScale * 100) / 100;
  return {
    scale: roundedScale,
    scrollLeftRatio: side === 'left' ? 0.01 : 0.49,
  };
}

export function nextRotationDegrees(current: number): number {
  return (current + 90) % 360;
}

export function mergeByUpdatedAt<T extends { id: string; clientUpdatedAt: number }>(
  localItems: T[],
  remoteItems: T[]
): T[] {
  const map = new Map<string, T>();
  for (const item of localItems) {
    map.set(item.id, item);
  }
  for (const remote of remoteItems) {
    const existing = map.get(remote.id);
    if (!existing || remote.clientUpdatedAt > existing.clientUpdatedAt) {
      map.set(remote.id, remote);
    }
  }
  return Array.from(map.values());
}

export function formatDurationTurkish(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  if (safe < 60) {
    return `${safe} sn`;
  }
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  if (hours === 0) {
    return `${minutes} dk`;
  }
  return minutes > 0 ? `${hours} sa ${minutes} dk` : `${hours} sa`;
}

export function getDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLastNDaysKeys(days: number, referenceDate: Date = new Date()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - i);
    keys.push(getDateKey(d));
  }
  return keys;
}

export function isPointNearStroke(
  px: number,
  py: number,
  stroke: StrokeAnnotation,
  tolerance = 0.025
): boolean {
  const tSq = tolerance * tolerance;
  for (const pt of stroke.points) {
    const dx = pt.x - px;
    const dy = pt.y - py;
    if (dx * dx + dy * dy <= tSq) {
      return true;
    }
  }
  return false;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - x1) ** 2 + (py - y1) ** 2;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  const projX = x1 + t * dx;
  const projY = y1 + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

export function isPointNearShape(
  px: number,
  py: number,
  shape: ShapeAnnotation,
  tolerance = 0.025
): boolean {
  const tSq = tolerance * tolerance;
  const minX = Math.min(shape.x1, shape.x2);
  const maxX = Math.max(shape.x1, shape.x2);
  const minY = Math.min(shape.y1, shape.y2);
  const maxY = Math.max(shape.y1, shape.y2);

  if (shape.kind === 'rect') {
    return (
      pointToSegmentDistSq(px, py, minX, minY, maxX, minY) <= tSq ||
      pointToSegmentDistSq(px, py, maxX, minY, maxX, maxY) <= tSq ||
      pointToSegmentDistSq(px, py, maxX, maxY, minX, maxY) <= tSq ||
      pointToSegmentDistSq(px, py, minX, maxY, minX, minY) <= tSq
    );
  }

  if (shape.kind === 'circle') {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = Math.max(0.005, (maxX - minX) / 2);
    const ry = Math.max(0.005, (maxY - minY) / 2);
    const normDist = Math.hypot((px - cx) / rx, (py - cy) / ry);
    const tolNorm = tolerance / Math.min(rx, ry);
    return Math.abs(normDist - 1) <= Math.max(0.18, tolNorm) || normDist <= 1;
  }

  if (shape.kind === 'triangle') {
    const topX = (minX + maxX) / 2;
    const nearEdge =
      pointToSegmentDistSq(px, py, topX, minY, maxX, maxY) <= tSq ||
      pointToSegmentDistSq(px, py, maxX, maxY, minX, maxY) <= tSq ||
      pointToSegmentDistSq(px, py, minX, maxY, topX, minY) <= tSq;
    return nearEdge;
  }

  if (shape.kind === 'diamond') {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return (
      pointToSegmentDistSq(px, py, cx, minY, maxX, cy) <= tSq ||
      pointToSegmentDistSq(px, py, maxX, cy, cx, maxY) <= tSq ||
      pointToSegmentDistSq(px, py, cx, maxY, minX, cy) <= tSq ||
      pointToSegmentDistSq(px, py, minX, cy, cx, minY) <= tSq
    );
  }

  if (shape.kind === 'star') {
    return (
      px >= minX - tolerance &&
      px <= maxX + tolerance &&
      py >= minY - tolerance &&
      py <= maxY + tolerance
    );
  }

  return pointToSegmentDistSq(px, py, shape.x1, shape.y1, shape.x2, shape.y2) <= tSq;
}

export function isPointNearPinOrStamp(
  px: number,
  py: number,
  item: Pick<PinnedNote | StampAnnotation, 'x' | 'y'>,
  tolerance = 0.032
): boolean {
  const dx = item.x - px;
  const dy = item.y - py;
  return dx * dx + dy * dy <= tolerance * tolerance;
}

export function clampStampSize(size: number): number {
  if (!Number.isFinite(size)) return 1;
  return Math.max(0.6, Math.min(3.0, Math.round(size * 100) / 100));
}

export type SelectableAnnotationRef =
  | { type: 'stamp'; id: string }
  | { type: 'note'; id: string }
  | { type: 'band'; id: string }
  | { type: 'shape'; id: string }
  | { type: 'stroke'; id: string };

/**
 * Finds the topmost annotation under normalized point (px, py) for the Move / Select tool.
 */
export function hitTestPageAnnotation(
  px: number,
  py: number,
  strokes: StrokeAnnotation[],
  shapes: ShapeAnnotation[],
  bands: { id: string; x: number; y: number; w: number; h: number }[],
  notes: PinnedNote[],
  stamps: StampAnnotation[]
): SelectableAnnotationRef | null {
  for (let i = stamps.length - 1; i >= 0; i--) {
    const st = stamps[i];
    const tol = 0.028 * clampStampSize(st.size ?? 1);
    if (isPointNearPinOrStamp(px, py, st, Math.max(0.028, tol))) {
      return { type: 'stamp', id: st.id };
    }
  }

  for (let i = notes.length - 1; i >= 0; i--) {
    const n = notes[i];
    if (n.kind === 'textbox') {
      if (px >= n.x - 0.015 && px <= n.x + 0.32 && py >= n.y - 0.015 && py <= n.y + 0.14) {
        return { type: 'note', id: n.id };
      }
    } else if (isPointNearPinOrStamp(px, py, n, 0.035)) {
      return { type: 'note', id: n.id };
    }
  }

  for (let i = bands.length - 1; i >= 0; i--) {
    const b = bands[i];
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
      return { type: 'band', id: b.id };
    }
  }

  for (let i = shapes.length - 1; i >= 0; i--) {
    const sh = shapes[i];
    const minX = Math.min(sh.x1, sh.x2);
    const maxX = Math.max(sh.x1, sh.x2);
    const minY = Math.min(sh.y1, sh.y2);
    const maxY = Math.max(sh.y1, sh.y2);
    const insideBox =
      sh.kind !== 'line' &&
      sh.kind !== 'dashed' &&
      sh.kind !== 'arrow' &&
      sh.kind !== 'double-arrow' &&
      px >= minX &&
      px <= maxX &&
      py >= minY &&
      py <= maxY;
    if (insideBox || isPointNearShape(px, py, sh, 0.028)) {
      return { type: 'shape', id: sh.id };
    }
  }

  for (let i = strokes.length - 1; i >= 0; i--) {
    if (isPointNearStroke(px, py, strokes[i], 0.03)) {
      return { type: 'stroke', id: strokes[i].id };
    }
  }

  return null;
}

export function translateStroke(stroke: StrokeAnnotation, dx: number, dy: number): StrokeAnnotation {
  if (stroke.points.length === 0) return stroke;
  let minX = 1;
  let maxX = 0;
  let minY = 1;
  let maxY = 0;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  const safeDx = Math.max(-minX, Math.min(1 - maxX, dx));
  const safeDy = Math.max(-minY, Math.min(1 - maxY, dy));
  return {
    ...stroke,
    points: stroke.points.map((pt) => ({
      x: Number(clamp01(pt.x + safeDx).toFixed(5)),
      y: Number(clamp01(pt.y + safeDy).toFixed(5)),
    })),
  };
}

export function translateShape(shape: ShapeAnnotation, dx: number, dy: number): ShapeAnnotation {
  const minX = Math.min(shape.x1, shape.x2);
  const maxX = Math.max(shape.x1, shape.x2);
  const minY = Math.min(shape.y1, shape.y2);
  const maxY = Math.max(shape.y1, shape.y2);
  const safeDx = Math.max(-minX, Math.min(1 - maxX, dx));
  const safeDy = Math.max(-minY, Math.min(1 - maxY, dy));
  return {
    ...shape,
    x1: Number(clamp01(shape.x1 + safeDx).toFixed(5)),
    y1: Number(clamp01(shape.y1 + safeDy).toFixed(5)),
    x2: Number(clamp01(shape.x2 + safeDx).toFixed(5)),
    y2: Number(clamp01(shape.y2 + safeDy).toFixed(5)),
  };
}

export function translateRectBox<T extends { x: number; y: number; w: number; h: number }>(
  box: T,
  dx: number,
  dy: number
): T {
  const nextX = Math.max(0, Math.min(Math.max(0, 1 - box.w), box.x + dx));
  const nextY = Math.max(0, Math.min(Math.max(0, 1 - box.h), box.y + dy));
  return {
    ...box,
    x: Number(nextX.toFixed(5)),
    y: Number(nextY.toFixed(5)),
  };
}

export function translatePointItem<T extends { x: number; y: number }>(
  item: T,
  dx: number,
  dy: number
): T {
  return {
    ...item,
    x: Number(clamp01(item.x + dx).toFixed(5)),
    y: Number(clamp01(item.y + dy).toFixed(5)),
  };
}

export function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(100, s)) / 100;
  const light = Math.max(0, Math.min(100, l)) / 100;
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hexToHsl(hex: string): { h: number; s: number; l: number } {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) {
    return { h: 221, s: 83, l: 48 };
  }
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }
  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

export interface TestFormValidationInput {
  title: string;
  startPage: number;
  endPage: number;
  startQuestion: number;
  endQuestion: number;
  maxPages: number;
}

export function validateTestForm(input: TestFormValidationInput): string | null {
  if (!input.title.trim()) {
    return 'Test adı boş bırakılamaz.';
  }
  if (!Number.isInteger(input.startPage) || input.startPage < 1 || input.startPage > input.maxPages) {
    return `Başlangıç sayfası 1 ile ${input.maxPages} arasında olmalıdır.`;
  }
  if (!Number.isInteger(input.endPage) || input.endPage < input.startPage || input.endPage > input.maxPages) {
    return `Bitiş sayfası ${input.startPage} ile ${input.maxPages} arasında olmalıdır.`;
  }
  if (!Number.isInteger(input.startQuestion) || input.startQuestion < 1) {
    return 'İlk soru numarası en az 1 olmalıdır.';
  }
  if (!Number.isInteger(input.endQuestion) || input.endQuestion < input.startQuestion) {
    return 'Son soru numarası ilk soru numarasından küçük olamaz.';
  }
  if (input.endQuestion - input.startQuestion + 1 > 200) {
    return 'Tek bir testte en fazla 200 soru tanımlanabilir.';
  }
  return null;
}

export interface PositionedTextItem {
  str: string;
  x: number; // normalized [0, 1] left
  y: number; // normalized [0, 1] top
  w: number; // normalized width
  h: number; // normalized height
}

export interface DetectedOptionHotspot {
  id: string;
  questionNumber: number;
  option: AnswerOption;
  x: number;
  y: number;
  w: number;
  h: number;
}

const QUESTION_HEADER_RE = /^(?:soru\s*)?(\d{1,3})\s*[.):](?:\s|$)/i;
const ANSWER_KEY_PAIR_RE = /^\d{1,3}\s*[-–:]\s*[A-E]\s*$/;
const OPTION_MARKER_RE = /^\(?([A-E])\s*[).:](?:\s|$)/;

/**
 * Pure heuristic detector that maps positioned PDF text items (normalized [0, 1] page coords)
 * into clickable A-E choice hotspots paired with their question numbers.
 * Handles both single-column and two-column Turkish exam layouts as well as vertical or horizontal options.
 */
export function detectQuestionOptionHotspots(
  items: PositionedTextItem[],
  questionRange?: { start: number; end: number }
): DetectedOptionHotspot[] {
  const cleaned = items
    .map((it) => ({ ...it, str: it.str.trim() }))
    .filter((it) => it.str.length > 0 && !ANSWER_KEY_PAIR_RE.test(it.str));

  if (cleaned.length === 0) return [];

  // Detect whether the page uses a 2-column exam layout
  const leftRelevant = cleaned.filter(
    (it) => it.x < 0.46 && (QUESTION_HEADER_RE.test(it.str) || OPTION_MARKER_RE.test(it.str))
  );
  const rightRelevant = cleaned.filter(
    (it) => it.x >= 0.48 && (QUESTION_HEADER_RE.test(it.str) || OPTION_MARKER_RE.test(it.str))
  );
  const isTwoColumn = leftRelevant.length >= 2 && rightRelevant.length >= 2;

  const columns: PositionedTextItem[][] = isTwoColumn
    ? [
        cleaned.filter((it) => it.x < 0.48),
        cleaned.filter((it) => it.x >= 0.48),
      ]
    : [cleaned];

  const rawHotspots: DetectedOptionHotspot[] = [];
  const seenKey = new Set<string>();

  for (const col of columns) {
    // Sort top-to-bottom (grouping items on nearly the same baseline), then left-to-right
    const sorted = [...col].sort((a, b) => {
      if (Math.abs(a.y - b.y) > 0.012) return a.y - b.y;
      return a.x - b.x;
    });

    let activeQ: number | null = null;

    for (const item of sorted) {
      const qMatch = item.str.match(QUESTION_HEADER_RE);
      if (qMatch) {
        const parsedQ = parseInt(qMatch[1], 10);
        if (parsedQ >= 1 && parsedQ <= 300) {
          activeQ = parsedQ;
          continue;
        }
      }

      const optMatch = item.str.match(OPTION_MARKER_RE);
      if (optMatch && activeQ !== null) {
        if (
          questionRange &&
          (activeQ < questionRange.start || activeQ > questionRange.end)
        ) {
          continue;
        }
        const opt = optMatch[1] as AnswerOption;
        const dedupeKey = `${activeQ}:${opt}`;
        if (seenKey.has(dedupeKey)) continue;
        seenKey.add(dedupeKey);

        const padY = Math.max(0.004, item.h * 0.28);
        const boxH = Math.max(0.026, Math.min(0.055, item.h + padY * 2));
        const boxW = Math.max(0.068, Math.min(0.36, item.w + 0.025));
        const x = Math.max(0, Math.min(1 - boxW, item.x - 0.008));
        const y = Math.max(0, Math.min(1 - boxH, item.y - padY));

        rawHotspots.push({
          id: `opt_${activeQ}_${opt}`,
          questionNumber: activeQ,
          option: opt,
          x,
          y,
          w: boxW,
          h: boxH,
        });
      }
    }
  }

  // Keep only question groups with at least 2 distinct options to avoid false positives in prose
  const countByQ = new Map<number, number>();
  for (const h of rawHotspots) {
    countByQ.set(h.questionNumber, (countByQ.get(h.questionNumber) ?? 0) + 1);
  }

  return rawHotspots.filter((h) => (countByQ.get(h.questionNumber) ?? 0) >= 2);
}

/**
 * Computes the normalized [0, 1] bounding box enclosing a group of handwriting strokes.
 */
export function computeStrokesBoundingBox(
  strokes: Array<{ points: NormalizedPoint[] }>
): NormalizedRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let count = 0;

  for (const s of strokes) {
    for (const pt of s.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
      count++;
    }
  }

  if (count === 0) return null;
  const x = Math.max(0, Math.min(1, minX));
  const y = Math.max(0, Math.min(1, minY));
  const w = Math.max(0.01, Math.min(1 - x, maxX - minX));
  const h = Math.max(0.01, Math.min(1 - y, maxY - minY));
  return { x, y, w, h };
}

/**
 * Light Chaikin-style 1-pass smoothing so mouse/finger handwriting looks noticeably cleaner
 * while preserving sharp start/end anchors.
 */
export function smoothStrokePoints(points: NormalizedPoint[]): NormalizedPoint[] {
  if (points.length < 3) return points;
  const out: NormalizedPoint[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];
    out.push({
      x: Math.max(0, Math.min(1, prev.x * 0.2 + curr.x * 0.6 + next.x * 0.2)),
      y: Math.max(0, Math.min(1, prev.y * 0.2 + curr.y * 0.6 + next.y * 0.2)),
    });
  }
  out.push(points[points.length - 1]);
  return out;
}

const VALID_OPTIONS = new Set<AnswerOption>(['A', 'B', 'C', 'D', 'E']);

function extractNumberedAnswerPairs(
  text: string,
  startQuestion: number,
  endQuestion: number
): Record<string, AnswerOption> {
  const result: Record<string, AnswerOption> = {};
  const upper = text.toUpperCase();

  // Pass 1: Explicit separator pairs like "1-C", "1. C", "1) C", "1:C", "1–C"
  const explicitRe =
    /(?:^|[\s|,;(])(\d{1,3})\s*[-–—.):]\s*([A-E])(?=$|[\s|,;.)\-–—\d])/g;
  let match: RegExpExecArray | null;
  while ((match = explicitRe.exec(upper)) !== null) {
    const q = parseInt(match[1], 10);
    const opt = match[2] as AnswerOption;
    if (q >= startQuestion && q <= endQuestion && VALID_OPTIONS.has(opt)) {
      if (!result[String(q)]) {
        result[String(q)] = opt;
      }
    }
  }

  if (Object.keys(result).length > 0) {
    return result;
  }

  // Pass 2: Space-separated tabular pairs like "1 C  2 A  3 B"
  const spacedRe = /(?:^|[\s|,;(])(\d{1,3})\s+([A-E])(?=$|[\s|,;.)\d])/g;
  while ((match = spacedRe.exec(upper)) !== null) {
    const q = parseInt(match[1], 10);
    const opt = match[2] as AnswerOption;
    if (q >= startQuestion && q <= endQuestion && VALID_OPTIONS.has(opt)) {
      if (!result[String(q)]) {
        result[String(q)] = opt;
      }
    }
  }

  return result;
}

/**
 * Pure parser for Turkish exam answer keys from PDF text layers or pasted text.
 * Supports:
 * - Numbered pairs: "1-C 2-A 3-B", "1. C 2. A", "1) C", "1:C", "1 C 2 A"
 * - Multi-test pages: narrows to matching "TEST 02" OR topic heading (e.g. "Ses Bilgisi")
 * - Bulk pasted letter strings: "CACCCBCCBB" or "C A C C C B C C B B"
 */
export function parseAnswerKeyText(
  rawText: string,
  startQuestion: number,
  endQuestion: number,
  testTitle?: string
): Record<string, AnswerOption> {
  const trimmed = rawText.trim();
  if (!trimmed || endQuestion < startQuestion) return {};

  if (testTitle && testTitle.trim()) {
    // 1) Try narrowing to a matching "TEST N" / "DENEME N" section
    const titleNumMatch = testTitle.match(/(?:test|deneme)\s*[-–:#]?\s*0*(\d{1,3})/i);
    if (titleNumMatch) {
      const targetNum = parseInt(titleNumMatch[1], 10);
      const sectionRe = /(?:test|deneme)\s*[-–:#]?\s*0*(\d{1,3})\b/gi;
      const headings: Array<{ num: number; idx: number }> = [];
      let m: RegExpExecArray | null;
      while ((m = sectionRe.exec(trimmed)) !== null) {
        headings.push({ num: parseInt(m[1], 10), idx: m.index });
      }
      const targetIdx = headings.findIndex((h) => h.num === targetNum);
      if (targetIdx !== -1) {
        const startSlice = headings[targetIdx].idx;
        const endSlice =
          targetIdx + 1 < headings.length ? headings[targetIdx + 1].idx : trimmed.length;
        const sectionPairs = extractNumberedAnswerPairs(
          trimmed.slice(startSlice, endSlice),
          startQuestion,
          endQuestion
        );
        if (Object.keys(sectionPairs).length > 0) {
          return sectionPairs;
        }
      }
    }

    // 2) Try narrowing by topic/title heading text (e.g. "Ses Bilgisi", "Yazım Kuralları")
    const normalizeTr = (s: string) =>
      s
        .toLocaleLowerCase('tr')
        .replace(/[^a-zçğıöşü0-9]+/g, ' ')
        .trim();

    const needle = normalizeTr(testTitle);
    if (needle.length >= 3) {
      // Build index-preserving lowercased search across trimmed text
      const tokens = needle.split(' ').filter((w) => w.length >= 2);
      if (tokens.length > 0) {
        const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const flexiblePattern = tokens.map(escapeRe).join('[^a-zçğıöşü0-9]+');
        // Lowercase with Turkish rules (note: İ -> i, I -> ı)
        const lowerRaw = trimmed.toLocaleLowerCase('tr');
        const headingMatch = new RegExp(flexiblePattern, 'i').exec(lowerRaw);
        if (headingMatch && headingMatch.index >= 0) {
          // Since extractNumberedAnswerPairs keeps the first match per question number,
          // slicing from the matched topic heading naturally captures ONLY this topic's Q1..QN!
          const topicSlice = trimmed.slice(headingMatch.index);
          const topicPairs = extractNumberedAnswerPairs(topicSlice, startQuestion, endQuestion);
          if (Object.keys(topicPairs).length > 0) {
            return topicPairs;
          }
        }
      }
    }
  }

  // Try numbered pairs across the full text
  const fullPairs = extractNumberedAnswerPairs(trimmed, startQuestion, endQuestion);
  if (Object.keys(fullPairs).length > 0) {
    return fullPairs;
  }

  // Fallback: pure sequence of A-E letters pasted or typed (e.g. "CACCCBCCBB" or "C, A, C, B")
  const compact = trimmed.toUpperCase().replace(/[\s,;.\-–—|/]+/g, '');
  if (compact.length > 0 && /^[A-E]+$/.test(compact)) {
    const sequential: Record<string, AnswerOption> = {};
    const maxCount = Math.min(compact.length, endQuestion - startQuestion + 1);
    for (let i = 0; i < maxCount; i++) {
      sequential[String(startQuestion + i)] = compact[i] as AnswerOption;
    }
    return sequential;
  }

  return {};
}

/**
 * Builds an ordered, deduplicated list of candidate pages likely to contain the answer key:
 * 1) Preferred/explicit answer key page (and its immediate +1/-1 neighbors if key spans pages)
 * 2) Tail pages of the PDF in reverse order (last page backwards up to maxTailPages)
 */
export function buildAnswerKeyCandidatePages(
  totalPages: number,
  preferredPage?: number,
  maxTailPages = 12
): number[] {
  if (totalPages <= 0) return [];
  const seen = new Set<number>();
  const ordered: number[] = [];
  const push = (p: number) => {
    if (Number.isInteger(p) && p >= 1 && p <= totalPages && !seen.has(p)) {
      seen.add(p);
      ordered.push(p);
    }
  };

  if (preferredPage && preferredPage >= 1 && preferredPage <= totalPages) {
    push(preferredPage);
    push(preferredPage + 1);
    push(preferredPage - 1);
  }

  const tailStart = Math.max(1, totalPages - Math.max(1, maxTailPages) + 1);
  for (let p = totalPages; p >= tailStart; p--) {
    push(p);
  }

  return ordered;
}

/**
 * Checks whether a PDF page's extracted text looks like an answer key page
 * (rather than a regular question/prose page).
 */
export function looksLikeAnswerKeyPage(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLocaleLowerCase('tr');
  if (
    lower.includes('cevap anahtar') ||
    lower.includes('yanıt anahtar') ||
    lower.includes('cevaplar') ||
    lower.includes('answer key')
  ) {
    return true;
  }
  const upper = trimmed.toUpperCase();
  const pairMatches = upper.match(/(?:^|[\s|,;(])\d{1,3}\s*[-–—.):]\s*[A-E](?=$|[\s|,;.)\-–—\d])/g);
  return (pairMatches?.length ?? 0) >= 3;
}

function pageMatchesTestHeading(rawText: string, testTitle?: string): boolean {
  if (!testTitle || !testTitle.trim()) return false;
  const titleNumMatch = testTitle.match(/(?:test|deneme)\s*[-–:#]?\s*0*(\d{1,3})/i);
  if (titleNumMatch) {
    const targetNum = parseInt(titleNumMatch[1], 10);
    const sectionRe = /(?:test|deneme)\s*[-–:#]?\s*0*(\d{1,3})\b/gi;
    let m: RegExpExecArray | null;
    while ((m = sectionRe.exec(rawText)) !== null) {
      if (parseInt(m[1], 10) === targetNum) return true;
    }
  }

  const normalizeTr = (s: string) =>
    s
      .toLocaleLowerCase('tr')
      .replace(/[^a-zçğıöşü0-9]+/g, ' ')
      .trim();
  const needle = normalizeTr(testTitle);
  if (needle.length >= 3) {
    const tokens = needle.split(' ').filter((w) => w.length >= 2);
    if (tokens.length > 0) {
      const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const flexiblePattern = tokens.map(escapeRe).join('[^a-zçğıöşü0-9]+');
      if (new RegExp(flexiblePattern, 'i').test(rawText.toLocaleLowerCase('tr'))) {
        return true;
      }
    }
  }
  return false;
}

export interface SelectedAnswerKeyPageResult {
  page: number;
  answers: Record<string, AnswerOption>;
  matchedHeading: boolean;
}

/**
 * Picks the best matching answer key page across multiple candidate pages (e.g. pages 95..101
 * at the back of an exam book), strongly preferring pages whose heading matches testTitle.
 */
export function selectBestAnswerKeyFromPages(
  pages: Array<{ page: number; text: string }>,
  startQuestion: number,
  endQuestion: number,
  testTitle?: string
): SelectedAnswerKeyPageResult | null {
  let best: (SelectedAnswerKeyPageResult & { score: number }) | null = null;

  for (let idx = 0; idx < pages.length; idx++) {
    const { page, text } = pages[idx];
    if (!looksLikeAnswerKeyPage(text)) continue;

    const answers = parseAnswerKeyText(text, startQuestion, endQuestion, testTitle);
    const count = Object.keys(answers).length;
    if (count === 0) continue;

    const matchedHeading = pageMatchesTestHeading(text, testTitle);
    // Prioritize exact heading match first, then answer count, then earlier candidate priority
    const score = (matchedHeading ? 10000 : 0) + count * 10 - idx * 0.01;
    if (!best || score > best.score) {
      best = { page, answers, matchedHeading, score };
    }
  }

  return best
    ? { page: best.page, answers: best.answers, matchedHeading: best.matchedHeading }
    : null;
}

/**
 * Computes the next clamped PDF zoom ratio from a 2-finger touch pinch gesture.
 */
export function computePinchZoomResult(
  initialZoom: number,
  startDistance: number,
  currentDistance: number,
  minZoom = 0.3,
  maxZoom = 3.5
): number {
  const safeInit = Number.isFinite(initialZoom) && initialZoom > 0 ? initialZoom : 1;
  if (!Number.isFinite(startDistance) || startDistance < 8 || !Number.isFinite(currentDistance) || currentDistance <= 0) {
    return Math.max(minZoom, Math.min(maxZoom, Math.round(safeInit * 100) / 100));
  }
  const raw = safeInit * (currentDistance / startDistance);
  const clamped = Math.max(minZoom, Math.min(maxZoom, raw));
  return Math.round(clamped * 100) / 100;
}

/**
 * Detects phone landscape viewports (e.g. Xiaomi Redmi Note 11S rotated: 873x393)
 * where width exceeds md breakpoint (768px) but vertical height is very tight (<= 520px).
 */
export function detectCompactLandscape(width: number, height: number): boolean {
  return width > height && height > 0 && height <= 560 && width < 1200;
}

/**
 * Caps canvas devicePixelRatio so high-DPI phones (e.g. DPR 2.75-3.0) never exceed
 * mobile GPU tile memory and silently blank out pages 2+ when zoomed or scrolling.
 */
export function computeSafeCanvasDpr(
  cssWidth: number,
  cssHeight: number,
  deviceDpr: number,
  maxPixels = 2_400_000
): number {
  const safeW = Math.max(1, cssWidth || 1);
  const safeH = Math.max(1, cssHeight || 1);
  const cappedDpr = Math.max(1, Math.min(2, Number.isFinite(deviceDpr) && deviceDpr > 0 ? deviceDpr : 1));
  const area = safeW * safeH;
  if (area * cappedDpr * cappedDpr <= maxPixels) {
    return Math.round(cappedDpr * 100) / 100;
  }
  const scaled = Math.sqrt(maxPixels / area);
  return Math.max(0.75, Math.min(cappedDpr, Math.round(scaled * 100) / 100));
}

/**
 * Computes numeric render queue priority (lower renders first) so the active visible
 * page always renders before adjacent preloaded pages.
 */
export function computePageRenderPriority(pageNumber: number, currentPage: number): number {
  const diff = pageNumber - currentPage;
  const dist = Math.abs(diff);
  // Slight preference for pages ahead of current reading direction on ties
  return dist * 2 + (diff < 0 ? 1 : 0);
}

export interface ZoomScrollAnchor {
  page: number;
  fraction: number;
  focalOffsetY: number;
}

/**
 * Finds the exact 1-based page and intra-page vertical fraction [0..1] located at
 * focalOffsetY (pixels below the scroll container top) so zooming stays locked on the
 * exact page & line under the user's eyes or pinch fingers.
 */
export function computeZoomAnchorFromSlots(
  slotBounds: Array<{ page: number; top: number; height: number }>,
  focalOffsetY: number,
  fallbackPage: number
): ZoomScrollAnchor {
  if (slotBounds.length === 0) {
    return { page: Math.max(1, fallbackPage), fraction: 0, focalOffsetY: Math.max(0, focalOffsetY) };
  }

  let bestSlot = slotBounds[0];
  let bestDistance = Infinity;

  for (const slot of slotBounds) {
    const bottom = slot.top + slot.height;
    if (focalOffsetY >= slot.top && focalOffsetY <= bottom) {
      bestSlot = slot;
      bestDistance = 0;
      break;
    }
    const dist = focalOffsetY < slot.top ? slot.top - focalOffsetY : focalOffsetY - bottom;
    if (dist < bestDistance) {
      bestDistance = dist;
      bestSlot = slot;
    }
  }

  const rawFraction = bestSlot.height > 0 ? (focalOffsetY - bestSlot.top) / bestSlot.height : 0;
  const clampedFraction = Math.max(0, Math.min(1, rawFraction));
  return {
    page: bestSlot.page,
    fraction: clampedFraction,
    focalOffsetY: Math.max(0, focalOffsetY),
  };
}

/**
 * Computes the exact container.scrollTop that places anchor.page's anchor.fraction
 * back at anchor.focalOffsetY after all page slots have resized to the new zoom.
 */
export function computeRestoredScrollTop(
  newSlotDocTop: number,
  newSlotHeight: number,
  anchor: ZoomScrollAnchor
): number {
  const target = newSlotDocTop + anchor.fraction * Math.max(1, newSlotHeight) - anchor.focalOffsetY;
  return Math.max(0, Math.round(target));
}

/**
 * Combines a PDF page's intrinsic /Rotate metadata (page.rotate) with any additional
 * auto-upright or user-requested clockwise rotation degrees, normalized to 0 | 90 | 180 | 270.
 * Never overwrites page.rotate when extraRotation is 0.
 */
export function computeEffectivePageRotation(
  intrinsicRotate: number | undefined | null,
  extraRotation = 0
): number {
  const base = Number.isFinite(intrinsicRotate) ? Number(intrinsicRotate) : 0;
  const extra = Number.isFinite(extraRotation) ? Number(extraRotation) : 0;
  const snapped = Math.round((base + extra) / 90) * 90;
  return ((snapped % 360) + 360) % 360;
}

export interface TextOrientationSample {
  str: string;
  transform: readonly number[];
}

/**
 * Detects whether a PDF page's text layer is predominantly upside-down (180°) or sideways
 * (90° / 270°) in viewport coordinates (+x right, +y down) when /Rotate metadata is missing
 * or wrong. Returns the clockwise rotation correction (0 | 90 | 180 | 270) needed to orient
 * text upright for reading. Ignores minor vertical margin watermarks (< 30% of characters).
 */
export function detectAutoUprightRotation(
  viewportTransform: readonly number[],
  textItems: readonly TextOrientationSample[]
): number {
  if (!viewportTransform || viewportTransform.length < 4 || textItems.length === 0) {
    return 0;
  }
  const [vt0, vt1, vt2, vt3] = viewportTransform;
  const weights: Record<0 | 90 | 180 | 270, number> = {
    0: 0,
    90: 0,
    180: 0,
    270: 0,
  };
  let totalWeight = 0;

  for (const item of textItems) {
    const cleaned = item.str.replace(/\s+/g, '');
    if (cleaned.length === 0) continue;
    if (!item.transform || item.transform.length < 4) continue;
    const a = item.transform[0];
    const b = item.transform[1];
    // Baseline vector (a, b) mapped into viewport space (+x right, +y down)
    const vx = vt0 * a + vt2 * b;
    const vy = vt1 * a + vt3 * b;
    if (Math.hypot(vx, vy) < 1e-4) continue;

    const w = cleaned.length;
    totalWeight += w;
    if (Math.abs(vx) >= Math.abs(vy)) {
      if (vx >= 0) {
        weights[0] += w;
      } else {
        weights[180] += w;
      }
    } else if (vy < 0) {
      // Text runs bottom-to-top -> rotate 90° clockwise to make upright
      weights[90] += w;
    } else {
      // Text runs top-to-bottom -> rotate 270° clockwise (90° CCW) to make upright
      weights[270] += w;
    }
  }

  // Require enough text to avoid noisy flips on diagram-only pages
  if (totalWeight < 12) return 0;

  // If a healthy portion of text is already upright, never flip the page
  if (weights[0] / totalWeight >= 0.35) return 0;

  const candidates: Array<0 | 90 | 180 | 270> = [180, 90, 270];
  let bestAngle: 0 | 90 | 180 | 270 = 0;
  let bestWeight = weights[0];
  for (const angle of candidates) {
    if (weights[angle] > bestWeight) {
      bestWeight = weights[angle];
      bestAngle = angle;
    }
  }

  return bestWeight / totalWeight >= 0.7 ? bestAngle : 0;
}

export interface ViewportPanInput {
  viewMode: 'continuous' | 'single' | 'double';
  originScrollTop: number;
  maxScrollTop: number;
  originPanX: number;
  originPanY: number;
  dx: number;
  dy: number;
}

export interface ViewportPanResult {
  scrollTop: number;
  panX: number;
  panY: number;
}

/**
 * Pure 4-way viewport pan calculation shared by 1-finger/mouse Hand panning (including
 * Draw Mode's Sayfayı Kaydır tool) and 2-finger touch panning while drawing.
 * In continuous mode, vertical drag scrolls the container smoothly and converts overscroll
 * beyond the top/bottom bounds into elastic panY; horizontal drag always updates panX.
 */
export function computeViewportPanResult(input: ViewportPanInput): ViewportPanResult {
  const nextX = Math.round(input.originPanX + input.dx);
  if (input.viewMode === 'continuous') {
    const desiredScrollTop = input.originScrollTop - input.originPanY - input.dy;
    const clampedMax = Math.max(0, input.maxScrollTop);
    if (desiredScrollTop < 0) {
      return {
        scrollTop: 0,
        panX: nextX,
        panY: Math.round(-desiredScrollTop),
      };
    }
    if (desiredScrollTop > clampedMax) {
      return {
        scrollTop: clampedMax,
        panX: nextX,
        panY: Math.round(clampedMax - desiredScrollTop),
      };
    }
    return {
      scrollTop: Math.round(desiredScrollTop),
      panX: nextX,
      panY: 0,
    };
  }

  return {
    scrollTop: Math.max(0, Math.round(input.originScrollTop)),
    panX: nextX,
    panY: Math.round(input.originPanY + input.dy),
  };
}

/**
 * Determines whether primary pointer drag should pan/scroll the PDF viewport instead of
 * drawing annotations (true when outside Draw Mode, when Space is held, or when the
 * Sayfayı Kaydır 'pan' tool is active inside Draw Mode).
 */
export function isDrawPanActive(
  isDrawMode: boolean,
  activeTool: string,
  isSpaceHeld: boolean
): boolean {
  return !isDrawMode || isSpaceHeld || activeTool === 'pan';
}

export interface TextSearchMatch {
  page: number;
  snippet: string;
  countOnPage: number;
}

/**
 * Normalizes PDF/OCR text into single-spaced NFC form while fixing combining-dot
 * artifacts (common in Turkish PDFs) so character indices stay aligned for snippets.
 */
export function cleanSearchableText(raw: string): string {
  return raw
    .normalize('NFC')
    .replace(/i\u0307/g, 'i')
    .replace(/I\u0307/g, 'İ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Folds Turkish diacritics (ç, ğ, ı, ö, ş, ü, â, î, û) into ASCII equivalents in a
 * strict 1-to-1 length-preserving pass so queries without Turkish accents still match.
 */
export function foldTurkishDiacritics(text: string): string {
  return cleanSearchableText(text)
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşüâîû]/g, (ch) => {
      switch (ch) {
        case 'ç':
          return 'c';
        case 'ğ':
          return 'g';
        case 'ı':
        case 'î':
          return 'i';
        case 'ö':
          return 'o';
        case 'ş':
          return 's';
        case 'ü':
        case 'û':
          return 'u';
        case 'â':
          return 'a';
        default:
          return ch;
      }
    });
}

/**
 * Searches a map of pageNumber -> text for words or full sentences, supporting both exact
 * Turkish matching (İ/I/ı/i) and diacritic-insensitive fallback ("unlu dusmesi" -> "Ünlü Düşmesi").
 */
export function findMatchesInPageTexts(
  pageTexts: ReadonlyMap<number, string>,
  query: string
): TextSearchMatch[] {
  const cleanQuery = cleanSearchableText(query);
  if (!cleanQuery) return [];

  const exactNeedle = cleanQuery.toLocaleLowerCase('tr');
  const foldedNeedle = foldTurkishDiacritics(cleanQuery);
  const pages = Array.from(pageTexts.keys()).sort((a, b) => a - b);
  const matches: TextSearchMatch[] = [];

  for (const page of pages) {
    const raw = pageTexts.get(page);
    if (!raw) continue;
    const clean = cleanSearchableText(raw);
    if (!clean) continue;

    const lower = clean.toLocaleLowerCase('tr');
    let haystack = lower;
    let needle = exactNeedle;
    let idx = haystack.indexOf(needle);

    if (idx === -1) {
      haystack = foldTurkishDiacritics(clean);
      needle = foldedNeedle;
      idx = haystack.indexOf(needle);
    }
    if (idx === -1) continue;

    const firstIdx = idx;
    let count = 0;
    while (idx !== -1) {
      count++;
      idx = haystack.indexOf(needle, idx + Math.max(1, needle.length));
    }

    const start = Math.max(0, firstIdx - 36);
    const end = Math.min(clean.length, firstIdx + needle.length + 52);
    const snippet =
      (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
    matches.push({ page, snippet, countOnPage: count });
  }

  return matches;
}

/**
 * Builds the page order for progressive scanned-PDF OCR: starts from currentPage forward
 * to totalPages, then wraps 1..currentPage-1, skipping any pages already cached locally.
 */
export function buildOcrBatchOrder(
  totalPages: number,
  currentPage: number,
  alreadyCachedPages: ReadonlySet<number>
): number[] {
  if (totalPages <= 0) return [];
  const start = Math.max(1, Math.min(totalPages, Math.floor(currentPage) || 1));
  const order: number[] = [];
  for (let p = start; p <= totalPages; p++) {
    if (!alreadyCachedPages.has(p)) order.push(p);
  }
  for (let p = 1; p < start; p++) {
    if (!alreadyCachedPages.has(p)) order.push(p);
  }
  return order;
}

/**
 * Cleans raw Tesseract OCR text for reliable Turkish search: joins hyphenated line wraps
 * (e.g. "fiilim-\nsiler" -> "fiilimsiler"), normalizes NFC combining marks, and collapses whitespace.
 */
export function cleanLocalOcrText(raw: string): string {
  if (!raw) return '';
  const dehyphenated = raw.replace(/([A-Za-zÇĞİÖŞÜçğıöşü])-\s*\r?\n\s*([A-Za-zÇĞİÖŞÜçğıöşü])/g, '$1$2');
  return cleanSearchableText(dehyphenated);
}

export interface AiSolutionStep {
  title: string;
  explanation: string;
  visual?: string;
}

export interface AiQuestionSolution {
  topicTitle: string;
  topicSummary: string;
  practicalTips: string[];
  steps: AiSolutionStep[];
  optionAnalysis: string[];
  finalAnswer: string;
  finalAnswerLetter: AnswerOption | '';
}

const VALID_AI_ANSWER_LETTERS = new Set<AnswerOption>(['A', 'B', 'C', 'D', 'E']);

/**
 * Safely parses and normalizes the structured JSON returned by /api/ai/solve-question.
 */
export function parseAiQuestionSolution(raw: unknown): AiQuestionSolution | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  const topicTitle = typeof obj.topicTitle === 'string' ? obj.topicTitle.trim() : '';
  const topicSummary = typeof obj.topicSummary === 'string' ? obj.topicSummary.trim() : '';
  const finalAnswer = typeof obj.finalAnswer === 'string' ? obj.finalAnswer.trim() : '';

  const practicalTips = Array.isArray(obj.practicalTips)
    ? obj.practicalTips
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((s) => s.trim())
    : [];

  const steps: AiSolutionStep[] = Array.isArray(obj.steps)
    ? obj.steps
        .map((item, idx) => {
          if (!item || typeof item !== 'object') return null;
          const rec = item as Record<string, unknown>;
          const explanation = typeof rec.explanation === 'string' ? rec.explanation.trim() : '';
          if (!explanation) return null;
          const title =
            typeof rec.title === 'string' && rec.title.trim()
              ? rec.title.trim()
              : `${idx + 1}. Adım`;
          const visual =
            typeof rec.visual === 'string' && rec.visual.trim() ? rec.visual.trim() : undefined;
          return { title, explanation, ...(visual ? { visual } : {}) };
        })
        .filter((s): s is AiSolutionStep => s !== null)
    : [];

  const optionAnalysis = Array.isArray(obj.optionAnalysis)
    ? obj.optionAnalysis
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((s) => s.trim())
    : [];

  if (!topicSummary && steps.length === 0 && !finalAnswer) {
    return null;
  }

  let letterCandidate =
    typeof obj.finalAnswerLetter === 'string'
      ? obj.finalAnswerLetter.trim().toUpperCase()
      : '';
  if (!VALID_AI_ANSWER_LETTERS.has(letterCandidate as AnswerOption) && finalAnswer) {
    const match = finalAnswer.toUpperCase().match(/\b([A-E])\b/);
    if (match) letterCandidate = match[1];
  }
  const finalAnswerLetter: AnswerOption | '' = VALID_AI_ANSWER_LETTERS.has(
    letterCandidate as AnswerOption
  )
    ? (letterCandidate as AnswerOption)
    : '';

  return {
    topicTitle: topicTitle || 'Soru Konu Özeti',
    topicSummary,
    practicalTips,
    steps,
    optionAnalysis,
    finalAnswer: finalAnswer || (finalAnswerLetter ? `${finalAnswerLetter} Şıkkı` : ''),
    finalAnswerLetter,
  };
}

/**
 * Formats an AI teacher solution into a concise, high-signal note for Yanlış Defteri.
 */
export function formatAiSolutionForWrongNote(solution: AiQuestionSolution, maxLen = 460): string {
  const parts: string[] = [];
  if (solution.topicTitle) parts.push(`Konu: ${solution.topicTitle}`);
  if (solution.practicalTips.length > 0) {
    parts.push(`Pratik İpucu: ${solution.practicalTips[0]}`);
  }
  if (solution.steps.length > 0) {
    const lastStep = solution.steps[solution.steps.length - 1];
    parts.push(`Çözüm Özeti: ${lastStep.explanation}`);
  }
  if (solution.finalAnswer) {
    parts.push(`Doğru Cevap: ${solution.finalAnswer}`);
  }
  const joined = parts.join(' | ').replace(/\s+/g, ' ').trim();
  if (joined.length <= maxLen) return joined;
  return `${joined.slice(0, Math.max(0, maxLen - 1)).trimEnd()}…`;
}

/**
 * Builds a compact text representation of the AI teacher's initial breakdown
 * so follow-up questions stay grounded in the exact steps and tips explained.
 */
export function buildAiSolutionContextSummary(solution: AiQuestionSolution): string {
  const lines: string[] = [];
  if (solution.topicTitle) lines.push(`Konu: ${solution.topicTitle}`);
  if (solution.topicSummary) lines.push(`Konu Özeti: ${solution.topicSummary}`);
  if (solution.practicalTips.length > 0) {
    lines.push(`Pratik Bilgiler:\n${solution.practicalTips.map((t) => `- ${t}`).join('\n')}`);
  }
  if (solution.steps.length > 0) {
    lines.push(
      `Çözüm Adımları:\n${solution.steps.map((s) => `${s.title}: ${s.explanation}`).join('\n')}`
    );
  }
  if (solution.optionAnalysis.length > 0) {
    lines.push(`Şık Analizi:\n${solution.optionAnalysis.map((o) => `- ${o}`).join('\n')}`);
  }
  if (solution.finalAnswer) {
    lines.push(`Doğru Cevap: ${solution.finalAnswer}`);
  }
  return lines.join('\n\n').slice(0, 5800);
}




