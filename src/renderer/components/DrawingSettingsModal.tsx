import React, { useEffect, useState } from 'react';
import type { KLineData, Point } from 'klinecharts';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { ColorPickerButton } from './ColorPickerButton.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import {
  cloneFibLevels,
  DEFAULT_FIB_LEVELS,
  DRAWING_TOOL_META,
  getDefaultFibLevelsForTool,
  getPointEditFields,
  saveDefaultFibTemplate,
  type DrawingConfig,
  type FibLevelItem,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';
import { SelectBox } from './SelectBox.js';

const FIB_VALUE_OPTIONS = [
  { value: 'ratio' as const, label: '0.618' },
  { value: 'percent' as const, label: '61.8%' },
];

const FIB_LABEL_OPTIONS = [
  { value: 'left' as const, label: '左侧' },
  { value: 'right' as const, label: '右侧' },
];

interface DrawingSettingsModalProps {
  snapshot: SelectedDrawingSnapshot;
  precision: number;
  bars: KLineData[];
  onPreview: (next: { extendData: DrawingConfig; points: Array<Partial<Point>> }) => void;
  onConfirm: (next: { extendData: DrawingConfig; points: Array<Partial<Point>> }) => void;
  onCancel: () => void;
  onSaveFibTemplate?: (cfg: DrawingConfig) => void;
}

function formatBarTimestamp(ts?: number): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '--';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  // The year only matters when it isn't this year.
  if (d.getFullYear() !== new Date().getFullYear()) return `${d.getFullYear()}-${md}`;
  return `${md} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const LINE_WIDTHS = [1, 1.5, 2, 3];

/** Draws the option itself: a stroke of that width or dash pattern. */
const StrokeGlyph: React.FC<{ width: number; dashed?: boolean }> = ({ width, dashed }) => (
  <svg width="20" height="12" viewBox="0 0 20 12" aria-hidden="true">
    <line
      x1="2"
      y1="6"
      x2="18"
      y2="6"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray={dashed ? '3 3' : undefined}
    />
  </svg>
);

function findBarIndexForPoint(pt: Partial<Point>, bars: KLineData[]): number {
  if (bars.length === 0) return -1;
  if (
    typeof pt.dataIndex === 'number' &&
    Number.isInteger(pt.dataIndex) &&
    pt.dataIndex >= 0 &&
    pt.dataIndex < bars.length
  ) {
    return pt.dataIndex;
  }
  const ts = pt.timestamp;
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return bars.length - 1;
  let bestIdx = 0;
  let bestDiff = Math.abs(bars[0].timestamp - ts);
  for (let i = 1; i < bars.length; i++) {
    const diff = Math.abs(bars[i].timestamp - ts);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
      if (diff === 0) break;
    }
  }
  return bestIdx;
}

export const DrawingSettingsModal: React.FC<DrawingSettingsModalProps> = ({
  snapshot,
  precision,
  bars,
  onPreview,
  onConfirm,
  onCancel,
  onSaveFibTemplate,
}) => {
  const backdropDismiss = useBackdropDismiss({ stopMouseDownPropagation: true });
  const meta = DRAWING_TOOL_META[snapshot.name];
  const [activeTab, setActiveTab] = useState<'style' | 'coords'>('style');
  const [draftConfig, setDraftConfig] = useState<DrawingConfig>(() => ({
    ...snapshot.extendData,
    fibLevels: snapshot.extendData.fibLevels
      ? cloneFibLevels(snapshot.extendData.fibLevels)
      : undefined,
  }));
  const [draftPoints, setDraftPoints] = useState<Array<Partial<Point>>>(() =>
    snapshot.points.map((p) => ({ ...p })),
  );
  const [fibInputStrs, setFibInputStrs] = useState<string[]>(() =>
    (snapshot.extendData.fibLevels ?? []).map((lv) => String(lv.value)),
  );
  const [priceStrs, setPriceStrs] = useState<string[]>(() =>
    snapshot.points.map((p) =>
      typeof p.value === 'number' && Number.isFinite(p.value)
        ? p.value.toFixed(precision)
        : '',
    ),
  );

  // Capture Esc inside settings modal so pressing Esc restores preview & closes cleanly
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onCancel]);

  const emitPreview = (nextCfg: DrawingConfig, nextPts: Array<Partial<Point>>) => {
    onPreview({ extendData: nextCfg, points: nextPts });
  };

  const patchConfig = (patch: Partial<DrawingConfig>) => {
    const nextCfg: DrawingConfig = {
      ...draftConfig,
      ...patch,
    };
    setDraftConfig(nextCfg);
    emitPreview(nextCfg, draftPoints);
  };

  const updateFibLevels = (nextLevels: FibLevelItem[], nextStrs?: string[]) => {
    const nextCfg: DrawingConfig = {
      ...draftConfig,
      fibLevels: nextLevels,
    };
    setDraftConfig(nextCfg);
    if (nextStrs) {
      setFibInputStrs(nextStrs);
    }
    emitPreview(nextCfg, draftPoints);
  };

  const handleResetFibLevels = () => {
    const reset = getDefaultFibLevelsForTool(snapshot.name);
    updateFibLevels(
      reset,
      reset.map((lv) => String(lv.value)),
    );
  };

  const handleAddFibLevel = () => {
    const current = draftConfig.fibLevels ?? getDefaultFibLevelsForTool(snapshot.name);
    const newLevel: FibLevelItem = {
      value: 0.886,
      color: '#60a5fa',
      enabled: true,
    };
    const next = [...current, newLevel];
    updateFibLevels(next, [...fibInputStrs, String(newLevel.value)]);
  };

  const handleRemoveFibLevel = (idx: number) => {
    const current = draftConfig.fibLevels ?? [];
    if (current.length <= 1) return;
    const next = current.filter((_, i) => i !== idx);
    const nextStrs = fibInputStrs.filter((_, i) => i !== idx);
    updateFibLevels(next, nextStrs);
  };

  const handlePriceInput = (idx: number, raw: string) => {
    const nextStrs = [...priceStrs];
    nextStrs[idx] = raw;
    setPriceStrs(nextStrs);

    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const nextPts = draftPoints.map((pt, i) =>
        i === idx ? { ...pt, value: parsed } : pt,
      );
      setDraftPoints(nextPts);
      emitPreview(draftConfig, nextPts);
    }
  };

  const handleNudgeBar = (idx: number, delta: number) => {
    if (bars.length === 0) return;
    const curPt = draftPoints[idx];
    const curBarIdx = findBarIndexForPoint(curPt, bars);
    if (curBarIdx < 0) return;
    const targetIdx = Math.max(0, Math.min(bars.length - 1, curBarIdx + delta));
    const targetBar = bars[targetIdx];
    const nextPts = draftPoints.map((pt, i) =>
      i === idx
        ? { ...pt, timestamp: targetBar.timestamp, dataIndex: targetIdx }
        : pt,
    );
    setDraftPoints(nextPts);
    emitPreview(draftConfig, nextPts);
  };

  const fibLevels = draftConfig.fibLevels ?? DEFAULT_FIB_LEVELS;
  const activeColor = draftConfig.color || '#5e8bff';
  // Some tools default to widths between the options (1.25, 1.4): mark the nearest one.
  const lineWidth = LINE_WIDTHS.reduce((best, w) =>
    Math.abs(w - (draftConfig.lineWidth ?? 1.5)) < Math.abs(best - (draftConfig.lineWidth ?? 1.5))
      ? w
      : best,
  );
  const lineStyle = draftConfig.lineStyle ?? 'solid';
  const pointFields = getPointEditFields(snapshot.name, draftPoints.length);
  const fillDefault = meta?.isFib ? 0.1 : 0.13;
  const fillMax = meta?.isFib ? 0.35 : 0.4;
  const hasOptions =
    !meta?.isFib && (meta?.supportsMidline || meta?.supportsExtend || meta?.supportsExtendLeft);

  const check = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <label className="drawing-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  const segment = <T extends string | number>(
    options: Array<{ value: T; label: React.ReactNode; aria?: string }>,
    value: T,
    onSelect: (v: T) => void,
  ) => (
    <div className="dm-seg" role="group">
      {options.map((o) => (
        <button
          key={String(o.value)}
          type="button"
          className={`dm-seg-btn ${value === o.value ? 'active' : ''}`}
          aria-label={o.aria}
          onClick={() => onSelect(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  const stylePanel = (
    <div className="dm-rows">
      <div className="dm-row">
        <span className="dm-row-label">{meta?.isFib ? '趋势线' : '线条'}</span>
        <div className="dm-row-controls">
          <ColorPickerButton
            value={activeColor}
            fallback="#5e8bff"
            onChange={(hex) => patchConfig({ color: hex })}
          />
          {segment(
            LINE_WIDTHS.map((w) => ({ value: w, label: <StrokeGlyph width={w} />, aria: `${w}px` })),
            lineWidth,
            (w) => patchConfig({ lineWidth: w }),
          )}
          {segment(
            [
              { value: 'solid' as const, label: <StrokeGlyph width={1.5} />, aria: '实线' },
              { value: 'dashed' as const, label: <StrokeGlyph width={1.5} dashed />, aria: '虚线' },
            ],
            lineStyle,
            (v) => patchConfig({ lineStyle: v }),
          )}
        </div>
      </div>

      {(meta?.supportsFill || meta?.isFib) && (
        <div className="dm-row">
          <span className="dm-row-label">填充</span>
          <div className="dm-row-controls dm-slider">
            <input
              type="range"
              min={0}
              max={fillMax}
              step={0.01}
              value={draftConfig.fillOpacity ?? fillDefault}
              onChange={(e) => patchConfig({ fillOpacity: Number(e.target.value) })}
              aria-label="填充透明度"
            />
            <span className="mono dm-slider-value">
              {Math.round((draftConfig.fillOpacity ?? fillDefault) * 100)}%
            </span>
          </div>
        </div>
      )}

      {hasOptions && (
        <div className="dm-row">
          <span className="dm-row-label">选项</span>
          <div className="dm-row-controls dm-checks">
            {meta?.supportsMidline &&
              check('中轴线', Boolean(draftConfig.showMidline), (v) => patchConfig({ showMidline: v }))}
            {meta?.supportsExtendLeft &&
              check('向左延长', Boolean(draftConfig.extendLeft), (v) => patchConfig({ extendLeft: v }))}
            {meta?.supportsExtend &&
              check('向右延长', Boolean(draftConfig.extendRight), (v) => patchConfig({ extendRight: v }))}
          </div>
        </div>
      )}

      {meta?.isFib && (
        <>
          <div className="dm-row dm-row-top">
            <span className="dm-row-label">层级</span>
            <div className="dm-fib">
              <div className="fib-levels-grid">
                {fibLevels.map((lv, idx) => (
                  <div key={idx} className="fib-level-row">
                    <input
                      type="checkbox"
                      checked={lv.enabled}
                      onChange={(e) => {
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, enabled: e.target.checked } : item,
                        );
                        updateFibLevels(next);
                      }}
                    />
                    <input
                      type="number"
                      step="any"
                      className="mono fib-level-input"
                      value={fibInputStrs[idx] ?? String(lv.value)}
                      onChange={(e) => {
                        const raw = e.target.value;
                        const nextStrs = [...fibInputStrs];
                        nextStrs[idx] = raw;
                        setFibInputStrs(nextStrs);
                        const num = Number(raw);
                        if (raw.trim() !== '' && Number.isFinite(num)) {
                          const next = fibLevels.map((item, i) =>
                            i === idx ? { ...item, value: num } : item,
                          );
                          updateFibLevels(next);
                        }
                      }}
                    />
                    <ColorPickerButton
                      className="fib-level-color"
                      value={lv.color}
                      fallback="#787b86"
                      onChange={(hex) => {
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, color: hex } : item,
                        );
                        updateFibLevels(next);
                      }}
                    />
                    <button
                      type="button"
                      className="fib-level-del"
                      onClick={() => handleRemoveFibLevel(idx)}
                      disabled={fibLevels.length <= 1}
                      aria-label="删除层级"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="dm-fib-actions">
                <button type="button" className="dm-icon-btn" onClick={handleAddFibLevel} aria-label="添加层级">
                  <Plus size={14} />
                </button>
                <button type="button" className="dm-text-btn" onClick={handleResetFibLevels}>
                  恢复默认
                </button>
              </div>
            </div>
          </div>

          <div className="dm-row dm-row-top">
            <span className="dm-row-label">显示</span>
            <div className="dm-row-controls dm-checks dm-checks-grid">
              {check('向左延长', Boolean(draftConfig.extendLeft), (v) => patchConfig({ extendLeft: v }))}
              {check('向右延长', Boolean(draftConfig.extendRight), (v) => patchConfig({ extendRight: v }))}
              {check('反转方向', Boolean(draftConfig.fibReverse), (v) => patchConfig({ fibReverse: v }))}
              {check('趋势斜线', draftConfig.fibShowTrendline !== false, (v) =>
                patchConfig({ fibShowTrendline: v }),
              )}
              {check('价格', draftConfig.fibShowPrices !== false, (v) => patchConfig({ fibShowPrices: v }))}
              {check('数值', draftConfig.fibShowPercents !== false, (v) =>
                patchConfig({ fibShowPercents: v }),
              )}
            </div>
          </div>

          <div className="dm-row">
            <span className="dm-row-label">数值</span>
            <div className="dm-row-controls">
              <SelectBox
                className="dm-select"
                options={FIB_VALUE_OPTIONS}
                value={draftConfig.fibPercentMode ?? 'ratio'}
                onChange={(v) => patchConfig({ fibPercentMode: v })}
                ariaLabel="数值"
              />
            </div>
          </div>

          <div className="dm-row">
            <span className="dm-row-label">标签</span>
            <div className="dm-row-controls">
              <SelectBox
                className="dm-select"
                options={FIB_LABEL_OPTIONS}
                value={draftConfig.fibLabelAlign ?? 'left'}
                onChange={(v) => patchConfig({ fibLabelAlign: v })}
                ariaLabel="标签"
              />
            </div>
          </div>
        </>
      )}

      {meta?.supportsText && (
        <div className="dm-row">
          <span className="dm-row-label">文字</span>
          <input
            type="text"
            className="dm-text-input"
            value={draftConfig.text ?? ''}
            onChange={(e) => patchConfig({ text: e.target.value })}
          />
        </div>
      )}
    </div>
  );

  const isPath = meta?.isFreehand || draftPoints.length > 20;
  const pathEnds = [draftPoints[0], draftPoints[draftPoints.length - 1]];
  const coordsPanel = isPath ? (
    <div className="dm-rows">
      <div className="dm-row">
        <span className="dm-row-label">采样点</span>
        <span className="mono dm-value">{draftPoints.length}</span>
      </div>
      {pathEnds.map((pt, i) =>
        pt ? (
          <div key={i} className="dm-row">
            <span className="dm-row-label">{i === 0 ? '起点' : '终点'}</span>
            <span className="mono dm-value">
              {formatBarTimestamp(pt.timestamp)} ·{' '}
              {typeof pt.value === 'number' ? pt.value.toFixed(precision) : '--'}
            </span>
          </div>
        ) : null,
      )}
    </div>
  ) : (
    <div className="dm-rows">
      {draftPoints.map((pt, idx) => {
        const field = pointFields[idx] ?? 'both';
        return (
          <div key={idx} className="dm-row">
            <span className="dm-row-label">{meta?.pointLabels[idx] ?? `锚点 ${idx + 1}`}</span>
            <div className="dm-row-controls dm-coord">
              {field !== 'time' && (
                <input
                  type="number"
                  step="any"
                  className="mono dm-price-input"
                  value={priceStrs[idx] ?? ''}
                  onChange={(e) => handlePriceInput(idx, e.target.value)}
                  aria-label="价格"
                />
              )}
              {field !== 'price' && (
                <div className="dm-time">
                  <button
                    type="button"
                    className="dm-icon-btn"
                    onClick={() => handleNudgeBar(idx, -1)}
                    aria-label="前一根 K 线"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span className="mono dm-time-text">{formatBarTimestamp(pt.timestamp)}</span>
                  <button
                    type="button"
                    className="dm-icon-btn"
                    onClick={() => handleNudgeBar(idx, 1)}
                    aria-label="后一根 K 线"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="modal-backdrop" {...backdropDismiss(onCancel)}>
      <div
        className="modal-card drawing-modal"
        style={{ width: meta?.isFib ? 400 : 360 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>{meta?.label ?? snapshot.name}</span>
          <button className="tb-btn" onClick={onCancel} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="drawing-modal-tabs">
          <button
            className={`drawing-modal-tab ${activeTab === 'style' ? 'active' : ''}`}
            onClick={() => setActiveTab('style')}
          >
            样式
          </button>
          <button
            className={`drawing-modal-tab ${activeTab === 'coords' ? 'active' : ''}`}
            onClick={() => setActiveTab('coords')}
          >
            坐标
          </button>
        </div>

        {/* Both panels share one grid cell, so the card is as tall as the taller
            one and switching tabs never resizes it. */}
        <div className="modal-body dm-body">
          <div className={`dm-panel ${activeTab === 'style' ? '' : 'is-hidden'}`}>{stylePanel}</div>
          <div className={`dm-panel ${activeTab === 'coords' ? '' : 'is-hidden'}`}>{coordsPanel}</div>
        </div>

        <div className="modal-footer">
          <div>
            {meta?.isFib && (
              <button
                className="pill-btn"
                onClick={() => {
                  saveDefaultFibTemplate(draftConfig);
                  onSaveFibTemplate?.(draftConfig);
                }}
              >
                设为默认模板
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="pill-btn" onClick={onCancel}>
              取消
            </button>
            <button
              className="tb-btn tb-btn-primary"
              onClick={() => onConfirm({ extendData: draftConfig, points: draftPoints })}
            >
              确定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
