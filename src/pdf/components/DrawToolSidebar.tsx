import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  Camera,
  Check,
  ChevronDown,
  Circle,
  CircleDot,
  Crop,
  Diamond,
  Eraser,
  EyeOff,
  Hand,
  Heart,
  HelpCircle,
  Highlighter,
  MessageSquarePlus,
  Minus,
  MoreHorizontal,
  Move,
  Palette,
  PenTool,
  Plus,
  Redo2,
  Sparkles,
  Square,
  Stamp,
  Star,
  Triangle,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import type { ShapeKind, StampKind } from '../types/models';
import type { ActiveDrawTool } from './PdfPageCanvas';
import { ColorPalettePanel } from './ColorPalettePanel';

interface DrawToolSidebarProps {
  activeTool: ActiveDrawTool;
  onSelectTool: (tool: ActiveDrawTool) => void;
  shapeKind: ShapeKind;
  onSelectShapeKind: (kind: ShapeKind) => void;
  stampKind: StampKind;
  onSelectStampKind: (kind: StampKind) => void;
  stampSize: number;
  onChangeStampSize: (size: number) => void;
  strokeColor: string;
  onChangeStrokeColor: (hex: string) => void;
  recentColors: string[];
  strokeWidthScale: number;
  onChangeStrokeWidthScale: (scale: number) => void;
  showColorPanel: boolean;
  onToggleColorPanel: () => void;
  onCloseColorPanel: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onCloseDrawMode: () => void;
  isCompactLandscape?: boolean;
}

const TOOL_LIST: {
  id: ActiveDrawTool;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'pan', label: 'Sayfayı Kaydır', shortLabel: 'Kaydır', icon: Hand },
  { id: 'move', label: 'Taşı / Seç', shortLabel: 'Taşı', icon: Move },
  { id: 'option-pick', label: 'Şık İşaretle', shortLabel: 'Şık', icon: CircleDot },
  { id: 'highlighter', label: 'Fosforlu', shortLabel: 'Fosforlu', icon: Highlighter },
  { id: 'pen', label: 'Kalem', shortLabel: 'Kalem', icon: PenTool },
  { id: 'smart-write', label: 'Akıllı Yazı', shortLabel: 'Akıllı', icon: Sparkles },
  { id: 'shape', label: 'Şekil', shortLabel: 'Şekil', icon: ArrowUpRight },
  { id: 'stamp', label: 'Damga', shortLabel: 'Damga', icon: Stamp },
  { id: 'textbox', label: 'Metin', shortLabel: 'Metin', icon: Type },
  { id: 'pin', label: 'İğne Not', shortLabel: 'Not', icon: MessageSquarePlus },
  { id: 'band', label: 'Kapatma Bandı', shortLabel: 'Bant', icon: EyeOff },
  { id: 'eraser', label: 'Silgi', shortLabel: 'Silgi', icon: Eraser },
  { id: 'snapshot', label: 'Görüntü Al', shortLabel: 'Kırp', icon: Camera },
  { id: 'wrong-box', label: 'Yanlış Seç', shortLabel: 'Yanlış', icon: Crop },
];

const SHAPE_OPTIONS: {
  id: ShapeKind;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'line', label: 'Çizgi', icon: Minus },
  { id: 'dashed', label: 'Kesikli', icon: MoreHorizontal },
  { id: 'arrow', label: 'Ok', icon: ArrowUpRight },
  { id: 'double-arrow', label: 'Çift Ok', icon: ArrowLeftRight },
  { id: 'rect', label: 'Kutu', icon: Square },
  { id: 'circle', label: 'Daire', icon: Circle },
  { id: 'triangle', label: 'Üçgen', icon: Triangle },
  { id: 'diamond', label: 'Elmas', icon: Diamond },
  { id: 'star', label: 'Yıldız', icon: Star },
];

const STAMP_OPTIONS: {
  id: Exclude<StampKind, 'choice'>;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  colorClass: string;
}[] = [
  { id: 'check', label: 'Doğru', icon: Check, colorClass: 'text-emerald-600' },
  { id: 'cross', label: 'Yanlış', icon: X, colorClass: 'text-red-600' },
  { id: 'question', label: 'Soru', icon: HelpCircle, colorClass: 'text-amber-600' },
  { id: 'star', label: 'Önemli', icon: Star, colorClass: 'text-blue-600' },
  { id: 'alert', label: 'Dikkat', icon: AlertTriangle, colorClass: 'text-orange-600' },
  { id: 'heart', label: 'Favori', icon: Heart, colorClass: 'text-pink-600' },
];

export const DrawToolSidebar: React.FC<DrawToolSidebarProps> = ({
  activeTool,
  onSelectTool,
  shapeKind,
  onSelectShapeKind,
  stampKind,
  onSelectStampKind,
  stampSize,
  onChangeStampSize,
  strokeColor,
  onChangeStrokeColor,
  recentColors,
  strokeWidthScale,
  onChangeStrokeWidthScale,
  showColorPanel,
  onToggleColorPanel,
  onCloseColorPanel,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onCloseDrawMode,
  isCompactLandscape = false,
}) => {
  const [mobileSubSheet, setMobileSubSheet] = useState<'shape' | 'stamp' | null>(null);

  const handleMobileToolClick = (toolId: ActiveDrawTool) => {
    onCloseColorPanel();
    if (toolId === 'shape') {
      if (activeTool === 'shape') {
        setMobileSubSheet((prev) => (prev === 'shape' ? null : 'shape'));
      } else {
        onSelectTool('shape');
        setMobileSubSheet('shape');
      }
      return;
    }
    if (toolId === 'stamp') {
      if (activeTool === 'stamp') {
        setMobileSubSheet((prev) => (prev === 'stamp' ? null : 'stamp'));
      } else {
        onSelectTool('stamp');
        setMobileSubSheet('stamp');
      }
      return;
    }
    setMobileSubSheet(null);
    onSelectTool(toolId);
  };

  if (isCompactLandscape) {
    return (
      <>
        {/* PHONE LANDSCAPE (e.g. 873x393): Ultra-slim 44px left icon rail — steals 0px vertical height! */}
        <aside
          aria-label="Yatay mobil çizim çubuğu"
          data-testid="landscape-draw-rail"
          className="relative z-20 flex w-11 shrink-0 flex-col items-center border-r border-neutral-200 bg-white py-1 dark:border-neutral-800 dark:bg-neutral-900"
        >
          {/* Pinned Color Swatch */}
          <button
            type="button"
            onClick={() => {
              setMobileSubSheet(null);
              onToggleColorPanel();
            }}
            aria-expanded={showColorPanel}
            aria-label="Mobil renk paletini aç"
            data-testid="landscape-open-color-btn"
            className={`mb-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
              showColorPanel
                ? 'border-blue-600 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/60'
                : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
            }`}
          >
            <span
              className="h-4 w-4 rounded-sm border border-slate-400/70"
              style={{ backgroundColor: strokeColor }}
            />
          </button>

          {/* Vertically Scrollable Icon Tools */}
          <div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {TOOL_LIST.map((tool) => {
              const Icon = tool.icon;
              const active = activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  title={tool.label}
                  aria-label={tool.label}
                  aria-pressed={active}
                  onClick={() => handleMobileToolClick(tool.id)}
                  className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-blue-700 text-white shadow-xs'
                      : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                </button>
              );
            })}
          </div>

          {/* Pinned Undo / Redo */}
          <div className="mt-1 flex shrink-0 flex-col items-center gap-0.5 border-t border-slate-200 pt-1 dark:border-slate-800">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Geri al"
              className="inline-flex h-7 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="İleri al"
              className="inline-flex h-7 w-8 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </aside>

        {/* Landscape Floating Color Panel (scrolls neatly within 393px screen height) */}
        {showColorPanel && (
          <div
            className="fixed left-[50px] top-10 bottom-10 z-40 flex items-center"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <div className="max-h-full w-[290px] overflow-y-auto rounded-2xl shadow-2xl">
              <ColorPalettePanel
                color={strokeColor}
                onChangeColor={onChangeStrokeColor}
                recentColors={recentColors}
                strokeWidthScale={strokeWidthScale}
                onChangeStrokeWidthScale={onChangeStrokeWidthScale}
                onClose={onCloseColorPanel}
              />
            </div>
          </div>
        )}

        {/* Landscape Compact Shape / Stamp Floating Popover */}
        {mobileSubSheet && !showColorPanel && (
          <div
            role="dialog"
            aria-label={mobileSubSheet === 'shape' ? 'Şekil seçici' : 'Damga seçici'}
            data-testid={`mobile-${mobileSubSheet}-sheet`}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed left-[50px] bottom-2 z-40 max-h-[calc(100vh-44px)] w-[270px] overflow-y-auto rounded-2xl border border-neutral-200 bg-white p-2.5 shadow-2xl dark:border-neutral-800 dark:bg-neutral-900"
          >
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                {mobileSubSheet === 'shape' ? 'Şekil Seç' : 'Damga ve Boyut'}
              </span>
              <button
                type="button"
                aria-label="Alt menüyü kapat"
                onClick={() => setMobileSubSheet(null)}
                className="inline-flex h-6 w-6 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            {mobileSubSheet === 'shape' ? (
              <div className="grid grid-cols-3 gap-1">
                {SHAPE_OPTIONS.map((sk) => {
                  const Icon = sk.icon;
                  const active = shapeKind === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      aria-label={`Şekil: ${sk.label}`}
                      onClick={() => {
                        onSelectShapeKind(sk.id);
                        setMobileSubSheet(null);
                      }}
                      className={`flex items-center justify-center gap-1 rounded-lg border py-1.5 text-[11px] font-medium ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Icon className="h-3 w-3 shrink-0" />
                      <span>{sk.label}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1">
                  {STAMP_OPTIONS.map((st) => {
                    const Icon = st.icon;
                    const active = stampKind === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        aria-label={`Damga: ${st.label}`}
                        onClick={() => onSelectStampKind(st.id)}
                        className={`inline-flex min-h-[30px] items-center justify-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-slate-900 dark:border-blue-400 dark:bg-blue-950/60 dark:text-white'
                            : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                        }`}
                      >
                        <Icon className={`h-3 w-3 shrink-0 ${st.colorClass}`} />
                        <span>{st.label}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-800/70">
                  <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 dark:text-slate-300">
                    <span>Boyut</span>
                    <span className="font-mono tabular-nums">%{Math.round(stampSize * 100)}</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Damga boyutu"
                    min={0.6}
                    max={3.0}
                    step={0.1}
                    value={stampSize}
                    onChange={(e) => onChangeStampSize(Number(e.target.value))}
                    className="mt-1 h-1.5 w-full cursor-pointer accent-blue-700"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <>
      {/* 1. DESKTOP (md+): Left Vertical Drawing Dock + Separate Side Color Panel */}
      <aside
        aria-label="Çizim araçları sol paneli"
        data-testid="draw-tool-sidebar"
        className="relative z-20 hidden w-[168px] shrink-0 flex-col border-r border-slate-200 bg-white md:flex dark:border-slate-800 dark:bg-slate-900"
      >
        {/* Header + Undo/Redo */}
        <div className="flex items-center justify-between border-b border-slate-100 px-2.5 py-2 dark:border-slate-800">
          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            Çizim Araçları
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              aria-label="Geri al"
              title="Geri Al (Ctrl+Z)"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              aria-label="İleri al"
              title="İleri Al (Ctrl+Y)"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCloseDrawMode}
              aria-label="Çizim panelini kapat"
              title="Kaydırma moduna dön"
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Main Vertical Tool List */}
        <div className="flex-1 space-y-1 overflow-y-auto px-2 py-2">
          {TOOL_LIST.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => onSelectTool(tool.id)}
                aria-pressed={active}
                className={`flex min-h-[34px] w-full items-center gap-2 rounded-xl px-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{tool.label}</span>
              </button>
            );
          })}

          {activeTool === 'pan' && (
            <p className="mt-1 rounded-xl bg-blue-50 px-2.5 py-2 text-[10px] leading-relaxed text-blue-800 dark:bg-blue-950/60 dark:text-blue-200">
              Çizimden çıkmadan sayfayı 4 yöne kaydır. Kalemdeyken 2 parmakla da sayfayı hareket ettirebilirsin.
            </p>
          )}

          {activeTool === 'move' && (
            <p className="mt-1 rounded-xl bg-slate-50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
              Sayfadaki yazı, damga, şekil, çizgi veya bantları tutup istediğin yere sürükle.
            </p>
          )}

          {activeTool === 'option-pick' && (
            <p className="mt-1 rounded-xl bg-slate-50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
              Sayfada herhangi bir yere tıkla ve A–E şıkkını anında işaretle (test tanımlı olmasa bile çalışır).
            </p>
          )}

          {activeTool === 'smart-write' && (
            <p className="mt-1 rounded-xl bg-slate-50 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500 dark:bg-slate-800/70 dark:text-slate-400">
              El yazısıyla yaz; 1,5 sn duraklayınca temiz metne dönüşür. Sonra istediğin yere taşıyabilirsin.
            </p>
          )}

          {/* Contextual Expanded Shapes Grid (9 shapes) */}
          {activeTool === 'shape' && (
            <div className="mt-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <span className="block px-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Şekil Seç ({SHAPE_OPTIONS.length})
              </span>
              <div className="mt-1.5 grid grid-cols-3 gap-1">
                {SHAPE_OPTIONS.map((sk) => {
                  const Icon = sk.icon;
                  const active = shapeKind === sk.id;
                  return (
                    <button
                      key={sk.id}
                      type="button"
                      title={sk.label}
                      aria-label={`Şekil: ${sk.label}`}
                      aria-pressed={active}
                      onClick={() => onSelectShapeKind(sk.id)}
                      className={`flex flex-col items-center justify-center gap-0.5 rounded-lg border py-1.5 text-[10px] font-medium transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span className="max-w-full truncate px-0.5">{sk.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Contextual Expanded Stamps + Size Controls */}
          {activeTool === 'stamp' && (
            <div className="mt-2 space-y-2 border-t border-slate-100 pt-2 dark:border-slate-800">
              <div>
                <span className="block px-1 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                  Damga Türü
                </span>
                <div className="mt-1.5 grid grid-cols-2 gap-1">
                  {STAMP_OPTIONS.map((st) => {
                    const Icon = st.icon;
                    const active = stampKind === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        aria-label={`Damga: ${st.label}`}
                        aria-pressed={active}
                        onClick={() => onSelectStampKind(st.id)}
                        className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium transition-colors ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-slate-900 dark:border-blue-400 dark:bg-blue-950/60 dark:text-white'
                            : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className={`h-3.5 w-3.5 shrink-0 ${st.colorClass}`} />
                        <span className="truncate">{st.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 p-2 dark:bg-slate-800/70">
                <div className="flex items-center justify-between text-[10px] font-medium text-slate-600 dark:text-slate-300">
                  <span>Damga Boyutu</span>
                  <span className="font-mono tabular-nums">%{Math.round(stampSize * 100)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Damgayı küçült"
                    onClick={() =>
                      onChangeStampSize(Math.max(0.6, Math.round((stampSize - 0.2) * 10) / 10))
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <input
                    type="range"
                    aria-label="Damga boyutu"
                    min={0.6}
                    max={3.0}
                    step={0.1}
                    value={stampSize}
                    onChange={(e) => onChangeStampSize(Number(e.target.value))}
                    className="h-1.5 flex-1 cursor-pointer accent-blue-700"
                  />
                  <button
                    type="button"
                    aria-label="Damgayı büyüt"
                    onClick={() =>
                      onChangeStampSize(Math.min(3.0, Math.round((stampSize + 0.2) * 10) / 10))
                    }
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Dedicated Separate Color Panel Trigger at Bottom of Desktop Left Dock */}
        <div className="border-t border-slate-200 p-2 dark:border-slate-800">
          <button
            type="button"
            onClick={onToggleColorPanel}
            aria-expanded={showColorPanel}
            aria-label="Renk skalası panelini aç"
            data-testid="open-color-panel-btn"
            className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
              showColorPanel
                ? 'border-blue-600 bg-blue-50 text-blue-800 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-200'
                : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="h-5 w-5 shrink-0 rounded-md border border-slate-300 shadow-xs dark:border-slate-600"
                style={{ backgroundColor: strokeColor }}
              />
              <span className="truncate">Renk Paleti</span>
            </span>
            <Palette className="h-4 w-4 shrink-0 opacity-75" />
          </button>
        </div>

        {/* Desktop Separate Floating Color Spectrum Panel beside the Left Dock */}
        {showColorPanel && (
          <div className="absolute bottom-2 left-[176px] z-40">
            <ColorPalettePanel
              color={strokeColor}
              onChangeColor={onChangeStrokeColor}
              recentColors={recentColors}
              strokeWidthScale={strokeWidthScale}
              onChangeStrokeWidthScale={onChangeStrokeWidthScale}
              onClose={onCloseColorPanel}
            />
          </div>
        )}
      </aside>

      {/* 2. MOBILE PORTRAIT (< md): Slim Thumb-Zone Docked Strip (PDF stays 100% full width!) */}
      <div
        aria-label="Mobil çizim araç çubuğu"
        data-testid="mobile-draw-bar"
        className="fixed inset-x-0 bottom-[42px] z-30 flex h-10 items-center gap-1 border-t border-slate-200 bg-white/95 px-1.5 backdrop-blur-md md:hidden dark:border-slate-800 dark:bg-slate-900/95"
      >
        {/* Pinned Color Swatch Trigger */}
        <button
          type="button"
          onClick={() => {
            setMobileSubSheet(null);
            onToggleColorPanel();
          }}
          aria-expanded={showColorPanel}
          aria-label="Mobil renk paletini aç"
          data-testid="mobile-open-color-btn"
          className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors ${
            showColorPanel
              ? 'border-blue-600 bg-blue-50 dark:border-blue-400 dark:bg-blue-950/60'
              : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800'
          }`}
        >
          <span
            className="h-4 w-4 rounded-sm border border-slate-400/70 shadow-xs"
            style={{ backgroundColor: strokeColor }}
          />
        </button>

        {/* Scrollable Compact Tool Chips */}
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TOOL_LIST.map((tool) => {
            const Icon = tool.icon;
            const active = activeTool === tool.id;
            const hasMenu = tool.id === 'shape' || tool.id === 'stamp';
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => handleMobileToolClick(tool.id)}
                aria-label={tool.label}
                aria-pressed={active}
                className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-[11px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-700 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-700 active:bg-slate-200 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tool.shortLabel}</span>
                {hasMenu && active && <ChevronDown className="h-3 w-3 opacity-80" />}
              </button>
            );
          })}
        </div>

        {/* Pinned Compact Undo / Redo */}
        <div className="flex shrink-0 items-center gap-0.5 border-l border-slate-200 pl-1 dark:border-slate-800">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Geri al"
            className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="İleri al"
            className="inline-flex h-8 w-7 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 disabled:opacity-30 dark:text-slate-300"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 3. MOBILE CENTERED FLOATING COLOR SHEET (Never overflows 393px screen!) */}
      {showColorPanel && (
        <div
          className="fixed inset-x-2.5 bottom-[88px] z-40 mx-auto max-w-[360px] md:hidden"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <ColorPalettePanel
            color={strokeColor}
            onChangeColor={onChangeStrokeColor}
            recentColors={recentColors}
            strokeWidthScale={strokeWidthScale}
            onChangeStrokeWidthScale={onChangeStrokeWidthScale}
            onClose={onCloseColorPanel}
          />
        </div>
      )}

      {/* 4. MOBILE COMPACT SHAPE / STAMP SUB-PICKER SHEET */}
      {mobileSubSheet && !showColorPanel && (
        <div
          role="dialog"
          aria-label={mobileSubSheet === 'shape' ? 'Şekil seçici' : 'Damga seçici'}
          data-testid={`mobile-${mobileSubSheet}-sheet`}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-x-2.5 bottom-[88px] z-40 mx-auto max-w-[360px] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl md:hidden dark:border-slate-800 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {mobileSubSheet === 'shape' ? 'Şekil Seç' : 'Damga ve Boyut'}
            </span>
            <button
              type="button"
              aria-label="Alt menüyü kapat"
              onClick={() => setMobileSubSheet(null)}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {mobileSubSheet === 'shape' ? (
            <div className="grid grid-cols-3 gap-1.5">
              {SHAPE_OPTIONS.map((sk) => {
                const Icon = sk.icon;
                const active = shapeKind === sk.id;
                return (
                  <button
                    key={sk.id}
                    type="button"
                    aria-label={`Şekil: ${sk.label}`}
                    onClick={() => {
                      onSelectShapeKind(sk.id);
                      setMobileSubSheet(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-blue-700 dark:border-blue-400 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{sk.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-1.5">
                {STAMP_OPTIONS.map((st) => {
                  const Icon = st.icon;
                  const active = stampKind === st.id;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      aria-label={`Damga: ${st.label}`}
                      onClick={() => onSelectStampKind(st.id)}
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-xl border px-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50 text-slate-900 dark:border-blue-400 dark:bg-blue-950/60 dark:text-white'
                          : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <Icon className={`h-3.5 w-3.5 shrink-0 ${st.colorClass}`} />
                      <span>{st.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="rounded-xl bg-slate-50 p-2.5 dark:bg-slate-800/70">
                <div className="flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  <span>Damga Boyutu</span>
                  <span className="font-mono tabular-nums">%{Math.round(stampSize * 100)}</span>
                </div>
                <div className="mt-1.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    aria-label="Damgayı küçült"
                    onClick={() =>
                      onChangeStampSize(Math.max(0.6, Math.round((stampSize - 0.2) * 10) / 10))
                    }
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    aria-label="Damga boyutu"
                    min={0.6}
                    max={3.0}
                    step={0.1}
                    value={stampSize}
                    onChange={(e) => onChangeStampSize(Number(e.target.value))}
                    className="h-2 flex-1 cursor-pointer accent-blue-700"
                  />
                  <button
                    type="button"
                    aria-label="Damgayı büyüt"
                    onClick={() =>
                      onChangeStampSize(Math.min(3.0, Math.round((stampSize + 0.2) * 10) / 10))
                    }
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
