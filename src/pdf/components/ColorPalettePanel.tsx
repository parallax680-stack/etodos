import React, { useEffect, useState } from 'react';
import { Palette, Pipette, X } from 'lucide-react';
import { hexToHsl, hslToHex } from '../utils/studyLogic';

export const CURATED_PALETTE: { hex: string; name: string }[] = [
  // Row 1: Deep Inks & Neutrals
  { hex: '#0f172a', name: 'Gece Siyahı' },
  { hex: '#475569', name: 'Koyu Gri' },
  { hex: '#94a3b8', name: 'Gümüş Gri' },
  { hex: '#78350f', name: 'Kahverengi' },
  { hex: '#b91c1c', name: 'Koyu Kırmızı' },
  { hex: '#dc2626', name: 'Kırmızı' },
  { hex: '#ea580c', name: 'Turuncu' },
  { hex: '#d97706', name: 'Kehribar' },
  // Row 2: Rich Study Accent Colors
  { hex: '#ca8a04', name: 'Hardal' },
  { hex: '#65a30d', name: 'Fıstık Yeşili' },
  { hex: '#15803d', name: 'Orman Yeşili' },
  { hex: '#0d9488', name: 'Turkuaz' },
  { hex: '#0284c7', name: 'Gök Mavisi' },
  { hex: '#1d4ed8', name: 'Kobalt Mavi' },
  { hex: '#4f46e5', name: 'Çivit' },
  { hex: '#7c3aed', name: 'Mor' },
  // Row 3: Vivid & Highlighter Tones
  { hex: '#a21caf', name: 'Eflatun' },
  { hex: '#db2777', name: 'Fuşya Pembe' },
  { hex: '#fde047', name: 'Fosforlu Sarı' },
  { hex: '#bef264', name: 'Fosforlu Limon' },
  { hex: '#86efac', name: 'Fosforlu Yeşil' },
  { hex: '#67e8f9', name: 'Fosforlu Camgöbeği' },
  { hex: '#93c5fd', name: 'Fosforlu Mavi' },
  { hex: '#f9a8d4', name: 'Fosforlu Pembe' },
];

interface ColorPalettePanelProps {
  color: string;
  onChangeColor: (hex: string) => void;
  recentColors: string[];
  strokeWidthScale: number;
  onChangeStrokeWidthScale: (scale: number) => void;
  onClose: () => void;
}

export const ColorPalettePanel: React.FC<ColorPalettePanelProps> = ({
  color,
  onChangeColor,
  recentColors,
  strokeWidthScale,
  onChangeStrokeWidthScale,
  onClose,
}) => {
  const [hsl, setHsl] = useState<{ h: number; s: number; l: number }>(() => hexToHsl(color));
  const [hexDraft, setHexDraft] = useState<string>(color);

  useEffect(() => {
    setHsl(hexToHsl(color));
    setHexDraft(color);
  }, [color]);

  const applyHsl = (next: { h: number; s: number; l: number }) => {
    setHsl(next);
    const nextHex = hslToHex(next.h, next.s, next.l);
    setHexDraft(nextHex);
    onChangeColor(nextHex);
  };

  const handleHexInputChange = (val: string) => {
    setHexDraft(val);
    const cleaned = val.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
      onChangeColor(cleaned.toLowerCase());
    }
  };

  return (
    <div
      role="dialog"
      aria-label="Renk skalası ve çizgi kalınlığı"
      data-testid="color-palette-panel"
      onPointerDown={(e) => e.stopPropagation()}
      className="w-full max-h-[68vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl md:w-72 md:max-h-none md:p-3.5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 text-blue-700 dark:text-blue-400" />
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
            Renk Skalası ve Palet
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Renk panelini kapat"
          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Rich 24-Swatch Grid */}
      <div className="mt-3">
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Hazır Renkler
        </span>
        <div className="mt-1.5 grid grid-cols-8 gap-1.5">
          {CURATED_PALETTE.map((swatch) => {
            const active = color.toLowerCase() === swatch.hex.toLowerCase();
            return (
              <button
                key={swatch.hex}
                type="button"
                title={swatch.name}
                aria-label={`Renk ${swatch.name}`}
                aria-pressed={active}
                onClick={() => onChangeColor(swatch.hex)}
                className={`h-6 w-6 rounded-md border transition-transform ${
                  active
                    ? 'scale-110 border-slate-900 ring-2 ring-blue-600/60 dark:border-white'
                    : 'border-slate-300/80 hover:scale-105 dark:border-slate-700'
                }`}
                style={{ backgroundColor: swatch.hex }}
              />
            );
          })}
        </div>
      </div>

      {/* Interactive HSL Color Spectrum Sliders */}
      <div className="mt-3.5 space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Renk Skalası
          </span>
          <span className="font-mono text-[11px] font-semibold uppercase text-slate-700 tabular-nums dark:text-slate-200">
            {color}
          </span>
        </div>

        {/* Hue Rainbow Bar */}
        <div>
          <label
            htmlFor="color-hue-slider"
            className="mb-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400"
          >
            <span>Ton (Hue)</span>
            <span className="font-mono tabular-nums">{hsl.h}°</span>
          </label>
          <input
            id="color-hue-slider"
            type="range"
            min={0}
            max={359}
            value={hsl.h}
            onChange={(e) => applyHsl({ ...hsl, h: Number(e.target.value) })}
            className="h-3 w-full cursor-pointer appearance-none rounded-full"
            style={{
              background:
                'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
            }}
          />
        </div>

        {/* Saturation Slider */}
        <div>
          <label
            htmlFor="color-sat-slider"
            className="mb-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400"
          >
            <span>Doygunluk</span>
            <span className="font-mono tabular-nums">%{hsl.s}</span>
          </label>
          <input
            id="color-sat-slider"
            type="range"
            min={0}
            max={100}
            value={hsl.s}
            onChange={(e) => applyHsl({ ...hsl, s: Number(e.target.value) })}
            className="h-2.5 w-full cursor-pointer appearance-none rounded-full"
            style={{
              background: `linear-gradient(to right, ${hslToHex(hsl.h, 0, hsl.l)}, ${hslToHex(
                hsl.h,
                100,
                hsl.l
              )})`,
            }}
          />
        </div>

        {/* Lightness Slider */}
        <div>
          <label
            htmlFor="color-light-slider"
            className="mb-1 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400"
          >
            <span>Parlaklık</span>
            <span className="font-mono tabular-nums">%{hsl.l}</span>
          </label>
          <input
            id="color-light-slider"
            type="range"
            min={10}
            max={92}
            value={hsl.l}
            onChange={(e) => applyHsl({ ...hsl, l: Number(e.target.value) })}
            className="h-2.5 w-full cursor-pointer appearance-none rounded-full"
            style={{
              background: `linear-gradient(to right, #111827, ${hslToHex(
                hsl.h,
                hsl.s,
                50
              )}, #f8fafc)`,
            }}
          />
        </div>

        {/* Custom Native Spectrum Picker + HEX Input */}
        <div className="flex items-center gap-2 pt-0.5">
          <label
            className="relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            title="Sistem renk seçicisini aç"
          >
            <span
              className="h-4 w-4 rounded-sm border border-slate-300 dark:border-slate-600"
              style={{ backgroundColor: color }}
            />
            <Pipette className="h-3.5 w-3.5" />
            <span>Özel</span>
            <input
              type="color"
              aria-label="Özel renk seçici"
              value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1d4ed8'}
              onChange={(e) => onChangeColor(e.target.value)}
              className="sr-only"
            />
          </label>
          <input
            type="text"
            aria-label="HEX renk kodu"
            value={hexDraft}
            onChange={(e) => handleHexInputChange(e.target.value)}
            maxLength={7}
            className="h-8 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </div>

      {/* Recent Colors */}
      {recentColors.length > 0 && (
        <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Son Kullanılanlar
          </span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {recentColors.map((rc) => (
              <button
                key={rc}
                type="button"
                aria-label={`Son renk ${rc}`}
                onClick={() => onChangeColor(rc)}
                className={`h-5 w-5 rounded-md border ${
                  color.toLowerCase() === rc.toLowerCase()
                    ? 'border-slate-900 ring-2 ring-blue-600/50 dark:border-white'
                    : 'border-slate-300 dark:border-slate-700'
                }`}
                style={{ backgroundColor: rc }}
              />
            ))}
          </div>
        </div>
      )}

      {/* Stroke Thickness Control */}
      <div className="mt-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
        <label
          htmlFor="stroke-width-slider"
          className="mb-1 flex items-center justify-between text-[11px] font-medium text-slate-600 dark:text-slate-300"
        >
          <span>Çizgi Kalınlığı</span>
          <span className="font-mono tabular-nums">{strokeWidthScale.toFixed(1)}x</span>
        </label>
        <input
          id="stroke-width-slider"
          type="range"
          min={0.5}
          max={2.5}
          step={0.1}
          value={strokeWidthScale}
          onChange={(e) => onChangeStrokeWidthScale(Number(e.target.value))}
          className="h-2 w-full cursor-pointer accent-blue-700"
        />
      </div>
    </div>
  );
};
