import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Plus,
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

const NAV_TABS: Array<{ key: SettingsTab; label: string }> = [
  { key: 'appearance', label: '外观与主题' },
  { key: 'chart', label: '图表与 K 线' },
  { key: 'behavior', label: '交易与交互' },
  { key: 'data', label: '数据源与备份' },
  { key: 'shortcuts', label: '快捷键' },
];

const SHORTCUTS: Array<{ keys: string; desc: string }> = [
  { keys: 'Ctrl + T', desc: '新建标签页' },
  { keys: 'Ctrl + W', desc: '关闭标签页' },
  { keys: 'Ctrl + Shift + T', desc: '恢复关闭的标签页' },
  { keys: 'Ctrl + Tab / 1~9', desc: '切换标签页' },
  { keys: '自选中键 / Ctrl+点击', desc: '在新标签页打开' },
  { keys: 'Ctrl + K', desc: '搜索品种' },
  { keys: 'Ctrl + \\', desc: '自选栏' },
  { keys: 'Alt + D', desc: '切换主题' },
  { keys: 'Ctrl + J', desc: '脚本编辑器' },
  { keys: 'Ctrl + Shift + F', desc: '专注模式' },
  { keys: 'Ctrl + Shift + P', desc: '实时调色盘' },
  { keys: 'Ctrl + ,', desc: '设置' },
  { keys: '数字键 1~9', desc: '输入周期' },
  { keys: 'Alt + T/H/R/F/M', desc: '趋势线 / 水平线 / 箱体 / 斐波那契 / 测距' },
  { keys: 'Ctrl + Z', desc: '撤回画线' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: '恢复画线' },
  { keys: 'Shift + →', desc: '回放下一根' },
  { keys: 'Esc', desc: '取消画线 / 关闭弹窗' },
  { keys: '自选行 / 文件夹右键', desc: '自选菜单' },
];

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

export const SettingsModal: React.FC = () => {
  const backdropDismiss = useBackdropDismiss();
  const {
    settingsOpen,
    setSettingsOpen,
    setThemeLabOpen,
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

  useEffect(() => {
    setFutuPortDraft(String(settings.futuPort));
  }, [settings.futuPort]);

  if (!settingsOpen) return null;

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

  return (
    <div className="modal-backdrop" {...backdropDismiss(() => setSettingsOpen(false))}>
      <div
        className="modal-card"
        style={{ width: 740, maxWidth: '94vw', height: 550 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <span>设置</span>
          <button className="tb-btn" onClick={() => setSettingsOpen(false)}>
            <X size={16} />
          </button>
        </div>

        <div className="settings-shell">
          {/* Left Navigation Rail */}
          <nav className="settings-nav">
            {NAV_TABS.map((item) => (
              <button
                key={item.key}
                className={`settings-nav-btn ${settingsTab === item.key ? 'active' : ''}`}
                onClick={() => setSettingsTab(item.key)}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          {/* Right Flat Content Panel (No Box-Inside-Box!) */}
          <div className="settings-content">
            {settingsTab === 'appearance' && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>界面主题</div>
                    </div>
                    <InlineSegment
                      options={[
                        { value: 'dark' as ThemeMode, label: '深色' },
                        { value: 'light' as ThemeMode, label: '浅色' },
                        { value: 'system' as ThemeMode, label: '跟随系统' },
                      ]}
                      value={settings.theme}
                      onChange={(theme) => updateSettings({ theme })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>界面强调色</div>
                    </div>
                    <div className="accent-swatch-row">
                      {ACCENT_OPTIONS.map((a) => (
                        <button
                          key={a.value}
                          className={`accent-dot-btn ${settings.accentPreset === a.value ? 'active' : ''}`}
                          onClick={() => updateSettings({ accentPreset: a.value })}
                        >
                          <span className="accent-dot" style={{ background: a.color }} />
                          <span>{a.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>涨跌颜色习惯</div>
                    </div>
                    <InlineSegment
                      options={COLOR_SCHEME_OPTIONS}
                      value={settings.colorScheme}
                      onChange={(colorScheme) => updateSettings({ colorScheme })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>界面动效</div>
                      <div className="settings-row-sub">系统开启"减少动态效果"时自动关闭</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.animationsEnabled !== false}
                      onChange={(animationsEnabled) => updateSettings({ animationsEnabled })}
                    />
                  </div>

                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>实时调色盘</span>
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
                  </div>
                </div>

                <div className="settings-section-title">排版与密度</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>列表行距密度</span>
                    <InlineSegment
                      options={[
                        { value: 'comfortable', label: '标准' },
                        { value: 'compact', label: '紧凑' },
                      ]}
                      value={settings.density}
                      onChange={(density) => updateSettings({ density })}
                    />
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>界面字号缩放</span>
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
                  </div>
                </div>
              </>
            )}

            {settingsTab === 'chart' && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>最新价水平参考线</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.showLastPriceLine}
                      onChange={(showLastPriceLine) => updateSettings({ showLastPriceLine })}
                    />
                  </div>

                  {settings.showLastPriceLine && (
                    <div className="settings-row">
                      <div>
                        <div style={{ fontSize: 'var(--ui-font-size)' }}>K 线倒计时</div>
                      </div>
                      <ToggleSwitch
                        checked={settings.showBarCountdown !== false}
                        onChange={(showBarCountdown) => updateSettings({ showBarCountdown })}
                      />
                    </div>
                  )}

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>图内高低点标注</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.showHighLowMark}
                      onChange={(showHighLowMark) => updateSettings({ showHighLowMark })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>画布居中水印</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.showWatermark}
                      onChange={(showWatermark) => updateSettings({ showWatermark })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>悬停详情卡</div>
                    </div>
                    <ToggleSwitch
                      checked={Boolean(settings.showHoverCard)}
                      onChange={(showHoverCard) => updateSettings({ showHoverCard })}
                    />
                  </div>

                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>K线样式</span>
                    <InlineSegment<CandleStyle>
                      options={[
                        { value: 'candle_solid', label: '实心' },
                        { value: 'candle_up_stroke', label: '阳空阴实' },
                        { value: 'candle_stroke', label: '空心' },
                      ]}
                      value={settings.candleStyle ?? 'candle_solid'}
                      onChange={(candleStyle) => updateSettings({ candleStyle })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>成交量显示位置</div>
                    </div>
                    <InlineSegment<VolumeDisplayMode>
                      options={[
                        { value: 'sub', label: '独立副图' },
                        { value: 'overlay', label: '主图背景' },
                      ]}
                      value={settings.volumeDisplayMode ?? 'sub'}
                      onChange={(volumeDisplayMode) => updateSettings({ volumeDisplayMode })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>美股盘前/盘后背景提示</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.showUsExtendedHoursBg !== false}
                      onChange={(showUsExtendedHoursBg) =>
                        updateSettings({ showUsExtendedHoursBg })
                      }
                    />
                  </div>

                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>价格坐标轴位置</span>
                    <InlineSegment
                      options={[
                        { value: 'right', label: '右侧' },
                        { value: 'left', label: '左侧' },
                      ]}
                      value={settings.yAxisPosition}
                      onChange={(yAxisPosition) => updateSettings({ yAxisPosition })}
                    />
                  </div>
                </div>

                <div className="settings-section-title">网格与光标</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>水平网格线</span>
                    <ToggleSwitch
                      checked={settings.showGridHorizontal}
                      onChange={(showGridHorizontal) => updateSettings({ showGridHorizontal })}
                    />
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>垂直网格线</span>
                    <ToggleSwitch
                      checked={settings.showGridVertical}
                      onChange={(showGridVertical) => updateSettings({ showGridVertical })}
                    />
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>网格线型</span>
                    <InlineSegment
                      options={[
                        { value: 'solid', label: '实线' },
                        { value: 'dashed', label: '虚线' },
                      ]}
                      value={settings.gridLineStyle}
                      onChange={(gridLineStyle) => updateSettings({ gridLineStyle })}
                    />
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>十字光标线型</span>
                    <InlineSegment
                      options={[
                        { value: 'dashed', label: '虚线' },
                        { value: 'solid', label: '实线' },
                      ]}
                      value={settings.crosshairStyle}
                      onChange={(crosshairStyle) => updateSettings({ crosshairStyle })}
                    />
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>右侧未来空间留白</span>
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
                  </div>
                </div>

                <div className="settings-section-title">顶栏周期</div>
                <div className="settings-group">
                  <div style={{ paddingTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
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
                  {customTfError && (
                    <div className="tf-custom-error">{customTfError}</div>
                  )}
                </div>
              </>
            )}

            {settingsTab === 'behavior' && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>股票默认复权</span>
                    <InlineSegment
                      options={[
                        { value: 1 as const, label: '前复权' },
                        { value: 0 as const, label: '不复权' },
                        { value: 2 as const, label: '后复权' },
                      ]}
                      value={settings.defaultFqt}
                      onChange={(defaultFqt) => updateSettings({ defaultFqt })}
                    />
                  </div>

                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>图表与底栏时区</span>
                    <InlineSegment
                      options={[
                        { value: 'Asia/Shanghai' as TimezoneId, label: '北京 UTC+8' },
                        { value: 'America/New_York' as TimezoneId, label: '美东' },
                        { value: 'UTC' as TimezoneId, label: 'UTC' },
                      ]}
                      value={settings.timezone}
                      onChange={(timezone) => updateSettings({ timezone })}
                    />
                  </div>

                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>自选行情刷新间隔</span>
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
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>价格跳动高亮闪烁</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.priceFlashEnabled}
                      onChange={(priceFlashEnabled) => updateSettings({ priceFlashEnabled })}
                    />
                  </div>
                </div>

                <div className="settings-section-title">画线工具默认样式</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>默认画线颜色</span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                      {DRAWING_COLORS.map((hex) => (
                        <button
                          key={hex}
                          className={`flag-dot-btn ${settings.drawingColor === hex ? 'active' : ''}`}
                          style={{ width: 18, height: 18, backgroundColor: hex }}
                          onClick={() => updateSettings({ drawingColor: hex })}
                        />
                      ))}
                    </div>
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-sm)' }}>默认线宽</span>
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
                  </div>
                </div>
              </>
            )}

            {settingsTab === 'data' && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>加密货币主数据源</div>
                      <div className="settings-row-sub">不可用时自动切换备源</div>
                    </div>
                    <InlineSegment
                      options={[
                        { value: 'binance', label: 'Binance Vision' },
                        { value: 'gate', label: 'Gate.io' },
                      ]}
                      value={settings.cryptoProvider}
                      onChange={(cryptoProvider) => updateSettings({ cryptoProvider })}
                    />
                  </div>

                  <div className="settings-row">
                    <div style={{ fontSize: 'var(--ui-font-size)' }}>加密货币涨跌幅起算</div>
                    <InlineSegment
                      options={[
                        { value: 'utc0', label: 'UTC 0 点' },
                        { value: 'rolling24h', label: '24 小时滚动' },
                      ]}
                      value={settings.cryptoChangeBasis}
                      onChange={(cryptoChangeBasis) => updateSettings({ cryptoChangeBasis })}
                    />
                  </div>

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>多源连通性探测</div>
                    </div>
                    <button
                      className="pill-btn"
                      onClick={() => void handleCheckHealth()}
                      disabled={checking}
                    >
                      <span>{checking ? '检测中...' : '探测全部接口'}</span>
                    </button>
                  </div>

                  {health.length > 0 && (
                    <div style={{ paddingBottom: 8 }}>
                      {health.map((item) => (
                        <div
                          key={item.id}
                          className="settings-row"
                          style={{ padding: '6px 0 6px 12px', fontSize: 'var(--ui-font-sm)' }}
                        >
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
                            style={{
                              color: item.ok ? 'var(--success)' : 'var(--danger-text)',
                            }}
                          >
                            {item.detail} · {item.latencyMs}ms
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>导入本地 CSV K 线</div>
                      <div className="settings-row-sub">需含 OHLCV 列</div>
                    </div>
                    <button className="tb-btn tb-btn-soft" onClick={() => void handleImportCsv()}>
                      <span>选择 CSV</span>
                    </button>
                  </div>
                  {csvMsg && (
                    <div style={{ fontSize: 'var(--ui-font-sm)', color: 'var(--accent-text)', paddingBottom: 8 }}>
                      {csvMsg}
                    </div>
                  )}
                </div>

                <div className="settings-section-title">MT5 本地网关</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>启用 MT5 本地网关</div>
                      <div className="settings-row-sub">未连接时回退免费源</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.mt5Enabled}
                      onChange={(mt5Enabled) => updateSettings({ mt5Enabled })}
                    />
                  </div>
                  {settings.mt5Enabled && (
                    <>
                      <div className="settings-row">
                        <div>
                          <div style={{ fontSize: 'var(--ui-font-size)' }}>随终端自动启动网关</div>
                          <div className="settings-row-sub">退出时一并关闭</div>
                        </div>
                        <ToggleSwitch
                          checked={settings.mt5AutoStart}
                          onChange={(mt5AutoStart) => updateSettings({ mt5AutoStart })}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>网关地址</span>
                        <input
                          value={settings.mt5GatewayUrl}
                          onChange={(e) => updateSettings({ mt5GatewayUrl: e.target.value })}
                          placeholder="http://127.0.0.1:18765"
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>随终端自动打开 MT5</span>
                        <ToggleSwitch
                          checked={settings.mt5AutoLaunchTerminal}
                          onChange={(mt5AutoLaunchTerminal) => updateSettings({ mt5AutoLaunchTerminal })}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>MT5 客户端</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <input
                            value={settings.mt5TerminalPath}
                            onChange={(e) => updateSettings({ mt5TerminalPath: e.target.value })}
                            placeholder="留空自动检测 terminal64.exe"
                            className="mono"
                            style={{ width: 200, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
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
                      </div>
                    </>
                  )}
                </div>

                <div className="settings-section-title">富途 OpenD</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>启用富途 OpenD</div>
                      <div className="settings-row-sub">未连接时回退免费源</div>
                    </div>
                    <ToggleSwitch
                      checked={settings.futuEnabled}
                      onChange={(futuEnabled) => updateSettings({ futuEnabled })}
                    />
                  </div>
                  {settings.futuEnabled && (
                    <>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>OpenD 地址</span>
                        <input
                          value={settings.futuHost}
                          onChange={(e) => updateSettings({ futuHost: e.target.value })}
                          placeholder="127.0.0.1"
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>WebSocket 端口</span>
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
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>WebSocket 密钥</span>
                        <input
                          type="password"
                          value={settings.futuWsKey}
                          onChange={(e) => updateSettings({ futuWsKey: e.target.value })}
                          placeholder="选填，与 FutuOpenD 配置一致"
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <div>
                          <div style={{ fontSize: 'var(--ui-font-size)' }}>启用 WSS 加密</div>
                          <div className="settings-row-sub">需在 FutuOpenD 开启 WebSocket 端口（默认 33333）</div>
                        </div>
                        <ToggleSwitch
                          checked={settings.futuUseSsl}
                          onChange={(futuUseSsl) => updateSettings({ futuUseSsl })}
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="settings-section-title">接口地址</div>
                <div className="settings-group">
                  <button
                    type="button"
                    className="settings-row settings-disclosure"
                    onClick={() => setEndpointsOpen(!endpointsOpen)}
                    aria-expanded={endpointsOpen}
                  >
                    <span style={{ fontSize: 'var(--ui-font-size)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      {endpointsOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                      Binance / Gate.io 节点
                    </span>
                    <span className="settings-disclosure-status">
                      {customEndpointCount > 0 ? `已改 ${customEndpointCount} 项` : '默认'}
                    </span>
                  </button>
                  {endpointsOpen && (
                    <>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>Binance REST</span>
                        <input
                          value={settings.binanceRestUrl}
                          onChange={(e) => updateSettings({ binanceRestUrl: e.target.value })}
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>Binance WS</span>
                        <input
                          value={settings.binanceWsUrl}
                          onChange={(e) => updateSettings({ binanceWsUrl: e.target.value })}
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                      <div className="settings-row">
                        <span style={{ fontSize: 'var(--ui-font-size)' }}>Gate.io REST</span>
                        <input
                          value={settings.gateRestUrl}
                          onChange={(e) => updateSettings({ gateRestUrl: e.target.value })}
                          className="mono"
                          style={{ width: 300, padding: '5px 8px', fontSize: 'var(--ui-font-sm)' }}
                        />
                      </div>
                    </>
                  )}
                </div>

                <div className="settings-section-title">工作区备份与重置</div>
                <div className="settings-group">
                  <div className="settings-row">
                    <div>
                      <div style={{ fontSize: 'var(--ui-font-size)' }}>导出或导入工作区 JSON</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="pill-btn" onClick={() => void handleExportWorkspace()}>
                        <span>导出</span>
                      </button>
                      <button className="pill-btn" onClick={() => void handleImportWorkspace()}>
                        <span>导入</span>
                      </button>
                    </div>
                  </div>
                  <div className="settings-row">
                    <span style={{ fontSize: 'var(--ui-font-size)' }}>重置所有设置</span>
                    <button
                      className="pill-btn danger-hover"
                      onClick={resetSettingsToDefault}
                    >
                      <span>重置</span>
                    </button>
                  </div>
                </div>
              </>
            )}

            {settingsTab === 'shortcuts' && (
              <div className="settings-group">
                {SHORTCUTS.map((s) => (
                  <div key={s.keys} className="shortcut-row">
                    <span style={{ color: 'var(--text-secondary)' }}>{s.desc}</span>
                    <span className="kbd-hint">{s.keys}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button className="tb-btn tb-btn-primary" onClick={() => setSettingsOpen(false)}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
};
