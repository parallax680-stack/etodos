import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'w-full' : ''
        }`}
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>Uygulamayı Kur</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800 ${
          compact ? 'w-full' : ''
        }`}
      >
        <Smartphone className="h-4 w-4 shrink-0" />
        <span>{isIOS ? 'iPhone / iPad Kurulumu' : 'Cihaza Kurulum'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between gap-4">
              <h2 id="pwa-guide-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Uygulamayı Ana Ekrana Ekle
              </h2>
              <button
                type="button"
                aria-label="Kurulum rehberini kapat"
                onClick={() => setShowGuide(false)}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>Safari alt çubuğundaki <strong>Paylaş</strong> simgesine dokunun.</li>
                <li>Aşağı kaydırıp <strong>Ana Ekrana Ekle</strong> seçeneğine dokunun.</li>
                <li>Sağ üstten <strong>Ekle</strong> butonuna basın.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-600 dark:text-slate-300 list-decimal pl-5">
                <li>Android Chrome&apos;da sağ üstteki üç nokta menüsünü açın.</li>
                <li><strong>Uygulamayı yükle</strong> veya <strong>Ana ekrana ekle</strong> seçeneğine dokunun.</li>
                <li>Windows bilgisayarda adres çubuğunun sağındaki yükleme simgesini kullanın.</li>
              </ol>
            )}
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
              Kurulumdan sonra uygulama internetsiz olarak tam ekranda çalışır ve PDF dosyalarınız yalnızca bu cihazda saklanır.
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-800 transition-colors"
            >
              Anladım
            </button>
          </div>
        </div>
      )}
    </>
  );
};
