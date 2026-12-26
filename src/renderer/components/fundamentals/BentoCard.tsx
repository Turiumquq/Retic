import React, { useCallback } from 'react';

interface BentoCardProps {
  title?: React.ReactNode;
  hero?: boolean;
  /** Hero glow colour (#rrggbb); neutral grey when absent. */
  tint?: string;
  headerRight?: React.ReactNode;
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
  className?: string;
  children?: React.ReactNode;
}

export const BentoCard: React.FC<BentoCardProps> = ({
  title,
  hero = false,
  tint,
  headerRight,
  error,
  onRetry,
  staggerIndex = 0,
  fastFade = false,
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
      className={`bento-card ${hero ? 'bento-hero' : ''} ${animClass} ${className}`}
      style={
        {
          '--stagger-delay': `${delayMs}ms`,
          ...(tint
            ? { '--bento-tint': tint, '--bento-tint-mix': 'var(--bento-tint-strength)' }
            : {}),
        } as React.CSSProperties
      }
      onMouseMove={handleMouseMove}
    >
      <div className="bento-spotlight" aria-hidden="true" />
      {(title || headerRight) && (
        <div className="bento-head">
          <div className="bento-head-left">
            {title && <span className="bento-title">{title}</span>}
          </div>
          <div className="bento-head-right">{headerRight}</div>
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
