import React, { useEffect, useRef, useState } from 'react';
import { useReducedMotion } from './useReducedMotion.js';

interface AnimatedNumberProps {
  value: number | undefined;
  format: (n: number) => string;
  placeholder?: string;
  skipAnimation?: boolean;
  /** Increment on data refresh to trigger delta flash if value changed. */
  refreshEpoch?: number;
  className?: string;
}

/** Swap a leading ASCII hyphen for a true minus sign kept tight against the digits. */
function renderSigned(text: string): React.ReactNode {
  if (!text.startsWith('-')) return text;
  return (
    <>
      <span className="fund-num-sign">−</span>
      {text.slice(1)}
    </>
  );
}

function easeOutExpo(t: number): number {
  return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
}

export const AnimatedNumber: React.FC<AnimatedNumberProps> = ({
  value,
  format,
  placeholder = '—',
  skipAnimation = false,
  refreshEpoch = 0,
  className = '',
}) => {
  const reduced = useReducedMotion();
  const isValid = typeof value === 'number' && Number.isFinite(value);

  const [displayVal, setDisplayVal] = useState<number>(() => (isValid ? value! : 0));
  const [flashDir, setFlashDir] = useState<'up' | 'down' | null>(null);

  const lastValueRef = useRef<number>(isValid && (skipAnimation || reduced) ? value! : 0);
  const lastEpochRef = useRef<number>(refreshEpoch);
  const rafRef = useRef<number | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isValid) {
      lastValueRef.current = 0;
      return;
    }

    const from = lastValueRef.current;
    const to = value!;

    if (refreshEpoch !== lastEpochRef.current) {
      lastEpochRef.current = refreshEpoch;
      if (from !== to && !reduced) {
        if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
        setFlashDir(to > from ? 'up' : 'down');
        flashTimerRef.current = setTimeout(() => {
          setFlashDir(null);
          flashTimerRef.current = null;
        }, 620);
      }
    }

    if (skipAnimation || reduced || Math.abs(to - from) < 1e-9) {
      lastValueRef.current = to;
      setDisplayVal(to);
      return;
    }

    const duration = 600;
    const start = performance.now();

    const step = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / duration);
      const eased = easeOutExpo(progress);
      const curr = from + (to - from) * eased;
      setDisplayVal(curr);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        lastValueRef.current = to;
        setDisplayVal(to);
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(step);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastValueRef.current = to;
    };
  }, [value, isValid, skipAnimation, reduced, refreshEpoch]);

  const flashClass =
    flashDir === 'up'
      ? 'fund-num-flash-up'
      : flashDir === 'down'
        ? 'fund-num-flash-down'
        : '';

  return (
    <span className={`mono fund-anim-num ${flashClass} ${className}`}>
      {isValid ? renderSigned(format(displayVal)) : <span className="fund-num-empty">{placeholder}</span>}
    </span>
  );
};
