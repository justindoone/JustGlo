import React, { useEffect, useRef, useState } from 'react';
import { formatCompactCurrency, formatCurrency } from '../lib/categories';

interface RollingNumberProps {
  value: number;
  currency?: string;
  signed?: boolean;
  compact?: boolean;
  duration?: number;
  animateOnMount?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export const RollingNumber: React.FC<RollingNumberProps> = ({
  value,
  currency = 'CAD',
  signed = false,
  compact = false,
  duration = 460,
  animateOnMount = true,
  className = '',
  style,
}) => {
  const [displayValue, setDisplayValue] = useState<number>(() => (animateOnMount ? 0 : value));
  const currentRef = useRef<number>(animateOnMount ? 0 : value);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || duration <= 0) {
      currentRef.current = value;
      setDisplayValue(value);
      return;
    }

    const from = currentRef.current;
    const to = Number.isFinite(value) ? value : 0;

    if (Math.abs(to - from) < 0.005) {
      currentRef.current = to;
      setDisplayValue(to);
      return;
    }

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    const startTime = performance.now();

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      // Ease-out quartic for a crisp, weighted roll-to-rest
      const eased = 1 - Math.pow(1 - progress, 4);
      const next = from + (to - from) * eased;

      currentRef.current = next;
      setDisplayValue(next);

      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        currentRef.current = to;
        setDisplayValue(to);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [value, duration]);

  // Snap near-zero floating noise to +0.00 cleanly
  const safeDisplay = Math.abs(displayValue) < 0.005 ? 0 : displayValue;
  const formatted = compact
    ? formatCompactCurrency(safeDisplay, currency)
    : formatCurrency(safeDisplay, currency);

  const output = signed && safeDisplay >= 0 ? `+${formatted}` : formatted;

  return (
    <span className={`tabular-nums ${className}`} style={style}>
      {output}
    </span>
  );
};
