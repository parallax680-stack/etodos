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
  { id: 'home', label: 'Kitaplık', mobileLabel: 'Kitaplık', icon: BookOpen },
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
    <div className="animate-panel-enter space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
            Soru &amp; PDF
          </h2>
          <p className="mt-1 text-xs text-[var(--muted)] sm:text-[13px]">
            Soru bankalarını aç, test çöz ve yanlışlarını otomatik olarak performansına işle.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAiMode}
            className="btn-tactile inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)] whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" aria-hidden="true" />
            <span>AI Çözücü</span>
          </button>
          <button
            type="button"
            onClick={onOpenAddPdf}
            className="btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>PDF Ekle</span>
          </button>
        </div>
      </header>

      {/* Sub-navigation bar inside Koçum's Soru & PDF tab */}
      <div className="coach-card p-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                  isActive
                    ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                    : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.mobileLabel}</span>
                {item.id === 'wrong-notebook' && wrongCount > 0 && (
                  <span
                    className={`ml-0.5 rounded-full px-1.5 py-0.5 font-mono-tech text-[10px] tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-[var(--cta-ink)]'
                        : 'bg-[var(--danger-soft)] text-[var(--danger)]'
                    }`}
                  >
                    {wrongCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="min-w-0">{children}</div>
    </div>
  );
};
