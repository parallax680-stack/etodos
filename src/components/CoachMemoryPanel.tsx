import React, { useState } from 'react';
import { Brain, Plus, Sparkles, Trash2, User, X } from 'lucide-react';
import type { CoachMemoryCategory, CoachMemoryItem } from '../types';
import { MEMORY_CATEGORY_LABELS } from '../services/coachMemoryStore';

interface CoachMemoryPanelProps {
  open: boolean;
  memories: CoachMemoryItem[];
  conversationDigest: string;
  totalArchivedMessages: number;
  onAddMemory: (category: CoachMemoryCategory, content: string) => void;
  onRemoveMemory: (id: string) => void;
  onClearAllMemories: () => void;
  onClose: () => void;
}

const CATEGORY_OPTIONS: CoachMemoryCategory[] = [
  'habit',
  'strategy',
  'weakness',
  'goal',
  'rule',
];

export const CoachMemoryPanel: React.FC<CoachMemoryPanelProps> = ({
  open,
  memories,
  conversationDigest,
  totalArchivedMessages,
  onAddMemory,
  onRemoveMemory,
  onClearAllMemories,
  onClose,
}) => {
  const [category, setCategory] = useState<CoachMemoryCategory>('habit');
  const [content, setContent] = useState('');

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) return;
    onAddMemory(category, trimmed);
    setContent('');
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-3 sm:p-6">
      <div className="fixed inset-0 bg-black/65 backdrop-blur-xs" onClick={onClose} />
      <div className="relative z-10 flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--lime-soft)] text-[var(--sage)]">
              <Brain className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-editorial text-base font-semibold text-[var(--ink)]">
                Kalıcı Koç Belleği ({memories.length} kural)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                Koçum AI sohbetlerindeki önemli kuralları otomatik buraya işler; sen de ekleyip silebilirsin.
                Sohbet arşivi: <strong className="text-[var(--ink)]">{totalArchivedMessages}</strong> mesaj.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Add new memory form */}
        <form
          onSubmit={handleSubmit}
          className="space-y-2 border-b border-[var(--line)] bg-[var(--surface)] px-5 py-3.5"
        >
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Hafıza kategorisi"
              value={category}
              onChange={(e) => setCategory(e.target.value as CoachMemoryCategory)}
              className="rounded-xl border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-2 text-xs font-medium text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            >
              {CATEGORY_OPTIONS.map((cat) => (
                <option key={cat} value={cat}>
                  {MEMORY_CATEGORY_LABELS[cat]}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Örn: Saat 10:00'da uyanırım; önce video durdur-çöz-izle yaparım..."
              className="min-w-0 flex-1 rounded-xl border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--subtle)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="submit"
              disabled={!content.trim()}
              className="btn-primary inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Ekle
            </button>
          </div>
        </form>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {memories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--surface)] p-5 text-center">
              <p className="text-xs font-semibold text-[var(--ink)]">
                Henüz kalıcı koç hafızası kaydı yok
              </p>
              <p className="mt-1 text-[11px] text-[var(--muted)]">
                Koçla konuşurken çalışma saatlerini, zorlandığın dersleri veya tercih ettiğin taktikleri söylediğinde AI bunları otomatik buraya kaydedecek. İstersen yukarıdan kendin de ekleyebilirsin.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Hatırlanan Kalıcı Bilgiler
                </span>
                <button
                  type="button"
                  onClick={onClearAllMemories}
                  className="text-[11px] font-medium text-[var(--danger)] hover:underline"
                >
                  Tümünü Temizle
                </button>
              </div>
              <ul className="space-y-2">
                {memories.map((mem) => (
                  <li
                    key={mem.id}
                    className="flex items-start justify-between gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[var(--lime-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--sage-ink)]">
                          {MEMORY_CATEGORY_LABELS[mem.category] ?? 'Kural'}
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] text-[var(--muted)]">
                          {mem.source === 'ai' ? (
                            <>
                              <Sparkles className="h-2.5 w-2.5 text-[var(--accent)]" /> AI otomatik kaydetti
                            </>
                          ) : (
                            <>
                              <User className="h-2.5 w-2.5" /> Sen ekledin
                            </>
                          )}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--ink)]">
                        {mem.content}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveMemory(mem.id)}
                      aria-label="Hafıza kaydını sil"
                      className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {conversationDigest.trim() && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--muted)]">
                Özetlenmiş Eski Konuşmalar (Rolling Bellek)
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[var(--ink)]">
                {conversationDigest}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
