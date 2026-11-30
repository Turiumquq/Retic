import React, { useLayoutEffect, useRef, useState } from 'react';
import { useReducedMotion } from './useReducedMotion.js';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
}

interface SegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  ariaLabel?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  fullWidth = false,
  ariaLabel,
}: SegmentedControlProps<T>) {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const idx = options.findIndex((o) => o.value === value);
    const btn = idx >= 0 ? btnRefs.current[idx] : null;
    const track = trackRef.current;
    if (!btn || !track) return;
    const nextX = btn.offsetLeft - 2;
    const nextW = btn.offsetWidth;
    setThumb((prev) =>
      prev && prev.x === nextX && prev.w === nextW ? prev : { x: nextX, w: nextW },
    );
  }, [value, options]);

  return (
    <div
      ref={trackRef}
      className={`fund-seg ${size === 'md' ? 'fund-seg-md' : 'fund-seg-sm'} ${fullWidth ? 'fund-seg-full' : ''}`}
      role="tablist"
      aria-label={ariaLabel}
    >
      {thumb && (
        <span
          className={`fund-seg-thumb ${reduced ? 'no-motion' : ''}`}
          style={{
            width: thumb.w,
            transform: `translateX(${thumb.x}px)`,
          }}
          aria-hidden="true"
        />
      )}
      {options.map((opt, idx) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={opt.disabled}
            className={`fund-seg-btn ${active ? 'active' : ''}`}
            onClick={() => {
              if (!opt.disabled && opt.value !== value) onChange(opt.value);
            }}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}
