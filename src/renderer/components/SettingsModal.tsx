import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  RotateCcw,
  X,
  XCircle,
} from 'lucide-react';
import type {
  CandleStyle,
  ColorScheme,
  DataSourceHealth,
  ThemeMode,
  TimezoneId,
  UpdateCheckResult,
} from '../../shared/types.js';
import { DEFAULT_SETTINGS } from '../../shared/defaults.js';
import { useShallow } from 'zustand/react/shallow';
import { type SettingsTab, useAppStore } from '../store/useAppStore.js';
import { useBackdropDismiss, useModalEscape } from '../utils/useDismiss.js';
import { CheckBox } from './CheckBox.js';
import { ColorPickerButton } from './ColorPickerButton.js';
import { SelectBox } from './SelectBox.js';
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
  SettingsAboutIcon,
  SettingsAppearanceIcon,
  SettingsChartIcon,
  SettingsDataIcon,
  SettingsInteractionIcon,
  SettingsShortcutsIcon,
} from './SettingsNavIcons.js';

const COLOR_SCHEME_OPTIONS: Array<{ value: ColorScheme; label: string }> = [
  { value: 'cn', label: '红涨绿跌' },
  { value: 'intl', label: '绿涨红跌' },
  { value: 'colorblind', label: '蓝涨橙跌' },
];

const NAV_TABS: Array<{ key: SettingsTab; label: string; icon: React.FC }> = [
  { key: 'appearance', label: '外观与主题', icon: SettingsAppearanceIcon },
  { key: 'chart', label: '图表与 K 线', icon: SettingsChartIcon },
  { key: 'behavior', label: '交易与交互', icon: SettingsInteractionIcon },
  { key: 'data', label: '数据源与备份', icon: SettingsDataIcon },
  { key: 'shortcuts', label: '快捷键', icon: SettingsShortcutsIcon },
  { key: 'about', label: '关于', icon: SettingsAboutIcon },
];

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: '标签页',
    items: [
      { keys: 'Ctrl + T', desc: '新建标签页' },
      { keys: 'Ctrl + W', desc: '关闭标签页' },
      { keys: 'Ctrl + Shift + T', desc: '恢复关闭的标签页' },
      { keys: 'Ctrl + Tab / Ctrl + PageDown', desc: '下一个标签页' },
      { keys: 'Ctrl + Shift + Tab / Ctrl + PageUp', desc: '上一个标签页' },
      { keys: 'Ctrl + 1~9', desc: '切换到第 N 个标签页' },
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
      { keys: 'Alt + T / H / J / V / C', desc: '趋势线 / 水平线 / 水平射线 / 垂直线 / 十字线' },
      { keys: 'Alt + R / F / M', desc: '矩形 / 斐波那契回撤 / 测量' },
      { keys: 'Delete / Backspace', desc: '删除选中画线' },
      { keys: 'Ctrl + Z', desc: '撤回画线' },
      { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: '恢复画线' },
      { keys: '空格', desc: '回放播放 / 暂停' },
      { keys: '← / →', desc: '回放上一根 / 下一根' },
      { keys: 'Esc', desc: '关闭弹窗 / 取消画线 / 退出回放 / 还原最大化' },
    ],
  },
];

/** K-line parts: each row shows / hides the part and holds its up and down colors. */
const CANDLE_PARTS: ReadonlyArray<{
  label: string;
  show: 'candleShowBody' | 'candleShowBorder' | 'candleShowWick';
  up: SettingsChartColorKey;
  down: SettingsChartColorKey;
}> = [
  { label: '实体', show: 'candleShowBody', up: 'upColor', down: 'downColor' },
  { label: '边框', show: 'candleShowBorder', up: 'upBorderColor', down: 'downBorderColor' },
  { label: '影线', show: 'candleShowWick', up: 'upWickColor', down: 'downWickColor' },
];

const CheckRow: React.FC<{
  label: string;
  sub?: string;
  nested?: boolean;
  checked: boolean;
  onChange: (next: boolean) => void;
}> = ({ label, sub, nested, checked, onChange }) => (
  <div className={`settings-row is-check${nested ? ' is-nested' : ''}`}>
    <CheckBox checked={checked} onChange={onChange}>
      <span className="settings-row-text">
        <span className="settings-row-label">{label}</span>
        {sub && <span className="settings-row-sub">{sub}</span>}
      </span>
    </CheckBox>
  </div>
);

/** A titled group of rows, optional action at the right end of the title. */
const SettingsSection: React.FC<{
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, action, children }) => (
  <section className="settings-section">
    <header className="settings-section-head">
      <span className="settings-section-label">{title}</span>
      {action}
    </header>
    <div className="settings-section-body">{children}</div>
  </section>
);

const SettingRow: React.FC<{
  label: React.ReactNode;
  sub?: React.ReactNode;
  /** Belongs to the master switch or disclosure row above it. */
  nested?: boolean;
  children?: React.ReactNode;
}> = ({ label, sub, nested, children }) => (
  <div className={`settings-row${nested ? ' is-nested' : ''}`}>
    <div className="settings-row-text">
      <div className="settings-row-label">{label}</div>
      {sub && <div className="settings-row-sub">{sub}</div>}
    </div>
    {children}
  </div>
);

/** Version and the update check against the latest GitHub release. */
const AboutSection: React.FC = () => {
  const stored = useAppStore((s) => s.updateCheck);
  const setUpdateCheck = useAppStore((s) => s.setUpdateCheck);
  const [result, setResult] = React.useState<UpdateCheckResult | null>(stored);
  const [checking, setChecking] = React.useState(false);
  const version = result?.current ?? '';

  const check = React.useCallback(async () => {
    const api = window.tradingAPI;
    if (!api?.checkForUpdate) return;
    setChecking(true);
    const r = await api.checkForUpdate();
    setResult(r);
    if (r.status !== 'error') setUpdateCheck(r);
    setChecking(false);
  }, [setUpdateCheck]);

  React.useEffect(() => {
    void check();
  }, [check]);

  const status =
    checking ? '检查中'
    : result?.status === 'available' ? `有新版本 ${result.latest}`
    : result?.status === 'latest' ? '已是最新版本'
    : result?.status === 'none' ? '暂无发布版本'
    : result?.status === 'error' ? '检查失败，请稍后再试'
    : undefined;

  return (
    <SettingsSection title="版本">
      <SettingRow label={version ? `Retic ${version}` : 'Retic'} sub={status}>
        {result?.status === 'available' ? (
          <button
            type="button"
            className="pill-btn"
            onClick={() => void window.tradingAPI?.openReleasePage?.(result.url)}
          >
            <span>下载</span>
          </button>
        ) : (
          <button type="button" className="pill-btn" disabled={checking} onClick={() => void check()}>
            <span>检查更新</span>
          </button>
        )}
      </SettingRow>
    </SettingsSection>
  );
};

/** Color chip (plus optional caption) that opens the preset color picker. */
const ColorSwatch: React.FC<{
  value: string;
  label: string;
  caption?: string;
  modified?: boolean;
  supportsAlpha?: boolean;
  /** Large square chip on a white tile (K-line up / down pairs). */
  tile?: boolean;
  onChange: (next: string) => void;
}> = ({ value, label, caption, modified, supportsAlpha, tile, onChange }) => (
  <ColorPickerButton
    value={value}
    supportsAlpha={supportsAlpha}
    className={`set-swatch${tile ? ' set-tile' : ''}${modified ? ' is-modified' : ''}`}
    ariaLabel={label}
    onChange={onChange}
  >
    <span className="set-swatch-chip">
      <span className="set-swatch-fill" style={{ background: value }} />
    </span>
    {caption && <span className="set-swatch-caption">{caption}</span>}
  </ColorPickerButton>
);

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
      <ColorSwatch
        value={value}
        label={label}
        modified={modified}
        supportsAlpha={supportsAlpha}
        onChange={onChange}
      />
      <span className="set-color-hex mono">{hex}</span>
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
    updateAvailable,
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
      updateAvailable: s.updateCheck?.status === 'available',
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
      showToast: s.showToast,
    })),
  );

  const [health, setHealth] = useState<DataSourceHealth[]>([]);
  const [checking, setChecking] = useState(false);
  const [launchingMt5, setLaunchingMt5] = useState(false);
  const [launchingOpenD, setLaunchingOpenD] = useState(false);
  const [csvMsg, setCsvMsg] = useState<string | null>(null);
  const [resetArmed, setResetArmed] = useState(false);
  // While 确认重置 is showing, Esc backs out of it first; the app-wide Esc closes the window.
  useModalEscape(resetArmed, () => setResetArmed(false));
  const [futuPortDraft, setFutuPortDraft] = useState(String(settings.futuPort));
  const customEndpointCount = (['binanceRestUrl', 'binanceWsUrl', 'gateRestUrl'] as const).filter(
    (k) => settings[k] !== DEFAULT_SETTINGS[k],
  ).length;
  const [endpointsOpen, setEndpointsOpen] = useState(customEndpointCount > 0);
  const [surfaceColor, setSurfaceColor] = useState('#000000');

  useEffect(() => {
    setFutuPortDraft(String(settings.futuPort));
  }, [settings.futuPort]);

  // A pending reset confirmation never survives leaving the page or the modal.
  useEffect(() => {
    setResetArmed(false);
  }, [settingsOpen, settingsTab]);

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
        if (res.alreadyRunning) {
          showToast(res.detail, 'info');
        }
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

  const handleLaunchOpenD = async () => {
    setLaunchingOpenD(true);
    try {
      const res = await window.tradingAPI.launchFutuOpenD(settings.futuOpenDPath);
      if (res.ok) {
        if (!settings.futuOpenDPath && res.path) {
          updateSettings({ futuOpenDPath: res.path });
        }
        if (res.alreadyRunning) {
          showToast(res.detail, 'info');
        }
      } else {
        showToast(res.detail, 'error');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '启动富途 OpenD 失败', 'error');
    } finally {
      setLaunchingOpenD(false);
    }
  };

  const handlePickOpenDPath = async () => {
    const picked = await window.tradingAPI.pickFutuOpenDPath();
    if (picked) {
      updateSettings({ futuOpenDPath: picked });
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
    await window.tradingAPI.exportWorkspaceJson({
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
  };

  const handleImportWorkspace = async () => {
    try {
      const imported = await window.tradingAPI.importWorkspaceJson();
      if (imported) {
        replaceWorkspaceState(imported);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导入备份失败', 'error');
    }
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '0 10px',
  };

  const anyModified = (keys: SettingsChartColorKey[]) => keys.some((k) => chartColors.modified[k]);

  return (
    <div className="modal-backdrop" {...backdropDismiss(() => setSettingsOpen(false))}>
      <div
        className="modal-card settings-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        style={{ width: 700, maxWidth: '94vw', height: 640 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span id="settings-modal-title">设置</span>
          <button type="button" className="tb-btn" aria-label="关闭" onClick={() => setSettingsOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="settings-shell">
          <nav className="settings-nav" role="tablist" aria-orientation="vertical">
            {NAV_TABS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === item.key}
                  className={`settings-nav-btn ${settingsTab === item.key ? 'active' : ''}`}
                  onClick={() => setSettingsTab(item.key)}
                >
                  <span className="settings-nav-icon">
                    <Icon />
                  </span>
                  <span>{item.label}</span>
                  {item.key === 'about' && updateAvailable && (
                    <span className="update-dot" aria-label="有新版本" />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="settings-content" key={settingsTab}>
            {settingsTab === 'appearance' && (
              <>
                <SettingsSection title="主题与配色">
                  <SettingRow label="界面主题">
                    <SelectBox
                      fit
                      options={[
                        { value: 'dark' as ThemeMode, label: '深色' },
                        { value: 'light' as ThemeMode, label: '浅色' },
                        { value: 'system' as ThemeMode, label: '跟随系统' },
                      ]}
                      value={settings.theme}
                      onChange={(theme) => updateSettings({ theme })}
                    />
                  </SettingRow>
                  <SettingRow label="涨跌颜色习惯" sub="K 线单独改过的颜色不随此切换">
                    <SelectBox
                      fit
                      options={COLOR_SCHEME_OPTIONS}
                      value={settings.colorScheme}
                      onChange={(colorScheme) => updateSettings({ colorScheme })}
                    />
                  </SettingRow>
                  <SettingRow label="实时调色盘" sub="Ctrl+Shift+P">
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
                    <SelectBox
                      fit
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
                    <SelectBox
                      fit
                      options={[
                        { value: 'comfortable', label: '标准' },
                        { value: 'compact', label: '紧凑' },
                      ]}
                      value={settings.density}
                      onChange={(density) => updateSettings({ density })}
                    />
                  </SettingRow>
                  <CheckRow
                    label="界面动效"
                    sub="系统开启“减少动态效果”时自动关闭"
                    checked={settings.animationsEnabled !== false}
                    onChange={(animationsEnabled) => updateSettings({ animationsEnabled })}
                  />
                </SettingsSection>
              </>
            )}

            {settingsTab === 'chart' && (
              <>
                <SettingsSection
                  title="K 线样式与颜色"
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
                    <SelectBox<CandleStyle>
                      fit
                      options={[
                        { value: 'candle_solid', label: '实心' },
                        { value: 'candle_up_stroke', label: '阳空阴实' },
                        { value: 'candle_stroke', label: '空心' },
                      ]}
                      value={settings.candleStyle ?? 'candle_solid'}
                      onChange={(candleStyle) => updateSettings({ candleStyle })}
                    />
                  </SettingRow>
                  {CANDLE_PARTS.map((part) => (
                    <div key={part.show} className="settings-row">
                      <CheckBox
                        checked={settings[part.show] !== false}
                        onChange={(on) => updateSettings({ [part.show]: on })}
                      >
                        <span className="settings-row-label">{part.label}</span>
                      </CheckBox>
                      <div className="set-color-field">
                        <div className="set-color-pair">
                          <ColorSwatch
                            tile
                            label={`上涨${part.label}`}
                            value={chartColors[part.up]}
                            modified={chartColors.modified[part.up]}
                            onChange={(v) => setColor(part.up, v)}
                          />
                          <ColorSwatch
                            tile
                            label={`下跌${part.label}`}
                            value={chartColors[part.down]}
                            modified={chartColors.modified[part.down]}
                            onChange={(v) => setColor(part.down, v)}
                          />
                        </div>
                        <ColorResetButton
                          visible={anyModified([part.up, part.down])}
                          label={`${part.label}颜色`}
                          onClick={() => resetColors([part.up, part.down])}
                        />
                      </div>
                    </div>
                  ))}
                  <SettingRow label="画布背景">
                    <ColorField
                      label="画布背景"
                      value={chartColors.chartBg ?? surfaceColor}
                      modified={chartColors.modified.chartBg}
                      onChange={(v) => mutateLab((s) => setChartBackground(s, resolvedTheme, v))}
                      onReset={() => mutateLab((s) => setChartBackground(s, resolvedTheme, undefined))}
                    />
                  </SettingRow>
                </SettingsSection>

                <SettingsSection title="网格与坐标轴">
                  <CheckRow
                    label="水平网格线"
                    checked={settings.showGridHorizontal}
                    onChange={(showGridHorizontal) => updateSettings({ showGridHorizontal })}
                  />
                  <CheckRow
                    label="垂直网格线"
                    checked={settings.showGridVertical}
                    onChange={(showGridVertical) => updateSettings({ showGridVertical })}
                  />
                  <SettingRow label="网格线型">
                    <SelectBox
                      fit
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
                    <SelectBox
                      fit
                      options={[
                        { value: 'dashed', label: '虚线' },
                        { value: 'solid', label: '实线' },
                      ]}
                      value={settings.crosshairStyle}
                      onChange={(crosshairStyle) => updateSettings({ crosshairStyle })}
                    />
                  </SettingRow>
                  <SettingRow label="价格坐标轴位置">
                    <SelectBox
                      fit
                      options={[
                        { value: 'right', label: '右侧' },
                        { value: 'left', label: '左侧' },
                      ]}
                      value={settings.yAxisPosition}
                      onChange={(yAxisPosition) => updateSettings({ yAxisPosition })}
                    />
                  </SettingRow>
                  <SettingRow label="右侧未来空间留白">
                    <SelectBox
                      fit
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
                  <CheckRow
                    label="最新价水平参考线"
                    checked={settings.showLastPriceLine}
                    onChange={(showLastPriceLine) => updateSettings({ showLastPriceLine })}
                  />
                  {settings.showLastPriceLine && (
                    <>
                      <SettingRow nested label="最新价线颜色">
                        <div className="set-color-field">
                          <SelectBox
                            fit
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
                      <CheckRow
                        nested
                        label="K 线倒计时"
                        checked={settings.showBarCountdown !== false}
                        onChange={(showBarCountdown) => updateSettings({ showBarCountdown })}
                      />
                    </>
                  )}
                  <CheckRow
                    label="公司事件"
                    checked={settings.eventMarks !== false}
                    onChange={(eventMarks) => updateSettings({ eventMarks })}
                  />
                  {settings.eventMarks !== false && (
                    <>
                      <CheckRow
                        nested
                        label="财报"
                        checked={settings.eventEarnings !== false}
                        onChange={(eventEarnings) => updateSettings({ eventEarnings })}
                      />
                      <CheckRow
                        nested
                        label="拆股 / 送转 / 合股"
                        checked={settings.eventSplits !== false}
                        onChange={(eventSplits) => updateSettings({ eventSplits })}
                      />
                      <CheckRow
                        nested
                        label="下次财报"
                        checked={settings.eventNextEarnings !== false}
                        onChange={(eventNextEarnings) => updateSettings({ eventNextEarnings })}
                      />
                    </>
                  )}
                  <CheckRow
                    label="画布居中水印"
                    checked={settings.showWatermark}
                    onChange={(showWatermark) => updateSettings({ showWatermark })}
                  />
                  <CheckRow
                    label="悬停详情卡"
                    checked={Boolean(settings.showHoverCard)}
                    onChange={(showHoverCard) => updateSettings({ showHoverCard })}
                  />
                </SettingsSection>
              </>
            )}

            {settingsTab === 'behavior' && (
              <>
                <SettingsSection title="画线默认样式">
                  <SettingRow label="颜色">
                    <ColorSwatch
                      label="画线颜色"
                      value={settings.drawingColor}
                      onChange={(drawingColor) => updateSettings({ drawingColor })}
                    />
                  </SettingRow>
                  <SettingRow label="线宽">
                    <SelectBox
                      fit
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
                    <SelectBox
                      fit
                      options={[
                        { value: 'Asia/Shanghai' as TimezoneId, label: '北京 UTC+8' },
                        { value: 'America/New_York' as TimezoneId, label: '美东' },
                        { value: 'UTC' as TimezoneId, label: 'UTC' },
                      ]}
                      value={settings.timezone}
                      onChange={(timezone) => updateSettings({ timezone })}
                    />
                  </SettingRow>
                  <CheckRow
                    label="美股盘前/盘后背景提示"
                    checked={settings.showUsExtendedHoursBg !== false}
                    onChange={(showUsExtendedHoursBg) => updateSettings({ showUsExtendedHoursBg })}
                  />
                </SettingsSection>

                <SettingsSection title="行情刷新">
                  <SettingRow label="自选行情刷新间隔">
                    <SelectBox
                      fit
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
                  <CheckRow
                    label="价格跳动高亮闪烁"
                    checked={settings.priceFlashEnabled}
                    onChange={(priceFlashEnabled) => updateSettings({ priceFlashEnabled })}
                  />
                </SettingsSection>

                <SettingsSection title="警报">
                  <SettingRow label="触发记录保留">
                    <SelectBox
                      fit
                      options={[
                        { value: 1, label: '1 天' },
                        { value: 7, label: '7 天' },
                        { value: 30, label: '30 天' },
                        { value: 0, label: '不自动清理' },
                      ]}
                      value={settings.alertLogRetentionDays ?? 7}
                      onChange={(alertLogRetentionDays) => updateSettings({ alertLogRetentionDays })}
                    />
                  </SettingRow>
                </SettingsSection>
              </>
            )}

            {settingsTab === 'data' && (
              <>
                <SettingsSection title="行情通道">
                  <SettingRow label="加密货币主数据源" sub="不可用时自动切换备源">
                    <SelectBox
                      fit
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
                            {item.detail ? `${item.detail} · ` : ''}{item.latencyMs}ms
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
                      <SettingRow nested label="Binance REST">
                        <input
                          value={settings.binanceRestUrl}
                          onChange={(e) => updateSettings({ binanceRestUrl: e.target.value })}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow nested label="Binance WS">
                        <input
                          value={settings.binanceWsUrl}
                          onChange={(e) => updateSettings({ binanceWsUrl: e.target.value })}
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow nested label="Gate.io REST">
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
                  <CheckRow
                    label="启用 MT5 本地网关"
                    sub="未连接时回退免费源"
                    checked={settings.mt5Enabled}
                    onChange={(mt5Enabled) => updateSettings({ mt5Enabled })}
                  />
                  {settings.mt5Enabled && (
                    <>
                      <CheckRow
                        nested
                        label="随终端自动启动网关"
                        sub="退出时一并关闭"
                        checked={settings.mt5AutoStart}
                        onChange={(mt5AutoStart) => updateSettings({ mt5AutoStart })}
                      />
                      <SettingRow nested label="网关地址">
                        <input
                          value={settings.mt5GatewayUrl}
                          onChange={(e) => updateSettings({ mt5GatewayUrl: e.target.value })}
                          placeholder="http://127.0.0.1:18765"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <CheckRow
                        nested
                        label="随终端自动打开 MT5"
                        checked={settings.mt5AutoLaunchTerminal}
                        onChange={(mt5AutoLaunchTerminal) => updateSettings({ mt5AutoLaunchTerminal })}
                      />
                      <SettingRow nested label="MT5 客户端">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                          <input
                            value={settings.mt5TerminalPath}
                            onChange={(e) => updateSettings({ mt5TerminalPath: e.target.value })}
                            placeholder="留空自动检测 terminal64.exe"
                            className="mono"
                            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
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
                  <CheckRow
                    label="启用富途 OpenD"
                    sub="未连接时回退免费源"
                    checked={settings.futuEnabled}
                    onChange={(futuEnabled) => updateSettings({ futuEnabled })}
                  />
                  {settings.futuEnabled && (
                    <>
                      <SettingRow nested label="OpenD 地址">
                        <input
                          value={settings.futuHost}
                          onChange={(e) => updateSettings({ futuHost: e.target.value })}
                          placeholder="127.0.0.1"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <SettingRow nested label="WebSocket 端口">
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
                      <SettingRow nested label="WebSocket 密钥">
                        <input
                          type="password"
                          value={settings.futuWsKey}
                          onChange={(e) => updateSettings({ futuWsKey: e.target.value })}
                          placeholder="选填，与 FutuOpenD 配置一致"
                          className="mono"
                          style={inputStyle}
                        />
                      </SettingRow>
                      <CheckRow
                        nested
                        label="启用 WSS 加密"
                        sub="需在 FutuOpenD 开启 WebSocket 端口"
                        checked={settings.futuUseSsl}
                        onChange={(futuUseSsl) => updateSettings({ futuUseSsl })}
                      />
                      <CheckRow
                        nested
                        label="随终端自动打开 OpenD"
                        checked={settings.futuAutoLaunchOpenD}
                        onChange={(futuAutoLaunchOpenD) => updateSettings({ futuAutoLaunchOpenD })}
                      />
                      <SettingRow nested label="OpenD 程序">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
                          <input
                            value={settings.futuOpenDPath}
                            onChange={(e) => updateSettings({ futuOpenDPath: e.target.value })}
                            placeholder="留空自动检测 Futu_OpenD.exe"
                            className="mono"
                            style={{ ...inputStyle, flex: 1, minWidth: 0 }}
                          />
                          <button
                            type="button"
                            className="pill-btn"
                            onClick={() => void handlePickOpenDPath()}
                          >
                            <span>选择</span>
                          </button>
                          <button
                            type="button"
                            className="pill-btn"
                            onClick={() => void handleLaunchOpenD()}
                            disabled={launchingOpenD}
                          >
                            <span>{launchingOpenD ? '启动中' : '打开'}</span>
                          </button>
                        </div>
                      </SettingRow>
                    </>
                  )}
                </SettingsSection>

                <SettingsSection title="复权与涨跌口径">
                  <SettingRow label="股票默认复权">
                    <SelectBox
                      fit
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
                    <SelectBox
                      fit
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
                  <SettingRow label="重置所有设置" sub="收藏指标、自定义周期和网关配置也会恢复默认">
                    {resetArmed ? (
                      <div className="settings-inline-actions">
                        <button type="button" className="pill-btn" onClick={() => setResetArmed(false)}>
                          取消
                        </button>
                        <button
                          type="button"
                          className="pill-btn pill-btn-danger"
                          autoFocus
                          onClick={() => {
                            setResetArmed(false);
                            resetSettingsToDefault();
                            showToast('已恢复默认设置');
                          }}
                        >
                          确认重置
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="pill-btn danger-hover"
                        onClick={() => setResetArmed(true)}
                      >
                        <span>重置</span>
                      </button>
                    )}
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

            {settingsTab === 'about' && <AboutSection />}
          </div>
        </div>

      </div>
    </div>
  );
};
