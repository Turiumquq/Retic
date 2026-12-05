import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type {
  IndicatorLineStyleConfig,
  IndicatorTimeframeRange,
  IndicatorVisibility,
  TimeframeUnit,
  VolumeDisplayMode,
} from '../../shared/types.js';
import {
  INDICATOR_VISIBILITY_UNITS,
  isOverlayVolumeIndicator,
  resolveIndicatorVisibility,
  sanitizeIndicatorVisibility,
} from '../../shared/indicatorLayoutUtils.js';
import { TIMEFRAME_UNIT_LIMITS } from '../../shared/timeframeUtils.js';
import {
  BUILTIN_INDICATORS,
  builtinArrayToParamsRecord,
  DEFAULT_INDICATOR_COLORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
  suggestNextPeriod,
} from '../engine/builtins.js';
import {
  FUNDAMENTAL_PERIOD_MODE_LABELS,
  getFundamentalMeta,
  resolveFundamentalDisplayStyle,
  resolveFundamentalPeriodMode,
  type FundamentalDisplayStyle,
  type FundamentalPeriodMode,
} from '../engine/fundamentalIndicators.js';
import { executeScript, type ScriptInputDef } from '../engine/scriptEngine.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { ColorPickerButton } from './ColorPickerButton.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import { SelectBox } from './SelectBox.js';

interface ParamField {
  key: string;
  label: string;
  defaultValue: number;
  min?: number;
  max?: number;
  step?: number;
}

interface CustomLineDef {
  label: string;
  defaultStyle: IndicatorLineStyleConfig;
}

interface InitialSnapshot {
  slotId: string;
  instanceId: string;
  params: Record<string, number | string | boolean>;
  dynamicPeriods?: number[];
  lineStyles?: IndicatorLineStyleConfig[];
  visibility?: IndicatorVisibility;
  volumeDisplayMode?: VolumeDisplayMode;
}

const WIDTH_OPTIONS = [1, 1.5, 2, 3];

const StrokeGlyph: React.FC<{ width: number; dashed?: boolean }> = ({ width, dashed }) => (
  <svg width="18" height="12" viewBox="0 0 18 12" aria-hidden="true">
    <line
      x1="2"
      y1="6"
      x2="16"
      y2="6"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeDasharray={dashed ? '3 3' : undefined}
    />
  </svg>
);

type VisibilityMap = Record<TimeframeUnit, IndicatorTimeframeRange>;

function makeVisibilityPreset(
  enabledUnits: readonly TimeframeUnit[],
): VisibilityMap {
  const set = new Set<TimeframeUnit>(enabledUnits);
  const out = {} as VisibilityMap;
  for (const u of INDICATOR_VISIBILITY_UNITS) {
    const limits = TIMEFRAME_UNIT_LIMITS[u];
    out[u] = { enabled: set.has(u), min: limits.min, max: limits.max };
  }
  return out;
}

const VISIBILITY_PRESETS: Array<{
  key: string;
  label: string;
  units: readonly TimeframeUnit[];
}> = [
  { key: 'all', label: '全部周期', units: ['m', 'h', 'd', 'w', 'M'] },
  { key: 'intraday', label: '仅日内', units: ['m', 'h'] },
  { key: 'daily_plus', label: '日线及以上', units: ['d', 'w', 'M'] },
];

function visibilityMatchesPreset(
  vis: VisibilityMap,
  units: readonly TimeframeUnit[],
): boolean {
  const set = new Set<TimeframeUnit>(units);
  return INDICATOR_VISIBILITY_UNITS.every((u) => {
    const limits = TIMEFRAME_UNIT_LIMITS[u];
    const r = vis[u];
    if (set.has(u)) {
      return r.enabled && r.min === limits.min && r.max === limits.max;
    }
    return !r.enabled;
  });
}

function makeVisStrs(vis: VisibilityMap): Record<TimeframeUnit, { min: string; max: string }> {
  const out = {} as Record<TimeframeUnit, { min: string; max: string }>;
  for (const u of INDICATOR_VISIBILITY_UNITS) {
    out[u] = { min: String(vis[u].min), max: String(vis[u].max) };
  }
  return out;
}

const VOLUME_DISPLAY_OPTIONS: Array<{ value: VolumeDisplayMode; label: string }> = [
  { value: 'sub', label: '独立副图' },
  { value: 'overlay', label: '主图背景' },
];

export const IndicatorParamsModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss({ stopMouseDownPropagation: true });
  const {
    editingIndicator,
    setEditingIndicator,
    slots,
    scripts,
    volumeDisplayMode,
    updateIndicatorConfig,
    updateSettings,
  } = useAppStore(
    useShallow((s) => ({
      editingIndicator: s.editingIndicator,
      setEditingIndicator: s.setEditingIndicator,
      slots: s.slots,
      scripts: s.scripts,
      volumeDisplayMode: s.settings.volumeDisplayMode,
      updateIndicatorConfig: s.updateIndicatorConfig,
      updateSettings: s.updateSettings,
    })),
  );

  const slot = editingIndicator
    ? slots.find((s) => s.slotId === editingIndicator.slotId)
    : undefined;
  const indicator = editingIndicator
    ? slot?.indicators.find((i) => i.instanceId === editingIndicator.instanceId)
    : undefined;

  const meta =
    indicator?.kind === 'builtin'
      ? BUILTIN_INDICATORS.find((b) => b.name === indicator.name)
      : undefined;

  const fundamentalMeta =
    indicator?.kind === 'fundamental'
      ? getFundamentalMeta(indicator.name)
      : undefined;

  const customScript =
    indicator?.kind === 'custom'
      ? scripts.find((s) => s.id === indicator.scriptId)
      : undefined;

  const customProbe = useMemo(() => {
    if (!customScript) return null;
    return executeScript(customScript.code, []);
  }, [customScript]);

  const fields: ParamField[] = useMemo(() => {
    if (!indicator) return [];
    if (indicator.kind === 'builtin' && meta && !meta.variablePeriods) {
      return meta.defaultParams.map((defVal, idx) => ({
        key: `p${idx}`,
        label: meta.paramLabels[idx] ?? `参数 ${idx + 1}`,
        defaultValue: defVal,
        min: 1,
        step: 1,
      }));
    }
    if (indicator.kind === 'custom' && customProbe?.ok) {
      return customProbe.inputs.map((inp: ScriptInputDef) => ({
        key: inp.name,
        label: inp.name,
        defaultValue: inp.defaultValue,
        min: inp.min,
        max: inp.max,
        step: inp.step ?? 1,
      }));
    }
    return [];
  }, [indicator?.instanceId, indicator?.kind, meta, customProbe]);

  const fixedLineDefs: CustomLineDef[] = useMemo(() => {
    if (!indicator) return [];
    if (indicator.kind === 'fundamental' && fundamentalMeta) {
      return [
        {
          label: fundamentalMeta.shortTitle,
          defaultStyle: {
            color: fundamentalMeta.defaultColor,
            size: 1.5,
            style: 'solid',
          },
        },
      ];
    }
    if (indicator.kind === 'builtin' && meta && !meta.variablePeriods) {
      return (meta.lineLabels ?? []).map((label, idx) => ({
        label,
        defaultStyle: {
          color: DEFAULT_INDICATOR_COLORS[idx % DEFAULT_INDICATOR_COLORS.length],
          size: 1.5,
          style: 'solid',
        },
      }));
    }
    if (indicator.kind === 'custom' && customProbe?.ok) {
      return customProbe.result.plots
        .filter((p) => p.kind === 'line')
        .map((p) => ({
          label: p.title,
          defaultStyle: {
            color: p.kind === 'line' ? p.color : '#2962ff',
            size: p.kind === 'line' ? p.lineWidth : 1.5,
            style: p.kind === 'line' ? p.style : 'solid',
          },
        }));
    }
    return [];
  }, [indicator?.instanceId, indicator?.kind, meta, fundamentalMeta, customProbe]);

  const initialRef = useRef<InitialSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<'main' | 'visibility'>('main');

  // Variable-period mode state
  const [periods, setPeriods] = useState<number[]>([]);
  const [periodStrs, setPeriodStrs] = useState<string[]>([]);

  // Fixed-param mode state
  const [paramDraft, setParamDraft] = useState<Record<string, number>>({});
  const [paramStrs, setParamStrs] = useState<Record<string, string>>({});

  // Fundamental indicator params state
  const [fundPeriodMode, setFundPeriodMode] = useState<FundamentalPeriodMode>('FQ');
  const [fundDisplayStyle, setFundDisplayStyle] = useState<FundamentalDisplayStyle>('bar');

  // Shared line styles state
  const [lineStyles, setLineStyles] = useState<IndicatorLineStyleConfig[]>([]);

  // Timeframe visibility state
  const [visibility, setVisibility] = useState<VisibilityMap>(() =>
    resolveIndicatorVisibility(undefined),
  );
  const [visStrs, setVisStrs] = useState<Record<TimeframeUnit, { min: string; max: string }>>(() =>
    makeVisStrs(resolveIndicatorVisibility(undefined)),
  );

  const activeInstanceKey = editingIndicator
    ? `${editingIndicator.slotId}::${editingIndicator.instanceId}`
    : '';

  useEffect(() => {
    if (!slot || !indicator) {
      initialRef.current = null;
      return;
    }

    initialRef.current = {
      slotId: slot.slotId,
      instanceId: indicator.instanceId,
      params: { ...indicator.params },
      dynamicPeriods: indicator.dynamicPeriods ? [...indicator.dynamicPeriods] : undefined,
      lineStyles: indicator.lineStyles
        ? indicator.lineStyles.map((s) => ({ ...s }))
        : undefined,
      visibility: sanitizeIndicatorVisibility(indicator.visibility),
      volumeDisplayMode: useAppStore.getState().settings.volumeDisplayMode,
    };

    const resolvedVis = resolveIndicatorVisibility(indicator.visibility);
    setVisibility(resolvedVis);
    setVisStrs(makeVisStrs(resolvedVis));
    setActiveTab('main');

    if (meta?.variablePeriods) {
      const resolvedPeriods = resolveBuiltinCalcParams(meta, indicator);
      const resolvedStyles = resolveIndicatorLineStyles(
        resolvedPeriods.length,
        indicator.lineStyles,
      );
      setPeriods(resolvedPeriods);
      setPeriodStrs(resolvedPeriods.map((n) => String(n)));
      setLineStyles(resolvedStyles);
    } else if (fundamentalMeta) {
      setFundPeriodMode(resolveFundamentalPeriodMode(fundamentalMeta, indicator));
      setFundDisplayStyle(resolveFundamentalDisplayStyle(fundamentalMeta, indicator));
      const saved = indicator.lineStyles?.[0];
      setLineStyles([
        {
          color:
            typeof saved?.color === 'string' && saved.color.trim()
              ? saved.color.trim()
              : fundamentalMeta.defaultColor,
          size:
            typeof saved?.size === 'number' && Number.isFinite(saved.size) && saved.size > 0
              ? saved.size
              : 1.5,
          style: saved?.style === 'dashed' ? 'dashed' : 'solid',
        },
      ]);
    } else {
      const initVals: Record<string, number> = {};
      const initStrs: Record<string, string> = {};
      for (const f of fields) {
        const cur = indicator.params[f.key];
        const num =
          typeof cur === 'number' && Number.isFinite(cur) ? cur : f.defaultValue;
        initVals[f.key] = num;
        initStrs[f.key] = String(num);
      }
      setParamDraft(initVals);
      setParamStrs(initStrs);

      const resolvedStyles = fixedLineDefs.map((def, idx) => {
        const saved = indicator.lineStyles?.[idx];
        return {
          color:
            typeof saved?.color === 'string' && saved.color.trim()
              ? saved.color.trim()
              : def.defaultStyle.color,
          size:
            typeof saved?.size === 'number' && Number.isFinite(saved.size) && saved.size > 0
              ? saved.size
              : def.defaultStyle.size,
          style:
            saved?.style === 'dashed' || saved?.style === 'solid'
              ? saved.style
              : def.defaultStyle.style,
        };
      });
      setLineStyles(resolvedStyles);
    }
  }, [activeInstanceKey]);

  const handleCancel = () => {
    const snap = initialRef.current;
    if (snap) {
      updateIndicatorConfig(snap.slotId, snap.instanceId, {
        params: snap.params,
        dynamicPeriods: snap.dynamicPeriods,
        lineStyles: snap.lineStyles,
        visibility: snap.visibility ?? null,
      });
      if (snap.volumeDisplayMode !== useAppStore.getState().settings.volumeDisplayMode) {
        updateSettings({ volumeDisplayMode: snap.volumeDisplayMode });
      }
    }
    initialRef.current = null;
    setEditingIndicator(null);
  };

  // Esc inside modal restores initial snapshot and closes cleanly
  useEffect(() => {
    if (!editingIndicator) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        handleCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editingIndicator]);

  if (!editingIndicator || !slot || !indicator) return null;

  const isVariable = Boolean(meta?.variablePeriods);
  const minPeriods = meta?.minPeriods ?? 1;

  const commitVariable = (
    nextPeriods: number[],
    nextStyles: IndicatorLineStyleConfig[],
  ) => {
    setPeriods(nextPeriods);
    setLineStyles(nextStyles);
    updateIndicatorConfig(slot.slotId, indicator.instanceId, {
      params: builtinArrayToParamsRecord(nextPeriods),
      dynamicPeriods: nextPeriods,
      lineStyles: nextStyles,
    });
  };

  const commitVisibility = (nextVis: VisibilityMap) => {
    setVisibility(nextVis);
    updateIndicatorConfig(slot.slotId, indicator.instanceId, {
      visibility: sanitizeIndicatorVisibility(nextVis) ?? null,
    });
  };

  const handlePeriodChange = (idx: number, raw: string) => {
    const nextStrs = [...periodStrs];
    nextStrs[idx] = raw;
    setPeriodStrs(nextStrs);

    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed >= 1) {
      const clamped = Math.min(1000, Math.round(parsed));
      const nextPeriods = periods.map((p, i) => (i === idx ? clamped : p));
      commitVariable(nextPeriods, lineStyles);
    }
  };

  const handleAddPeriod = () => {
    const nextVal = suggestNextPeriod(periods);
    const nextPeriods = [...periods, nextVal];
    const nextStyles = resolveIndicatorLineStyles(nextPeriods.length, lineStyles);
    setPeriodStrs(nextPeriods.map((n) => String(n)));
    commitVariable(nextPeriods, nextStyles);
  };

  const handleRemovePeriod = (idx: number) => {
    if (periods.length <= minPeriods) return;
    const nextPeriods = periods.filter((_, i) => i !== idx);
    const nextStyles = lineStyles.filter((_, i) => i !== idx);
    setPeriodStrs(nextPeriods.map((n) => String(n)));
    commitVariable(nextPeriods, nextStyles);
  };

  const handleApplyPreset = (presetPeriods: number[]) => {
    const nextPeriods = [...presetPeriods];
    const nextStyles = resolveIndicatorLineStyles(nextPeriods.length, lineStyles);
    setPeriodStrs(nextPeriods.map((n) => String(n)));
    commitVariable(nextPeriods, nextStyles);
  };

  const handleLineStylePatch = (
    idx: number,
    patch: Partial<IndicatorLineStyleConfig>,
  ) => {
    const nextStyles = lineStyles.map((ls, i) =>
      i === idx ? { ...ls, ...patch } : ls,
    );
    setLineStyles(nextStyles);
    if (isVariable) {
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: builtinArrayToParamsRecord(periods),
        dynamicPeriods: periods,
        lineStyles: nextStyles,
      });
    } else if (fundamentalMeta) {
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: {
          periodMode: fundPeriodMode,
          displayStyle: fundDisplayStyle,
        },
        lineStyles: nextStyles,
      });
    } else {
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: paramDraft,
        lineStyles: nextStyles,
      });
    }
  };

  const handleFundPeriodModeChange = (mode: FundamentalPeriodMode) => {
    setFundPeriodMode(mode);
    updateIndicatorConfig(slot.slotId, indicator.instanceId, {
      params: {
        periodMode: mode,
        displayStyle: fundDisplayStyle,
      },
      lineStyles: lineStyles.length > 0 ? lineStyles : undefined,
    });
  };

  const handleFundDisplayStyleChange = (style: FundamentalDisplayStyle) => {
    setFundDisplayStyle(style);
    updateIndicatorConfig(slot.slotId, indicator.instanceId, {
      params: {
        periodMode: fundPeriodMode,
        displayStyle: style,
      },
      lineStyles: lineStyles.length > 0 ? lineStyles : undefined,
    });
  };

  const handleFixedParamChange = (f: ParamField, raw: string) => {
    setParamStrs((prev) => ({ ...prev, [f.key]: raw }));
    const parsed = Number(raw);
    if (raw.trim() !== '' && Number.isFinite(parsed)) {
      const nextDraft = { ...paramDraft, [f.key]: parsed };
      setParamDraft(nextDraft);
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: nextDraft,
        lineStyles: lineStyles.length > 0 ? lineStyles : undefined,
      });
    }
  };

  const handleVisibilityToggle = (unit: TimeframeUnit, enabled: boolean) => {
    const nextVis: VisibilityMap = {
      ...visibility,
      [unit]: { ...visibility[unit], enabled },
    };
    commitVisibility(nextVis);
  };

  const handleVisibilityBoundChange = (
    unit: TimeframeUnit,
    bound: 'min' | 'max',
    raw: string,
  ) => {
    setVisStrs((prev) => ({
      ...prev,
      [unit]: { ...prev[unit], [bound]: raw },
    }));
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) return;
    const limits = TIMEFRAME_UNIT_LIMITS[unit];
    const clamped = Math.max(limits.min, Math.min(limits.max, Math.round(parsed)));
    const cur = visibility[unit];
    const nextMin = bound === 'min' ? clamped : cur.min;
    const nextMax = bound === 'max' ? clamped : cur.max;
    const nextVis: VisibilityMap = {
      ...visibility,
      [unit]: {
        ...cur,
        min: Math.min(nextMin, nextMax),
        max: Math.max(nextMin, nextMax),
      },
    };
    commitVisibility(nextVis);
  };

  const handleVisibilityBoundBlur = (unit: TimeframeUnit) => {
    const cur = visibility[unit];
    setVisStrs((prev) => ({
      ...prev,
      [unit]: { min: String(cur.min), max: String(cur.max) },
    }));
  };

  const handleApplyVisibilityPreset = (units: readonly TimeframeUnit[]) => {
    const nextVis = makeVisibilityPreset(units);
    setVisStrs(makeVisStrs(nextVis));
    commitVisibility(nextVis);
  };

  const handleReset = () => {
    if (indicator.kind === 'builtin' && indicator.name === 'VOL' && volumeDisplayMode === 'overlay') {
      updateSettings({ volumeDisplayMode: 'sub' });
    }
    const defVis = resolveIndicatorVisibility(undefined);
    setVisibility(defVis);
    setVisStrs(makeVisStrs(defVis));

    if (isVariable && meta) {
      const defPeriods = [...meta.defaultParams];
      const defStyles = resolveIndicatorLineStyles(defPeriods.length);
      setPeriodStrs(defPeriods.map((n) => String(n)));
      setPeriods(defPeriods);
      setLineStyles(defStyles);
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: builtinArrayToParamsRecord(defPeriods),
        dynamicPeriods: defPeriods,
        lineStyles: defStyles,
        visibility: null,
      });
      return;
    }

    if (fundamentalMeta) {
      const defStyles: IndicatorLineStyleConfig[] = [
        { color: fundamentalMeta.defaultColor, size: 1.5, style: 'solid' },
      ];
      setFundPeriodMode(fundamentalMeta.defaultPeriodMode);
      setFundDisplayStyle(fundamentalMeta.defaultDisplayStyle);
      setLineStyles(defStyles);
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: {
          periodMode: fundamentalMeta.defaultPeriodMode,
          displayStyle: fundamentalMeta.defaultDisplayStyle,
        },
        lineStyles: defStyles,
        visibility: null,
      });
      return;
    }

    const defParams: Record<string, number> = {};
    const defStrs: Record<string, string> = {};
    for (const f of fields) {
      defParams[f.key] = f.defaultValue;
      defStrs[f.key] = String(f.defaultValue);
    }
    const defStyles = fixedLineDefs.map((d) => ({ ...d.defaultStyle }));
    setParamDraft(defParams);
    setParamStrs(defStrs);
    setLineStyles(defStyles);
    updateIndicatorConfig(slot.slotId, indicator.instanceId, {
      params: defParams,
      lineStyles: defStyles.length > 0 ? defStyles : undefined,
      visibility: null,
    });
  };

  const handleConfirm = () => {
    initialRef.current = null;
    setEditingIndicator(null);
  };

  const presetsMatch = (presetPeriods: number[]) =>
    presetPeriods.length === periods.length &&
    presetPeriods.every((v, i) => v === periods[i]);

  const nearestWidth = (w: number) =>
    WIDTH_OPTIONS.reduce((best, opt) =>
      Math.abs(opt - w) < Math.abs(best - w) ? opt : best,
    );

  const renderStrokeControls = (idx: number, ls: IndicatorLineStyleConfig, rowColor: string) => {
    const activeW = nearestWidth(ls.size);
    return (
      <>
        <ColorPickerButton
          value={rowColor}
          onChange={(hex) => handleLineStylePatch(idx, { color: hex })}
        />
        <div className="dm-seg">
          {WIDTH_OPTIONS.map((w) => (
            <button
              key={w}
              type="button"
              className={`dm-seg-btn ${activeW === w ? 'active' : ''}`}
              aria-label={`线宽 ${w}px`}
              onClick={() => handleLineStylePatch(idx, { size: w })}
            >
              <StrokeGlyph width={w} />
            </button>
          ))}
        </div>
        <div className="dm-seg">
          <button
            type="button"
            className={`dm-seg-btn ${ls.style !== 'dashed' ? 'active' : ''}`}
            aria-label="实线"
            onClick={() => handleLineStylePatch(idx, { style: 'solid' })}
          >
            <StrokeGlyph width={1.5} />
          </button>
          <button
            type="button"
            className={`dm-seg-btn ${ls.style === 'dashed' ? 'active' : ''}`}
            aria-label="虚线"
            onClick={() => handleLineStylePatch(idx, { style: 'dashed' })}
          >
            <StrokeGlyph width={1.5} dashed />
          </button>
        </div>
      </>
    );
  };

  const mainPanel = (
    <div className="ind-modal-section">
      {indicator.kind === 'builtin' && indicator.name === 'VOL' && (
        <div className="ind-params-list">
          <div className="ind-param-row">
            <label className="ind-param-label">显示位置</label>
            <SelectBox<VolumeDisplayMode>
              className="ind-param-select"
              options={VOLUME_DISPLAY_OPTIONS}
              value={volumeDisplayMode ?? 'sub'}
              onChange={(next) => updateSettings({ volumeDisplayMode: next })}
              ariaLabel="显示位置"
            />
          </div>
        </div>
      )}
      {isOverlayVolumeIndicator(indicator, volumeDisplayMode) && (
        <div className="ind-muted-note">主图背景模式下不显示均量线</div>
      )}

      {fundamentalMeta ? (
        <>
          <div className="ind-params-list">
            {fundamentalMeta.supportsPeriodMode && (
              <div className="ind-param-row">
                <label className="ind-param-label">报告口径</label>
                <div className="dm-seg">
                  {(['FQ', 'FY', 'YTD'] as FundamentalPeriodMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      className={`dm-seg-btn ${fundPeriodMode === mode ? 'active' : ''}`}
                      style={{ padding: '0 9px' }}
                      onClick={() => handleFundPeriodModeChange(mode)}
                    >
                      {FUNDAMENTAL_PERIOD_MODE_LABELS[mode]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {fundamentalMeta.name !== 'FUND_PE_TTM' && (
              <div className="ind-param-row">
                <label className="ind-param-label">展示样式</label>
                <div className="dm-seg">
                  <button
                    type="button"
                    className={`dm-seg-btn ${fundDisplayStyle === 'bar' ? 'active' : ''}`}
                    style={{ padding: '0 10px' }}
                    onClick={() => handleFundDisplayStyleChange('bar')}
                  >
                    柱状
                  </button>
                  <button
                    type="button"
                    className={`dm-seg-btn ${fundDisplayStyle === 'line' ? 'active' : ''}`}
                    style={{ padding: '0 10px' }}
                    onClick={() => handleFundDisplayStyleChange('line')}
                  >
                    折线
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="ind-section-sep" />

          {fixedLineDefs.length > 0 && (
            <div className="ind-rows-stack">
              {fixedLineDefs.map((def, idx) => {
                const ls = lineStyles[idx] ?? def.defaultStyle;
                const rowColor = /^#[0-9a-fA-F]{6}$/.test(ls.color)
                  ? ls.color
                  : def.defaultStyle.color;
                return (
                  <div key={idx} className="ind-style-row">
                    <span className="ind-style-label" data-tip-overflow data-tip={def.label}>
                      {def.label}
                    </span>
                    <div className="ind-style-controls">
                      {renderStrokeControls(idx, ls, rowColor)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : isVariable && meta ? (
        <>
          {meta.periodPresets && meta.periodPresets.length > 0 && (
            <div className="ind-preset-bar">
              <span className="ind-sub-label">快捷组合</span>
              {meta.periodPresets.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  className={`pill-btn ${presetsMatch(preset.periods) ? 'active' : ''}`}
                  style={{ padding: '2px 8px', fontSize: 'var(--ui-font-xs)' }}
                  onClick={() => handleApplyPreset(preset.periods)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          )}

          {periods.length === 0 ? (
            <div className="ind-muted-note">无均量线</div>
          ) : (
            <div className="ind-rows-stack">
              {periods.map((periodVal, idx) => {
                const ls = lineStyles[idx] ?? resolveIndicatorLineStyles(idx + 1)[idx];
                const rowColor = /^#[0-9a-fA-F]{6}$/.test(ls.color) ? ls.color : '#2962ff';
                return (
                  <div key={idx} className="ind-line-row">
                    <span className="ind-line-name mono">
                      {meta.linePrefix ?? indicator.name}
                      {idx + 1}
                    </span>

                    <input
                      type="number"
                      min={1}
                      max={1000}
                      step={1}
                      className="mono ind-period-input"
                      value={periodStrs[idx] ?? String(periodVal)}
                      onChange={(e) => handlePeriodChange(idx, e.target.value)}
                    />

                    {renderStrokeControls(idx, ls, rowColor)}

                    <button
                      type="button"
                      className="fib-level-del"
                      onClick={() => handleRemovePeriod(idx)}
                      disabled={periods.length <= minPeriods}
                      aria-label="移除"
                      data-tip={
                        periods.length <= minPeriods
                          ? `至少保留 ${minPeriods} 条线`
                          : undefined
                      }
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          <div>
            <button
              type="button"
              className="pill-btn"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
              onClick={handleAddPeriod}
              aria-label="添加周期"
            >
              <Plus size={14} />
            </button>
          </div>
        </>
      ) : fields.length === 0 && fixedLineDefs.length === 0 ? (
        <div className="ind-muted-note">无可调参数</div>
      ) : (
        <>
          {fields.length > 0 && (
            <div className="ind-params-list">
              {fields.map((f) => (
                <div key={f.key} className="ind-param-row">
                  <label className="ind-param-label">{f.label}</label>
                  <input
                    type="number"
                    value={paramStrs[f.key] ?? String(paramDraft[f.key] ?? f.defaultValue)}
                    min={f.min}
                    max={f.max}
                    step={f.step ?? 1}
                    className="mono ind-param-input"
                    onChange={(e) => handleFixedParamChange(f, e.target.value)}
                  />
                </div>
              ))}
            </div>
          )}

          {fields.length > 0 && fixedLineDefs.length > 0 && (
            <div className="ind-section-sep" />
          )}

          {fixedLineDefs.length > 0 && (
            <div className="ind-rows-stack">
              {fixedLineDefs.map((def, idx) => {
                const ls = lineStyles[idx] ?? def.defaultStyle;
                const rowColor = /^#[0-9a-fA-F]{6}$/.test(ls.color)
                  ? ls.color
                  : def.defaultStyle.color;
                return (
                  <div key={idx} className="ind-style-row">
                    <span className="ind-style-label" data-tip-overflow data-tip={def.label}>
                      {def.label}
                    </span>
                    <div className="ind-style-controls">
                      {renderStrokeControls(idx, ls, rowColor)}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );

  const visibilityPanel = (
    <div className="ind-modal-section">
      <div className="ind-preset-bar">
        {VISIBILITY_PRESETS.map((preset) => (
          <button
            key={preset.key}
            type="button"
            className={`pill-btn ${visibilityMatchesPreset(visibility, preset.units) ? 'active' : ''}`}
            style={{ padding: '2px 9px', fontSize: 'var(--ui-font-xs)' }}
            onClick={() => handleApplyVisibilityPreset(preset.units)}
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div className="ind-rows-stack">
        {INDICATOR_VISIBILITY_UNITS.map((unit) => {
          const limits = TIMEFRAME_UNIT_LIMITS[unit];
          const rule = visibility[unit];
          const str = visStrs[unit] ?? { min: String(rule.min), max: String(rule.max) };
          return (
            <div
              key={unit}
              className={`ind-vis-row ${rule.enabled ? '' : 'is-disabled'}`}
            >
              <label className="ind-vis-check">
                <input
                  type="checkbox"
                  checked={rule.enabled}
                  onChange={(e) => handleVisibilityToggle(unit, e.target.checked)}
                />
                <span>{limits.label}</span>
              </label>

              <div className="ind-vis-range">
                <input
                  type="number"
                  className="mono ind-vis-num"
                  min={limits.min}
                  max={limits.max}
                  step={1}
                  disabled={!rule.enabled}
                  value={str.min}
                  aria-label={`${limits.label}最小周期`}
                  onChange={(e) => handleVisibilityBoundChange(unit, 'min', e.target.value)}
                  onBlur={() => handleVisibilityBoundBlur(unit)}
                />
                <span className="ind-vis-dash">—</span>
                <input
                  type="number"
                  className="mono ind-vis-num"
                  min={limits.min}
                  max={limits.max}
                  step={1}
                  disabled={!rule.enabled}
                  value={str.max}
                  aria-label={`${limits.label}最大周期`}
                  onChange={(e) => handleVisibilityBoundChange(unit, 'max', e.target.value)}
                  onBlur={() => handleVisibilityBoundBlur(unit)}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className="modal-backdrop"
      {...backdropDismiss(handleCancel)}
    >
      <div
        className="modal-card drawing-modal ind-params-modal"
        style={{ width: isVariable ? 476 : 412, maxWidth: '94vw' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>指标设置 — {indicator.title}</span>
          <button type="button" className="tb-btn" onClick={handleCancel} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        <div className="drawing-modal-tabs">
          <button
            type="button"
            className={`drawing-modal-tab ${activeTab === 'main' ? 'active' : ''}`}
            onClick={() => setActiveTab('main')}
          >
            参数与样式
          </button>
          <button
            type="button"
            className={`drawing-modal-tab ${activeTab === 'visibility' ? 'active' : ''}`}
            onClick={() => setActiveTab('visibility')}
          >
            显示周期
          </button>
        </div>

        <div className="modal-body dm-body">
          <div className={`dm-panel ${activeTab === 'main' ? '' : 'is-hidden'}`} aria-hidden={activeTab !== 'main'}>
            {mainPanel}
          </div>
          <div className={`dm-panel ${activeTab === 'visibility' ? '' : 'is-hidden'}`} aria-hidden={activeTab !== 'visibility'}>
            {visibilityPanel}
          </div>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="pill-btn"
            onClick={handleReset}
          >
            恢复默认
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="pill-btn" onClick={handleCancel}>
              取消
            </button>
            <button type="button" className="tb-btn tb-btn-primary" onClick={handleConfirm}>
              确认应用
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
