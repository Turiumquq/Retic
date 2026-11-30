import React, { useEffect, useRef, useState } from 'react';

/**
 * One app-styled tooltip for the whole window, replacing native `title`.
 *
 * Mark an element with `data-tip="…"`. Add `data-tip-overflow` to show the tip
 * only while the element's text is actually truncated.
 */
const SHOW_DELAY_MS = 450;
// Moving straight from one tipped element to the next shows the next at once.
const WARM_WINDOW_MS = 300;
const GAP_PX = 6;
const EDGE_PX = 6;

interface TipState {
  text: string;
  x: number;
  y: number;
  placement: 'below' | 'above';
}

function isTruncated(el: HTMLElement): boolean {
  return el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
}

export const AppTooltip: React.FC = () => {
  const [tip, setTip] = useState<TipState | null>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const lastHiddenAtRef = useRef(0);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const hide = () => {
      clearTimer();
      if (targetRef.current) lastHiddenAtRef.current = Date.now();
      targetRef.current = null;
      setTip(null);
    };

    const show = (el: HTMLElement) => {
      const text = el.getAttribute('data-tip');
      if (!text || !el.isConnected) return;
      if (el.hasAttribute('data-tip-overflow') && !isTruncated(el)) return;
      const r = el.getBoundingClientRect();
      const below = r.bottom + GAP_PX + 28 < window.innerHeight;
      setTip({
        text,
        x: r.left + r.width / 2,
        y: below ? r.bottom + GAP_PX : r.top - GAP_PX,
        placement: below ? 'below' : 'above',
      });
    };

    const onOver = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.('[data-tip]') as HTMLElement | null;
      if (el === targetRef.current) return;
      if (!el) {
        hide();
        return;
      }
      clearTimer();
      setTip(null);
      targetRef.current = el;
      const warm = Date.now() - lastHiddenAtRef.current < WARM_WINDOW_MS;
      timerRef.current = window.setTimeout(() => show(el), warm ? 0 : SHOW_DELAY_MS);
    };

    const onOut = (e: PointerEvent) => {
      const target = targetRef.current;
      if (!target) return;
      const next = e.relatedTarget as Node | null;
      if (next && target.contains(next)) return;
      hide();
    };

    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('wheel', hide, { capture: true, passive: true });
    document.addEventListener('keydown', hide, true);
    return () => {
      clearTimer();
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('wheel', hide, true);
      document.removeEventListener('keydown', hide, true);
    };
  }, []);

  // Keep the bubble inside the window once its width is known.
  useEffect(() => {
    const node = tipRef.current;
    if (!tip || !node) return;
    const w = node.offsetWidth;
    const left = Math.min(Math.max(tip.x - w / 2, EDGE_PX), window.innerWidth - w - EDGE_PX);
    node.style.left = `${left}px`;
    node.style.visibility = 'visible';
  }, [tip]);

  if (!tip) return null;
  return (
    <div
      ref={tipRef}
      className={`app-tooltip ${tip.placement}`}
      role="tooltip"
      style={{ top: tip.y, left: 0, visibility: 'hidden' }}
    >
      {tip.text}
    </div>
  );
};
