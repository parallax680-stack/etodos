import React from 'react';
import {
  Bot,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Cloud,
  CloudOff,
  Compass,
  LineChart,
  ListTodo,
  Moon,
  Settings,
  Sun,
  Timer,
} from 'lucide-react';
import { NavTab, ThemeMode } from '../types';
import { formatStopwatch } from '../utils/dateUtils';
import { useFirebaseAuth } from '../contexts/FirebaseContext';
import { PWAInstallButton } from './PWAInstallButton';

interface TopNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onOpenAiCoach: () => void;
  onOpenFocusStudio: () => void;
  activeTimerTitle: string | null;
  activeTimerSeconds: number;
  isTimerRunning: boolean;
  todayPendingCount: number;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Bugün', icon: CheckCircle2 },
  { id: 'planner', label: 'Haftalık Plan', icon: CalendarDays },
  { id: 'curriculum', label: 'Yol Haritası', icon: ListTodo },
  { id: 'pdf', label: 'Soru & PDF', icon: BookOpen },
  { id: 'journal', label: 'Performans', icon: LineChart },
  { id: 'settings', label: 'Ayarlar', icon: Settings },
];

export const TopNav: React.FC<TopNavProps> = ({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  onOpenAiCoach,
  onOpenFocusStudio,
  activeTimerTitle,
  activeTimerSeconds,
  isTimerRunning,
  todayPendingCount,
}) => {
  const { user, signingIn, signInWithGoogle } = useFirebaseAuth();

  return (
    <header
      className="sticky top-0 z-40 border-b border-[var(--line)] bg-[var(--card)]/92 backdrop-blur-md"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto flex h-14 w-full max-w-[1140px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Brand Monogram */}
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="btn-tactile flex items-center gap-2.5 text-left shrink-0"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--cta-bg)] text-[var(--cta-ink)]">
            <Compass className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[15px] font-bold tracking-tight text-[var(--ink)]">
              Koçum
            </span>
            <span className="font-mono-tech rounded border border-[var(--line)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)]">
              2027
            </span>
          </div>
        </button>

        {/* Center Desktop Navigation */}
        <nav aria-label="Ana menü" className="hidden items-center gap-0.5 lg:flex">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`btn-tactile relative inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--bg)] font-semibold text-[var(--ink)]'
                    : 'font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                }`}
              >
                <span>{item.label}</span>
                {item.id === 'dashboard' && todayPendingCount > 0 && (
                  <span className="font-mono-tech tabular-nums rounded-full bg-[var(--accent-soft)] px-1.5 py-0.2 text-[10px] font-semibold text-[var(--accent)]">
                    {todayPendingCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Live Focus Studio Trigger + AI Coach + Cloud + Theme */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenFocusStudio}
            title={activeTimerTitle ? `Aktif Odak: ${activeTimerTitle}` : '3D Baykuş Odak Stüdyosunu Aç'}
            className={`btn-tactile inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold whitespace-nowrap ${
              activeTimerTitle
                ? 'border-[var(--sage)]/40 bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                : 'border-[var(--line-strong)] bg-[var(--card)] text-[var(--ink)] hover:bg-[var(--hover)]'
            }`}
          >
            {activeTimerTitle ? (
              <>
                <span
                  className={`h-2 w-2 rounded-full ${
                    isTimerRunning ? 'bg-[var(--sage)] animate-pulse' : 'bg-[var(--muted)]'
                  }`}
                />
                <span className="font-mono-tech tabular-nums">
                  {formatStopwatch(activeTimerSeconds)}
                </span>
              </>
            ) : (
              <>
                <Timer className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                <span className="hidden sm:inline">Odak Modu</span>
                <span className="sm:hidden">Odak</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onOpenAiCoach}
            className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs font-semibold whitespace-nowrap"
          >
            <Bot className="h-3.5 w-3.5" aria-hidden="true" />
            <span>AI Koç</span>
          </button>

          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>

          <button
            type="button"
            disabled={signingIn}
            onClick={() => (user ? onSelectTab('settings') : void signInWithGoogle())}
            aria-label={user ? 'Bulut senkronizasyonu bağlı' : 'Google ile bulut senkronizasyonu'}
            title={user ? `Bulut Bağlı (${user.displayName || user.email})` : 'Google ile Senkronize Et'}
            className={`btn-tactile flex h-8 w-8 items-center justify-center rounded-lg border ${
              user
                ? 'border-[var(--sage)]/30 bg-[var(--sage-soft)] text-[var(--sage)]'
                : 'border-[var(--line)] bg-[var(--card)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
            }`}
          >
            {user ? (
              <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <CloudOff className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu obsidian temaya geç'}
            title={theme === 'dark' ? 'Açık Tema' : 'Koyu Obsidian'}
            className="btn-tactile flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card)] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
