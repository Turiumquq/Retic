import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Plus,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import {
  canonicalizeTimeframe,
  formatTimeframeFullLabel,
  formatTimeframeLabel,
  getAllTimeframes,
  isBuiltinTimeframe,
  TIMEFRAME_UNIT_LIMITS,
} from '../../shared/timeframeUtils.js';
import type {
  AccentPreset,
  CandleStyle,
  ColorScheme,
  DataSourceHealth,
  ThemeMode,
  TimeframeUnit,
  TimezoneId,
  VolumeDisplayMode,
} from '../../shared/types.js';
import { DEFAULT_SETTINGS } from '../../shared/defaults.js';
import { useShallow } from 'zustand/react/shallow';
import { type SettingsTab, useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss } from '../utils/useDismiss.js';
import { getMarketUpDownColors } from '../engine/klineAdapter.js';
import {
  commitThemeLabState,
  formatCssColor,
  loadThemeLabState,
  parseCssColor,
  type ThemeLabState,
} from '../utils/themeLab.js';
import {
  clearChartColors,
  hasCustomChartColors,
  resetChartColors,
  resolveChartColorView,
  setChartBackground,
  setChartColor,
  setLastLineMode,
  type SettingsChartColorKey,
} from '../utils/chartColorSettings.js';
import {
  SettingsAppearanceIcon,
  SettingsChartIcon,
  SettingsDataIcon,
  SettingsInteractionIcon,
  SettingsShortcutsIcon,
} from './SettingsNavIcons.js';

const ACCENT_OPTIONS: Array<{ value: AccentPreset; label: string; color: string }> = [
  { value: 'graphite', label: '石墨', color: '#a1a1aa' },
  { value: 'blue', label: '蓝', color: '#2962ff' },
  { value: 'amber', label: '金', color: '#e0a629' },
  { value: 'emerald', label: '青', color: '#14b8a6' },
];

const COLOR_SCHEME_OPTIONS: Array<{ value: ColorScheme; label: string }> = [
  { value: 'cn', label: '红涨绿跌' },
  { value: 'intl', label: '绿涨红跌' },
  { value: 'colorblind', label: '蓝涨橙跌' },
];

const DRAWING_COLORS = ['#e0a629', '#ececed', '#2962ff', '#e5484d', '#00b578', '#a855f7'];

const NAV_TABS: Array<{ key: SettingsTab; label: string; icon: React.FC }> = [
  { key: 'appearance', label: '外观与主题', icon: SettingsAppearanceIcon },
  { key: 'chart', label: '图表与 K 线', icon: SettingsChartIcon },
  { key: 'behavior', label: '交易与交互', icon: SettingsInteractionIcon },
  { key: 'data', label: '数据源与备份', icon: SettingsDataIcon },
  { key: 'shortcuts', label: '快捷键', icon: SettingsShortcutsIcon },
];

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: '标签页',
    items: [
      { keys: 'Ctrl + T', desc: '新建标签页' },
      { keys: 'Ctrl + W', desc: '关闭标签页' },
      { keys: 'Ctrl + Shift + T', desc: '恢复关闭的标签页' },
      { keys: 'Ctrl + Tab / 1~9', desc: '切换标签页' },
      { keys: '自选中键 / Ctrl+点击', desc: '在新标签页打开' },
    ],
  },
  {
    title: '面板与视图',
    items: [
      { keys: 'Ctrl + K', desc: '搜索品种' },
      { keys: 'Ctrl + \\', desc: '自选栏' },
      { keys: '自选行 / 文件夹右键', desc: '自选菜单' },
      { keys: 'Alt + D', desc: '切换主题' },
      { keys: 'Ctrl + J', desc: '脚本编辑器' },
      { keys: 'Ctrl + Shift + F', desc: '专注模式' },
      { keys: 'Ctrl + Shift + P', desc: '实时调色盘' },
      { keys: 'Ctrl + ,', desc: '设置' },
    ],
  },
  {
    title: '图表与画线',
    items: [
      { keys: '数字键 1~9', desc: '输入周期' },
      { keys: 'Alt + T/H/R/F/M', desc: '趋势线 / 水平线 / 箱体 / 斐波那契 / 测距' },
      { keys: 'Ctrl + Z', desc: '撤回画线' },
      { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: '恢复画线' },
      { keys: 'Shift + →', desc: '回放下一根' },
      { keys: 'Esc', desc: '取消画线 / 关闭弹窗' },
    ],
  },
];

const UP_CANDLE_KEYS: SettingsChartColorKey[] = ['upColor', 'upBorderColor', 'upWickColor'];
const DOWN_CANDLE_KEYS: SettingsChartColorKey[] = ['downColor', 'downBorderColor', 'downWickColor'];
const HIGH_LOW_KEYS: SettingsChartColorKey[] = ['highColor', 'lowColor'];

const ToggleSwitch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ checked, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    className={`toggle-switch ${checked ? 'on' : ''}`}
    onClick={() => onChange(!checked)}
  />
);

function InlineSegment<T extends string | number>({
  options,
  value,
  onChange,
  mono = false,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (val: T) => void;
  mono?: boolean;
}) {
  return (
    <div className="segment-inline">
      {options.map((opt) => (
        <button
          key={String(opt.value)}
          type="button"
          className={`segment-inline-btn ${mono ? 'mono' : ''} ${value === opt.value ? 'active' : ''}`}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/** A titled group of rows: small title, hairline rule, optional action on the right. */
const SettingsSection: React.FC<{
  title: string;
  desc?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, desc, action, children }) => (
  <section className="settings-section">
    <header className="settings-section-head">
      <span className="settings-section-label">{title}</span>
      <span className="settings-section-rule" aria-hidden="true" />
      {action}
    </header>
    {desc && <div className="settings-section-desc">{desc}</div>}
    <div className="settings-section-body">{children}</div>
  </section>
);

const SettingRow: React.FC<{
  label: React.ReactNode;
  sub?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ label, sub, children }) => (
  <div className="settings-row">
    <div className="settings-row-text">
      <div className="settings-row-label">{label}</div>
      {sub && <div className="settings-row-sub">{sub}</div>}
    </div>
    {children}
  </div>
);

/** Color chip that opens the native picker. Keeps the existing alpha when `supportsAlpha`. */
const ColorSwatch: React.FC<{
  value: string;
  label: string;
  caption?: string;
  modified?: boolean;
  supportsAlpha?: boolean;
  onChange: (next: string) => void;
}> = ({ value, label, caption, modified, supportsAlpha, onChange }) => {
  const { hex, alpha } = parseCssColor(value);
  return (
    <label className={`set-swatch ${modified ? 'is-modified' : ''}`} data-tip={`${label} · ${value}`}>
      <span className="set-swatch-chip">
        <span className="set-swatch-fill" style={{ background: value }} />
        <input
          type="color"
          className="set-swatch-native"
          value={hex}
          aria-label={label}
          onChange={(e) => onChange(formatCssColor(e.target.value, supportsAlpha ? alpha : 1))}
        />
      </span>
      {caption && <span className="set-swatch-caption">{caption}</span>}
    </label>
  );
};

const ColorResetButton: React.FC<{ visible: boolean; label: string; onClick: () => void }> = ({
  visible,
  label,
  onClick,
}) => (
  <button
    type="button"
    className={`set-color-reset ${visible ? 'visible' : ''}`}
    disabled={!visible}
    aria-label={`恢复${label}`}
    data-tip={visible ? '恢复默认' : undefined}
    onClick={onClick}
  >
    <RotateCcw size={12} />
  </button>
);

/** One color with its value, an optional opacity slider and a reset button. */
const ColorField: React.FC<{
  label: string;
  value: string;
  modified: boolean;
  supportsAlpha?: boolean;
  onChange: (next: string) => void;
  onReset: () => void;
}> = ({ label, value, modified, supportsAlpha, onChange, onReset }) => {
  const { hex, alpha } = parseCssColor(value);
  const pct = Math.round(alpha * 100);
  return (
    <div className="set-color-field">
      {supportsAlpha && (
        <>
          <input
            type="range"
            className="set-alpha-slider"
            min={0}
            max={100}
            step={1}
            value={pct}
            aria-label={`${label}不透明度`}
            onChange={(e) => onChange(formatCssColor(hex, Number(e.target.value) / 100))}
          />
          <span className="set-alpha-pct mono">{pct}%</span>
        </>
      )}
      <span className="set-color-hex mono">{hex}</span>
      <ColorSwatch
        value={value}
        label={label}
        modified={modified}
        supportsAlpha={supportsAlpha}
        onChange={onChange}
      />
      <ColorResetButton visible={modified} label={label} onClick={onReset} />
    </div>
  );
};

export const SettingsModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    settingsOpen,
    setSettingsOpen,
    setThemeLabOpen,
    themeLabRev,
    bumpThemeLabRev,
    resolvedTheme,
    settingsTab,
    setSettingsTab,
    settings,
    updateSettings,
    resetSettingsToDefault,
    addToWatchlist,
    setSlotInstrument,
    activeSlotId,
    watchlist,
    watchlists,
    activeWatchlistId,
    watchlistMeta,
    watchlistGroups,
    uiState,
    scripts,
    drawings,
    layout,
    slots,
    tabs,
    activeTabId,
    replaceWorkspaceState,
    addCustomTimeframe,
    removeCustomTimeframe,
    toggleFavoriteTimeframe,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      settingsOpen: s.settingsOpen,
      setSettingsOpen: s.setSettingsOpen,
      setThemeLabOpen: s.setThemeLabOpen,
      themeLabRev: s.themeLabRev,
      bumpThemeLabRev: s.bumpThemeLabRev,
      resolvedTheme: s.resolvedTheme,
      settingsTab: s.settingsTab,
      setSettingsTab: s.setSettingsTab,
      settings: s.settings,
      updateSettings: s.updateSettings,
      resetSettingsToDefault: s.resetSettingsToDefault,
      addToWatchlist: s.addToWatchlist,
      setSlotInstrument: s.setSlotInstrument,
      activeSlotId: s.activeSlotId,
      watchlist: s.watchlist,
      watchlists: s.watchlists,
      activeWatchlistId: s.activeWatchlistId,
      watchlistMeta: s.watchlistMeta,
      watchlistGroups: s.watchlistGroups,
      uiState: s.uiState,
      scripts: s.scripts,
      drawings: s.drawings,
      layout: s.layout,
      slots: s.slots,
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      replaceWorkspaceState: s.replaceWorkspaceState,
      addCustomTimeframe: s.addCustomTimeframe,
      removeCustomTimeframe: s.removeCustomTimeframe,
      toggleFavoriteTimeframe: s.toggleFavoriteTimeframe,
      showToast: s.showToast,
    })),
  );

  const [health, setHealth] = useState<DataSourceHealth[]>([]);
  const [checking, setChecking] = useState(false);
  const [launchingMt5, setLaunchingMt5] = useState(false);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [futuPortDraft, setFutuPortDraft] = useState(String(settings.futuPort));
  const customEndpointCount = (['binanceRestUrl', 'binanceWsUrl', 'gateRestUrl'] as const).filter(
    (k) => settings[k] !== DEFAULT_SETTINGS[k],
  ).length;
  const [endpointsOpen, setEndpointsOpen] = useState(customEndpointCount > 0);
  const [customSpanDraft, setCustomSpanDraft] = useState('3');
  const [customUnitDraft, setCustomUnitDraft] = useState<TimeframeUnit>('d');
  const [customTfError, setCustomTfError] = useState<string | null>(null);
  const [surfaceColor, setSurfaceColor] = useState('#000000');

  useEffect(() => {
    setFutuPortDraft(String(settings.futuPort));
  }, [settings.futuPort]);

  // Canvas background default = the theme surface color; read it after the theme has applied.
  useEffect(() => {
    if (!settingsOpen) return;
    const id = window.requestAnimationFrame(() => {
      const raw = getComputedStyle(document.documentElement).getPropertyValue('--bg-surface').trim();
      if (raw) setSurfaceColor(raw);
    });
    return () => window.cancelAnimationFrame(id);
  }, [settingsOpen, resolvedTheme, themeLabRev]);

  // K-line colors live in the Theme Lab layer of the current theme (shared with 实时调色盘).
  const labState = useMemo(
    () => loadThemeLabState(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [themeLabRev, settingsOpen],
  );
  const chartColors = useMemo(
    () =>
      resolveChartColorView(
        labState,
        resolvedTheme,
        getMarketUpDownColors(settings.colorScheme, resolvedTheme === 'dark'),
      ),
    [labState, resolvedTheme, settings.colorScheme],
  );

  if (!settingsOpen) return null;

  const themeLabel = resolvedTheme === 'dark' ? '深色' : '浅色';

  const mutateLab = (fn: (state: ThemeLabState) => ThemeLabState) => {
    commitThemeLabState(fn(loadThemeLabState()), resolvedTheme);
    bumpThemeLabRev();
  };

  const setColor = (key: SettingsChartColorKey, value: string | undefined) =>
    mutateLab((s) => setChartColor(s, resolvedTheme, key, value));

  const resetColors = (keys: SettingsChartColorKey[]) =>
    mutateLab((s) => clearChartColors(s, resolvedTheme, keys));

  const handleResetChartColors = () => {
    mutateLab((s) => resetChartColors(s, resolvedTheme));
    showToast(`已恢复${themeLabel}主题的 K 线默认配色`, 'success');
  };

  const handleCheckHealth = async () => {
    setChecking(true);
    try {
      const res = await window.tradingAPI.checkHealth();
      setHealth(res);
    } finally {
      setChecking(false);
    }
  };

  const handleLaunchMt5 = async () => {
    setLaunchingMt5(true);
    try {
      const res = await window.tradingAPI.launchMt5Terminal(settings.mt5TerminalPath);
      if (res.ok) {
        if (!settings.mt5TerminalPath && res.path) {
          updateSettings({ mt5TerminalPath: res.path });
        }
        showToast(res.detail, res.alreadyRunning ? 'info' : 'success');
      } else {
        showToast(res.detail, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '启动 MT5 失败', 'error');
    } finally {
      setLaunchingMt5(false);
    }
  };

  const handlePickMt5Path = async () => {
    const picked = await window.tradingAPI.pickMt5TerminalPath();
    if (picked) {
      updateSettings({ mt5TerminalPath: picked });
    }
  };

  const handleImportCsv = async () => {
    setCsvMsg(null);
    try {
      const res = await window.tradingAPI.importLocalCsv();
      if (res) {
        addToWatchlist(res.instrument);
        setSlotInstrument(activeSlotId, res.instrument);
        setCsvMsg(`已导入「${res.instrument.name}」共 ${res.count} 根K线并切换至当前图表`);
      }
    } catch (err) {
      setCsvMsg(err instanceof Error ? err.message : 'CSV 导入失败');
    }
  };

  const handleExportWorkspace = async () => {
    const ok = await window.tradingAPI.exportWorkspaceJson({
      watchlist,
      watchlists,
      activeWatchlistId,
      watchlistMeta,
      watchlistGroups,
      uiState,
      scripts,
      drawings,
      settings,
      layout,
      slots,
      tabs,
      activeTabId,
    });
    if (ok) showToast('工作区配置备份已导出', 'success');
  };

  const handleImportWorkspace = async () => {
    try {
      const imported = await window.tradingAPI.importWorkspaceJson();
      if (imported) {
        replaceWorkspaceState(imported);
        showToast('已恢复导入的工作区配置', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入备份失败', 'error');
    }
  };

  const allTimeframes = getAllTimeframes(settings.customTimeframes ?? []);

  const handleAddCustomTimeframe = (e: React.FormEvent) => {
    e.preventDefault();
    const span = Number(customSpanDraft.trim());
    const limits = TIMEFRAME_UNIT_LIMITS[customUnitDraft];
    if (!Number.isInteger(span) || span < limits.min || span > limits.max) {
      setCustomTfError(`请输入 ${limits.min}~${limits.max} 的整数`);
      return;
    }
    const canonical = canonicalizeTimeframe(span, customUnitDraft);
    if (!canonical) {
      setCustomTfError(`请输入 ${limits.min}~${limits.max} 的整数`);
      return;
    }
    setCustomTfError(null);
    const added = addCustomTimeframe(canonical);
    const label = formatTimeframeLabel(canonical);
    const full = formatTimeframeFullLabel(canonical);
    showToast(
      added ? `已添加自定义周期 ${full} (${label})` : `周期 ${full} (${label}) 已存在`,
      added ? 'success' : 'info',
    );
  };

  const inputStyle: React.CSSProperties = {
    width: 300,
    padding: '5px 8px',
    fontSize: 'var(--ui-font-sm)',
  };

  const anyModified = (keys: SettingsChartColorKey[]) => keys.some((k) => chartColors.modified[k]);

  return (
    <div className="modal-backdrop" {...backdropDismiss(() => setSettingsOpen(false))}>
      <div
        className="modal-card"
        style={{ width: 760, maxWidth: '94vw', height: 580, maxHeight: '92vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>设置</span>
          <button className="tb-btn" onClick={() => setSettingsOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="settings-shell">
          <nav className="settings-nav">
            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`settings-nav-btn ${settingsTab === item.key ? 'active' : ''}`}
                  onClick={() => setSettingsTab(item.key)}
                >
                  <span className="settings-nav-icon">
                    <Icon />
                  </span>
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="settings-content" key={settingsTab}>
            {settingsTab === 'appearance' && (
              <>
                <SettingsSection title="主题与配色">
                  <SettingRow label="界面主题">
                    <InlineSegment
                      options={[
                        { value: 'dark' as ThemeMode, label: '深色' },
                        { value: 'light' as ThemeMode, label: '浅色' },
                        { value: 'system' as ThemeMode, label: '跟随系统' },
                      ]}
                      value={settings.theme}
                      onChange={(theme) => updateSettings({ theme })}
                    />
                  </SettingRow>
                  <SettingRow label="界面强调色">
                    <div className="accent-swatch-row">
                      {ACCENT_OPTIONS.map((a) => (
                        <button
                          key={a.value}
                          type="button"
                          className={`accent-dot-btn ${settings.accentPreset === a.value ? 'active' : ''}`}
                          onClick={() => updateSettings({ accentPreset: a.value })}
                        >
                          <span className="accent-dot" style={{ background: a.color }} />
                          <span>{a.label}</span>
                        </button>
                      ))}
                    </div>
                  </SettingRow>
                  <SettingRow label="涨跌颜色习惯" sub="K 线单独改过的颜色不随此切换">
                    <InlineSegment
                      options={COLOR_SCHEME_OPTIONS}
                      value={settings.colorScheme}
                      onChange={(colorScheme) => updateSettings({ colorScheme })}
                    />
                  </SettingRow>
                  <SettingRow label="实时调色盘" sub="细调全部界面、图表配色与字体 · Ctrl+Shift+P">
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => {
                        setSettingsOpen(false);
                        setThemeLabOpen(true);
                      }}
                    >
                      打开
                    </button>
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="字体与缩放">
                  <SettingRow label="界面字号缩放">
                    <InlineSegment
                      mono
                      options={[
                        { value: 90, label: '90%' },
                        { value: 100, label: '100%' },
                        { value: 110, label: '110%' },
                      ]}
                      value={settings.uiScale}
                      onChange={(uiScale) => updateSettings({ uiScale })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="界面密度与动效">
                  <SettingRow label="列表行距密度">
                    <InlineSegment
                      options={[
                        { value: 'comfortable', label: '标准' },
                        { value: 'compact', label: '紧凑' },
                      ]}
                      value={settings.density}
                      onChange={(density) => updateSettings({ density })}
                    />
                  </SettingRow>
                  <SettingRow label="界面动效" sub="系统开启“减少动态效果”时自动关闭">
                    <ToggleSwitch
                      checked={settings.animationsEnabled !== false}
                      onChange={(animationsEnabled) => updateSettings({ animationsEnabled })}
                    />
                  </SettingRow>
                </SettingsSection>
              </>
            )}

            {settingsTab === 'chart' && (
              <>
                <SettingsSection
                  title="K 线样式与颜色"
                  desc={`颜色按${themeLabel}主题单独保存，与实时调色盘同步`}
                  action={
                    <button
                      type="button"
                      className="pill-btn settings-section-action"
                      disabled={!hasCustomChartColors(labState, resolvedTheme)}
                      onClick={handleResetChartColors}
                    >
                      <RotateCcw size={12} />
                      <span>恢复预设</span>
                    </button>
                  }
                >
                  <SettingRow label="K 线样式">
                    <InlineSegment<CandleStyle>
                      options={[
                        { value: 'candle_solid', label: '实心' },
                        { value: 'candle_up_stroke', label: '阳空阴实' },
                        { value: 'candle_stroke', label: '空心' },
                      ]}
                      value={settings.candleStyle ?? 'candle_solid'}
                      onChange={(candleStyle) => updateSettings({ candleStyle })}
                    />
                  </SettingRow>
                  <SettingRow label="上涨 K 线">
                    <div className="set-color-field">
                      <ColorSwatch
                        caption="实体"
                        label="上涨实体"
                        value={chartColors.upColor}
                        modified={chartColors.modified.upColor}
                        onChange={(v) => setColor('upColor', v)}
                      />
                      <ColorSwatch
                        caption="边框"
                        label="上涨边框"
                        value={chartColors.upBorderColor}
                        modified={chartColors.modified.upBorderColor}
                        onChange={(v) => setColor('upBorderColor', v)}
                      />
                      <ColorSwatch
                        caption="影线"
                        label="上涨影线"
                        value={chartColors.upWickColor}
                        modified={chartColors.modified.upWickColor}
                        onChange={(v) => setColor('upWickColor', v)}
                      />
                      <ColorResetButton
                        visible={anyModified(UP_CANDLE_KEYS)}
                        label="上涨 K 线颜色"
                        onClick={() => resetColors(UP_CANDLE_KEYS)}
                      />
                    </div>
                  </SettingRow>
                  <SettingRow label="下跌 K 线">
                    <div className="set-color-field">
                      <ColorSwatch
                        caption="实体"
                        label="下跌实体"
                        value={chartColors.downColor}
                        modified={chartColors.modified.downColor}
                        onChange={(v) => setColor('downColor', v)}
                      />
                      <ColorSwatch
                        caption="边框"
                        label="下跌边框"
                        value={chartColors.downBorderColor}
                        modified={chartColors.modified.downBorderColor}
                        onChange={(v) => setColor('downBorderColor', v)}
                      />
                      <ColorSwatch
                        caption="影线"
                        label="下跌影线"
                        value={chartColors.downWickColor}
                        modified={chartColors.modified.downWickColor}
                        onChange={(v) => setColor('downWickColor', v)}
                      />
                      <ColorResetButton
                        visible={anyModified(DOWN_CANDLE_KEYS)}
                        label="下跌 K 线颜色"
                        onClick={() => resetColors(DOWN_CANDLE_KEYS)}
                      />
                    </div>
                  </SettingRow>
                  <SettingRow label="画布背景">
                    <ColorField
                      label="画布背景"
                      value={chartColors.chartBg ?? surfaceColor}
                      modified={chartColors.modified.chartBg}
                      onChange={(v) => mutateLab((s) => setChartBackground(s, resolvedTheme, v))}
                      onReset={() => mutateLab((s) => setChartBackground(s, resolvedTheme, undefined))}
                    />
                  </SettingRow>
                  <SettingRow label="成交量显示位置">
                    <InlineSegment<VolumeDisplayMode>
                      options={[
                        { value: 'sub', label: '独立副图' },
                        { value: 'overlay', label: '主图背景' },
                      ]}
                      value={settings.volumeDisplayMode ?? 'sub'}
                      onChange={(volumeDisplayMode) => updateSettings({ volumeDisplayMode })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="网格与坐标轴">
                  <SettingRow label="水平网格线">
                    <ToggleSwitch
                      checked={settings.showGridHorizontal}
                      onChange={(showGridHorizontal) => updateSettings({ showGridHorizontal })}
                    />
                  </SettingRow>
                  <SettingRow label="垂直网格线">
                    <ToggleSwitch
                      checked={settings.showGridVertical}
                      onChange={(showGridVertical) => updateSettings({ showGridVertical })}
                    />
                  </SettingRow>
                  <SettingRow label="网格线型">
                    <InlineSegment
                      options={[
                        { value: 'solid', label: '实线' },
                        { value: 'dashed', label: '虚线' },
                      ]}
                      value={settings.gridLineStyle}
                      onChange={(gridLineStyle) => updateSettings({ gridLineStyle })}
                    />
                  </SettingRow>
                  <SettingRow label="网格线颜色">
                    <ColorField
                      label="网格线颜色"
                      value={chartColors.gridColor}
                      modified={chartColors.modified.gridColor}
                      supportsAlpha
                      onChange={(v) => setColor('gridColor', v)}
                      onReset={() => setColor('gridColor', undefined)}
                    />
                  </SettingRow>
                  <SettingRow label="十字光标线型">
                    <InlineSegment
                      options={[
                        { value: 'dashed', label: '虚线' },
                        { value: 'solid', label: '实线' },
                      ]}
                      value={settings.crosshairStyle}
                      onChange={(crosshairStyle) => updateSettings({ crosshairStyle })}
                    />
                  </SettingRow>
                  <SettingRow label="价格坐标轴位置">
                    <InlineSegment
                      options={[
                        { value: 'right', label: '右侧' },
                        { value: 'left', label: '左侧' },
                      ]}
                      value={settings.yAxisPosition}
                      onChange={(yAxisPosition) => updateSettings({ yAxisPosition })}
                    />
                  </SettingRow>
                  <SettingRow label="右侧未来空间留白">
                    <InlineSegment
                      mono
                      options={[
                        { value: 24, label: '24px' },
                        { value: 64, label: '64px' },
                        { value: 120, label: '120px' },
                      ]}
                      value={settings.rightOffsetPx}
                      onChange={(rightOffsetPx) => updateSettings({ rightOffsetPx })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="标注与辅助线">
                  <SettingRow label="最新价水平参考线">
                    <ToggleSwitch
                      checked={settings.showLastPriceLine}
                      onChange={(showLastPriceLine) => updateSettings({ showLastPriceLine })}
                    />
                  </SettingRow>
                  {settings.showLastPriceLine && (
                    <>
                      <SettingRow label="最新价线颜色">
                        <div className="set-color-field">
                          <InlineSegment
                            options={[
                              { value: 'follow' as const, label: '跟随涨跌' },
                              { value: 'custom' as const, label: '自定义' },
                            ]}
                            value={chartColors.lastLineMode}
                            onChange={(mode) =>
                              mutateLab((s) =>
                                setLastLineMode(s, resolvedTheme, mode, chartColors.lastLineColor),
                              )
                            }
                          />
                          {chartColors.lastLineMode === 'custom' && (
                            <ColorSwatch
                              label="最新价线"
                              value={chartColors.lastLineColor}
                              modified={chartColors.modified.lastLineColor}
                              onChange={(v) => setColor('lastLineColor', v)}
                            />
                          )}
                        </div>
                      </SettingRow>
                      <SettingRow label="K 线倒计时">
                        <ToggleSwitch
                          checked={settings.showBarCountdown !== false}
                          onChange={(showBarCountdown) => updateSettings({ showBarCountdown })}
                        />
                      </SettingRow>
                    </>
                  )}
                  <SettingRow label="图内高低点标注">
                    <ToggleSwitch
                      checked={settings.showHighLowMark}
                      onChange={(showHighLowMark) => updateSettings({ showHighLowMark })}
                    />
                  </SettingRow>
                  {settings.showHighLowMark && (
                    <SettingRow label="高低点标注颜色">
                      <div className="set-color-field">
                        <ColorSwatch
                          caption="最高"
                          label="最高价标注"
                          value={chartColors.highColor}
                          modified={chartColors.modified.highColor}
                          onChange={(v) => setColor('highColor', v)}
                        />
                        <ColorSwatch
                          caption="最低"
                          label="最低价标注"
                          value={chartColors.lowColor}
                          modified={chartColors.modified.lowColor}
                          onChange={(v) => setColor('lowColor', v)}
                        />
                        <ColorResetButton
                          visible={anyModified(HIGH_LOW_KEYS)}
                          label="高低点标注颜色"
                          onClick={() => resetColors(HIGH_LOW_KEYS)}
                        />
                      </div>
                    </SettingRow>
                  )}
                  <SettingRow label="画布居中水印">
                    <ToggleSwitch
                      checked={settings.showWatermark}
                      onChange={(showWatermark) => updateSettings({ showWatermark })}
                    />
                  </SettingRow>
                  <SettingRow label="悬停详情卡">
                    <ToggleSwitch
                      checked={Boolean(settings.showHoverCard)}
                      onChange={(showHoverCard) => updateSettings({ showHoverCard })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="周期管理" desc="点亮的周期显示在顶栏，自定义周期可删除">
                  <div className="settings-tf-pills">
                    {allTimeframes.map((tf) => {
                      const active = settings.favoriteTimeframes.includes(tf);
                      const isCustom = !isBuiltinTimeframe(tf);
                      return (
                        <button
                          key={tf}
                          type="button"
                          className={`pill-btn mono ${active ? 'active' : ''}`}
                          onClick={() => toggleFavoriteTimeframe(tf)}
                        >
                          <span>{formatTimeframeLabel(tf)}</span>
                          {isCustom && (
                            <span
                              role="button"
                              aria-label={`删除 ${formatTimeframeLabel(tf)}`}
                              className="settings-tf-remove"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeCustomTimeframe(tf);
                              }}
                            >
                              <X size={11} />
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  <form
                    className="tf-custom-form"
                    style={{ marginTop: 10, maxWidth: 260 }}
                    onSubmit={handleAddCustomTimeframe}
                  >
                    <input
                      type="number"
                      min={1}
                      max={TIMEFRAME_UNIT_LIMITS[customUnitDraft].max}
                      step={1}
                      className="tf-custom-num mono"
                      value={customSpanDraft}
                      onChange={(e) => {
                        setCustomSpanDraft(e.target.value);
                        if (customTfError) setCustomTfError(null);
                      }}
                      aria-label="新增自定义周期数值"
                    />
                    <select
                      className="tf-custom-unit"
                      value={customUnitDraft}
                      onChange={(e) => {
                        setCustomUnitDraft(e.target.value as TimeframeUnit);
                        if (customTfError) setCustomTfError(null);
                      }}
                      aria-label="新增自定义周期单位"
                    >
                      <option value="m">分钟</option>
                      <option value="h">小时</option>
                      <option value="d">日</option>
                      <option value="w">周</option>
                      <option value="M">月</option>
                    </select>
                    <button type="submit" className="tb-btn tb-btn-soft tf-custom-submit" aria-label="添加周期">
                      <Plus size={14} />
                    </button>
                  </form>
                  {customTfError && <div className="tf-custom-error">{customTfError}</div>}
                </SettingsSection>
              </>
            )}

            {settingsTab === 'behavior' && (
              <>
                <SettingsSection title="画线默认样式">
                  <SettingRow label="默认画线颜色">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      {DRAWING_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          className={`flag-dot-btn ${settings.drawingColor === hex ? 'active' : ''}`}
                          style={{ width: 18, height: 18, backgroundColor: hex }}
                          aria-label={`画线颜色 ${hex}`}
                          onClick={() => updateSettings({ drawingColor: hex })}
                        />
                      ))}
                    </div>
                  </SettingRow>
                  <SettingRow label="默认线宽">
                    <InlineSegment
                      mono
                      options={[
                        { value: 1, label: '1px' },
                        { value: 1.5, label: '1.5px' },
                        { value: 2, label: '2px' },
                        { value: 3, label: '3px' },
                      ]}
                      value={settings.drawingLineWidth}
                      onChange={(drawingLineWidth) => updateSettings({ drawingLineWidth })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="时区与交易时段">
                  <SettingRow label="图表与底栏时区">
                    <InlineSegment
                      options={[
                        { value: 'Asia/Shanghai' as TimezoneId, label: '北京 UTC+8' },
                        { value: 'America/New_York' as TimezoneId, label: '美东' },
                        { value: 'UTC' as TimezoneId, label: 'UTC' },
                      ]}
                      value={settings.timezone}
                      onChange={(timezone) => updateSettings({ timezone })}
                    />
                  </SettingRow>
                  <SettingRow label="美股盘前/盘后背景提示">
                    <ToggleSwitch
                      checked={settings.showUsExtendedHoursBg !== false}
                      onChange={(showUsExtendedHoursBg) => updateSettings({ showUsExtendedHoursBg })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="行情刷新">
                  <SettingRow label="自选行情刷新间隔">
                    <InlineSegment
                      options={[
                        { value: 2000, label: '2s' },
                        { value: 5000, label: '5s' },
                        { value: 10000, label: '10s' },
                        { value: 30000, label: '30s' },
                        { value: 0, label: '手动' },
                      ]}
                      value={settings.quoteRefreshMs}
                      onChange={(quoteRefreshMs) => updateSettings({ quoteRefreshMs })}
                    />
                  </SettingRow>
                  <SettingRow label="价格跳动高亮闪烁">
                    <ToggleSwitch
                      checked={settings.priceFlashEnabled}
                      onChange={(priceFlashEnabled) => updateSettings({ priceFlashEnabled })}
                    />
                  </SettingRow>
                </SettingsSection>
              </>
            )}

            {settingsTab === 'data' && (
              <>
                <SettingsSection title="行情通道">
                  <SettingRow label="加密货币主数据源" sub="不可用时自动切换备源">
                    <InlineSegment
                      options={[
                        { value: 'binance', label: 'Binance Vision' },
                        { value: 'gate', label: 'Gate.io' },
                      ]}
                      value={settings.cryptoProvider}
                      onChange={(cryptoProvider) => updateSettings({ cryptoProvider })}
                    />
                  </SettingRow>
                  <SettingRow label="多源连通性探测">
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => void handleCheckHealth()}
                      disabled={checking}
                    >
                      <span>{checking ? '检测中...' : '探测全部接口'}</span>
                    </button>
                  </SettingRow>
                  {health.length > 0 && (
                    <div className="settings-health-list">
                      {health.map((item) => (
                        <div key={item.id} className="settings-health-row">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {item.ok ? (
                              <CheckCircle2 size={13} color="var(--success)" />
                            ) : (
                              <XCircle size={13} color="var(--danger)" />
                            )}
                            <span>{item.name}</span>
                          </div>
                          <span
                            className="mono"
                            style={{ color: item.ok ? 'var(--success)' : 'var(--danger-text)' }}
                          >
                            {item.detail} · {item.latencyMs}ms
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="settings-row settings-disclosure"
                    onClick={() => setEndpointsOpen(!endpointsOpen)}
                    aria-expanded={endpointsOpen}
                  >
                    <span className="settings-row-label settings-disclosure-label">
                      {endpointsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      Binance / Gate.io 节点
                    </span>
                    <span className="settings-disclosure-status">
                      {customEndpointCount > 0 ? `已改 ${customEndpointCount} 项` : '默认'}
                    </span>
                  </button>
                  {endpointsOpen && (
                    <>
                      <SettingRow label="Binance REST">
                        <input
                          value={settings.binanceRestUrl}
                          onChange={(e) => updateSettings({ binanceRestUrl: e.target.value })}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow label="Binance WS">
                        <input
                          value={settings.binanceWsUrl}
                          onChange={(e) => updateSettings({ binanceWsUrl: e.target.value })}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow label="Gate.io REST">
                        <input
                          value={settings.gateRestUrl}
                          onChange={(e) => updateSettings({ gateRestUrl: e.target.value })}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                    </>
                  )}
                </SettingsSection>

                <SettingsSection title="MT5 本地网关">
                  <SettingRow label="启用 MT5 本地网关" sub="未连接时回退免费源">
                    <ToggleSwitch
                      checked={settings.mt5Enabled}
                      onChange={(mt5Enabled) => updateSettings({ mt5Enabled })}
                    />
                  </SettingRow>
                  {settings.mt5Enabled && (
                    <>
                      <SettingRow label="随终端自动启动网关" sub="退出时一并关闭">
                        <ToggleSwitch
                          checked={settings.mt5AutoStart}
                          onChange={(mt5AutoStart) => updateSettings({ mt5AutoStart })}
                        />
                      </SettingRow>
                      <SettingRow label="网关地址">
                        <input
                          value={settings.mt5GatewayUrl}
                          onChange={(e) => updateSettings({ mt5GatewayUrl: e.target.value })}
                          placeholder="http://127.0.0.1:18765"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow label="随终端自动打开 MT5">
                        <ToggleSwitch
                          checked={settings.mt5AutoLaunchTerminal}
                          onChange={(mt5AutoLaunchTerminal) => updateSettings({ mt5AutoLaunchTerminal })}
                        />
                      </SettingRow>
                      <SettingRow label="MT5 客户端">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            value={settings.mt5TerminalPath}
                            onChange={(e) => updateSettings({ mt5TerminalPath: e.target.value })}
                            placeholder="留空自动检测 terminal64.exe"
                            className="mono"
                            style={{ ...inputStyle, width: 200 }}
                          />
                          <button
                            type="button"
                            className="pill-btn"
                            onClick={() => void handlePickMt5Path()}
                          >
                            <span>选择</span>
                          </button>
                          <button
                            type="button"
                            className="pill-btn"
                            onClick={() => void handleLaunchMt5()}
                            disabled={launchingMt5}
                          >
                            <span>{launchingMt5 ? '启动中' : '打开'}</span>
                          </button>
                        </div>
                      </SettingRow>
                    </>
                  )}
                </SettingsSection>

                <SettingsSection title="富途 OpenD">
                  <SettingRow label="启用富途 OpenD" sub="未连接时回退免费源">
                    <ToggleSwitch
                      checked={settings.futuEnabled}
                      onChange={(futuEnabled) => updateSettings({ futuEnabled })}
                    />
                  </SettingRow>
                  {settings.futuEnabled && (
                    <>
                      <SettingRow label="OpenD 地址">
                        <input
                          value={settings.futuHost}
                          onChange={(e) => updateSettings({ futuHost: e.target.value })}
                          placeholder="127.0.0.1"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow label="WebSocket 端口">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={futuPortDraft}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setFutuPortDraft(raw);
                            if (/^\d+$/.test(raw)) {
                              const num = Number(raw);
                              if (num >= 1 && num <= 65535) {
                                updateSettings({ futuPort: num });
                              }
                            }
                          }}
                          onBlur={() => setFutuPortDraft(String(settings.futuPort))}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow label="WebSocket 密钥">
                        <input
                          type="password"
                          value={settings.futuWsKey}
                          onChange={(e) => updateSettings({ futuWsKey: e.target.value })}
                          placeholder="选填，与 FutuOpenD 配置一致"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow
                        label="启用 WSS 加密"
                        sub="需在 FutuOpenD 开启 WebSocket 端口（默认 33333）"
                      >
                        <ToggleSwitch
                          checked={settings.futuUseSsl}
                          onChange={(futuUseSsl) => updateSettings({ futuUseSsl })}
                        />
                      </SettingRow>
                    </>
                  )}
                </SettingsSection>

                <SettingsSection title="复权与涨跌口径">
                  <SettingRow label="股票默认复权">
                    <InlineSegment
                      options={[
                        { value: 1 as const, label: '前复权' },
                        { value: 0 as const, label: '不复权' },
                        { value: 2 as const, label: '后复权' },
                      ]}
                      value={settings.defaultFqt}
                      onChange={(defaultFqt) => updateSettings({ defaultFqt })}
                    />
                  </SettingRow>
                  <SettingRow label="加密货币涨跌幅起算">
                    <InlineSegment
                      options={[
                        { value: 'utc0', label: 'UTC 0 点' },
                        { value: 'rolling24h', label: '24 小时滚动' },
                      ]}
                      value={settings.cryptoChangeBasis}
                      onChange={(cryptoChangeBasis) => updateSettings({ cryptoChangeBasis })}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="配置导入导出">
                  <SettingRow label="导入本地 CSV K 线" sub="需含 OHLCV 列">
                    <button
                      type="button"
                      className="pill-btn"
                      onClick={() => void handleImportCsv()}
                    >
                      <span>选择 CSV</span>
                    </button>
                  </SettingRow>
                  {csvMsg && <div className="settings-inline-msg">{csvMsg}</div>}
                  <SettingRow label="导出或导入工作区 JSON">
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="pill-btn" onClick={() => void handleExportWorkspace()}>
                        <span>导出</span>
                      </button>
                      <button type="button" className="pill-btn" onClick={() => void handleImportWorkspace()}>
                        <span>导入</span>
                      </button>
                    </div>
                  </SettingRow>
                  <SettingRow label="重置所有设置" sub="不影响自选、画线与调色盘配色">
                    <button
                      type="button"
                      className="pill-btn danger-hover"
                      onClick={resetSettingsToDefault}
                    >
                      <span>重置</span>
                    </button>
                  </SettingRow>
                </SettingsSection>
              </>
            )}

            {settingsTab === 'shortcuts' &&
              SHORTCUT_GROUPS.map((group) => (
                <SettingsSection key={group.title} title={group.title}>
                  {group.items.map((s) => (
                    <div key={s.keys} className="shortcut-row">
                      <span style={{ color: 'var(--text-secondary)' }}>{s.desc}</span>
                      <span className="kbd-hint">{s.keys}</span>
                    </div>
                  ))}
                </SettingsSection>
              ))}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="tb-btn tb-btn-primary" onClick={() => setSettingsOpen(false)}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
