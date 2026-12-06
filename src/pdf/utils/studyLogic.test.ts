import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAiSolutionContextSummary,
  buildAnswerKeyCandidatePages,
  buildOcrBatchOrder,
  calculateTestScore,
  clampStampSize,
  cleanLocalOcrText,
  cleanSearchableText,
  computeActivePageFromScroll,
  computeColumnZoomState,
  computeContinuousPageFromPan,
  computeDynamicRenderRadius,
  computeEffectivePageRotation,
  computePageRenderPriority,
  computePinchZoomResult,
  computeRestoredScrollTop,
  computeSafeCanvasDpr,
  computeStrokesBoundingBox,
  computeViewportPanResult,
  computeZoomAnchorFromSlots,
  detectAutoUprightRotation,
  detectCompactLandscape,
  detectQuestionOptionHotspots,
  findMatchesInPageTexts,
  foldTurkishDiacritics,
  formatAiSolutionForWrongNote,
  formatDurationTurkish,
  getDateKey,
  getLastNDaysKeys,
  getVisiblePageWindow,
  hexToHsl,
  hitTestPageAnnotation,
  hslToHex,
  isDrawPanActive,
  isPointNearPinOrStamp,
  isPointNearShape,
  isPointNearStroke,
  looksLikeAnswerKeyPage,
  mergeByUpdatedAt,
  nextRotationDegrees,
  normalizePoint,
  normalizeRect,
  parseAiQuestionSolution,
  parseAnswerKeyText,
  selectBestAnswerKeyFromPages,
  smoothStrokePoints,
  translateShape,
  translateStroke,
  validateTestForm,
} from './studyLogic';

test('calculateTestScore applies 4 wrong = 1 right penalty accurately', () => {
  const answers = { '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'A', '6': 'B' } as const;
  const key = { '1': 'A', '2': 'B', '3': 'A', '4': 'A', '5': 'E', '6': 'C', '7': 'D' } as const;
  const result = calculateTestScore(answers, key, 1, 7, 4);
  assert.equal(result.correctCount, 2);
  assert.equal(result.wrongCount, 4);
  assert.equal(result.blankCount, 1);
  assert.equal(result.netScore, 1);
});

test('calculateTestScore supports 3-wrong penalty and 0 (no penalty) mode', () => {
  const answers = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' } as const;
  const key = { '1': 'A', '2': 'E', '3': 'E', '4': 'E' } as const;
  assert.equal(calculateTestScore(answers, key, 1, 4, 3).netScore, 0);
  assert.equal(calculateTestScore(answers, key, 1, 4, 0).netScore, 1);
});

test('normalizePoint and normalizeRect clamp coordinates strictly to [0, 1]', () => {
  assert.deepEqual(normalizePoint(250, 500, 1000, 1000), { x: 0.25, y: 0.5 });
  assert.deepEqual(normalizePoint(-50, 1500, 1000, 1000), { x: 0, y: 1 });
  const rect = normalizeRect(600, 400, 200, 100, 1000, 1000);
  assert.deepEqual(rect, { x: 0.2, y: 0.1, w: 0.4, h: 0.3 });
});

test('getVisiblePageWindow keeps only current ± radius pages in memory', () => {
  assert.deepEqual(getVisiblePageWindow(1, 250, 1), [1, 2]);
  assert.deepEqual(getVisiblePageWindow(50, 250, 1), [49, 50, 51]);
  assert.deepEqual(getVisiblePageWindow(250, 250, 1), [249, 250]);
  assert.deepEqual(getVisiblePageWindow(10, 0, 1), []);
});

test('computeColumnZoomState focuses left or right column cleanly', () => {
  const left = computeColumnZoomState('left', 390, 390);
  const right = computeColumnZoomState('right', 390, 390);
  const full = computeColumnZoomState('full', 390, 390);
  assert.ok(left.scale >= 1.8 && left.scale <= 2.2);
  assert.ok(left.scrollLeftRatio < 0.05);
  assert.ok(right.scrollLeftRatio > 0.45);
  assert.equal(full.scale, 1);
});

test('mergeByUpdatedAt resolves conflicts via newest clientUpdatedAt', () => {
  const local = [
    { id: 'a', clientUpdatedAt: 100, title: 'Local Old' },
    { id: 'b', clientUpdatedAt: 300, title: 'Local New' },
  ];
  const remote = [
    { id: 'a', clientUpdatedAt: 200, title: 'Remote New' },
    { id: 'b', clientUpdatedAt: 250, title: 'Remote Old' },
    { id: 'c', clientUpdatedAt: 150, title: 'Remote Only' },
  ];
  const merged = mergeByUpdatedAt(local, remote);
  const byId = Object.fromEntries(merged.map((m) => [m.id, m.title]));
  assert.equal(byId.a, 'Remote New');
  assert.equal(byId.b, 'Local New');
  assert.equal(byId.c, 'Remote Only');
});

test('formatDurationTurkish formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatDurationTurkish(45), '45 sn');
  assert.equal(formatDurationTurkish(125), '2 dk');
  assert.equal(formatDurationTurkish(3600), '1 sa');
  assert.equal(formatDurationTurkish(5040), '1 sa 24 dk');
});

test('getDateKey and getLastNDaysKeys generate ordered local ISO dates', () => {
  const ref = new Date(2026, 11, 1); // Dec 1, 2026
  assert.equal(getDateKey(ref), '2026-12-01');
  const keys = getLastNDaysKeys(3, ref);
  assert.deepEqual(keys, ['2026-11-29', '2026-11-30', '2026-12-01']);
});

test('isPointNearStroke detects eraser hits on normalized points', () => {
  const stroke = {
    id: 's1',
    tool: 'pen' as const,
    color: '#dc2626',
    width: 0.004,
    opacity: 1,
    points: [
      { x: 0.2, y: 0.2 },
      { x: 0.25, y: 0.22 },
    ],
  };
  assert.equal(isPointNearStroke(0.21, 0.2, stroke, 0.02), true);
  assert.equal(isPointNearStroke(0.8, 0.8, stroke, 0.02), false);
});

test('validateTestForm rejects invalid ranges and empty titles', () => {
  assert.ok(validateTestForm({ title: '', startPage: 1, endPage: 2, startQuestion: 1, endQuestion: 10, maxPages: 10 }));
  assert.ok(validateTestForm({ title: 'Test 1', startPage: 5, endPage: 3, startQuestion: 1, endQuestion: 10, maxPages: 10 }));
  assert.ok(validateTestForm({ title: 'Test 1', startPage: 1, endPage: 2, startQuestion: 12, endQuestion: 10, maxPages: 10 }));
  assert.equal(validateTestForm({ title: 'Test 1', startPage: 1, endPage: 2, startQuestion: 1, endQuestion: 10, maxPages: 10 }), null);
});

test('isPointNearShape detects hits on lines, arrows, and rectangle edges', () => {
  const line = { id: 'sh1', kind: 'line' as const, x1: 0.1, y1: 0.1, x2: 0.5, y2: 0.1, color: '#dc2626', width: 0.004 };
  assert.equal(isPointNearShape(0.3, 0.105, line, 0.02), true);
  assert.equal(isPointNearShape(0.3, 0.3, line, 0.02), false);

  const rect = { id: 'sh2', kind: 'rect' as const, x1: 0.2, y1: 0.2, x2: 0.6, y2: 0.6, color: '#1d4ed8', width: 0.004 };
  assert.equal(isPointNearShape(0.2, 0.4, rect, 0.02), true);
  assert.equal(isPointNearShape(0.4, 0.4, rect, 0.02), false);
});

test('isPointNearPinOrStamp and nextRotationDegrees behave deterministically', () => {
  assert.equal(isPointNearPinOrStamp(0.5, 0.5, { x: 0.51, y: 0.51 }, 0.03), true);
  assert.equal(isPointNearPinOrStamp(0.1, 0.1, { x: 0.51, y: 0.51 }, 0.03), false);
  assert.equal(nextRotationDegrees(0), 90);
  assert.equal(nextRotationDegrees(270), 0);
});

test('detectQuestionOptionHotspots pairs 2-column vertical questions & ignores answer keys', () => {
  const items = [
    // Left column Q1
    { str: '1.', x: 0.05, y: 0.12, w: 0.02, h: 0.015 },
    { str: 'A) 6', x: 0.08, y: 0.18, w: 0.05, h: 0.014 },
    { str: 'B) 8', x: 0.08, y: 0.21, w: 0.05, h: 0.014 },
    { str: 'C) 10', x: 0.08, y: 0.24, w: 0.05, h: 0.014 },
    // Right column Q4
    { str: '4.', x: 0.54, y: 0.12, w: 0.02, h: 0.015 },
    { str: 'A) 20', x: 0.57, y: 0.18, w: 0.06, h: 0.014 },
    { str: 'B) 24', x: 0.57, y: 0.21, w: 0.06, h: 0.014 },
    // Answer key pair should be ignored
    { str: '1-C', x: 0.1, y: 0.8, w: 0.05, h: 0.02 },
  ];

  const hotspots = detectQuestionOptionHotspots(items, { start: 1, end: 10 });
  assert.equal(hotspots.length, 5);
  assert.equal(hotspots.filter((h) => h.questionNumber === 1).length, 3);
  assert.equal(hotspots.filter((h) => h.questionNumber === 4).length, 2);
  assert.equal(hotspots.find((h) => h.questionNumber === 1 && h.option === 'C')?.option, 'C');
});

test('detectQuestionOptionHotspots supports horizontal A-E option rows', () => {
  const items = [
    { str: '2)', x: 0.06, y: 0.3, w: 0.02, h: 0.015 },
    { str: 'A) 1', x: 0.1, y: 0.36, w: 0.05, h: 0.014 },
    { str: 'B) 2', x: 0.22, y: 0.362, w: 0.05, h: 0.014 },
    { str: 'C) 3', x: 0.34, y: 0.361, w: 0.05, h: 0.014 },
    { str: 'D) 4', x: 0.46, y: 0.36, w: 0.05, h: 0.014 },
    { str: 'E) 5', x: 0.58, y: 0.363, w: 0.05, h: 0.014 },
  ];
  const hotspots = detectQuestionOptionHotspots(items);
  assert.equal(hotspots.length, 5);
  assert.deepEqual(
    hotspots.map((h) => h.option),
    ['A', 'B', 'C', 'D', 'E']
  );
});

test('computeStrokesBoundingBox encloses multiple handwriting strokes accurately', () => {
  assert.equal(computeStrokesBoundingBox([]), null);
  const box = computeStrokesBoundingBox([
    { points: [{ x: 0.2, y: 0.3 }, { x: 0.35, y: 0.34 }] },
    { points: [{ x: 0.4, y: 0.28 }, { x: 0.55, y: 0.38 }] },
  ]);
  assert.ok(box);
  assert.ok(Math.abs(box.x - 0.2) < 1e-6);
  assert.ok(Math.abs(box.y - 0.28) < 1e-6);
  assert.ok(Math.abs(box.w - 0.35) < 1e-6);
  assert.ok(Math.abs(box.h - 0.1) < 1e-6);
});

test('smoothStrokePoints preserves endpoints and reduces jitter', () => {
  const jagged = [
    { x: 0.1, y: 0.5 },
    { x: 0.2, y: 0.6 },
    { x: 0.3, y: 0.5 },
  ];
  const smoothed = smoothStrokePoints(jagged);
  assert.deepEqual(smoothed[0], jagged[0]);
  assert.deepEqual(smoothed[2], jagged[2]);
  assert.ok(smoothed[1].y < 0.6 && smoothed[1].y > 0.5);
});

test('parseAnswerKeyText extracts hyphenated, dotted, parenthesized, and spaced Turkish keys', () => {
  const samplePage3 =
    'CEVAP ANAHTARI — TEST 01 1-C  2-A  3-C  4-C  5-C  6-B  7-C  8-C  9-B  10-B';
  assert.deepEqual(parseAnswerKeyText(samplePage3, 1, 10, 'Test 01'), {
    '1': 'C',
    '2': 'A',
    '3': 'C',
    '4': 'C',
    '5': 'C',
    '6': 'B',
    '7': 'C',
    '8': 'C',
    '9': 'B',
    '10': 'B',
  });

  const dotted = '1. D  2) E  3: A  4-B  11-C';
  assert.deepEqual(parseAnswerKeyText(dotted, 1, 4), {
    '1': 'D',
    '2': 'E',
    '3': 'A',
    '4': 'B',
  });

  const spaced = '1 A 2 B 3 C 4 D 5 E';
  assert.deepEqual(parseAnswerKeyText(spaced, 1, 5), {
    '1': 'A',
    '2': 'B',
    '3': 'C',
    '4': 'D',
    '5': 'E',
  });
});

test('parseAnswerKeyText narrows to matching TEST section and parses raw letter strings', () => {
  const multiTest = 'TEST 01: 1-A 2-B 3-C   TEST 02: 1-E 2-D 3-A';
  assert.deepEqual(parseAnswerKeyText(multiTest, 1, 3, 'Test 02 · Denklemler'), {
    '1': 'E',
    '2': 'D',
    '3': 'A',
  });

  assert.deepEqual(parseAnswerKeyText('cacccbccbb', 1, 10), {
    '1': 'C',
    '2': 'A',
    '3': 'C',
    '4': 'C',
    '5': 'C',
    '6': 'B',
    '7': 'C',
    '8': 'C',
    '9': 'B',
    '10': 'B',
  });

  // Prose text should NOT produce false positives
  assert.deepEqual(parseAnswerKeyText('1 Aşağıdaki ifadelerden hangisi doğrudur?', 1, 10), {});
});

test('parseAnswerKeyText matches Turkish topic heading without test number (e.g. Ses Bilgisi)', () => {
  const multiTopicPage =
    'NOKTALAMA İŞARETLERİ 1-A 2-B 3-C 4-D   SES BİLGİSİ 1-D 2-E 3-A 4-C   YAZIM KURALLARI 1-B 2-C 3-E 4-A';
  assert.deepEqual(parseAnswerKeyText(multiTopicPage, 1, 4, 'Ses Bilgisi'), {
    '1': 'D',
    '2': 'E',
    '3': 'A',
    '4': 'C',
  });
});

test('computeContinuousPageFromPan tracks active page smoothly across 100-page vertical stack', () => {
  const stride = 1000;
  const vh = 700;
  // Top of document (Page 1)
  assert.equal(computeContinuousPageFromPan(0, stride, vh, 100), 1);
  // Dragged way above Page 1 (free-canvas pan) -> still clamps to 1
  assert.equal(computeContinuousPageFromPan(800, stride, vh, 100), 1);
  // Scrolled to Page 2
  assert.equal(computeContinuousPageFromPan(-1000, stride, vh, 100), 2);
  // Scrolled to Page 50
  assert.equal(computeContinuousPageFromPan(-49000, stride, vh, 100), 50);
  // Scrolled way past Page 100 -> clamps to 100
  assert.equal(computeContinuousPageFromPan(-150000, stride, vh, 100), 100);
});

test('buildAnswerKeyCandidatePages prioritizes explicit page & neighbors then book tail', () => {
  assert.deepEqual(buildAnswerKeyCandidatePages(101, 100, 4), [100, 101, 99, 98]);
  assert.deepEqual(buildAnswerKeyCandidatePages(100, undefined, 4), [100, 99, 98, 97]);
  assert.deepEqual(buildAnswerKeyCandidatePages(3, undefined, 12), [3, 2, 1]);
});

test('selectBestAnswerKeyFromPages picks matching topic page at end of 101-page book and ignores question pages', () => {
  assert.equal(
    looksLikeAnswerKeyPage('1. Aşağıdaki cümlelerin hangisinde ünsüz yumuşaması vardır? A) Ev B) Su'),
    false
  );
  assert.equal(looksLikeAnswerKeyPage('CEVAP ANAHTARI — SES BİLGİSİ 1-D 2-E 3-A 4-C'), true);

  const pages = [
    { page: 101, text: 'CEVAP ANAHTARI · YAZIM KURALLARI 1-A 2-B 3-C 4-D 5-E' },
    { page: 100, text: 'CEVAP ANAHTARI · SES BİLGİSİ 1-D 2-E 3-A 4-C 5-B' },
    { page: 99, text: 'CEVAP ANAHTARI · NOKTALAMA 1-B 2-C 3-D 4-A 5-E' },
    { page: 25, text: '1. Soru metni burada A) 1 B) 2 C) 3 D) 4 E) 5' },
  ];

  const picked = selectBestAnswerKeyFromPages(pages, 1, 5, 'Ses Bilgisi');
  assert.ok(picked);
  assert.equal(picked.page, 100);
  assert.equal(picked.matchedHeading, true);
  assert.deepEqual(picked.answers, {
    '1': 'D',
    '2': 'E',
    '3': 'A',
    '4': 'C',
    '5': 'B',
  });
});

test('computeDynamicRenderRadius expands mounted canvas window when zoomed out (30%)', () => {
  // At 100% zoom (slotHeight ~ 1200px, viewport 900px) -> radius 3 (7 mounted pages)
  assert.equal(computeDynamicRenderRadius(900, 1200), 3);
  // At 30% zoom (slotHeight ~ 360px, viewport 900px) -> ceil(900/360) + 2 = 5 (11 mounted pages!)
  assert.equal(computeDynamicRenderRadius(900, 360), 5);
  // Very tall screen & tiny pages clamps safely to maxRadius = 8
  assert.equal(computeDynamicRenderRadius(2000, 150), 8);
});

test('computeActivePageFromScroll tracks exact 1-based page across 101-page stacked slots', () => {
  const slotTops = Array.from({ length: 101 }, (_, idx) => idx * 1000 + 24);
  assert.equal(computeActivePageFromScroll(0, 800, slotTops), 1);
  // Positioned right on page 11 (offsetTop = 10024)
  assert.equal(computeActivePageFromScroll(10008, 800, slotTops), 11);
  // Scrolled down past page 11 into page 12, 13, 14
  assert.equal(computeActivePageFromScroll(11008, 800, slotTops), 12);
  assert.equal(computeActivePageFromScroll(12008, 800, slotTops), 13);
  assert.equal(computeActivePageFromScroll(13008, 800, slotTops), 14);
  // Bottom of 101-page document
  assert.equal(computeActivePageFromScroll(100500, 800, slotTops), 101);
});

test('hitTestPageAnnotation, translateShape, translateStroke, and clampStampSize work accurately', () => {
  const circleShape = {
    id: 'sh1',
    kind: 'circle' as const,
    x1: 0.2,
    y1: 0.2,
    x2: 0.4,
    y2: 0.4,
    color: '#2563eb',
    width: 0.004,
  };
  const stroke = {
    id: 'st1',
    tool: 'pen' as const,
    color: '#dc2626',
    width: 0.004,
    opacity: 0.95,
    points: [
      { x: 0.1, y: 0.1 },
      { x: 0.15, y: 0.12 },
    ],
  };
  const stamp = { id: 'stp1', kind: 'star' as const, x: 0.7, y: 0.7, size: 1.8 };

  assert.equal(isPointNearShape(0.3, 0.2, circleShape), true);
  assert.deepEqual(hitTestPageAnnotation(0.7, 0.7, [stroke], [circleShape], [], [], [stamp]), {
    type: 'stamp',
    id: 'stp1',
  });
  assert.deepEqual(hitTestPageAnnotation(0.3, 0.3, [stroke], [circleShape], [], [], [stamp]), {
    type: 'shape',
    id: 'sh1',
  });

  const movedShape = translateShape(circleShape, 0.25, -0.1);
  assert.equal(movedShape.x1, 0.45);
  assert.equal(movedShape.y1, 0.1);

  const movedStroke = translateStroke(stroke, -0.5, 0.95);
  assert.equal(movedStroke.points[0].x, 0);
  assert.equal(movedStroke.points[1].y, 1);

  assert.equal(clampStampSize(0.2), 0.6);
  assert.equal(clampStampSize(5), 3.0);
  assert.equal(clampStampSize(1.75), 1.75);
});

test('hslToHex and hexToHsl convert spectrum colors accurately', () => {
  assert.equal(hslToHex(0, 100, 50), '#ff0000');
  assert.equal(hslToHex(240, 100, 50), '#0000ff');
  const parsed = hexToHsl('#1d4ed8');
  assert.equal(parsed.h >= 220 && parsed.h <= 226, true);
  assert.equal(parsed.s >= 70, true);
});

test('computePinchZoomResult scales smoothly and clamps within [0.3, 3.5]', () => {
  assert.equal(computePinchZoomResult(1.0, 100, 150), 1.5);
  assert.equal(computePinchZoomResult(1.0, 100, 50), 0.5);
  assert.equal(computePinchZoomResult(1.0, 100, 10), 0.3);
  assert.equal(computePinchZoomResult(2.0, 100, 300), 3.5);
  assert.equal(computePinchZoomResult(1.2, 0, 150), 1.2);
});

test('detectCompactLandscape identifies rotated phones without affecting portrait or desktop', () => {
  assert.equal(detectCompactLandscape(873, 393), true);
  assert.equal(detectCompactLandscape(740, 360), true);
  assert.equal(detectCompactLandscape(920, 540), true);
  assert.equal(detectCompactLandscape(393, 873), false);
  assert.equal(detectCompactLandscape(1440, 900), false);
  assert.equal(detectCompactLandscape(1024, 768), false);
});

test('computeSafeCanvasDpr caps canvas backing store within GPU memory budget', () => {
  // Normal mobile page at 100% zoom keeps full DPR=2
  assert.equal(computeSafeCanvasDpr(385, 545, 2.75, 2_400_000), 2);
  // Heavily zoomed page (1200x1700) lowers DPR so total pixels stay <= 2.4M
  const zoomedDpr = computeSafeCanvasDpr(1200, 1700, 2, 2_400_000);
  assert.equal(zoomedDpr < 1.2 && zoomedDpr >= 0.75, true);
  assert.equal(1200 * zoomedDpr * 1700 * zoomedDpr <= 2_500_000, true);
});

test('computePageRenderPriority prioritizes current page, then next page before previous page', () => {
  assert.equal(computePageRenderPriority(5, 5), 0);
  assert.equal(computePageRenderPriority(6, 5) < computePageRenderPriority(4, 5), true);
  assert.equal(computePageRenderPriority(6, 5) < computePageRenderPriority(7, 5), true);
});

test('computeZoomAnchorFromSlots and computeRestoredScrollTop keep Page 8 locked across 1x -> 2x zoom', () => {
  // Viewport height 800px; focal center at 400px lands right in the middle of Page 8
  const slotsBefore = [
    { page: 7, top: -450, height: 550 },
    { page: 8, top: 120, height: 550 },
    { page: 9, top: 690, height: 550 },
  ];
  const anchor = computeZoomAnchorFromSlots(slotsBefore, 400, 8);
  assert.equal(anchor.page, 8);
  assert.equal(Math.abs(anchor.fraction - (400 - 120) / 550) < 0.001, true);

  // After zooming to 2x, Page 8 starts at docTop = 8000 and is 1100px tall
  const restoredScroll = computeRestoredScrollTop(8000, 1100, anchor);
  // Check where anchor.fraction of Page 8 lands relative to viewport top after setting scrollTop:
  const lineViewportY = 8000 + anchor.fraction * 1100 - restoredScroll;
  assert.equal(Math.abs(lineViewportY - 400) <= 1, true);
});

test('computeEffectivePageRotation preserves intrinsic PDF /Rotate and adds user/auto offsets', () => {
  assert.equal(computeEffectivePageRotation(180, 0), 180);
  assert.equal(computeEffectivePageRotation(90, 0), 90);
  assert.equal(computeEffectivePageRotation(270, 90), 0);
  assert.equal(computeEffectivePageRotation(180, 180), 0);
  assert.equal(computeEffectivePageRotation(undefined, 90), 90);
  assert.equal(computeEffectivePageRotation(0, -90), 270);
});

test('detectAutoUprightRotation detects upside-down and sideways text while ignoring vertical watermarks', () => {
  // Standard PDF upright viewport transform: [1, 0, 0, -1, 0, 842]
  const vp = [1, 0, 0, -1, 0, 842];

  // Normal upright page with a vertical spine watermark stays 0
  assert.equal(
    detectAutoUprightRotation(vp, [
      { str: '1. Aşağıdaki cümlelerin hangisinde ses olayı vardır?', transform: [12, 0, 0, 12, 60, 700] },
      { str: 'www.retrokitap.com', transform: [0, 10, -10, 0, 295, 200] },
    ]),
    0
  );

  // Upside-down text (baseline points -x) -> needs +180°
  assert.equal(
    detectAutoUprightRotation(vp, [
      { str: 'SAYFA 4 TERS YAZILMIS SORU METNI', transform: [-12, 0, 0, -12, 400, 200] },
    ]),
    180
  );

  // Bottom-to-top sideways text (a=0, b=+12 -> vy=-12) -> needs +90° CW
  assert.equal(
    detectAutoUprightRotation(vp, [
      { str: 'YAN DONMUS SORU METNI TEST 01', transform: [0, 12, -12, 0, 100, 100] },
    ]),
    90
  );

  // Top-to-bottom sideways text (a=0, b=-12 -> vy=+12) -> needs +270° CW
  assert.equal(
    detectAutoUprightRotation(vp, [
      { str: 'DIGER YONE DONMUS SORU METNI', transform: [0, -12, 12, 0, 100, 700] },
    ]),
    270
  );

  // Image-only scanned page (no text items) -> stays 0
  assert.equal(detectAutoUprightRotation(vp, []), 0);
});

test('isDrawPanActive enables panning in Scroll mode, Space-hold, or Draw Mode pan tool', () => {
  assert.equal(isDrawPanActive(false, 'pen', false), true);
  assert.equal(isDrawPanActive(true, 'pan', false), true);
  assert.equal(isDrawPanActive(true, 'pen', true), true);
  assert.equal(isDrawPanActive(true, 'pen', false), false);
  assert.equal(isDrawPanActive(true, 'highlighter', false), false);
  assert.equal(isDrawPanActive(true, 'move', false), false);
});

test('computeViewportPanResult handles 4-way continuous scroll, overscroll, and single-page pan', () => {
  // Continuous mode: dragging finger up (dy = -180) scrolls down +180 and pans horizontally
  const mid = computeViewportPanResult({
    viewMode: 'continuous',
    originScrollTop: 400,
    maxScrollTop: 2000,
    originPanX: 20,
    originPanY: 0,
    dx: -65,
    dy: -180,
  });
  assert.deepEqual(mid, { scrollTop: 580, panX: -45, panY: 0 });

  // Continuous mode: dragging past top converts overscroll into positive elastic panY
  const topOver = computeViewportPanResult({
    viewMode: 'continuous',
    originScrollTop: 50,
    maxScrollTop: 2000,
    originPanX: 0,
    originPanY: 0,
    dx: 30,
    dy: 120,
  });
  assert.deepEqual(topOver, { scrollTop: 0, panX: 30, panY: 70 });

  // Continuous mode: dragging past bottom converts overscroll into negative elastic panY
  const botOver = computeViewportPanResult({
    viewMode: 'continuous',
    originScrollTop: 1950,
    maxScrollTop: 2000,
    originPanX: 10,
    originPanY: 0,
    dx: -15,
    dy: -100,
  });
  assert.deepEqual(botOver, { scrollTop: 2000, panX: -5, panY: -50 });

  // Single / double page mode: pans freely in both X and Y without altering scrollTop
  const single = computeViewportPanResult({
    viewMode: 'single',
    originScrollTop: 0,
    maxScrollTop: 0,
    originPanX: -40,
    originPanY: 15,
    dx: 85,
    dy: -60,
  });
  assert.deepEqual(single, { scrollTop: 0, panX: 45, panY: -45 });
});

test('findMatchesInPageTexts matches Turkish words, sentences, and diacritic-free queries accurately', () => {
  const pages = new Map<number, string>([
    [1, 'KPSS Türkçe Ders Notları\nÜnlü Düşmesi ve Ses Bilgisi Kuralları'],
    [2, 'İkinci sayfada fiilimsiler işlenir. İsim-fiil, sıfat-fiil ve zarf-fiil örnekleri.'],
    [3, 'Aşağıdaki cümlelerin hangisinde ünlü düşmesi vardır? Ünlü düşmesi iki kez geçer.'],
  ]);

  assert.equal(cleanSearchableText('  Ünlü   Düşmesi\n  '), 'Ünlü Düşmesi');
  assert.equal(foldTurkishDiacritics('Ünlü Düşmesi İstanbul Şehir'), 'unlu dusmesi istanbul sehir');

  // Diacritic-free query matches Turkish accented words & sentences
  const unluMatches = findMatchesInPageTexts(pages, 'unlu dusmesi');
  assert.equal(unluMatches.length, 2);
  assert.equal(unluMatches[0].page, 1);
  assert.equal(unluMatches[0].countOnPage, 1);
  assert.equal(unluMatches[0].snippet.includes('Ünlü Düşmesi'), true);
  assert.equal(unluMatches[1].page, 3);
  assert.equal(unluMatches[1].countOnPage, 2);

  // Full sentence query with Turkish uppercase İ
  const sentenceMatches = findMatchesInPageTexts(pages, 'İKİNCİ SAYFADA FİİLİMSİLER');
  assert.equal(sentenceMatches.length, 1);
  assert.equal(sentenceMatches[0].page, 2);

  // Empty query returns no matches
  assert.deepEqual(findMatchesInPageTexts(pages, '   '), []);
});

test('buildOcrBatchOrder starts at currentPage, wraps around, and skips cached pages', () => {
  const cached = new Set<number>([1, 4, 6]);
  assert.deepEqual(buildOcrBatchOrder(6, 3, cached), [3, 5, 2]);
  assert.deepEqual(buildOcrBatchOrder(4, 1, new Set([1, 2, 3, 4])), []);
  assert.deepEqual(buildOcrBatchOrder(3, 1, new Set()), [1, 2, 3]);
});

test('cleanLocalOcrText joins hyphenated Turkish line breaks and normalizes whitespace', () => {
  assert.equal(
    cleanLocalOcrText('KPSS Türkçe notlarında fiilim-\nsiler ve ünlü düş-\nmesi anlatılır.\n\n'),
    'KPSS Türkçe notlarında fiilimsiler ve ünlü düşmesi anlatılır.'
  );
  assert.equal(cleanLocalOcrText(''), '');
});

test('parseAiQuestionSolution validates structured payload, extracts answer letter, and formats notes/context', () => {
  const parsed = parseAiQuestionSolution({
    topicTitle: '  Ünlü Düşmesi  ',
    topicSummary: 'İkinci hecesinde dar ünlü bulunan bazı sözcükler ünlüyle başlayan ek alınca dar ünlü düşer.',
    practicalTips: ['  Burun -> burnu, ağız -> ağzı kalıplarını hatırla.  ', ''],
    steps: [
      { title: '1. Adım: Kökü bulalım', explanation: '"Ağzı" sözcüğünün kökü "ağız"dır.' },
      { title: '', explanation: 'Ünlüyle başlayan -ı eki gelince aradaki "ı" düşmüştür.' },
    ],
    optionAnalysis: ['A) Ünsüz benzeşmesi vardır.', 'C) "Ağzı" sözcüğünde ünlü düşmesi vardır.'],
    finalAnswer: 'C Şıkkı',
    finalAnswerLetter: 'c',
  });

  assert.ok(parsed);
  assert.equal(parsed.topicTitle, 'Ünlü Düşmesi');
  assert.equal(parsed.practicalTips.length, 1);
  assert.equal(parsed.steps.length, 2);
  assert.equal(parsed.steps[1].title, '2. Adım');
  assert.equal(parsed.finalAnswerLetter, 'C');

  const note = formatAiSolutionForWrongNote(parsed, 180);
  assert.equal(note.includes('Konu: Ünlü Düşmesi'), true);
  assert.equal(note.length <= 180, true);

  const ctx = buildAiSolutionContextSummary(parsed);
  assert.equal(ctx.includes('1. Adım: Kökü bulalım'), true);
  assert.equal(ctx.includes('Doğru Cevap: C Şıkkı'), true);

  assert.equal(parseAiQuestionSolution({}), null);
  assert.equal(parseAiQuestionSolution(null), null);
});





