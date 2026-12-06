import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-4 z-50 flex items-center gap-2 rounded-xl border border-[#e07a52]/40 bg-[#231f1b] px-3.5 py-2 text-xs font-medium text-[#f4ede3] shadow-lg lg:bottom-4 dark:bg-[#1f1a17]"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-[#e07a52]" />
      <span>Çevrimdışı mod — yerel önbellek kullanılıyor</span>
    </div>
  );
};
