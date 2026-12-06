import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0'
            : 'btn-tactile flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
        <span>Uygulamayı Kur</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            compact
              ? 'btn-tactile inline-flex h-8 items-center gap-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0'
              : 'btn-tactile flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap shrink-0'
          }
        >
          <Share className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
          <span>Ana Ekrana Ekle</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#09090b]/60 p-4 backdrop-blur-[2px]">
            <div className="animate-modal-in coach-card w-full max-w-sm p-5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ink)]">
                  iPhone / iPad Ana Ekrana Ekle
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Kapat"
                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[var(--muted)]">
                <li>
                  1. Safari alt çubuğundaki <strong className="text-[var(--ink)]">Paylaş</strong> simgesine dokun.
                </li>
                <li>
                  2. Aşağı kaydırıp <strong className="text-[var(--ink)]">Ana Ekrana Ekle</strong> seçeneğine dokun.
                </li>
                <li>
                  3. Sağ üstteki <strong className="text-[var(--ink)]">Ekle</strong> butonuna bas; uygulama tam ekran ikonuyla ana ekranına gelir.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="btn-primary mt-4 w-full py-2 text-xs font-semibold"
              >
                Tamam
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
