import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Moon,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { useAppStore } from '../store/useAppStore.js';
import {
  applyThemeLabToDocument,
  buildThemeLabExportJson,
  formatCssColor,
  loadThemeLabState,
  parseCssColor,
  parseThemeLabImportJson,
  saveThemeLabState,
  type ThemeLabChartOverrides,
  type ThemeLabFontOverrides,
  type ThemeLabState,
} from '../utils/themeLab.js';
import { getMarketUpDownColors } from '../engine/klineAdapter.js';

type LabTab = 'ui' | 'chart' | 'components' | 'font';

interface CssTokenDef {
  key: string;
  label: string;
  supportsAlpha?: boolean;
}

const UI_GROUPS: Array<{ title: string; items: CssTokenDef[] }> = [
  {
    title: '背景层级',
    items: [
      { key: '--bg-shell', label: '窗口底色' },
      { key: '--bg-titlebar', label: '顶栏底色' },
      { key: '--bg-surface', label: '主面板' },
      { key: '--bg-surface-2', label: '次面板' },
      { key: '--bg-elevated', label: '浮层弹窗' },
      { key: '--bg-input', label: '输入框' },
    ],
  },
  {
    title: '文字与图标',
    items: [
      { key: '--text-primary', label: '主文字' },
      { key: '--text-secondary', label: '次文字' },
      { key: '--text-muted', label: '弱文字' },
      { key: '--icon-fg', label: '图标静止色' },
    ],
  },
  {
    title: '边框与强调',
    items: [
      { key: '--border-subtle', label: '细边框', supportsAlpha: true },
      { key: '--border-strong', label: '强边框', supportsAlpha: true },
      { key: '--bg-hover', label: '悬停底色', supportsAlpha: true },
      { key: '--accent', label: '强调色' },
      { key: '--accent-text', label: '强调文字' },
    ],
  },
  {
    title: '涨跌基准',
    items: [
      { key: '--up-color', label: '上涨色' },
      { key: '--down-color', label: '下跌色' },
    ],
  },
];

interface ChartTokenDef {
  key: keyof ThemeLabChartOverrides;
  label: string;
  supportsAlpha?: boolean;
}

const CHART_GROUPS: Array<{ title: string; items: ChartTokenDef[] }> = [
  {
    title: 'K 线柱体',
    items: [
      { key: 'upColor', label: '阳线实体' },
      { key: 'upBorderColor', label: '阳线边框' },
      { key: 'upWickColor', label: '阳线影线' },
      { key: 'downColor', label: '阴线实体' },
      { key: 'downBorderColor', label: '阴线边框' },
      { key: 'downWickColor', label: '阴线影线' },
      { key: 'noChangeColor', label: '平盘色' },
    ],
  },
  {
    title: '网格与坐标轴',
    items: [
      { key: 'gridColor', label: '网格线', supportsAlpha: true },
      { key: 'axisLineColor', label: '坐标轴线', supportsAlpha: true },
      { key: 'tickTextColor', label: '刻度文字' },
      { key: 'crosshairLineColor', label: '十字线' },
      { key: 'crosshairTextBg', label: '十字标签底' },
      { key: 'crosshairTextColor', label: '十字标签字' },
    ],
  },
  {
    title: '标注与最新价',
    items: [
      { key: 'highColor', label: '最高价标注' },
      { key: 'lowColor', label: '最低价标注' },
      { key: 'lastLineColor', label: '最新价线' },
      { key: 'lastTagBg', label: '最新价标签底' },
      { key: 'lastTagTextColor', label: '最新价标签字' },
    ],
  },
];

const REPLAY_ITEMS: CssTokenDef[] = [
  { key: '--replay-bar-bg', label: '工具条背景' },
  { key: '--replay-bar-border', label: '工具条边框', supportsAlpha: true },
  { key: '--replay-bar-fg', label: '主文字与图标' },
  { key: '--replay-bar-muted', label: '进度弱文字' },
  { key: '--replay-cursor-color', label: '选点竖线' },
];

const EXTREME_TAG_ITEMS: CssTokenDef[] = [
  { key: '--extreme-tag-bg', label: '标签背景' },
  { key: '--extreme-tag-color', label: '标签文字' },
  { key: '--extreme-tag-border', label: '标签边框', supportsAlpha: true },
];

function readComputedCssColor(varName: string): string {
  if (typeof window === 'undefined') return '#808080';
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return raw || '#808080';
}

interface ColorControlRowProps {
  label: string;
  value: string;
  modified: boolean;
  supportsAlpha?: boolean;
  onChange: (next: string) => void;
  onReset: () => void;
}

const ColorControlRow: React.FC<ColorControlRowProps> = ({
  label,
  value,
  modified,
  supportsAlpha,
  onChange,
  onReset,
}) => {
  const { hex, alpha } = parseCssColor(value);
  const displayVal = supportsAlpha ? hex : value;
  const [draft, setDraft] = useState(displayVal);

  useEffect(() => {
    setDraft(supportsAlpha ? parseCssColor(value).hex : value);
  }, [value, supportsAlpha]);

  const commitText = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (/^rgba?\(/i.test(trimmed) || /^#[0-9a-fA-F]{8}$/.test(trimmed)) {
      onChange(trimmed);
    } else if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(trimmed)) {
      onChange(supportsAlpha ? formatCssColor(parseCssColor(trimmed).hex, alpha) : trimmed);
    } else {
      setDraft(displayVal);
    }
  };

  return (
    <div className="tl-row">
      <span className={`tl-label ${modified ? 'modified' : ''}`}>{label}</span>
      <div className="tl-controls">
        <label className="tl-swatch-wrap">
          <span className="tl-swatch-preview" style={{ backgroundColor: value }} />
          <input
            type="color"
            className="tl-color-native"
            value={hex}
            aria-label={label}
            onChange={(e) => onChange(formatCssColor(e.target.value, supportsAlpha ? alpha : 1))}
          />
        </label>

        {supportsAlpha && (
          <>
            <input
              type="range"
              className="tl-alpha-slider"
              min={0}
              max={100}
              step={1}
              value={Math.round(alpha * 100)}
              aria-label={`${label}透明度`}
              onChange={(e) => onChange(formatCssColor(hex, Number(e.target.value) / 100))}
            />
            <span className="mono tl-alpha-pct">{Math.round(alpha * 100)}%</span>
          </>
        )}

        <input
          type="text"
          className={`mono tl-text-input ${supportsAlpha ? 'compact' : ''}`}
          value={draft}
          aria-label={`${label}色值`}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commitText(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitText(draft);
              (e.target as HTMLInputElement).blur();
            }
          }}
        />

        <button
          type="button"
          className={`tl-reset-dot ${modified ? 'visible' : ''}`}
          disabled={!modified}
          aria-label={`恢复${label}`}
          onClick={onReset}
        >
          <RotateCcw size={11} />
        </button>
      </div>
    </div>
  );
};

interface FontSelectRowProps {
  label: string;
  value: string;
  placeholder: string;
  fonts: string[];
  onChange: (next: string) => void;
}

const FontSelectRow: React.FC<FontSelectRowProps> = ({
  label,
  value,
  placeholder,
  fonts,
  onChange,
}) => {
  const listId = `tl-fonts-${label}`;
  return (
    <div className="tl-font-row">
      <span className={`tl-label tl-font-label ${value ? 'modified' : ''}`}>{label}</span>
      <div className="tl-font-ctrl">
        <input
          type="text"
          list={listId}
          className="tl-font-input"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        <datalist id={listId}>
          <option value="Inter Variable" />
          {fonts.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        <button
          type="button"
          className={`tl-reset-dot ${value ? 'visible' : ''}`}
          disabled={!value}
          aria-label={`恢复${label}`}
          onClick={() => onChange('')}
        >
          <RotateCcw size={11} />
        </button>
      </div>
    </div>
  );
};

export const ThemeLabPanel: React.FC = () => {
  const {
    themeLabOpen,
    setThemeLabOpen,
    bumpThemeLabRev,
    resolvedTheme,
    settings,
    updateSettings,
    activeSlotId,
    replaySlotId,
    setReplaySlotId,
    showToast,
  } = useAppStore(
    useShallow((s) => ({
      themeLabOpen: s.themeLabOpen,
      setThemeLabOpen: s.setThemeLabOpen,
      bumpThemeLabRev: s.bumpThemeLabRev,
      resolvedTheme: s.resolvedTheme,
      settings: s.settings,
      updateSettings: s.updateSettings,
      activeSlotId: s.activeSlotId,
      replaySlotId: s.replaySlotId,
      setReplaySlotId: s.setReplaySlotId,
      showToast: s.showToast,
    })),
  );

  const [tab, setTab] = useState<LabTab>('ui');
  const [collapsed, setCollapsed] = useState(false);
  const [labState, setLabState] = useState<ThemeLabState>(() => loadThemeLabState());
  const labStateRef = useRef(labState);
  labStateRef.current = labState;
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [fontFilter, setFontFilter] = useState('');
  const [fontTarget, setFontTarget] = useState<'cjkFont' | 'latinFont' | 'numFont'>('cjkFont');
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  // Floating position (docked flush over right sidebar so chart & price axis stay clear)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 324) : 920,
    y: 80,
  }));
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    if (!themeLabOpen || systemFonts.length > 0) return;
    let cancelled = false;
    window.tradingAPI?.listSystemFonts?.().then((list) => {
      if (!cancelled && Array.isArray(list)) {
        setSystemFonts(list);
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [themeLabOpen, systemFonts.length]);

  useEffect(() => {
    if (!themeLabOpen) return;
    const loaded = loadThemeLabState();
    labStateRef.current = loaded;
    setLabState(loaded);
  }, [themeLabOpen]);

  const commit = (next: ThemeLabState) => {
    labStateRef.current = next;
    setLabState(next);
    saveThemeLabState(next);
    applyThemeLabToDocument(next, resolvedTheme);
    bumpThemeLabRev();
  };

  const layer = labState[resolvedTheme];
  const isDark = resolvedTheme === 'dark';

  const setCssToken = (key: string, val: string | null) => {
    const cur = labStateRef.current;
    const curLayer = cur[resolvedTheme];
    const nextCss = { ...curLayer.css };
    if (val === null) delete nextCss[key];
    else nextCss[key] = val;
    commit({
      ...cur,
      [resolvedTheme]: { ...curLayer, css: nextCss },
    });
  };

  const setChartToken = <K extends keyof ThemeLabChartOverrides>(
    key: K,
    val: ThemeLabChartOverrides[K] | undefined,
  ) => {
    const cur = labStateRef.current;
    const curLayer = cur[resolvedTheme];
    const nextChart: ThemeLabChartOverrides = { ...curLayer.chart };
    if (val === undefined) delete nextChart[key];
    else nextChart[key] = val;
    commit({
      ...cur,
      [resolvedTheme]: { ...curLayer, chart: nextChart },
    });
  };

  const setFontField = <K extends keyof ThemeLabFontOverrides>(
    key: K,
    val: ThemeLabFontOverrides[K] | undefined,
  ) => {
    const cur = labStateRef.current;
    const nextFonts: ThemeLabFontOverrides = { ...cur.fonts };
    if (val === undefined || val === '') delete nextFonts[key];
    else nextFonts[key] = val;
    commit({ ...cur, fonts: nextFonts });
  };

  const handleResetTheme = () => {
    const cur = labStateRef.current;
    commit({
      ...cur,
      [resolvedTheme]: { css: {}, chart: {} },
      fonts: {},
    });
    showToast('已恢复默认配色与字体', 'info');
  };

  const handleCopyConfig = async () => {
    const json = buildThemeLabExportJson(labState, {
      activeTheme: resolvedTheme,
      colorScheme: settings.colorScheme,
      accentPreset: settings.accentPreset,
    });
    try {
      await navigator.clipboard.writeText(json);
      showToast('已复制调色配置 JSON', 'success');
    } catch {
      showToast('复制失败', 'error');
    }
  };

  const handleApplyImport = () => {
    const parsed = parseThemeLabImportJson(importText);
    if (!parsed) {
      showToast('JSON 格式无效', 'error');
      return;
    }
    commit(parsed);
    setImportOpen(false);
    setImportText('');
    showToast('已载入调色配置', 'success');
  };

  const startDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = posRef.current.x;
    const origY = posRef.current.y;

    const onMove = (mv: MouseEvent) => {
      const nextX = Math.max(8, Math.min(window.innerWidth - 180, origX + (mv.clientX - startX)));
      const nextY = Math.max(36, Math.min(window.innerHeight - 48, origY + (mv.clientY - startY)));
      setPos({ x: nextX, y: nextY });
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', onUp);
  };

  const chartDefaults = useMemo(() => {
    const { upColor, downColor } = getMarketUpDownColors(settings.colorScheme, isDark);
    return {
      upColor,
      downColor,
      upBorderColor: upColor,
      downBorderColor: downColor,
      upWickColor: upColor,
      downWickColor: downColor,
      noChangeColor: isDark ? '#68686d' : '#8b919e',
      gridColor: isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.06)',
      axisLineColor: isDark ? 'rgba(255, 255, 255, 0.08)' : '#dfe2e8',
      tickTextColor: isDark ? '#707076' : '#6c727e',
      crosshairLineColor: isDark ? '#525258' : '#9ca3af',
      crosshairTextBg: isDark ? '#2c2c30' : '#18181b',
      crosshairTextColor: '#ffffff',
      highColor: isDark ? '#9c9ca0' : '#5a606d',
      lowColor: isDark ? '#9c9ca0' : '#5a606d',
      lastLineColor: upColor,
      lastTagBg: upColor,
      lastTagTextColor: '#ffffff',
      countdownBg: isDark ? '#26262a' : '#2c2e34',
      countdownTextColor: '#ffffff',
      countdownBorderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#cfd4dc',
    };
  }, [settings.colorScheme, isDark]);

  const filteredFonts = useMemo(() => {
    const q = fontFilter.trim().toLowerCase();
    const list = ['Inter Variable', ...systemFonts.filter((f) => f !== 'Inter Variable')];
    if (!q) return list.slice(0, 80);
    return list.filter((f) => f.toLowerCase().includes(q)).slice(0, 80);
  }, [systemFonts, fontFilter]);

  if (!themeLabOpen) return null;

  const isReplayActive = replaySlotId === activeSlotId;
  const countdownMode = layer.chart.countdownMode ?? 'follow';

  return (
    <div
      className={`theme-lab-panel ${collapsed ? 'is-collapsed' : ''}`}
      style={{ left: pos.x, top: pos.y }}
      role="dialog"
      aria-label="实时调色盘"
    >
      <div className="tl-header" onMouseDown={startDrag}>
        <span className="tl-title">
          实时调色盘 · {isDark ? '深色' : '浅色'}
        </span>
        <div className="tl-head-actions">
          <button
            type="button"
            className="tl-head-btn"
            aria-label={isDark ? '切换浅色' : '切换深色'}
            onClick={() => updateSettings({ theme: isDark ? 'light' : 'dark' })}
          >
            {isDark ? <Sun size={13} /> : <Moon size={13} />}
          </button>
          <button
            type="button"
            className="tl-head-btn"
            aria-label={collapsed ? '展开' : '折叠'}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
          <button
            type="button"
            className="tl-head-btn"
            aria-label="关闭"
            onClick={() => setThemeLabOpen(false)}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {!collapsed && (
        <>
          <div className="tl-tabs">
            {(
              [
                { key: 'ui' as LabTab, label: '界面' },
                { key: 'chart' as LabTab, label: 'K线' },
                { key: 'components' as LabTab, label: '组件' },
                { key: 'font' as LabTab, label: '字体' },
              ]
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                className={`tl-tab ${tab === t.key ? 'active' : ''}`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="tl-body">
            {tab === 'ui' && (
              <div className="tl-stack">
                {UI_GROUPS.map((g, gi) => (
                  <div key={g.title} className={`tl-group ${gi === 0 ? 'first' : ''}`}>
                    <div className="tl-group-title">{g.title}</div>
                    {g.items.map((item) => {
                      const val = layer.css[item.key] ?? readComputedCssColor(item.key);
                      return (
                        <ColorControlRow
                          key={item.key}
                          label={item.label}
                          value={val}
                          modified={Boolean(layer.css[item.key])}
                          supportsAlpha={item.supportsAlpha}
                          onChange={(next) => setCssToken(item.key, next)}
                          onReset={() => setCssToken(item.key, null)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {tab === 'chart' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">画布</div>
                  <ColorControlRow
                    label="画布背景"
                    value={layer.css['--chart-bg'] ?? readComputedCssColor('--bg-surface')}
                    modified={Boolean(layer.css['--chart-bg'])}
                    onChange={(next) => setCssToken('--chart-bg', next)}
                    onReset={() => setCssToken('--chart-bg', null)}
                  />
                </div>

                {CHART_GROUPS.map((g) => (
                  <div key={g.title} className="tl-group">
                    <div className="tl-group-title">{g.title}</div>
                    {g.items.map((item) => {
                      const saved = layer.chart[item.key];
                      const fallback =
                        (chartDefaults as Record<string, string>)[item.key] ?? '#808080';
                      const val = typeof saved === 'string' ? saved : fallback;
                      return (
                        <ColorControlRow
                          key={item.key}
                          label={item.label}
                          value={val}
                          modified={typeof saved === 'string'}
                          supportsAlpha={item.supportsAlpha}
                          onChange={(next) => setChartToken(item.key, next as never)}
                          onReset={() => setChartToken(item.key, undefined)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            )}

            {tab === 'components' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">价格轴倒计时框</div>
                  <div className="tl-row">
                    <span className="tl-label">背景模式</span>
                    <div className="dm-seg">
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${countdownMode === 'follow' ? 'active' : ''}`}
                        onClick={() => setChartToken('countdownMode', 'follow')}
                      >
                        跟随最新价
                      </button>
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${countdownMode === 'custom' ? 'active' : ''}`}
                        onClick={() => {
                          const cur = labStateRef.current;
                          const curLayer = cur[resolvedTheme];
                          const nextChart: ThemeLabChartOverrides = {
                            ...curLayer.chart,
                            countdownMode: 'custom',
                            countdownBg: curLayer.chart.countdownBg ?? chartDefaults.countdownBg,
                          };
                          commit({
                            ...cur,
                            [resolvedTheme]: { ...curLayer, chart: nextChart },
                          });
                        }}
                      >
                        自定义
                      </button>
                    </div>
                  </div>

                  {countdownMode === 'custom' && (
                    <>
                      <ColorControlRow
                        label="倒计时背景"
                        value={layer.chart.countdownBg ?? chartDefaults.countdownBg}
                        modified={Boolean(layer.chart.countdownBg)}
                        supportsAlpha
                        onChange={(next) => setChartToken('countdownBg', next)}
                        onReset={() => setChartToken('countdownBg', undefined)}
                      />
                      <ColorControlRow
                        label="倒计时边框"
                        value={
                          layer.chart.countdownBorderColor ?? chartDefaults.countdownBorderColor
                        }
                        modified={Boolean(layer.chart.countdownBorderColor)}
                        supportsAlpha
                        onChange={(next) => setChartToken('countdownBorderColor', next)}
                        onReset={() => setChartToken('countdownBorderColor', undefined)}
                      />
                    </>
                  )}

                  <ColorControlRow
                    label="倒计时文字"
                    value={layer.chart.countdownTextColor ?? chartDefaults.countdownTextColor}
                    modified={Boolean(layer.chart.countdownTextColor)}
                    onChange={(next) => setChartToken('countdownTextColor', next)}
                    onReset={() => setChartToken('countdownTextColor', undefined)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-head">
                    <span className="tl-group-title">回放工具条</span>
                    <button
                      type="button"
                      className={`pill-btn ${isReplayActive ? 'active' : ''}`}
                      style={{ padding: '1px 8px', fontSize: 11 }}
                      onClick={() => setReplaySlotId(isReplayActive ? null : activeSlotId)}
                    >
                      {isReplayActive ? '退出回放' : '预览回放条'}
                    </button>
                  </div>
                  {REPLAY_ITEMS.map((item) => {
                    const fallbackVar =
                      item.key === '--replay-bar-bg'
                        ? '--bg-elevated'
                        : item.key === '--replay-bar-border'
                          ? '--border-strong'
                          : item.key === '--replay-bar-fg'
                            ? '--text-primary'
                            : item.key === '--replay-bar-muted'
                              ? '--text-muted'
                              : '--accent';
                    const val = layer.css[item.key] ?? readComputedCssColor(fallbackVar);
                    return (
                      <ColorControlRow
                        key={item.key}
                        label={item.label}
                        value={val}
                        modified={Boolean(layer.css[item.key])}
                        supportsAlpha={item.supportsAlpha}
                        onChange={(next) => setCssToken(item.key, next)}
                        onReset={() => setCssToken(item.key, null)}
                      />
                    );
                  })}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">价格轴极值标签</div>
                  {EXTREME_TAG_ITEMS.map((item) => {
                    const fallbackVar =
                      item.key === '--extreme-tag-bg'
                        ? '--bg-surface'
                        : item.key === '--extreme-tag-color'
                          ? '--text-secondary'
                          : '--border-subtle';
                    const val = layer.css[item.key] ?? readComputedCssColor(fallbackVar);
                    return (
                      <ColorControlRow
                        key={item.key}
                        label={item.label}
                        value={val}
                        modified={Boolean(layer.css[item.key])}
                        supportsAlpha={item.supportsAlpha}
                        onChange={(next) => setCssToken(item.key, next)}
                        onReset={() => setCssToken(item.key, null)}
                      />
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'font' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">字号</div>
                  <div className="tl-row">
                    <span className="tl-label">界面正文</span>
                    <div className="dm-seg">
                      {[12, 12.5, 13, 14].map((sz) => {
                        const baseDefault =
                          settings.uiScale === 90 ? 12 : settings.uiScale === 110 ? 13 : 12.5;
                        const activeSize = labState.fonts.uiFontSize ?? baseDefault;
                        return (
                          <button
                            key={sz}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${activeSize === sz ? 'active' : ''}`}
                            onClick={() =>
                              setFontField('uiFontSize', sz === baseDefault ? undefined : sz)
                            }
                          >
                            {sz}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="tl-row">
                    <span className="tl-label">K线刻度</span>
                    <div className="dm-seg">
                      {[11, 12, 13, 14].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className={`dm-seg-btn tl-seg-text mono ${(labState.fonts.axisTextSize ?? 11) === sz ? 'active' : ''}`}
                          onClick={() => setFontField('axisTextSize', sz === 11 ? undefined : sz)}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">当前字体</div>
                  <FontSelectRow
                    label="中文字体"
                    value={labState.fonts.cjkFont ?? ''}
                    placeholder="默认 MiSans / 微软雅黑"
                    fonts={systemFonts}
                    onChange={(v) => setFontField('cjkFont', v || undefined)}
                  />
                  <FontSelectRow
                    label="英文字体"
                    value={labState.fonts.latinFont ?? ''}
                    placeholder="默认 Inter Variable"
                    fonts={systemFonts}
                    onChange={(v) => setFontField('latinFont', v || undefined)}
                  />
                  <FontSelectRow
                    label="数字 / K线"
                    value={labState.fonts.numFont ?? ''}
                    placeholder="跟随界面字体"
                    fonts={systemFonts}
                    onChange={(v) => setFontField('numFont', v || undefined)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-head">
                    <span className="tl-group-title">本机字体预览</span>
                    <div className="dm-seg">
                      {(
                        [
                          { k: 'cjkFont' as const, l: '中文' },
                          { k: 'latinFont' as const, l: '英文' },
                          { k: 'numFont' as const, l: '数字' },
                        ]
                      ).map((opt) => (
                        <button
                          key={opt.k}
                          type="button"
                          className={`dm-seg-btn tl-seg-text ${fontTarget === opt.k ? 'active' : ''}`}
                          onClick={() => setFontTarget(opt.k)}
                        >
                          {opt.l}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    className="tl-font-search"
                    value={fontFilter}
                    placeholder="搜索本机已安装字体..."
                    onChange={(e) => setFontFilter(e.target.value)}
                  />
                  <div className="tl-font-list">
                    {filteredFonts.map((fname) => {
                      const active = labState.fonts[fontTarget] === fname;
                      return (
                        <button
                          key={fname}
                          type="button"
                          className={`tl-font-item ${active ? 'active' : ''}`}
                          style={{ fontFamily: `'${fname}', var(--font-sans)` }}
                          onClick={() =>
                            setFontField(fontTarget, active ? undefined : fname)
                          }
                        >
                          <span className="tl-font-item-name">{fname}</span>
                          <span className="tl-font-item-sample">茅台 26,966.39</span>
                        </button>
                      );
                    })}
                    {filteredFonts.length === 0 && (
                      <div className="tl-font-empty">无匹配字体</div>
                    )}
                  </div>
                </div>

                <div className="tl-specimen">
                  <div>贵州茅台 600519 · NVDA</div>
                  <div className="mono tl-specimen-num">26,966.39 +284.48 (+1.07%)</div>
                </div>
              </div>
            )}

            {importOpen && (
              <div className="tl-import-box">
                <textarea
                  className="mono tl-import-area"
                  rows={4}
                  value={importText}
                  placeholder="粘贴之前导出的 JSON 配置..."
                  onChange={(e) => setImportText(e.target.value)}
                />
                <div className="tl-import-actions">
                  <button
                    type="button"
                    className="pill-btn"
                    style={{ fontSize: 11, padding: '2px 8px' }}
                    onClick={() => {
                      setImportOpen(false);
                      setImportText('');
                    }}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="tb-btn tb-btn-primary"
                    style={{ height: 24, padding: '0 10px', fontSize: 11 }}
                    onClick={handleApplyImport}
                  >
                    应用
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="tl-footer">
            <div className="tl-footer-left">
              <button
                type="button"
                className="pill-btn"
                style={{ fontSize: 11, padding: '3px 8px' }}
                onClick={handleResetTheme}
              >
                还原
              </button>
              <button
                type="button"
                className={`pill-btn ${importOpen ? 'active' : ''}`}
                style={{ fontSize: 11, padding: '3px 8px' }}
                onClick={() => setImportOpen((o) => !o)}
              >
                导入
              </button>
            </div>
            <button
              type="button"
              className="tb-btn tb-btn-primary"
              style={{ height: 26, padding: '0 10px', fontSize: 12 }}
              onClick={() => void handleCopyConfig()}
            >
              复制配置
            </button>
          </div>
        </>
      )}
    </div>
  );
};
