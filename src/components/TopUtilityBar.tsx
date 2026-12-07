import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  LineChart,
  ListTodo,
  Menu,
  Plus,
  Search,
  Sparkles,
  Timer,
  X,
} from 'lucide-react';
import { CurriculumData, NavTab } from '../types';
import { formatStopwatch } from '../utils/dateUtils';

interface TopUtilityBarProps {
  activeTab: NavTab;
  title: string;
  subtitle?: string;
  curriculum: CurriculumData;
  oabtEnabled: boolean;
  alesDays: number;
  agsDays: number;
  activeTimerTitle: string | null;
  activeTimerSeconds: number;
  isTimerRunning: boolean;
  onSelectTab: (tab: NavTab) => void;
  onSelectTopic: (topicId: string) => void;
  onStartQuickFocus: () => void;
  onOpenAiDrawer: () => void;
  onOpenMobileMenu: () => void;
}

export const TopUtilityBar: React.FC<TopUtilityBarProps> = ({
  activeTab,
  title,
  curriculum,
  oabtEnabled,
  alesDays,
  agsDays,
  activeTimerTitle,
  activeTimerSeconds,
  isTimerRunning,
  onSelectTab,
  onSelectTopic,
  onStartQuickFocus,
  onOpenAiDrawer,
  onOpenMobileMenu,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => inputRef.current?.focus(), 20);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!searchOpen) return;
    const onClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [searchOpen]);

  const visibleSubjects = useMemo(
    () => curriculum.subjects.filter((s) => oabtEnabled || !s.isOabt),
    [curriculum.subjects, oabtEnabled]
  );

  const subjectMap = useMemo(
    () => new Map(visibleSubjects.map((s) => [s.id, s])),
    [visibleSubjects]
  );

  const matchedTopics = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr');
    const all = curriculum.topics.filter((t) => subjectMap.has(t.subjectId));
    if (!q) return all.slice(0, 5);
    return all
      .filter((t) => {
        const subj = subjectMap.get(t.subjectId)?.name ?? '';
        return `${t.title} ${subj}`.toLocaleLowerCase('tr').includes(q);
      })
      .slice(0, 6);
  }, [curriculum.topics, subjectMap, query]);

  const QUICK_SHORTCUTS: Array<{
    label: string;
    tab: NavTab;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { label: 'Haftalık Plan', tab: 'planner', icon: CalendarDays },
    { label: 'Yol Haritası', tab: 'curriculum', icon: ListTodo },
    { label: 'Soru & PDF', tab: 'pdf', icon: BookOpen },
    { label: 'Performans', tab: 'journal', icon: LineChart },
  ];

  return (
    <header
      className="sticky top-0 z-30 border-b border-[var(--line)] bg-[var(--surface)]/92 backdrop-blur-md"
      style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
    >
      <div className="mx-auto flex h-14 w-full max-w-[1260px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        {/* Left: Mobile drawer button + Page / Date Title */}
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Menüyü aç"
            className="btn-tactile flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--card)] text-[var(--ink)] lg:hidden"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="min-w-0 flex items-baseline gap-3">
            <span className="truncate text-[17px] font-semibold tracking-tight text-[var(--ink)] sm:text-[19px]">
              {title}
            </span>
            <div className="hidden items-center gap-2 font-mono-tech tabular-nums text-[11px] text-[var(--muted)] md:flex">
              <button
                type="button"
                onClick={() => onSelectTab('curriculum')}
                className="rounded-full border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 hover:border-[var(--line-strong)]"
              >
                ALES/1 <strong className="text-[var(--ink)]">{alesDays >= 0 ? `${alesDays}g` : 'Bitti'}</strong>
              </button>
              <button
                type="button"
                onClick={() => onSelectTab('curriculum')}
                className="rounded-full border border-[var(--line)] bg-[var(--card)] px-2 py-0.5 hover:border-[var(--line-strong)]"
              >
                AGS <strong className="text-[var(--ink)]">{agsDays >= 0 ? `${agsDays}g` : 'Bitti'}</strong>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Figma Community Search ⌘K Popover + Focus Status + Primary Pill */}
        <div className="flex items-center gap-2 shrink-0">
          <div ref={searchRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setSearchOpen((v) => !v);
                window.setTimeout(() => inputRef.current?.focus(), 20);
              }}
              className="btn-tactile flex h-9 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--card)] px-3 text-xs text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)] sm:w-44 sm:justify-between whitespace-nowrap"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden truncate sm:inline">Konu ara...</span>
              </span>
              <span className="coach-kbd hidden sm:inline-block shrink-0">⌘K</span>
            </button>

            {searchOpen && (
              <div className="animate-modal-in coach-card absolute top-11 right-0 z-50 w-[min(360px,92vw)] overflow-hidden p-3 shadow-xl">
                <div className="flex items-center gap-2 rounded-full border-2 border-[var(--sel)] bg-[var(--field)] px-3 py-1.5">
                  <Search className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Müfredat konusu ara..."
                    className="min-w-0 flex-1 bg-transparent text-xs text-[var(--ink)] placeholder-[var(--subtle)] outline-none"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Aramayı temizle"
                      className="text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {/* Figma Community-inspired quick pills */}
                <div className="mt-3">
                  <div className="px-1 text-[10px] font-semibold text-[var(--subtle)] uppercase">
                    Hızlı Geçiş
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {QUICK_SHORTCUTS.map((sc) => (
                      <button
                        key={sc.tab}
                        type="button"
                        onClick={() => {
                          onSelectTab(sc.tab);
                          setSearchOpen(false);
                        }}
                        className="btn-tactile inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--line-strong)]"
                      >
                        <ArrowUpRight className="h-3 w-3 text-[var(--muted)]" aria-hidden="true" />
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Topic rows */}
                <div className="mt-3 space-y-1">
                  <div className="px-1 text-[10px] font-semibold text-[var(--subtle)] uppercase">
                    Konular
                  </div>
                  {matchedTopics.length === 0 ? (
                    <p className="px-2 py-3 text-center text-xs text-[var(--muted)]">
                      Sonuç bulunamadı.
                    </p>
                  ) : (
                    matchedTopics.map((topic) => {
                      const subj = subjectMap.get(topic.subjectId);
                      return (
                        <button
                          key={topic.id}
                          type="button"
                          onClick={() => {
                            onSelectTopic(topic.id);
                            setSearchOpen(false);
                          }}
                          className="btn-tactile flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-left hover:border-[var(--line-strong)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-semibold text-[var(--ink)]">
                              {topic.title}
                            </div>
                            <div className="truncate text-[10.5px] text-[var(--muted)]">
                              {subj?.name ?? ''}
                            </div>
                          </div>
                          <span className="font-mono-tech shrink-0 rounded-md bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--muted)] uppercase">
                            {topic.pool === 'common' ? 'Ortak' : topic.pool}
                          </span>
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Live Focus Studio / Timer Status Pill */}
          <button
            type="button"
            onClick={onStartQuickFocus}
            title={activeTimerTitle ? `Aktif Odak: ${activeTimerTitle}` : '3D Baykuş Odak Stüdyosunu Aç'}
            className={`btn-tactile inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold whitespace-nowrap ${
              activeTimerTitle
                ? 'border-[var(--lime-border)] bg-[var(--lime-soft)] text-[var(--sage-ink)]'
                : 'border-[var(--line)] bg-[var(--card)] text-[var(--ink)] hover:border-[var(--line-strong)]'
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
                <Timer className="h-3.5 w-3.5 text-[var(--sage)]" aria-hidden="true" />
                <span className="hidden md:inline">Odak Stüdyosu</span>
              </>
            )}
          </button>

          {/* Primary Action Pill (Meyalab Border-Beam in Dark, Elera Dark CTA in Light) */}
          <button
            type="button"
            onClick={() => (activeTab === 'ai_coach' ? onOpenAiDrawer() : onOpenAiDrawer())}
            className="btn-beam h-9 gap-1.5 px-3.5 text-xs font-semibold whitespace-nowrap"
          >
            {activeTab === 'dashboard' ? (
              <>
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Koça Sor</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">AI Koç</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
