import React, { useState } from 'react';
import type { KLineData, Point } from 'klinecharts';
import { Bold, ChevronLeft, ChevronRight, Italic, Plus, Trash2, X } from 'lucide-react';
import { ColorPickerButton } from './ColorPickerButton.js';
import { useBackdropDismiss, useModalEscape } from '../utils/useDismiss.js';
import { CheckBox } from './CheckBox.js';
import { LineStyleSelect, LineWidthSelect } from './LineStrokeSelect.js';
import {
  cloneFibLevels,
  DEFAULT_FIB_LEVELS,
  DRAWING_TEXT_FONTS,
  DRAWING_TOOL_META,
  getDefaultFibLevelsForTool,
  getPointEditFields,
  saveDefaultFibTemplate,
  savePositionDefaults,
  type DrawingConfig,
  type FibLevelItem,
  type SelectedDrawingSnapshot,
} from '../engine/drawingConfig.js';
import { SelectBox } from './SelectBox.js';
import { FontSelect } from './FontSelect.js';
import { constrainPositionPoints, hexToRgba } from '../engine/overlays/overlayMath.js';
import { DRAWING_TEXT_SIZES, defaultDrawingTextColor } from '../engine/overlays/textEditing.js';

const FIB_VALUE_OPTIONS = [
  { value: 'ratio' as const, label: '0.618' },
  { value: 'percent' as const, label: '61.8%' },
];

const FIB_LABEL_OPTIONS = [
  { value: 'left' as const, label: '左侧' },
  { value: 'center' as const, label: '居中' },
  { value: 'right' as const, label: '右侧' },
];

const FIB_LABEL_V_OPTIONS = [
  { value: 'top' as const, label: '上方' },
  { value: 'middle' as const, label: '居中' },
  { value: 'bottom' as const, label: '下方' },
];

const FIB_FONT_SIZE_OPTIONS = [11, 12, 14, 16, 20].map((v) => ({ value: v, label: `${v}px` }));

interface DrawingSettingsModalProps {
  snapshot: SelectedDrawingSnapshot;
  precision: number;
  bars: KLineData[];
  /** Price axis is logarithmic: offers log-spaced Fibonacci levels. */
  logScale?: boolean;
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

const RISK_UNIT_OPTIONS = [
  { value: 'percent' as const, label: '%' },
  { value: 'amount' as const, label: '金额' },
];

/** 0 = the tool's own size. */
const TEXT_SIZE_OPTIONS = [0, ...DRAWING_TEXT_SIZES].map((v) => ({
  value: v,
  label: v === 0 ? '自动' : `${v}px`,
}));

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
  logScale = false,
  onPreview,
  onConfirm,
  onCancel,
  onSaveFibTemplate,
}) => {
  const backdropDismiss = useBackdropDismiss({
    stopMouseDownPropagation: true,
  });
  const meta = DRAWING_TOOL_META[snapshot.name];
  const isPosition = Boolean(meta?.isPosition);
  const [activeTab, setActiveTab] = useState<'sizing' | 'style' | 'coords'>(
    isPosition ? 'sizing' : 'style',
  );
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
      typeof p.value === 'number' && Number.isFinite(p.value) ? p.value.toFixed(precision) : '',
    ),
  );

  // Esc restores the preview and closes, after any open picker inside has closed.
  useModalEscape(true, onCancel);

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

  // Sizing inputs keep their raw text so a half-typed number isn't rewritten.
  const [sizingStrs, setSizingStrs] = useState(() => ({
    posAccount: String(snapshot.extendData.posAccount ?? ''),
    posRisk: String(snapshot.extendData.posRisk ?? ''),
    posLeverage: String(snapshot.extendData.posLeverage ?? ''),
  }));

  const handleSizingInput = (key: keyof typeof sizingStrs, raw: string) => {
    setSizingStrs((prev) => ({ ...prev, [key]: raw }));
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
      patchConfig({ [key]: parsed });
    }
  };

  // Position levels: one tick is the symbol's smallest price step.
  const tick = 10 ** -precision;
  const ticksBetween = (a?: number, b?: number) =>
    typeof a === 'number' && typeof b === 'number'
      ? String(Math.round(Math.abs(a - b) / tick))
      : '';
  const [tickStrs, setTickStrs] = useState<Record<1 | 2, string>>(() => ({
    1: ticksBetween(snapshot.points[1]?.value, snapshot.points[0]?.value),
    2: ticksBetween(snapshot.points[2]?.value, snapshot.points[0]?.value),
  }));

  const applyPrices = (patch: Record<number, number>) => {
    const nextPts = draftPoints.map((pt, i) =>
      i in patch ? { ...pt, value: patch[i] } : { ...pt },
    );
    // Entry price carries the right-edge handle with it.
    if (isPosition && 0 in patch) constrainPositionPoints(nextPts, 0);
    setDraftPoints(nextPts);
    emitPreview(draftConfig, nextPts);
    return nextPts;
  };

  const handlePriceInput = (idx: number, raw: string) => {
    const nextStrs = [...priceStrs];
    nextStrs[idx] = raw;
    setPriceStrs(nextStrs);

    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const nextPts = applyPrices({ [idx]: parsed });
      if (isPosition) {
        setTickStrs({
          1: ticksBetween(nextPts[1]?.value, nextPts[0]?.value),
          2: ticksBetween(nextPts[2]?.value, nextPts[0]?.value),
        });
      }
    }
  };

  /** On blur, a cleared or invalid price field shows the price in effect again. */
  const resetPriceStr = (idx: number) => {
    const v = draftPoints[idx]?.value;
    setPriceStrs((prev) =>
      prev.map((s, i) =>
        i === idx ? (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(precision) : '') : s,
      ),
    );
  };

  /** Ticks from entry: the target sits on the profit side, the stop on the other. */
  const handleTicksInput = (idx: 1 | 2, raw: string) => {
    setTickStrs((prev) => ({ ...prev, [idx]: raw }));
    const ticks = Number(raw);
    const entry = draftPoints[0]?.value;
    if (raw.trim() === '' || !Number.isFinite(ticks) || ticks < 0 || typeof entry !== 'number')
      return;
    const up = (snapshot.name === 'longPosition') === (idx === 1);
    const price = entry + (up ? 1 : -1) * ticks * tick;
    applyPrices({ [idx]: price });
    setPriceStrs((prev) => prev.map((v, i) => (i === idx ? price.toFixed(precision) : v)));
  };

  const handleNudgeBar = (idx: number, delta: number) => {
    if (bars.length === 0) return;
    const curPt = draftPoints[idx];
    const curBarIdx = findBarIndexForPoint(curPt, bars);
    if (curBarIdx < 0) return;
    const targetIdx = Math.max(0, Math.min(bars.length - 1, curBarIdx + delta));
    const targetBar = bars[targetIdx];
    const nextPts = draftPoints.map((pt, i) =>
      i === idx ? { ...pt, timestamp: targetBar.timestamp, dataIndex: targetIdx } : { ...pt },
    );
    if (isPosition) constrainPositionPoints(nextPts, idx);
    setDraftPoints(nextPts);
    emitPreview(draftConfig, nextPts);
  };

  const fibLevels = draftConfig.fibLevels ?? DEFAULT_FIB_LEVELS;
  const activeColor = draftConfig.color || '#5e8bff';
  const lineWidth = draftConfig.lineWidth ?? 1.5;
  const lineStyle = draftConfig.lineStyle ?? 'solid';
  const pointFields = getPointEditFields(snapshot.name, draftPoints.length);
  const fillDefault = meta?.isFib ? 0.1 : 0.13;
  const fillMax = meta?.isFib ? 0.35 : 0.4;
  const fillOn = Boolean(meta?.fillIsBody) || draftConfig.showFill !== false;
  // Fib channel has no trend line or price per level.
  const fibHasTrend = Boolean(meta?.isFib) && meta?.fibPreset !== 'channel';
  const trendOn = draftConfig.fibShowTrendline !== false;
  const oneColorOn = Boolean(draftConfig.fibOneColor);

  const check = (label: string, checked: boolean, onChange: (v: boolean) => void) => (
    <CheckBox compact checked={checked} onChange={onChange}>
      {label}
    </CheckBox>
  );

  const isRegression = snapshot.name === 'regressionTrend';
  const isGannBox = snapshot.name === 'gannBox';
  const options: React.ReactNode[] = [];
  const addOption = (key: string, label: string, checked: boolean, onChange: (v: boolean) => void) =>
    options.push(<React.Fragment key={key}>{check(label, checked, onChange)}</React.Fragment>);
  if (!meta?.isFib) {
    if (meta?.supportsMidline) {
      addOption('mid', meta.midlineLabel ?? '中轴线', Boolean(draftConfig.showMidline), (v) =>
        patchConfig({ showMidline: v }),
      );
    }
    if (isRegression) {
      addOption('up', '上轨', draftConfig.showUpper !== false, (v) => patchConfig({ showUpper: v }));
      addOption('lo', '下轨', draftConfig.showLower !== false, (v) => patchConfig({ showLower: v }));
      addOption('r', '相关系数', draftConfig.showPearson !== false, (v) =>
        patchConfig({ showPearson: v }),
      );
    }
    if (isGannBox) {
      addOption('price', '价格层级', draftConfig.gannShowPrice !== false, (v) =>
        patchConfig({ gannShowPrice: v }),
      );
      addOption('time', '时间层级', draftConfig.gannShowTime !== false, (v) =>
        patchConfig({ gannShowTime: v }),
      );
      addOption('labels', '标签', draftConfig.gannShowLabels !== false, (v) =>
        patchConfig({ gannShowLabels: v }),
      );
      addOption('rev', '反转方向', Boolean(draftConfig.gannReverse), (v) =>
        patchConfig({ gannReverse: v }),
      );
    }
    if (meta?.supportsExtendLeft) {
      addOption('el', '向左延长', Boolean(draftConfig.extendLeft), (v) =>
        patchConfig({ extendLeft: v }),
      );
    }
    if (meta?.supportsExtend) {
      addOption('er', '向右延长', Boolean(draftConfig.extendRight), (v) =>
        patchConfig({ extendRight: v }),
      );
    }
  }

  const stylePanel = (
    <div className="dm-rows">
      {fibHasTrend && (
        <div className="dm-row">
          <span className="dm-row-label">
            <CheckBox
              compact
              checked={trendOn}
              onChange={(v) => patchConfig({ fibShowTrendline: v })}
            >
              趋势线
            </CheckBox>
          </span>
          {trendOn && (
            <div className="dm-row-controls">
              <ColorPickerButton
                value={activeColor}
                fallback="#5e8bff"
                onChange={(hex) => patchConfig({ color: hex })}
              />
              <LineWidthSelect
                value={draftConfig.fibTrendWidth ?? 1}
                onChange={(w) => patchConfig({ fibTrendWidth: w })}
              />
              <LineStyleSelect
                value={draftConfig.fibTrendStyle ?? 'dashed'}
                onChange={(v) => patchConfig({ fibTrendStyle: v })}
              />
            </div>
          )}
        </div>
      )}

      {!meta?.textOnly && (
        <div className="dm-row">
          <span className="dm-row-label">
            {meta?.isFib ? '层级线' : meta?.colorOnly ? '颜色' : '线条'}
          </span>
          <div className="dm-row-controls">
            {!meta?.isFib && (
              <ColorPickerButton
                value={activeColor}
                fallback="#5e8bff"
                onChange={(hex) => patchConfig({ color: hex })}
              />
            )}
            {!meta?.colorOnly && (
              <>
                <LineWidthSelect value={lineWidth} onChange={(w) => patchConfig({ lineWidth: w })} />
                <LineStyleSelect value={lineStyle} onChange={(v) => patchConfig({ lineStyle: v })} />
              </>
            )}
          </div>
        </div>
      )}

      {meta?.isPitchfork && (
        <div className="dm-row">
          <span className="dm-row-label">中线</span>
          <div className="dm-row-controls">
            <ColorPickerButton
              value={draftConfig.medianColor || activeColor}
              fallback={activeColor}
              ariaLabel="中线颜色"
              onChange={(hex) => patchConfig({ medianColor: hex })}
            />
            <LineWidthSelect
              value={draftConfig.medianWidth ?? lineWidth}
              onChange={(w) => patchConfig({ medianWidth: w })}
            />
            <LineStyleSelect
              value={draftConfig.medianStyle ?? lineStyle}
              onChange={(v) => patchConfig({ medianStyle: v })}
            />
          </div>
        </div>
      )}

      {(meta?.supportsFill || meta?.isFib) && (
        <div className="dm-row">
          {meta?.fillIsBody ? (
            <span className="dm-row-label">填充</span>
          ) : (
            <span className="dm-row-label">
              <CheckBox
                compact
                checked={fillOn}
                onChange={(v) => patchConfig({ showFill: v })}
              >
                背景
              </CheckBox>
            </span>
          )}
          {fillOn && (
            <div className="dm-row-controls dm-slider">
              <input
                type="range"
                min={0.01}
                max={fillMax}
                step={0.01}
                value={draftConfig.fillOpacity ?? fillDefault}
                onChange={(e) => patchConfig({ fillOpacity: Number(e.target.value) })}
                aria-label={meta?.fillIsBody ? '填充不透明度' : '背景不透明度'}
              />
              <span className="mono dm-slider-value">
                {Math.round((draftConfig.fillOpacity ?? fillDefault) * 100)}%
              </span>
            </div>
          )}
        </div>
      )}

      {options.length > 0 && (
        <div className={`dm-row ${options.length > 3 ? 'dm-row-top' : ''}`}>
          <span className="dm-row-label">选项</span>
          <div
            className={`dm-row-controls dm-checks ${options.length > 3 ? 'dm-checks-grid' : ''}`}
          >
            {options}
          </div>
        </div>
      )}

      {meta?.isFib && (
        <>
          <div className="dm-row">
            <span className="dm-row-label">
              <CheckBox
                compact
                checked={oneColorOn}
                onChange={(v) => patchConfig({ fibOneColor: v ? activeColor : undefined })}
              >
                单色
              </CheckBox>
            </span>
            {oneColorOn && (
              <div className="dm-row-controls">
                <ColorPickerButton
                  value={draftConfig.fibOneColor || activeColor}
                  fallback={activeColor}
                  ariaLabel="层级颜色"
                  onChange={(hex) => patchConfig({ fibOneColor: hex })}
                />
              </div>
            )}
          </div>

          <div className="dm-row dm-row-top">
            <span className="dm-row-label">层级</span>
            <div className="dm-fib">
              <div className="fib-levels-grid">
                {fibLevels.map((lv, idx) => (
                  <div key={idx} className="fib-level-row">
                    <CheckBox
                      compact
                      checked={lv.enabled}
                      ariaLabel="显示层级"
                      onChange={(enabled) => {
                        const next = fibLevels.map((item, i) =>
                          i === idx ? { ...item, enabled } : item,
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
                      onBlur={() =>
                        setFibInputStrs((prev) =>
                          prev.map((v, i) => (i === idx ? String(lv.value) : v)),
                        )
                      }
                      aria-label="层级数值"
                    />
                    {!oneColorOn && (
                      <ColorPickerButton
                        value={lv.color}
                        fallback="#787b86"
                        onChange={(hex) => {
                          const next = fibLevels.map((item, i) =>
                            i === idx ? { ...item, color: hex } : item,
                          );
                          updateFibLevels(next);
                        }}
                      />
                    )}
                    <button
                      type="button"
                      className="row-del-btn"
                      onClick={() => handleRemoveFibLevel(idx)}
                      disabled={fibLevels.length <= 1}
                      aria-label="删除层级"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="dm-fib-actions">
                <button
                  type="button"
                  className="dm-icon-btn"
                  onClick={handleAddFibLevel}
                  aria-label="添加层级"
                >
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
              {check('向左延长', Boolean(draftConfig.extendLeft), (v) =>
                patchConfig({ extendLeft: v }),
              )}
              {check('向右延长', Boolean(draftConfig.extendRight), (v) =>
                patchConfig({ extendRight: v }),
              )}
              {check('反转方向', Boolean(draftConfig.fibReverse), (v) =>
                patchConfig({ fibReverse: v }),
              )}
              {fibHasTrend &&
                check('价格', draftConfig.fibShowPrices !== false, (v) =>
                  patchConfig({ fibShowPrices: v }),
                )}
              {check('数值', draftConfig.fibShowPercents !== false, (v) =>
                patchConfig({ fibShowPercents: v }),
              )}
              {fibHasTrend &&
                logScale &&
                check('对数层级', Boolean(draftConfig.fibLogScale), (v) =>
                  patchConfig({ fibLogScale: v }),
                )}
            </div>
          </div>

          <div className="dm-row">
            <span className="dm-row-label">数值</span>
            <div className="dm-row-controls">
              <SelectBox
                fit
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
                fit
                options={FIB_LABEL_OPTIONS}
                value={draftConfig.fibLabelAlign ?? 'left'}
                onChange={(v) => patchConfig({ fibLabelAlign: v })}
                ariaLabel="标签水平位置"
              />
              <SelectBox
                fit
                options={FIB_LABEL_V_OPTIONS}
                value={draftConfig.fibLabelVAlign ?? 'top'}
                onChange={(v) => patchConfig({ fibLabelVAlign: v })}
                ariaLabel="标签垂直位置"
              />
              <SelectBox
                fit
                mono
                options={FIB_FONT_SIZE_OPTIONS}
                value={draftConfig.fibFontSize ?? 11}
                onChange={(v) => patchConfig({ fibFontSize: v })}
                ariaLabel="字号"
              />
            </div>
          </div>
        </>
      )}

      {meta?.supportsText && (
        <div className={`dm-row ${meta?.textOnly ? '' : 'dm-group-start'}`}>
          <span className="dm-row-label">文字</span>
          <div className="dm-row-controls dm-text-controls">
            <input
              type="text"
              className="dm-text-input"
              value={draftConfig.text ?? ''}
              onChange={(e) => patchConfig({ text: e.target.value })}
              aria-label="文字"
            />
            <ColorPickerButton
              value={draftConfig.textColor || defaultDrawingTextColor(snapshot.name, draftConfig, activeColor)}
              fallback={activeColor}
              ariaLabel="文字颜色"
              onChange={(hex) => patchConfig({ textColor: hex })}
            />
            <SelectBox
              fit
              mono
              options={TEXT_SIZE_OPTIONS}
              value={draftConfig.textSize ?? 0}
              onChange={(v) => patchConfig({ textSize: v === 0 ? undefined : v })}
              ariaLabel="字号"
            />
          </div>
        </div>
      )}

      {meta?.supportsText && (
        <div className="dm-row">
          <span className="dm-row-label">字体</span>
          <div className="dm-row-controls">
            <FontSelect
              value={draftConfig.textFont ?? ''}
              valueLabel={draftConfig.textFont ? DRAWING_TEXT_FONTS[draftConfig.textFont]?.label : undefined}
              onChange={(f) => patchConfig({ textFont: f || undefined })}
            />
            <div className="dm-seg">
              <button
                type="button"
                className={`dm-seg-btn ${draftConfig.textBold ? 'active' : ''}`}
                aria-label="加粗"
                aria-pressed={Boolean(draftConfig.textBold)}
                onClick={() => patchConfig({ textBold: draftConfig.textBold ? undefined : true })}
              >
                <Bold size={15} />
              </button>
              <button
                type="button"
                className={`dm-seg-btn ${draftConfig.textItalic ? 'active' : ''}`}
                aria-label="斜体"
                aria-pressed={Boolean(draftConfig.textItalic)}
                onClick={() => patchConfig({ textItalic: draftConfig.textItalic ? undefined : true })}
              >
                <Italic size={15} />
              </button>
            </div>
          </div>
        </div>
      )}

      {meta?.textBackgroundOption && (
        <div className="dm-row">
          <span className="dm-row-label">
            <CheckBox
              compact
              checked={Boolean(draftConfig.textBackground)}
              onChange={(v) =>
                patchConfig({
                  textBackground: v
                    ? hexToRgba(draftConfig.textColor || activeColor, 0.2)
                    : undefined,
                })
              }
            >
              背景
            </CheckBox>
          </span>
          {draftConfig.textBackground && (
            <div className="dm-row-controls">
              <ColorPickerButton
                value={draftConfig.textBackground}
                fallback={activeColor}
                supportsAlpha
                ariaLabel="背景颜色"
                onChange={(c) => patchConfig({ textBackground: c })}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );

  const priceInput = (idx: number, label: string) => (
    <input
      type="number"
      step="any"
      className="mono dm-num-input"
      value={priceStrs[idx] ?? ''}
      onChange={(e) => handlePriceInput(idx, e.target.value)}
      onBlur={() => resetPriceStr(idx)}
      aria-label={label}
    />
  );

  const sizingInput = (key: keyof typeof sizingStrs, label: string) => (
    <input
      type="number"
      step="any"
      min={0}
      className="mono dm-num-input"
      value={sizingStrs[key]}
      onChange={(e) => handleSizingInput(key, e.target.value)}
      onBlur={() =>
        setSizingStrs((prev) => ({
          ...prev,
          [key]: String(draftConfig[key] ?? ''),
        }))
      }
      aria-label={label}
    />
  );

  const sizingPanel = (
    <div className="dm-rows">
      <div className="dm-row">
        <span className="dm-row-label">本金</span>
        <div className="dm-row-controls">{sizingInput('posAccount', '本金')}</div>
      </div>
      <div className="dm-row">
        <span className="dm-row-label">风险</span>
        <div className="dm-row-controls">
          {sizingInput('posRisk', '风险')}
          <SelectBox
            options={RISK_UNIT_OPTIONS}
            value={draftConfig.posRiskUnit ?? 'percent'}
            onChange={(v) => patchConfig({ posRiskUnit: v })}
            ariaLabel="风险单位"
            fit
          />
        </div>
      </div>
      <div className="dm-row">
        <span className="dm-row-label">杠杆</span>
        <div className="dm-row-controls">{sizingInput('posLeverage', '杠杆')}</div>
      </div>
      <div className="dm-row dm-group-start">
        <span className="dm-row-label">进场</span>
        <div className="dm-row-controls">{priceInput(0, '进场价格')}</div>
      </div>
      {([1, 2] as const).map((idx) => (
        <div key={idx} className="dm-row">
          <span className="dm-row-label">{idx === 1 ? '止盈' : '止损'}</span>
          <div className="dm-row-controls">
            {priceInput(idx, idx === 1 ? '止盈价格' : '止损价格')}
            <input
              type="number"
              step={1}
              min={0}
              className="mono dm-num-input"
              value={tickStrs[idx]}
              onChange={(e) => handleTicksInput(idx, e.target.value)}
              onBlur={() =>
                setTickStrs((prev) => ({
                  ...prev,
                  [idx]: ticksBetween(draftPoints[idx]?.value, draftPoints[0]?.value),
                }))
              }
              aria-label={idx === 1 ? '止盈跳数' : '止损跳数'}
            />
            <span className="dm-unit">跳</span>
          </div>
        </div>
      ))}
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
        let field = pointFields[idx] ?? 'both';
        let label = meta?.pointLabels[idx] ?? `锚点 ${idx + 1}`;
        if (isPosition && draftPoints.length >= 4) {
          // Prices live on the 仓位 tab; here only the box's start and end.
          if (idx === 1 || idx === 2) return null;
          field = 'time';
          label = idx === 0 ? '开始' : '结束';
        }
        return (
          <div key={idx} className="dm-row">
            <span className="dm-row-label">{label}</span>
            <div className="dm-row-controls dm-coord">
              {field !== 'time' && (
                <input
                  type="number"
                  step="any"
                  className="mono dm-price-input"
                  value={priceStrs[idx] ?? ''}
                  onChange={(e) => handlePriceInput(idx, e.target.value)}
                  onBlur={() => resetPriceStr(idx)}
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

  const tabs: Array<{ key: typeof activeTab; label: string }> = [
    ...(isPosition ? [{ key: 'sizing' as const, label: '仓位' }] : []),
    { key: 'style', label: '样式' },
    { key: 'coords', label: '坐标' },
  ];
  // Hidden panels stay laid out (they size the card) but are inert: no focus, no reader.
  const panel = (key: typeof activeTab, content: React.ReactNode) => (
    <div
      role="tabpanel"
      className={`dm-panel ${activeTab === key ? '' : 'is-hidden'}`}
      inert={activeTab !== key}
    >
      {content}
    </div>
  );

  return (
    <div className="modal-backdrop" {...backdropDismiss(onCancel)}>
      <div
        className="modal-card drawing-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawing-modal-title"
        style={{ width: meta?.isFib ? 420 : 380 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span id="drawing-modal-title">{meta?.label ?? snapshot.name}</span>
          <button type="button" className="tb-btn" onClick={onCancel} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="drawing-modal-tabs" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              className={`drawing-modal-tab ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => setActiveTab(t.key)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Both panels share one grid cell, so the card is as tall as the taller
            one and switching tabs never resizes it. */}
        <div className="modal-body dm-body">
          {isPosition && panel('sizing', sizingPanel)}
          {panel('style', stylePanel)}
          {panel('coords', coordsPanel)}
        </div>

        <div className="modal-footer">
          <div>
            {meta?.isFib && (
              <button
                type="button"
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
          <div className="modal-footer-actions">
            <button type="button" className="pill-btn" onClick={onCancel}>
              取消
            </button>
            <button
              type="button"
              className="tb-btn tb-btn-primary"
              onClick={() => {
                if (isPosition) savePositionDefaults(draftConfig);
                onConfirm({ extendData: draftConfig, points: draftPoints });
              }}
            >
              确定
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
