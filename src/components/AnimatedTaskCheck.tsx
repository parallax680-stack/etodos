import React, { useEffect, useRef, useState } from 'react';

interface AnimatedTaskCheckProps {
  checked: boolean;
  onToggle: () => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
}

const SPARKS = [
  { tx: '-14px', ty: '-12px' },
  { tx: '14px', ty: '-12px' },
  { tx: '-16px', ty: '4px' },
  { tx: '16px', ty: '4px' },
  { tx: '-8px', ty: '14px' },
  { tx: '8px', ty: '14px' },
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
      const timer = window.setTimeout(() => setBursting(false), 520);
      prevChecked.current = checked;
      return () => window.clearTimeout(timer);
    }
    prevChecked.current = checked;
  }, [checked]);

  const dim = size === 'sm' ? 'h-5 w-5' : 'h-6 w-6';

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={ariaLabel}
      aria-pressed={checked}
      className={`relative inline-flex ${dim} shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b84a27] dark:focus-visible:outline-[#e07a52] ${
        checked
          ? 'bg-[#2d6a4f] text-[#fffdf8] dark:bg-[#52b788] dark:text-[#151210] animate-check-pop'
          : 'border-2 border-[#cfc2ac] bg-transparent hover:border-[#b84a27] dark:border-[#4b4036] dark:hover:border-[#e07a52]'
      }`}
    >
      {bursting && (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-[#2d6a4f] dark:border-[#52b788] animate-burst-ring"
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
              className={`pointer-events-none absolute h-1.5 w-1.5 rounded-full animate-spark-out ${
                idx % 2 === 0
                  ? 'bg-[#b84a27] dark:bg-[#e07a52]'
                  : 'bg-[#2d6a4f] dark:bg-[#52b788]'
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
        <span className="h-1.5 w-1.5 rounded-full bg-transparent transition-colors group-hover:bg-[#b84a27]/40 dark:group-hover:bg-[#e07a52]/40" />
      )}
    </button>
  );
};
