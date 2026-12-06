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
            ? 'inline-flex items-center gap-1.5 rounded-lg border border-[#b84a27]/40 bg-[#b84a27]/10 px-2.5 py-1.5 text-xs font-semibold text-[#b84a27] transition hover:bg-[#b84a27]/15 dark:border-[#e07a52]/40 dark:bg-[#e07a52]/10 dark:text-[#e07a52] whitespace-nowrap shrink-0'
            : 'flex w-full items-center justify-center gap-2 rounded-xl border border-[#b84a27]/35 bg-[#b84a27]/10 px-3 py-2 text-xs font-semibold text-[#b84a27] transition hover:bg-[#b84a27]/15 dark:border-[#e07a52]/35 dark:bg-[#e07a52]/10 dark:text-[#e07a52] whitespace-nowrap shrink-0'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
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
              ? 'inline-flex items-center gap-1 rounded-lg border border-[#d7cab6] px-2.5 py-1.5 text-xs font-semibold text-[#231f1b] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#f4ede3] dark:hover:bg-[#29231e] whitespace-nowrap shrink-0'
              : 'flex w-full items-center justify-center gap-2 rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3 py-2 text-xs font-semibold text-[#231f1b] transition hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:bg-[#29231e] whitespace-nowrap shrink-0'
          }
        >
          <Share className="h-3.5 w-3.5 shrink-0" />
          <span>Ana Ekrana Ekle</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#151210]/60 p-4 backdrop-blur-xs">
            <div className="w-full max-w-sm rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 shadow-2xl dark:border-[#302923] dark:bg-[#1f1a17]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-editorial text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  iPhone / iPad Ana Ekrana Ekle
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Kapat"
                  className="rounded-lg p-1 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-[#5a5147] dark:text-[#b5a99a]">
                <li>
                  1. Safari alt çubuğundaki <strong>Paylaş</strong> simgesine dokun.
                </li>
                <li>
                  2. Aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğine dokun.
                </li>
                <li>
                  3. Sağ üstteki <strong>Ekle</strong> butonuna bas; uygulama tam ekran ikonuyla ana ekranına gelir.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-xl bg-[#b84a27] py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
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
