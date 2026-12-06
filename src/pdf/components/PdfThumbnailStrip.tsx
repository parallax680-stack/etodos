import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { getAutoUprightCorrection, type PDFDocumentProxy } from '../utils/pdfEngine';
import { computeEffectivePageRotation } from '../utils/studyLogic';

interface ThumbItemProps {
  pdfDoc: PDFDocumentProxy;
  pageNumber: number;
  isCurrent: boolean;
  isBookmarked: boolean;
  onSelect: (page: number) => void;
}

const ThumbnailItem: React.FC<ThumbItemProps> = ({
  pdfDoc,
  pageNumber,
  isCurrent,
  isBookmarked,
  onSelect,
}) => {
  const containerRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        setVisible(entries[0]?.isIntersecting ?? false);
      },
      { rootMargin: '140px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible) {
      const c = canvasRef.current;
      if (c) {
        c.width = 0;
        c.height = 0;
      }
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    const renderThumb = async () => {
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const autoCorrection = await getAutoUprightCorrection(pdfDoc, pageNumber);
        if (cancelled) return;
        const effectiveRotation = computeEffectivePageRotation(page.rotate, autoCorrection);
        const base = page.getViewport({ scale: 1, rotation: effectiveRotation });
        const scale = 112 / Math.max(1, base.width);
        const vp = page.getViewport({ scale, rotation: effectiveRotation });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.ceil(vp.width);
        canvas.height = Math.ceil(vp.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: vp,
        }) as unknown as { cancel: () => void; promise: Promise<void> };
        await renderTask.promise;
      } catch {
        // cancelled or unloaded
      }
    };

    void renderThumb();

    return () => {
      cancelled = true;
      if (renderTask) {
        try {
          renderTask.cancel();
        } catch {
          // ignore
        }
      }
    };
  }, [visible, pdfDoc, pageNumber]);

  return (
    <button
      ref={containerRef}
      type="button"
      onClick={() => onSelect(pageNumber)}
      aria-current={isCurrent ? 'page' : undefined}
      className={`group flex w-full flex-col items-center gap-1.5 rounded-xl p-2 transition-colors ${
        isCurrent
          ? 'bg-blue-50 ring-2 ring-blue-600 dark:bg-blue-950/60 dark:ring-blue-400'
          : 'hover:bg-slate-100 dark:hover:bg-slate-800/80'
      }`}
    >
      <div className="relative flex min-h-[120px] w-[112px] items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white shadow-xs dark:border-slate-700">
        <canvas ref={canvasRef} className="block max-w-full" />
        {isBookmarked && (
          <span
            aria-label="Yer imi var"
            className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-white"
          />
        )}
      </div>
      <span
        className={`font-mono text-[11px] tabular-nums ${
          isCurrent
            ? 'font-bold text-blue-700 dark:text-blue-300'
            : 'text-slate-600 dark:text-slate-400'
        }`}
      >
        {pageNumber}
      </span>
    </button>
  );
};

interface PdfThumbnailStripProps {
  pdfDoc: PDFDocumentProxy;
  currentPage: number;
  bookmarkedPages: Set<number>;
  onSelectPage: (page: number) => void;
  onClose: () => void;
}

export const PdfThumbnailStrip: React.FC<PdfThumbnailStripProps> = ({
  pdfDoc,
  currentPage,
  bookmarkedPages,
  onSelectPage,
  onClose,
}) => {
  const pages = Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1);

  return (
    <aside
      aria-label="Sayfa önizlemeleri"
      className="fixed inset-y-14 left-0 z-30 flex w-40 flex-col border-r border-slate-200 bg-white shadow-xl lg:static lg:inset-auto lg:shadow-none dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 dark:border-slate-800">
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Sayfalar ({pdfDoc.numPages})
        </span>
        <button
          type="button"
          aria-label="Küçük resimleri kapat"
          onClick={onClose}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-2">
        {pages.map((p) => (
          <ThumbnailItem
            key={p}
            pdfDoc={pdfDoc}
            pageNumber={p}
            isCurrent={p === currentPage}
            isBookmarked={bookmarkedPages.has(p)}
            onSelect={onSelectPage}
          />
        ))}
      </div>
    </aside>
  );
};
