import React from 'react';
import {
  BarChart3,
  BookOpen,
  ClipboardX,
  Plus,
  Settings,
  Sparkles,
} from 'lucide-react';
import type { AppRoute } from '../types/models';

interface NavigationShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  onOpenAddPdf: () => void;
  onOpenAiMode: () => void;
  wrongCount: number;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: Exclude<AppRoute, 'reader'>;
  label: string;
  mobileLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'home', label: 'Kütüphane', mobileLabel: 'Kütüphane', icon: BookOpen },
  { id: 'wrong-notebook', label: 'Yanlış Defteri', mobileLabel: 'Yanlışlar', icon: ClipboardX },
  { id: 'stats', label: 'Çalışma Takibi', mobileLabel: 'Takip', icon: BarChart3 },
  { id: 'settings', label: 'PDF Ayarları', mobileLabel: 'Ayarlar', icon: Settings },
];

export const NavigationShell: React.FC<NavigationShellProps> = ({
  activeRoute,
  onNavigate,
  onOpenAddPdf,
  onOpenAiMode,
  wrongCount,
  children,
}) => {
  return (
    <div className="space-y-5">
      {/* Sub-navigation bar inside Kokpit's PDF & Test tab (zero overlap with outer Sidebar/BottomNav) */}
      <div className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-3 shadow-xs dark:border-[#302923] dark:bg-[#1f1a17]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:text-sm ${
                    isActive
                      ? 'bg-[#b84a27] text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]'
                      : 'text-slate-700 hover:bg-[#f1eadc] dark:text-slate-200 dark:hover:bg-[#29231e]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="hidden sm:inline">{item.label}</span>
                  <span className="sm:hidden">{item.mobileLabel}</span>
                  {item.id === 'wrong-notebook' && wrongCount > 0 && (
                    <span
                      className={`ml-0.5 rounded-full px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        isActive
                          ? 'bg-white/20 text-white dark:bg-black/20 dark:text-[#151210]'
                          : 'bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300'
                      }`}
                    >
                      {wrongCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAiMode}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors whitespace-nowrap sm:text-sm dark:border-blue-900/60 dark:bg-blue-950/50 dark:text-blue-200"
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>AI Modu</span>
            </button>
            <button
              type="button"
              onClick={onOpenAddPdf}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-blue-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap sm:text-sm"
            >
              <Plus className="h-4 w-4 shrink-0" />
              <span>PDF Ekle</span>
            </button>
          </div>
        </div>
      </div>

      <div className="min-w-0">{children}</div>
    </div>
  );
};
