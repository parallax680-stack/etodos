import React, { useEffect, useRef, useState } from 'react';

interface AnimatedTaskCheckProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}

const SPARKS = [
  { tx: '-11px', ty: '-10px' },
  { tx: '11px', ty: '-10px' },
  { tx: '-13px', ty: '3px' },
  { tx: '13px', ty: '3px' },
  { tx: '-7px', ty: '11px' },
  { tx: '7px', ty: '11px' },
];

export const AnimatedTaskCheck: React.FC<AnimatedTaskCheckProps> = ({
  checked,
  onToggle,
  ariaLabel,
  size = 'md',
}) => {
  const [bursting, setBursting] = useState(false);
  const prevChecked = useRef(checked);

  useEffect(() => {
    if (!prevChecked.current && checked) {
      setBursting(true);
      const timer = window.setTimeout(() => setBursting(false), 400);
      prevChecked.current = checked;
      return () => window.clearTimeout(timer);
    }
    prevChecked.current = checked;
  }, [checked]);

  const visualDim = size === 'sm' ? 'h-5 w-5' : 'h-[22px] w-[22px]';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={ariaLabel}
      aria-pressed={checked}
      className="btn-tactile group/check relative -m-2 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-offset-0"
    >
      <span
        className={`relative inline-flex ${visualDim} items-center justify-center rounded-md transition-colors duration-150 ${
          checked
            ? 'bg-[var(--sage)] text-white dark:text-[#121110] animate-check-pop'
            : 'border-[1.75px] border-[var(--line-strong)] bg-transparent group-hover/check:border-[var(--accent)]'
        }`}
      >
        {bursting && (
          <>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-md border border-[var(--sage)] animate-burst-ring"
            />
            {SPARKS.map((sp, idx) => (
              <span
                key={idx}
                aria-hidden="true"
                style={
                  {
                    '--tx': sp.tx,
                    '--ty': sp.ty,
                  } as React.CSSProperties
                }
                className={`pointer-events-none absolute h-1 w-1 rounded-full animate-spark-out ${
                  idx % 2 === 0 ? 'bg-[var(--accent)]' : 'bg-[var(--sage)]'
                }`}
              />
            ))}
          </>
        )}

        {checked ? (
          <svg
            viewBox="0 0 16 16"
            fill="none"
            className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'}
            aria-hidden="true"
          >
            <path
              d="M3.2 8.4L6.5 11.6L12.8 4.8"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-stroke-draw"
            />
          </svg>
        ) : (
          <span className="h-1 w-1 rounded-full bg-transparent transition-colors group-hover/check:bg-[var(--accent)]/40" />
        )}
      </span>
    </button>
  );
};
