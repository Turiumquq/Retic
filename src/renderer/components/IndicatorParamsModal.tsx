import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { IndicatorLineStyleConfig } from '../../shared/types.js';
import { isOverlayVolumeIndicator } from '../../shared/indicatorLayoutUtils.js';
import {
  BUILTIN_INDICATORS,
  builtinArrayToParamsRecord,
  DEFAULT_INDICATOR_COLORS,
  resolveBuiltinCalcParams,
  resolveIndicatorLineStyles,
  suggestNextPeriod,
} from '../engine/builtins.js';
import { executeScript, type ScriptInputDef } from '../engine/scriptEngine.js';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import { ColorPickerButton } from './ColorPickerButton.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';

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
}

const WIDTH_OPTIONS = [1, 1.5, 2, 3];

export const IndicatorParamsModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss({ stopMouseDownPropagation: true });
  const {
    editingIndicator,
    setEditingIndicator,
    slots,
    scripts,
    volumeDisplayMode,
    updateIndicatorConfig,
  } = useAppStore(
    useShallow((s) => ({
      editingIndicator: s.editingIndicator,
      setEditingIndicator: s.setEditingIndicator,
      slots: s.slots,
      scripts: s.scripts,
      volumeDisplayMode: s.settings.volumeDisplayMode,
      updateIndicatorConfig: s.updateIndicatorConfig,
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
  }, [indicator?.instanceId, indicator?.kind, meta, customProbe]);

  const initialRef = useRef<InitialSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<'params' | 'style'>('params');

  // Variable-period mode state
  const [periods, setPeriods] = useState<number[]>([]);
  const [periodStrs, setPeriodStrs] = useState<string[]>([]);

  // Fixed-param mode state
  const [paramDraft, setParamDraft] = useState<Record<string, number>>({});
  const [paramStrs, setParamStrs] = useState<Record<string, string>>({});

  // Shared line styles state
  const [lineStyles, setLineStyles] = useState<IndicatorLineStyleConfig[]>([]);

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
    };

    if (meta?.variablePeriods) {
      const resolvedPeriods = resolveBuiltinCalcParams(meta, indicator);
      const resolvedStyles = resolveIndicatorLineStyles(
        resolvedPeriods.length,
        indicator.lineStyles,
      );
      setPeriods(resolvedPeriods);
      setPeriodStrs(resolvedPeriods.map((n) => String(n)));
      setLineStyles(resolvedStyles);
      setActiveTab('params');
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
      setActiveTab(fields.length > 0 ? 'params' : 'style');
    }
  }, [activeInstanceKey]);

  const handleCancel = () => {
    const snap = initialRef.current;
    if (snap) {
      updateIndicatorConfig(snap.slotId, snap.instanceId, {
        params: snap.params,
        dynamicPeriods: snap.dynamicPeriods,
        lineStyles: snap.lineStyles,
      });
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
    } else {
      updateIndicatorConfig(slot.slotId, indicator.instanceId, {
        params: paramDraft,
        lineStyles: nextStyles,
      });
    }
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

  const handleReset = () => {
    if (isVariable && meta) {
      const defPeriods = [...meta.defaultParams];
      const defStyles = resolveIndicatorLineStyles(defPeriods.length);
      setPeriodStrs(defPeriods.map((n) => String(n)));
      commitVariable(defPeriods, defStyles);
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
    });
  };

  const handleConfirm = () => {
    initialRef.current = null;
    setEditingIndicator(null);
  };

  const presetsMatch = (presetPeriods: number[]) =>
    presetPeriods.length === periods.length &&
    presetPeriods.every((v, i) => v === periods[i]);

  return (
    <div
      className="modal-backdrop"
      {...backdropDismiss(handleCancel)}
    >
      <div
        className="modal-card"
        // Fixed height: switching presets or tabs scrolls the body instead of resizing the panel.
        style={{ width: isVariable ? 540 : 480, maxWidth: '94vw', height: 440 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>指标设置 — {indicator.title}</span>
          <button className="tb-btn" onClick={handleCancel}>
            <X size={16} />
          </button>
        </div>

        {!isVariable && (fields.length > 0 || fixedLineDefs.length > 0) && (
          <div className="drawing-modal-tabs">
            {fields.length > 0 && (
              <button
                className={`drawing-modal-tab ${activeTab === 'params' ? 'active' : ''}`}
                onClick={() => setActiveTab('params')}
              >
                输入参数
              </button>
            )}
            {fixedLineDefs.length > 0 && (
              <button
                className={`drawing-modal-tab ${activeTab === 'style' ? 'active' : ''}`}
                onClick={() => setActiveTab('style')}
              >
                线条样式 {fixedLineDefs.length}
              </button>
            )}
          </div>
        )}

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {isOverlayVolumeIndicator(indicator, volumeDisplayMode) && (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              主图背景模式下不显示均量线
            </div>
          )}
          {isVariable && meta ? (
            <>
              {meta.periodPresets && meta.periodPresets.length > 0 && (
                <div className="ind-preset-bar">
                  <span className="drawing-sub-label">快捷组合</span>
                  {meta.periodPresets.map((preset) => (
                    <button
                      key={preset.label}
                      className={`pill-btn ${presetsMatch(preset.periods) ? 'active' : ''}`}
                      style={{ padding: '3px 9px', fontSize: 12 }}
                      onClick={() => handleApplyPreset(preset.periods)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              )}

              {periods.length === 0 ? (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '8px 0' }}>
                  无均量线
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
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

                        <ColorPickerButton
                          value={rowColor}
                          onChange={(hex) => handleLineStylePatch(idx, { color: hex })}
                          title="线条颜色"
                        />

                        <div className="ind-width-pills">
                          {WIDTH_OPTIONS.map((w) => (
                            <button
                              key={w}
                              className={`pill-btn mono ${ls.size === w ? 'active' : ''}`}
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              onClick={() => handleLineStylePatch(idx, { size: w })}
                            >
                              {w}
                            </button>
                          ))}
                        </div>

                        <button
                          className={`pill-btn ${ls.style === 'dashed' ? 'active' : ''}`}
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() =>
                            handleLineStylePatch(idx, {
                              style: ls.style === 'dashed' ? 'solid' : 'dashed',
                            })
                          }
                        >
                          {ls.style === 'dashed' ? '虚线' : '实线'}
                        </button>

                        <button
                          className="fib-level-del"
                          onClick={() => handleRemovePeriod(idx)}
                          disabled={periods.length <= minPeriods}
                          data-tip={
                            periods.length <= minPeriods
                              ? `至少保留 ${minPeriods} 条线`
                              : '移除'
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
                  className="pill-btn"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}
                  onClick={handleAddPeriod}
                  aria-label="添加周期"
                >
                  <Plus size={14} />
                </button>
              </div>
            </>
          ) : activeTab === 'params' ? (
            fields.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', padding: '12px 0' }}>
                无可调参数
              </div>
            ) : (
              fields.map((f) => (
                <div
                  key={f.key}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <label style={{ fontSize: 13 }}>{f.label}</label>
                  <input
                    type="number"
                    value={paramStrs[f.key] ?? String(paramDraft[f.key] ?? f.defaultValue)}
                    min={f.min}
                    max={f.max}
                    step={f.step ?? 1}
                    className="mono"
                    onChange={(e) => handleFixedParamChange(f, e.target.value)}
                    style={{ width: 124, padding: '5px 8px', fontSize: 13 }}
                  />
                </div>
              ))
            )
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {fixedLineDefs.map((def, idx) => {
                const ls = lineStyles[idx] ?? def.defaultStyle;
                const rowColor = /^#[0-9a-fA-F]{6}$/.test(ls.color)
                  ? ls.color
                  : def.defaultStyle.color;
                return (
                  <div key={idx} className="drawing-field-block">
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 7,
                      }}
                    >
                      <span style={{ fontSize: 12.5, fontWeight: 600 }}>{def.label}</span>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <div className="ind-width-pills">
                          {WIDTH_OPTIONS.map((w) => (
                            <button
                              key={w}
                              className={`pill-btn mono ${ls.size === w ? 'active' : ''}`}
                              style={{ padding: '2px 6px', fontSize: 11 }}
                              onClick={() => handleLineStylePatch(idx, { size: w })}
                            >
                              {w}px
                            </button>
                          ))}
                        </div>
                        <button
                          className={`pill-btn ${ls.style === 'dashed' ? 'active' : ''}`}
                          style={{ padding: '2px 8px', fontSize: 11 }}
                          onClick={() =>
                            handleLineStylePatch(idx, {
                              style: ls.style === 'dashed' ? 'solid' : 'dashed',
                            })
                          }
                        >
                          {ls.style === 'dashed' ? '虚线' : '实线'}
                        </button>
                      </div>
                    </div>

                    <div className="dfb-swatch-grid inline">
                      {DEFAULT_INDICATOR_COLORS.map((hex) => (
                        <button
                          key={hex}
                          className={`dfb-swatch ${rowColor.toLowerCase() === hex.toLowerCase() ? 'active' : ''}`}
                          style={{ backgroundColor: hex }}
                          onClick={() => handleLineStylePatch(idx, { color: hex })}
                        />
                      ))}
                      <input
                        type="color"
                        className="drawing-color-picker"
                        value={rowColor}
                        onChange={(e) =>
                          handleLineStylePatch(idx, { color: e.target.value })
                        }
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            className="pill-btn"
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            onClick={handleReset}
          >
            恢复默认
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="pill-btn" onClick={handleCancel}>
              取消
            </button>
            <button className="tb-btn tb-btn-primary" onClick={handleConfirm}>
              确认应用
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
