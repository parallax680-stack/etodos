import React from 'react';
import {
  CheckCircle2,
  ListTodo,
  CalendarDays,
  LineChart,
  Settings,
  Sun,
  Moon,
  Timer,
  Bot,
  X,
  Cloud,
  CloudOff,
  LogOut,
  Loader2,
  BookOpen,
} from 'lucide-react';
import { NavTab, ThemeMode } from '../types';
import { formatStopwatch } from '../utils/dateUtils';
import { useFirebaseAuth } from '../contexts/FirebaseContext';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAiCoach: () => void;
  activeTimerTitle: string | null;
  activeTimerSeconds: number;
  isTimerRunning: boolean;
  todayPendingCount: number;
  weekPlanCount: number;
  completedTopicsCount: number;
  totalTopicsCount: number;
  testRecordsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  onOpenAiCoach,
  activeTimerTitle,
  activeTimerSeconds,
  isTimerRunning,
  todayPendingCount,
  weekPlanCount,
  completedTopicsCount,
  totalTopicsCount,
  testRecordsCount,
  mobileOpen,
  onCloseMobile,
}) => {
  const { user, signingIn, authError, syncStatus, signInWithGoogle, signOutUser } =
    useFirebaseAuth();

  const navItems: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: string;
  }> = [
    {
      id: 'dashboard',
      label: 'Bugün',
      icon: CheckCircle2,
      count: todayPendingCount > 0 ? String(todayPendingCount) : undefined,
    },
    {
      id: 'planner',
      label: 'Haftalık Takvim',
      icon: CalendarDays,
      count: weekPlanCount > 0 ? String(weekPlanCount) : undefined,
    },
    {
      id: 'curriculum',
      label: 'Müfredat Listesi',
      icon: ListTodo,
      count: `${completedTopicsCount}/${totalTopicsCount}`,
    },
    {
      id: 'pdf',
      label: 'PDF & Test',
      icon: BookOpen,
    },
    {
      id: 'journal',
      label: 'Gelişim & Testler',
      icon: LineChart,
      count: testRecordsCount > 0 ? String(testRecordsCount) : undefined,
    },
    {
      id: 'settings',
      label: 'Ayarlar',
      icon: Settings,
    },
  ];

  const content = (
    <div className="flex h-full flex-col justify-between border-r border-[#e4dac8] bg-[#f0e8d9] px-3 py-5 dark:border-[#302923] dark:bg-[#191512]">
      <div>
        <div className="mb-5 flex items-center justify-between px-2">
          <div>
            <span className="font-mono-tech text-[11px] font-medium text-[#6c6358] dark:text-[#a69b8d]">
              2027 Çalışma Defteri
            </span>
            <h1 className="mt-0.5 text-lg font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
              ALES + MEB-AGS
            </h1>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#e5d9c4] lg:hidden dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            aria-label="Menüyü kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Smart Lists ToDo Navigation */}
        <nav className="space-y-0.5" aria-label="Ana menü">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] transition-colors ${
                  active
                    ? 'bg-[#fffdf8] font-semibold text-[#b84a27] shadow-[0_1px_2px_rgba(35,31,27,0.06)] dark:bg-[#29231e] dark:text-[#e07a52]'
                    : 'font-medium text-[#5a5147] hover:bg-[#e7decb] hover:text-[#231f1b] dark:text-[#b5a99a] dark:hover:bg-[#241f1b] dark:hover:text-[#f4ede3]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count && (
                  <span
                    className={`font-mono-tech tabular-nums shrink-0 text-[11px] font-medium ${
                      active
                        ? 'text-[#b84a27] dark:text-[#e07a52]'
                        : 'text-[#8b7f72] dark:text-[#857a6e]'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="space-y-2 pt-4">
        <button
          type="button"
          onClick={() => {
            onOpenAiCoach();
            onCloseMobile();
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#231f1b] px-3 py-2.5 text-[13px] font-semibold text-[#fffdf8] transition hover:bg-[#38312b] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
        >
          <Bot className="h-4 w-4" />
          <span>AI Çalışma Koçu</span>
        </button>

        {activeTimerTitle && (
          <button
            type="button"
            onClick={() => {
              onSelectTab('dashboard');
              onCloseMobile();
            }}
            className="w-full rounded-xl border border-[#3a3129] bg-[#231f1b] p-2.5 text-left text-[#f4ede3] transition hover:border-[#e07a52]/70"
          >
            <div className="flex items-center justify-between text-[11px] font-medium text-[#e07a52]">
              <span className="flex items-center gap-1.5">
                <Timer className="h-3.5 w-3.5" />
                {isTimerRunning ? 'Odak aktif' : 'Duraklatıldı'}
              </span>
              <span className="font-mono-tech tabular-nums font-semibold">
                {formatStopwatch(activeTimerSeconds)}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[#b5a99a]">{activeTimerTitle}</p>
          </button>
        )}

        {user ? (
          <div className="rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-3 py-2 dark:border-[#302923] dark:bg-[#1f1a17]">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#2d6a4f] dark:text-[#52b788]">
                  {syncStatus === 'syncing' ? (
                    <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                  ) : (
                    <Cloud className="h-3 w-3 shrink-0" />
                  )}
                  <span className="truncate">
                    {syncStatus === 'syncing' ? 'Eşitleniyor' : 'Bulut Senkron'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-[#231f1b] dark:text-[#f4ede3]">
                  {user.displayName || user.email || 'Google Hesabı'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                aria-label="Hesaptan çıkış yap"
                title="Çıkış Yap"
                className="rounded-lg p-1.5 text-[#6c6358] transition hover:bg-[#ebe2d2] hover:text-rose-700 dark:text-[#a69b8d] dark:hover:bg-[#29231e] dark:hover:text-rose-400"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-3 py-2 text-left transition hover:border-[#b84a27]/50 hover:bg-[#faf4e8] disabled:opacity-60 dark:border-[#302923] dark:bg-[#1f1a17] dark:hover:border-[#e07a52]/50 dark:hover:bg-[#26201c]"
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                {signingIn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#b84a27] dark:text-[#e07a52]" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-[#6c6358] dark:text-[#a69b8d]" />
                )}
                {signingIn ? 'Bağlanıyor...' : 'Bulut Senkron'}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                Google ile giriş · Telefon + PC
              </span>
            </span>
          </button>
        )}

        {authError && (
          <p className="px-1 text-[11px] text-rose-700 dark:text-rose-400">{authError}</p>
        )}

        <PWAInstallButton />

        <button
          type="button"
          onClick={onToggleTheme}
          className="flex w-full items-center justify-between rounded-xl border border-[#e4dac8] bg-[#fffdf8] px-3 py-2 text-xs font-medium text-[#231f1b] transition hover:bg-[#ebe2d2] dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:hover:bg-[#29231e]"
        >
          <span className="flex items-center gap-2">
            {theme === 'dark' ? (
              <Moon className="h-3.5 w-3.5 text-[#e07a52]" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-[#b84a27]" />
            )}
            {theme === 'dark' ? 'Koyu Espresso' : 'Sıcak Kağıt'}
          </span>
          <span className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">Değiştir</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-60 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={onCloseMobile} />
          <div className="relative z-10 w-72 max-w-[85vw]">{content}</div>
        </div>
      )}
    </>
  );
};
