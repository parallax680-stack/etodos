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
      label: 'Günlük Program',
      icon: CheckCircle2,
      count: todayPendingCount > 0 ? String(todayPendingCount) : undefined,
    },
    {
      id: 'planner',
      label: 'Haftalık Plan',
      icon: CalendarDays,
      count: weekPlanCount > 0 ? String(weekPlanCount) : undefined,
    },
    {
      id: 'curriculum',
      label: 'Yol Haritası',
      icon: ListTodo,
      count: `${completedTopicsCount}/${totalTopicsCount}`,
    },
    {
      id: 'pdf',
      label: 'Soru & PDF',
      icon: BookOpen,
    },
    {
      id: 'journal',
      label: 'Performans',
      icon: LineChart,
      count: testRecordsCount > 0 ? String(testRecordsCount) : undefined,
    },
    {
      id: 'settings',
      label: 'Koç Ayarları',
      icon: Settings,
    },
  ];

  const content = (
    <div className="flex h-full flex-col justify-between border-r border-[var(--line)] bg-[var(--sidebar)] px-3.5 py-5">
      <div>
        {/* Coach Brand Mark */}
        <div className="mb-6 flex items-center justify-between px-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-editorial text-[21px] font-semibold tracking-tight text-[var(--ink)]">
                Koçum
              </h1>
              <span className="font-mono-tech rounded-md border border-[var(--line-strong)] bg-[var(--card)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                2027
              </span>
            </div>
            <p className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
              ALES &amp; MEB-AGS Koçu
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            className="btn-tactile flex h-9 w-9 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] lg:hidden"
            aria-label="Menüyü kapat"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Primary Coach Navigation */}
        <nav className="space-y-1" aria-label="Ana menü">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  onSelectTab(item.id);
                  onCloseMobile();
                }}
                className={`btn-tactile flex min-h-[40px] w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] ${
                  active
                    ? 'border border-[var(--line)] bg-[var(--card)] font-semibold text-[var(--ink)]'
                    : 'border border-transparent font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.count && (
                  <span
                    className={`font-mono-tech tabular-nums shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)]'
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

      {/* Bottom Utility Rail */}
      <div className="space-y-2 border-t border-[var(--line)] pt-4">
        <button
          type="button"
          onClick={() => {
            onOpenAiCoach();
            onCloseMobile();
          }}
          className="btn-primary flex min-h-[42px] w-full items-center justify-center gap-2 px-3 py-2 text-[13px] font-semibold"
        >
          <Bot className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>AI Koça Sor</span>
        </button>

        {activeTimerTitle && (
          <button
            type="button"
            onClick={() => {
              onSelectTab('dashboard');
              onCloseMobile();
            }}
            className="btn-tactile w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] p-2.5 text-left"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--accent)]">
              <span className="flex items-center gap-1.5">
                <Timer className="h-3.5 w-3.5" aria-hidden="true" />
                {isTimerRunning ? 'Odak aktif' : 'Duraklatıldı'}
              </span>
              <span className="font-mono-tech tabular-nums">
                {formatStopwatch(activeTimerSeconds)}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-[var(--muted)]">{activeTimerTitle}</p>
          </button>
        )}

        {user ? (
          <div className="rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--sage)]">
                  {syncStatus === 'syncing' ? (
                    <Loader2 className="h-3 w-3 animate-spin shrink-0" aria-hidden="true" />
                  ) : (
                    <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    {syncStatus === 'syncing' ? 'Eşitleniyor' : 'Bulut Aktif'}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs font-medium text-[var(--ink)]">
                  {user.displayName || user.email || 'Google Hesabı'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                aria-label="Hesaptan çıkış yap"
                title="Çıkış Yap"
                className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--danger)]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={signingIn}
            className="btn-tactile flex w-full items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-left hover:border-[var(--line-strong)] disabled:opacity-60"
          >
            <span className="min-w-0">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                {signingIn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" aria-hidden="true" />
                ) : (
                  <CloudOff className="h-3.5 w-3.5 text-[var(--muted)]" aria-hidden="true" />
                )}
                {signingIn ? 'Bağlanıyor...' : 'Bulut Senkron'}
              </span>
              <span className="mt-0.5 block truncate text-[11px] text-[var(--muted)]">
                Google ile giriş · Telefon + PC
              </span>
            </span>
          </button>
        )}

        {authError && (
          <p className="px-1 text-[11px] text-[var(--danger)]">{authError}</p>
        )}

        <PWAInstallButton />

        <button
          type="button"
          onClick={onToggleTheme}
          className="btn-tactile flex min-h-[38px] w-full items-center justify-between rounded-lg border border-[var(--line)] bg-[var(--card)] px-3 py-2 text-xs font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
        >
          <span className="flex items-center gap-2">
            {theme === 'dark' ? (
              <Moon className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
            )}
            {theme === 'dark' ? 'Koyu Stüdyo' : 'Sıcak Kağıt'}
          </span>
          <span className="text-[11px] text-[var(--muted)]">Değiştir</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden w-60 shrink-0 lg:sticky lg:top-0 lg:block lg:h-screen">{content}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/45" onClick={onCloseMobile} />
          <div className="relative z-10 w-72 max-w-[85vw]">{content}</div>
        </div>
      )}
    </>
  );
};
