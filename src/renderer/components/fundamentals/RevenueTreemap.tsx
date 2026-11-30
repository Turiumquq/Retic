import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatMoney, squarify } from '../../../shared/fundamentalsUtils.js';
import type { SegmentSlice } from '../../../shared/types.js';
import { BentoCard } from './BentoCard.js';
import { SegmentedControl } from './SegmentedControl.js';
import { useReducedMotion } from './useReducedMotion.js';

const TREEMAP_REF_W = 1000;
const TREEMAP_REF_H = 440;

interface RevenueTreemapProps {
  reportName: string;
  regionReportName?: string;
  byProduct: SegmentSlice[];
  byRegion: SegmentSlice[];
  currency: string;
  unitMode: 'cn' | 'intl';
  error?: string;
  onRetry?: () => void;
  staggerIndex?: number;
  fastFade?: boolean;
}

export const RevenueTreemap: React.FC<RevenueTreemapProps> = ({
  reportName,
  regionReportName,
  byProduct,
  byRegion,
  currency,
  unitMode,
  error,
  onRetry,
  staggerIndex = 8,
  fastFade = false,
}) => {
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<'product' | 'region'>(() =>
    byProduct.length === 0 && byRegion.length > 0 ? 'region' : 'product',
  );
  const [hoverName, setHoverName] = useState<string | null>(null);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ w: 340, h: 190 });
  const tileRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const prevBoxesRef = useRef<Map<string, DOMRect>>(new Map());

  useEffect(() => {
    if (byProduct.length === 0 && byRegion.length > 0) setMode('region');
    else if (byProduct.length > 0) setMode('product');
  }, [byProduct, byRegion]);

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const nextW = Math.floor(el.clientWidth);
      const nextH = Math.floor(el.clientHeight);
      if (nextW > 40 && nextH > 40) {
        setBox((prev) =>
          prev.w === nextW && prev.h === nextH ? prev : { w: nextW, h: nextH },
        );
      }
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const slices = useMemo(
    () => (mode === 'region' && byRegion.length > 0 ? byRegion : byProduct),
    [mode, byProduct, byRegion],
  );

  const rects = useMemo(() => {
    const items = slices.map((s, idx) => ({
      id: `${s.name}::${idx}`,
      name: s.name,
      value: s.value,
      ratio: s.ratio,
    }));
    return squarify(items, TREEMAP_REF_W, TREEMAP_REF_H);
  }, [slices]);

  const handleModeChange = (next: 'product' | 'region') => {
    const snapshot = new Map<string, DOMRect>();
    for (const [name, el] of tileRefs.current.entries()) {
      snapshot.set(name, el.getBoundingClientRect());
    }
    prevBoxesRef.current = snapshot;
    setHoverName(null);
    setMode(next);
  };

  useLayoutEffect(() => {
    if (reduced || prevBoxesRef.current.size === 0) {
      prevBoxesRef.current.clear();
      return;
    }
    const prevMap = prevBoxesRef.current;
    prevBoxesRef.current = new Map();

    for (const [name, el] of tileRefs.current.entries()) {
      const prev = prevMap.get(name);
      const curr = el.getBoundingClientRect();
      if (prev && curr.width > 0 && curr.height > 0) {
        const dx = prev.left - curr.left;
        const dy = prev.top - curr.top;
        const sx = prev.width / curr.width;
        const sy = prev.height / curr.height;
        el.style.transition = 'none';
        el.style.transformOrigin = 'top left';
        el.style.transform = `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`;
        void el.offsetWidth;
        el.style.transition = 'transform var(--motion-base) var(--ease-out), opacity var(--motion-fast) ease';
        el.style.transform = 'none';
      } else {
        el.style.transition = 'none';
        el.style.opacity = '0';
        el.style.transform = 'scale(0.95)';
        void el.offsetWidth;
        el.style.transition = 'transform var(--motion-base) var(--ease-out), opacity var(--motion-base) var(--ease-out)';
        el.style.opacity = '1';
        el.style.transform = 'none';
      }
    }
  }, [rects, reduced]);

  const hoveredRect = rects.find((r) => r.name === hoverName);
  const periodTag = mode === 'region' ? regionReportName || reportName : reportName;

  return (
    <BentoCard
      title="业务构成"
      periodTag={periodTag}
      accentTone="blue"
      staggerIndex={staggerIndex}
      fastFade={fastFade}
      error={error}
      onRetry={onRetry}
      className="fund-area-treemap"
      headerRight={
        byProduct.length > 0 && byRegion.length > 0 ? (
          <SegmentedControl
            value={mode}
            onChange={handleModeChange}
            options={[
              { value: 'product', label: '按产品' },
              { value: 'region', label: '按地区' },
            ]}
          />
        ) : undefined
      }
    >
      <div
        ref={hostRef}
        className="fund-treemap-host"
        onMouseLeave={() => setHoverName(null)}
      >
        {rects.length === 0 ? (
          <div className="fund-card-empty">暂无业务构成数据</div>
        ) : (
          rects.map((rect, idx) => {
            const isDimmed = hoverName !== null && hoverName !== rect.name;
            const pxW = (rect.w / TREEMAP_REF_W) * box.w;
            const pxH = (rect.h / TREEMAP_REF_H) * box.h;
            const showName = pxW >= 54 && pxH >= 34;
            const showPct = pxW >= 42 && pxH >= 24;
            return (
              <div
                key={rect.name}
                ref={(el) => {
                  if (el) tileRefs.current.set(rect.name, el);
                  else tileRefs.current.delete(rect.name);
                }}
                className={`fund-treemap-tile ${isDimmed ? 'dimmed' : ''}`}
                style={{
                  left: `calc(${((rect.x / TREEMAP_REF_W) * 100).toFixed(4)}% + 1.5px)`,
                  top: `calc(${((rect.y / TREEMAP_REF_H) * 100).toFixed(4)}% + 1.5px)`,
                  width: `calc(${((rect.w / TREEMAP_REF_W) * 100).toFixed(4)}% - 3px)`,
                  height: `calc(${((rect.h / TREEMAP_REF_H) * 100).toFixed(4)}% - 3px)`,
                  backgroundColor: `var(--seg-${idx % 8})`,
                }}
                onMouseEnter={() => setHoverName(rect.name)}
              >
                {showName && (
                  <div className="fund-treemap-name" data-tip={rect.name} data-tip-overflow>
                    {rect.name}
                  </div>
                )}
                {showPct && (
                  <div className="fund-treemap-pct mono">
                    {(rect.ratio * 100).toFixed(1)}%
                  </div>
                )}
              </div>
            );
          })
        )}

        {hoveredRect && (
          <div className="fund-tooltip fund-treemap-tooltip">
            <div className="fund-tooltip-title">{hoveredRect.name}</div>
            <div className="fund-tooltip-row">
              <span>营收占比</span>
              <span className="mono">{(hoveredRect.ratio * 100).toFixed(2)}%</span>
            </div>
            <div className="fund-tooltip-row">
              <span>金额</span>
              <span className="mono">{formatMoney(hoveredRect.value, currency, unitMode)}</span>
            </div>
          </div>
        )}
      </div>
    </BentoCard>
  );
};
