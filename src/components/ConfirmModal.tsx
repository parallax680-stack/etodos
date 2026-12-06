import React, { useEffect } from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  message,
  confirmLabel = 'Onayla',
  cancelLabel = 'Vazgeç',
  danger = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
    >
      <div className="fixed inset-0 bg-[#151210]/55 backdrop-blur-xs" onClick={onCancel} />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 shadow-2xl dark:border-[#302923] dark:bg-[#1f1a17]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            {danger && (
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                <AlertTriangle className="h-5 w-5" />
              </div>
            )}
            <div>
              <h3
                id="confirm-modal-title"
                className="font-editorial text-base font-bold text-[#231f1b] dark:text-[#f4ede3]"
              >
                {title}
              </h3>
              <p className="mt-1.5 text-sm leading-relaxed text-[#6c6358] dark:text-[#a69b8d]">
                {message}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Kapat"
            className="rounded-lg p-1 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[#e4dac8] px-4 py-2 text-xs font-semibold text-[#231f1b] transition hover:bg-[#ebe2d2] dark:border-[#302923] dark:text-[#f4ede3] dark:hover:bg-[#29231e] whitespace-nowrap shrink-0"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              danger
                ? 'bg-rose-600 text-white hover:bg-rose-700'
                : 'bg-[#b84a27] text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
