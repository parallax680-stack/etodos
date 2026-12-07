import React from 'react';
import {
  BookOpen,
  CalendarDays,
  Cloud,
  CloudOff,
  Home,
  LineChart,
  ListTodo,
  Moon,
  PanelLeftClose,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { NavTab, ThemeMode } from '../types';
import { useFirebaseAuth } from '../contexts/FirebaseContext';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  todayPendingCount: number;
  weekPlanCount: number;
  completedTopicsCount: number;
  totalTopicsCount: number;
  testRecordsCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

interface NavGroup {
  heading: string;
  items: Array<{
    id: NavTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }>;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
  todayPendingCount,
  weekPlanCount,
  completedTopicsCount,
  totalTopicsCount,
  testRecordsCount,
  mobileOpen,
  onCloseMobile,
  collapsed = false,
  onToggleCollapsed,
}) => {
  const { user, signingIn, signInWithGoogle } = useFirebaseAuth();

  const groups: NavGroup[] = [
    {
      heading: 'Operasyon',
      items: [
        {
          id: 'dashboard',
          label: 'Genel Bakış',
          icon: Home,
          badge: todayPendingCount > 0 ? String(todayPendingCount) : undefined,
        },
        {
          id: 'planner',
          label: 'Haftalık Akış',
          icon: CalendarDays,
          badge: weekPlanCount > 0 ? String(weekPlanCount) : undefined,
        },
      ],
    },
    {
      heading: 'Sınav Koçu AI',
      items: [
        {
          id: 'ai_coach',
          label: 'Koçum AI',
          icon: Sparkles,
        },
      ],
    },
    {
      heading: 'Müfredat & PDF',
      items: [
        {
          id: 'curriculum',
          label: 'Yol Haritası',
          icon: ListTodo,
          badge: totalTopicsCount > 0 ? `${completedTopicsCount}/${totalTopicsCount}` : undefined,
        },
        {
          id: 'pdf',
          label: 'Soru & PDF',
          icon: BookOpen,
        },
      ],
    },
    {
      heading: 'Analiz & Raporlar',
      items: [
        {
          id: 'journal',
          label: 'Performans',
          icon: LineChart,
          badge: testRecordsCount > 0 ? String(testRecordsCount) : undefined,
        },
      ],
    },
  ];

  const handleSelect = (tab: NavTab) => {
    onSelectTab(tab);
    onCloseMobile();
  };

  const renderContent = (isCompact: boolean) => (
    <div className="flex h-full flex-col justify-between px-3 py-4">
      <div className="space-y-5">
        {/* Elera 4-Dot Cluster Mark + Wordmark */}
        <div className="flex items-center justify-between gap-2 px-1.5">
          <button
            type="button"
            onClick={() => handleSelect('dashboard')}
            className="btn-tactile flex items-center gap-2.5 text-left min-w-0"
          >
            <span
              className="grid h-7 w-7 shrink-0 grid-cols-2 gap-0.5 rounded-lg bg-[var(--cta-bg)] p-1.5 text-[var(--cta-ink)]"
              aria-hidden="true"
            >
              <span className="rounded-full bg-current" />
              <span className="rounded-full bg-current opacity-60" />
              <span className="rounded-full bg-current opacity-60" />
              <span className="rounded-full bg-[var(--lime)]" />
            </span>
            {!isCompact && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[15px] font-bold tracking-tight text-[var(--ink)]">
                    Koçum
                  </span>
                  <span className="font-mono-tech rounded border border-[var(--line)] bg-[var(--bg)] px-1 py-0.2 text-[9px] font-semibold text-[var(--muted)]">
                    2027
                  </span>
                </div>
              </div>
            )}
          </button>

          {onToggleCollapsed && !mobileOpen && (
            <button
              type="button"
              onClick={onToggleCollapsed}
              aria-label={isCompact ? 'Menüyü genişlet' : 'Menüyü daralt'}
              title={isCompact ? 'Menüyü genişlet' : 'Menüyü daralt'}
              className="btn-tactile hidden lg:flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              <PanelLeftClose className={`h-4 w-4 transition-transform ${isCompact ? 'rotate-180' : ''}`} />
            </button>
          )}
        </div>

        {/* Grouped Elera Navigation */}
        <nav aria-label="Ana menü" className="space-y-4">
          {groups.map((group) => (
            <div key={group.heading} className="space-y-1">
              {!isCompact && (
                <div className="px-2.5 pb-0.5 text-[11px] font-medium text-[var(--subtle)]">
                  {group.heading}
                </div>
              )}
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => handleSelect(item.id)}
                    title={isCompact ? item.label : undefined}
                    className={`btn-tactile flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[13px] transition-colors ${
                      active
                        ? 'bg-[var(--lime)] font-semibold text-[var(--lime-ink)] dark:border dark:border-[var(--lime-border)] dark:bg-[var(--bg)] dark:text-[var(--lime)]'
                        : 'font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCompact && item.badge && (
                      <span
                        className={`font-mono-tech tabular-nums shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                          active
                            ? 'bg-black/10 text-[var(--lime-ink)] dark:bg-white/10 dark:text-[var(--lime)]'
                            : 'bg-[var(--bg)] text-[var(--muted)]'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Utility Section */}
      <div className="space-y-1.5 border-t border-[var(--line)] pt-3">
        {!isCompact && (
          <div className="mb-1">
            <PWAInstallButton />
          </div>
        )}

        <button
          type="button"
          disabled={signingIn}
          onClick={() => (user ? handleSelect('settings') : void signInWithGoogle())}
          title={user ? `Bağlı: ${user.email}` : 'Google ile Bulut Senkron'}
          className={`btn-tactile flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] font-medium ${
            user
              ? 'bg-[var(--sage-soft)] text-[var(--sage-ink)]'
              : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
          }`}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {user ? (
              <Cloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {!isCompact && (
              <span className="truncate">
                {signingIn ? 'Bağlanıyor...' : user ? 'Bulut Aktif' : 'Bulut Senkron'}
              </span>
            )}
          </span>
        </button>

        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Elera Açık Temaya Geç' : 'Meyalab Koyu Temaya Geç'}
          className="btn-tactile flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-[12.5px] font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {!isCompact && (
              <span className="truncate">
                {theme === 'dark' ? 'Meyalab Koyu' : 'Elera Açık'}
              </span>
            )}
          </span>
        </button>

        <button
          type="button"
          aria-current={activeTab === 'settings' ? 'page' : undefined}
          onClick={() => handleSelect('settings')}
          title="Koç Ayarları"
          className={`btn-tactile flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-[12.5px] ${
            activeTab === 'settings'
              ? 'bg-[var(--lime)] font-semibold text-[var(--lime-ink)] dark:border dark:border-[var(--lime-border)] dark:bg-[var(--bg)] dark:text-[var(--lime)]'
              : 'font-medium text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
          }`}
        >
          <Settings className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!isCompact && <span>Koç Ayarları</span>}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden shrink-0 border-r border-[var(--line)] bg-[var(--sidebar)] transition-[width] duration-200 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[228px]'
        }`}
      >
        <div className="sticky top-0 h-screen overflow-y-auto">{renderContent(collapsed)}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/55 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="animate-drawer-in relative z-10 h-full w-64 border-r border-[var(--line)] bg-[var(--sidebar)]">
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Menüyü kapat"
              className="btn-tactile absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--hover)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            {renderContent(false)}
          </div>
        </div>
      )}
    </>
  );
};
