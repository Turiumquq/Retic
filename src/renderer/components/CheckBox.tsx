import React from 'react';
import { Check } from 'lucide-react';

/** An on/off option: square checkbox before the name, the whole name is clickable. */
export const CheckBox: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  children?: React.ReactNode;
  /** Needed when there is no visible name (e.g. a box at the start of a list row). */
  ariaLabel?: string;
  /** Dialog rows: body font size and a smaller box. */
  compact?: boolean;
  className?: string;
}> = ({ checked, onChange, children, ariaLabel, compact, className }) => (
  <button
    type="button"
    role="checkbox"
    aria-checked={checked}
    aria-label={ariaLabel}
    className={`set-check${compact ? ' is-compact' : ''}${className ? ` ${className}` : ''}`}
    onClick={() => onChange(!checked)}
  >
    <span className="set-check-box">
      <Check size={compact ? 11 : 12} strokeWidth={3.2} />
    </span>
    {children}
  </button>
);
