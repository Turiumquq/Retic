import React, { useEffect, useState } from 'react';
import type { KLineData, Point } from 'klinecharts';
import { Plus, X } from 'lucide-react';
import { ColorPickerButton } from './ColorPickerButton.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import {
  cloneFibLevels,
  DEFAULT_FIB_LEVELS,
  DRAWING_COLOR_PRESETS,
  DRAWING_TOOL_META,
  getDefaultFibLevelsForTool,
  saveDefaultFibTemplate,
  type DrawingConfig,
  type FibLevelItem,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';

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
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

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

  return (
    <div
      className="modal-backdrop"
      {...backdropDismiss(onCancel)}
    >
      <div
        className="modal-card"
        // Fixed height so the style/coords tabs don't resize the panel.
        style={{ width: meta?.isFib ? 560 : 460, maxWidth: '94vw', height: meta?.isFib ? 520 : 420 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>{meta?.label ?? snapshot.name}</span>
          <button className="tb-btn" onClick={onCancel}>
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

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {activeTab === 'style' ? (
            <>
              {/* Color & Stroke Row */}
              <div className="drawing-field-block">
                <div className="drawing-field-label">
                  {meta?.isFib ? '趋势线' : '线条'}
                </div>
                <div className="drawing-field-row">
                  <div className="dfb-swatch-grid inline">
                    {DRAWING_COLOR_PRESETS.map((hex) => (
                      <button
                        key={hex}
                        className={`dfb-swatch ${activeColor.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                        style={{ backgroundColor: hex }}
                        onClick={() => patchConfig({ color: hex })}
                      />
                    ))}
                    <input
                      type="color"
                      className="drawing-color-picker"
                      value={/^#[0-9a-fA-F]{6}$/.test(activeColor) ? activeColor : '#5e8bff'}
                      onChange={(e) => patchConfig({ color: e.target.value })}
                    />
                  </div>
                </div>

                <div className="drawing-field-row" style={{ marginTop: 8, gap: 10 }}>
                  <div className="drawing-inline-group">
                    <span className="drawing-sub-label">线宽</span>
                    {[1, 1.5, 2, 3].map((w) => (
                      <button
                        key={w}
                        className={`pill-btn mono ${(draftConfig.lineWidth ?? 1.5) === w ? 'active' : ''}`}
                        style={{ padding: '3px 8px', fontSize: 12 }}
                        onClick={() => patchConfig({ lineWidth: w })}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                  <div className="drawing-inline-group">
                    <span className="drawing-sub-label">线型</span>
                    <button
                      className={`pill-btn ${(draftConfig.lineStyle ?? 'solid') === 'solid' ? 'active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: 12 }}
                      onClick={() => patchConfig({ lineStyle: 'solid' })}
                    >
                      实线
                    </button>
                    <button
                      className={`pill-btn ${draftConfig.lineStyle === 'dashed' ? 'active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: 12 }}
                      onClick={() => patchConfig({ lineStyle: 'dashed' })}
                    >
                      虚线
                    </button>
                  </div>
                </div>
              </div>

              {/* Fibonacci Levels Editor */}
              {meta?.isFib && (
                <>
                  <div className="drawing-field-block">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                        gap: 8,
                      }}
                    >
                      <span className="drawing-field-label" style={{ marginBottom: 0 }}>
                        斐波那契层级
                      </span>
                      <div style={{ display: 'flex', gap: 5 }}>
                        <button
                          className="pill-btn"
                          style={{ padding: '3px 8px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          onClick={handleAddFibLevel}
                          aria-label="添加层级"
                        >
                          <Plus size={13} />
                        </button>
                        <button
                          className="pill-btn"
                          style={{ padding: '3px 8px', fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 3 }}
                          onClick={handleResetFibLevels}
                        >
                          恢复默认
                        </button>
                      </div>
                    </div>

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
                            title="层级颜色"
                            onChange={(hex) => {
                              const next = fibLevels.map((item, i) =>
                                i === idx ? { ...item, color: hex } : item,
                              );
                              updateFibLevels(next);
                            }}
                          />
                          <button
                            className="fib-level-del"
                            onClick={() => handleRemoveFibLevel(idx)}
                            disabled={fibLevels.length <= 1}
                          >
                            <X size={12} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="drawing-field-block">
                    <div className="drawing-field-label">显示</div>
                    <div className="drawing-toggle-grid">
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.extendLeft)}
                          onChange={(e) => patchConfig({ extendLeft: e.target.checked })}
                        />
                        <span>向左延长</span>
                      </label>
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.extendRight)}
                          onChange={(e) => patchConfig({ extendRight: e.target.checked })}
                        />
                        <span>向右延长</span>
                      </label>
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.fibReverse)}
                          onChange={(e) => patchConfig({ fibReverse: e.target.checked })}
                        />
                        <span>反转方向</span>
                      </label>
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={draftConfig.fibShowTrendline !== false}
                          onChange={(e) => patchConfig({ fibShowTrendline: e.target.checked })}
                        />
                        <span>趋势斜线</span>
                      </label>
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={draftConfig.fibShowPrices !== false}
                          onChange={(e) => patchConfig({ fibShowPrices: e.target.checked })}
                        />
                        <span>显示价格</span>
                      </label>
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={draftConfig.fibShowPercents !== false}
                          onChange={(e) => patchConfig({ fibShowPercents: e.target.checked })}
                        />
                        <span>显示数值</span>
                      </label>
                    </div>

                    <div className="drawing-field-row" style={{ marginTop: 10, gap: 14, flexWrap: 'wrap' }}>
                      <div className="drawing-inline-group">
                        <span className="drawing-sub-label">数值格式</span>
                        <button
                          className={`pill-btn ${(draftConfig.fibPercentMode ?? 'ratio') === 'ratio' ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 12 }}
                          onClick={() => patchConfig({ fibPercentMode: 'ratio' })}
                        >
                          比率 0.618
                        </button>
                        <button
                          className={`pill-btn ${draftConfig.fibPercentMode === 'percent' ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 12 }}
                          onClick={() => patchConfig({ fibPercentMode: 'percent' })}
                        >
                          百分比 61.8%
                        </button>
                      </div>

                      <div className="drawing-inline-group">
                        <span className="drawing-sub-label">标签位置</span>
                        <button
                          className={`pill-btn ${(draftConfig.fibLabelAlign ?? 'left') === 'left' ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 12 }}
                          onClick={() => patchConfig({ fibLabelAlign: 'left' })}
                        >
                          左侧
                        </button>
                        <button
                          className={`pill-btn ${draftConfig.fibLabelAlign === 'right' ? 'active' : ''}`}
                          style={{ padding: '3px 8px', fontSize: 12 }}
                          onClick={() => patchConfig({ fibLabelAlign: 'right' })}
                        >
                          右侧
                        </button>
                      </div>
                    </div>

                    <div className="drawing-slider-row">
                      <span className="drawing-sub-label">填充透明度</span>
                      <input
                        type="range"
                        min={0}
                        max={0.35}
                        step={0.01}
                        value={draftConfig.fillOpacity ?? 0.1}
                        onChange={(e) => patchConfig({ fillOpacity: Number(e.target.value) })}
                      />
                      <span className="mono" style={{ width: 38, textAlign: 'right', fontSize: 12 }}>
                        {Math.round((draftConfig.fillOpacity ?? 0.1) * 100)}%
                      </span>
                    </div>
                  </div>
                </>
              )}

              {/* Non-Fib fill / midline / extend options */}
              {!meta?.isFib && (meta?.supportsFill || meta?.supportsExtend || meta?.supportsExtendLeft) && (
                <div className="drawing-field-block">
                  <div className="drawing-field-label">{meta.supportsFill ? '填充与延伸' : '延伸'}</div>
                  {meta.supportsFill && (
                    <div className="drawing-slider-row" style={{ marginTop: 0, marginBottom: 8 }}>
                      <span className="drawing-sub-label">填充透明度</span>
                      <input
                        type="range"
                        min={0}
                        max={0.4}
                        step={0.01}
                        value={draftConfig.fillOpacity ?? 0.13}
                        onChange={(e) => patchConfig({ fillOpacity: Number(e.target.value) })}
                      />
                      <span className="mono" style={{ width: 38, textAlign: 'right', fontSize: 12 }}>
                        {Math.round((draftConfig.fillOpacity ?? 0.13) * 100)}%
                      </span>
                    </div>
                  )}
                  <div className="drawing-toggle-grid">
                    {meta.supportsMidline && (
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.showMidline)}
                          onChange={(e) => patchConfig({ showMidline: e.target.checked })}
                        />
                        <span>显示中轴线</span>
                      </label>
                    )}
                    {meta.supportsExtendLeft && (
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.extendLeft)}
                          onChange={(e) => patchConfig({ extendLeft: e.target.checked })}
                        />
                        <span>向左延长</span>
                      </label>
                    )}
                    {meta.supportsExtend && (
                      <label className="drawing-check">
                        <input
                          type="checkbox"
                          checked={Boolean(draftConfig.extendRight)}
                          onChange={(e) => patchConfig({ extendRight: e.target.checked })}
                        />
                        <span>向右延长</span>
                      </label>
                    )}
                  </div>
                </div>
              )}

              {/* Optional Text / Label Field */}
              {meta?.supportsText && (
                <div className="drawing-field-block">
                  <div className="drawing-field-label">标注</div>
                  <input
                    type="text"
                    className="drawing-text-input"
                    value={draftConfig.text ?? ''}
                    placeholder="文字"
                    onChange={(e) => patchConfig({ text: e.target.value })}
                  />
                </div>
              )}
            </>
          ) : meta?.isFreehand || draftPoints.length > 20 ? (
            <div className="drawing-field-block">
              <div className="drawing-field-label">路径</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', lineHeight: 1.7 }}>
                <div>采样点数：{draftPoints.length} 个点</div>
                {draftPoints.length > 0 && (() => {
                  const firstPt = draftPoints[0];
                  const lastPt = draftPoints[draftPoints.length - 1];
                  return (
                    <>
                      {firstPt && (
                        <div>
                          起点：{formatBarTimestamp(firstPt.timestamp)} ·{' '}
                          {typeof firstPt.value === 'number'
                            ? firstPt.value.toFixed(precision)
                            : '--'}
                        </div>
                      )}
                      {lastPt && (
                        <div>
                          终点：{formatBarTimestamp(lastPt.timestamp)} ·{' '}
                          {typeof lastPt.value === 'number'
                            ? lastPt.value.toFixed(precision)
                            : '--'}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>
            </div>
          ) : (
            /* Exact Coordinates Tab */
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {draftPoints.map((pt, idx) => (
                <div key={idx} className="coord-point-row">
                  <div className="coord-point-title">
                    {meta?.pointLabels[idx] ?? `锚点 ${idx + 1}`}
                  </div>
                  <div className="coord-point-fields">
                    <label className="coord-price-box">
                      <span>价格</span>
                      <input
                        type="number"
                        step="any"
                        className="mono"
                        value={priceStrs[idx] ?? ''}
                        onChange={(e) => handlePriceInput(idx, e.target.value)}
                      />
                    </label>
                    <div className="coord-time-box">
                      <span>K线时间</span>
                      <div className="coord-time-ctrl">
                        <span className="mono coord-ts">{formatBarTimestamp(pt.timestamp)}</span>
                        <button
                          className="pill-btn mono"
                          style={{ padding: '2px 7px', fontSize: 11 }}
                          onClick={() => handleNudgeBar(idx, -1)}
                        >
                          -1
                        </button>
                        <button
                          className="pill-btn mono"
                          style={{ padding: '2px 7px', fontSize: 11 }}
                          onClick={() => handleNudgeBar(idx, 1)}
                        >
                          +1
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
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
