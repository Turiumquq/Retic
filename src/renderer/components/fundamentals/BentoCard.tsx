import React, { useCallback } from 'react';

export type BentoAccentTone = 'blue' | 'up' | 'down' | 'amber' | 'neutral';

interface BentoCardProps {
  title?: string;
  periodTag?: string;
  accentTone?: BentoAccentTone;
  hero?: boolean;
  /** Hero glow and title marker colour (#rrggbb); neutral grey when absent. */
  tint?: string;
  headerRight?: React.ReactNode;
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
  clickable?: boolean;
  onClick?: () => void;
  className?: string;
  children?: React.ReactNode;
}

export const BentoCard: React.FC<BentoCardProps> = ({
  title,
  periodTag,
  accentTone = 'neutral',
  hero = false,
  tint,
  headerRight,
  error,
  onRetry,
  staggerIndex = 0,
  fastFade = false,
  clickable = false,
  onClick,
  className = '',
  children,
}) => {

  const handleMouseMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    el.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);

  const delayMs = Math.min(staggerIndex * 30, 180);
  const animClass = fastFade ? 'fund-enter-fast' : 'fund-enter-stagger';

  return (
    <div
      className={`bento-card ${hero ? 'bento-hero' : ''} ${clickable ? 'bento-clickable' : ''} ${animClass} ${className}`}
      style={
        {
          '--stagger-delay': `${delayMs}ms`,
          ...(tint
            ? { '--bento-tint': tint, '--bento-tint-mix': 'var(--bento-tint-strength)' }
            : {}),
        } as React.CSSProperties
      }
      onMouseMove={handleMouseMove}
      onClick={onClick}
      role={clickable && onClick ? 'button' : undefined}
      tabIndex={clickable && onClick ? 0 : undefined}
      onKeyDown={
        clickable && onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      <div className="bento-spotlight" aria-hidden="true" />
      {(title || headerRight || periodTag) && (
        <div className="bento-head">
          <div className="bento-head-left">
            <span className={`bento-marker tone-${accentTone}`} aria-hidden="true" />
            {title && <span className="bento-title">{title}</span>}
          </div>
          <div className="bento-head-right">
            {headerRight}
            {periodTag && <span className="bento-period-tag mono">{periodTag}</span>}
          </div>
        </div>
      )}

      {error ? (
        <div className="bento-error-box">
          <span>暂无数据</span>
          {onRetry && (
            <button type="button" className="bento-retry-btn" onClick={onRetry}>
              <span>重试</span>
            </button>
          )}
        </div>
      ) : (
        <div className="bento-body">{children}</div>
      )}
    </div>
  );
};
