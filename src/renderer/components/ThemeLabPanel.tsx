import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronDown,
  ChevronUp,
  Crosshair,
  Moon,
  RotateCcw,
  Sun,
  X,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import type { SystemFontInfo } from '../../shared/types.js';
import { useAppStore } from '../store/useAppStore.js';
import {
  applyThemeLabToDocument,
  buildFontStacks,
  buildSingleFontStack,
  buildThemeLabExportJson,
  formatCssColor,
  loadThemeLabState,
  parseCssColor,
  parseThemeLabImportJson,
  quoteFontName,
  saveThemeLabState,
  type FontWeightPreset,
  type ThemeLabChartOverrides,
  type ThemeLabFontOverrides,
  type ThemeLabState,
} from '../utils/themeLab.js';
import {
  buildCssRuleIndex,
  inspectElementForThemeLab,
  type CssRuleIndex,
  type InspectorTargetItem,
  type ThemeInspectResult,
} from '../utils/themeInspector.js';
import { DEFAULT_TICK_TEXT_COLOR, getMarketUpDownColors } from '../engine/klineAdapter.js';
import { APP_FONT_STACK } from '../../shared/defaults.js';

type LabTab = 'ui' | 'chart' | 'axes' | 'components' | 'company' | 'font';

type FontSlotKey =
  | 'cjkFont'
  | 'latinFont'
  | 'numFont'
  | 'yAxisFont'
  | 'lastPriceFont'
  | 'countdownFont'
  | 'xAxisFont'
  | 'crosshairPriceFont'
  | 'crosshairTimeFont'
  | 'highLowFont'
  | 'extremeTagFont'
  | 'statusbarFont'
  | 'replayBarFont'
  | 'hudFont'
  | 'fundFont'
  | 'fundNumFont';

interface FontSlotDef {
  key: FontSlotKey;
  label: string;
  shortLabel: string;
  placeholder: string;
  preferCjk?: boolean;
  sampleKind: 'cjk' | 'latin' | 'price' | 'countdown' | 'time';
}

const FONT_SLOTS: FontSlotDef[] = [
  { key: 'cjkFont', label: '界面中文', shortLabel: '中文', placeholder: '默认 MiSans / 微软雅黑', preferCjk: true, sampleKind: 'cjk' },
  { key: 'latinFont', label: '界面英文', shortLabel: '英文', placeholder: '默认 Inter Variable', sampleKind: 'latin' },
  { key: 'numFont', label: '数字 / 全局', shortLabel: '数字', placeholder: '跟随界面字体', sampleKind: 'price' },
  { key: 'yAxisFont', label: '价格轴刻度', shortLabel: '价格轴', placeholder: '跟随数字字体', sampleKind: 'price' },
  { key: 'lastPriceFont', label: '最新价框', shortLabel: '最新价', placeholder: '跟随价格轴', sampleKind: 'price' },
  { key: 'countdownFont', label: '倒计时框', shortLabel: '倒计时', placeholder: '跟随最新价', sampleKind: 'countdown' },
  { key: 'xAxisFont', label: '时间轴刻度', shortLabel: '时间轴', placeholder: '跟随数字字体', sampleKind: 'time' },
  { key: 'crosshairPriceFont', label: '十字价格标', shortLabel: '十字价', placeholder: '跟随价格轴', sampleKind: 'price' },
  { key: 'crosshairTimeFont', label: '十字时间标', shortLabel: '十字时', placeholder: '跟随时间轴', sampleKind: 'time' },
  { key: 'highLowFont', label: '高低点标注', shortLabel: '高低点', placeholder: '跟随价格轴', sampleKind: 'price' },
  { key: 'extremeTagFont', label: '极值标签框', shortLabel: '极值框', placeholder: '跟随数字字体', sampleKind: 'price' },
  { key: 'statusbarFont', label: '底部状态栏', shortLabel: '状态栏', placeholder: '跟随界面字体', sampleKind: 'time' },
  { key: 'hudFont', label: '图表读数栏', shortLabel: 'HUD', placeholder: '跟随数字字体', sampleKind: 'price' },
  { key: 'replayBarFont', label: '回放工具条', shortLabel: '回放条', placeholder: '跟随界面字体', preferCjk: true, sampleKind: 'cjk' },
  { key: 'fundFont', label: '公司正文', shortLabel: '公司文', placeholder: '跟随界面字体', preferCjk: true, sampleKind: 'cjk' },
  { key: 'fundNumFont', label: '公司数字', shortLabel: '公司数', placeholder: '跟随数字字体', sampleKind: 'price' },
];

const PREFERRED_CJK_FAMILIES = [
  'MiSans',
  'HarmonyOS Sans SC',
  'PingFang SC',
  'Alibaba PuHuiTi',
  'Noto Sans SC',
  'Sarasa UI SC',
  'Sarasa Mono Slab SC',
  'Microsoft YaHei UI',
  'Microsoft YaHei',
  'DengXian',
  'Noto Serif SC',
  'Source Han Serif SC',
];

const PREFERRED_NUM_FAMILIES = [
  'Inter Variable',
  'MiSans',
  'Segoe UI Variable Text',
  'Segoe UI',
  'Cascadia Mono',
  'Cascadia Code',
  'Consolas',
  'Sarasa Mono Slab SC',
  'Sarasa UI SC',
  'Anthropic Mono Web',
  'Ubuntu Mono',
  'Alibaba PuHuiTi',
  'Noto Sans SC',
  'Arial',
  'Bahnschrift',
];

interface CssTokenDef {
  key: string;
  label: string;
  fallbackVar?: string;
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
      { key: '--bg-subtle', label: '轻底块', supportsAlpha: true },
      { key: '--bg-hover', label: '悬停底色', supportsAlpha: true },
      { key: '--bg-active-row', label: '选中行底色', supportsAlpha: true },
      { key: '--bg-footer', label: '底部操作栏', supportsAlpha: true },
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
      { key: '--border-row', label: '行分割线', supportsAlpha: true },
      { key: '--border-strong', label: '强边框', supportsAlpha: true },
      { key: '--scrollbar-thumb', label: '滚动条', supportsAlpha: true },
      { key: '--accent', label: '强调色' },
      { key: '--accent-fg', label: '强调按钮字' },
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

const CANDLE_BODY_ITEMS: ChartTokenDef[] = [
  { key: 'upColor', label: '阳线实体' },
  { key: 'upBorderColor', label: '阳线边框' },
  { key: 'upWickColor', label: '阳线影线' },
  { key: 'downColor', label: '阴线实体' },
  { key: 'downBorderColor', label: '阴线边框' },
  { key: 'downWickColor', label: '阴线影线' },
  { key: 'noChangeColor', label: '平盘色' },
];

const REPLAY_ITEMS: CssTokenDef[] = [
  { key: '--replay-bar-bg', label: '工具条背景', fallbackVar: '--bg-elevated' },
  { key: '--replay-bar-border', label: '工具条边框', fallbackVar: '--border-strong', supportsAlpha: true },
  { key: '--replay-bar-fg', label: '主文字与图标', fallbackVar: '--text-primary' },
  { key: '--replay-bar-muted', label: '进度弱文字', fallbackVar: '--text-muted' },
  { key: '--replay-cursor-color', label: '选点竖线', fallbackVar: '--accent' },
];

const EXTREME_TAG_ITEMS: CssTokenDef[] = [
  { key: '--extreme-tag-bg', label: '标签背景', fallbackVar: '--bg-surface' },
  { key: '--extreme-tag-color', label: '标签文字', fallbackVar: '--text-secondary' },
  { key: '--extreme-tag-border', label: '标签边框', fallbackVar: '--border-subtle', supportsAlpha: true },
];

const STATUSBAR_ITEMS: CssTokenDef[] = [
  { key: '--statusbar-bg', label: '底栏背景', fallbackVar: '--bg-surface' },
  { key: '--statusbar-border', label: '顶部分割线', fallbackVar: '--border-subtle', supportsAlpha: true },
  { key: '--statusbar-fg', label: '文字颜色', fallbackVar: '--text-secondary' },
  { key: '--statusbar-active-bg', label: '激活底色', fallbackVar: '--accent-soft', supportsAlpha: true },
  { key: '--statusbar-active-fg', label: '激活文字', fallbackVar: '--accent-text' },
];

const HUD_OVERLAY_ITEMS: CssTokenDef[] = [
  { key: '--tooltip-bg', label: '悬停数据卡底', fallbackVar: '--bg-elevated', supportsAlpha: true },
  { key: '--tooltip-border', label: '悬停卡边框', fallbackVar: '--border-strong', supportsAlpha: true },
  { key: '--watermark-color', label: '画布水印字', fallbackVar: '--text-primary' },
];

const COMPANY_SURFACE_ITEMS: CssTokenDef[] = [
  { key: '--fund-drawer-bg', label: '完整面板底色', fallbackVar: '--bg-shell' },
  { key: '--fund-card-bg', label: '卡片底色', fallbackVar: '--bg-surface' },
  { key: '--fund-card-hover-bg', label: '卡片悬停底', fallbackVar: '--bg-surface-2' },
  { key: '--fund-card-border', label: '卡片边框', fallbackVar: '--border-subtle', supportsAlpha: true },
  { key: '--bento-spotlight', label: '悬停高光', fallbackVar: '--bento-spotlight', supportsAlpha: true },
];

const COMPANY_ACCENT_ITEMS: CssTokenDef[] = [
  { key: '--market-blue', label: '指标曲线主色', fallbackVar: '--market-blue' },
  { key: '--amber', label: '预测 / 分红色', fallbackVar: '--amber' },
];

const COMPANY_SEG_ITEMS: CssTokenDef[] = [
  { key: '--seg-0', label: '营收 / 业务 1' },
  { key: '--seg-1', label: '业务 2' },
  { key: '--seg-2', label: '业务 3' },
  { key: '--seg-3', label: '净利 / 业务 4' },
  { key: '--seg-4', label: '业务 5' },
  { key: '--seg-5', label: '业务 6' },
  { key: '--seg-6', label: '业务 7' },
  { key: '--seg-7', label: '其他业务' },
];

const WEIGHT_OPTIONS: Array<{ val: FontWeightPreset; label: string }> = [
  { val: 'normal', label: '常规' },
  { val: '500', label: '中等' },
  { val: '600', label: '加粗' },
];

function readComputedCssColor(varName: string): string {
  if (typeof window === 'undefined') return '#808080';
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return raw || '#808080';
}

function normalizeSystemFonts(raw: unknown): SystemFontInfo[] {
  if (!Array.isArray(raw)) return [];
  const out: SystemFontInfo[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const f = item.trim();
      if (f && !seen.has(f)) {
        seen.add(f);
        out.push({ family: f, displayName: f, hasCjk: /[\u4e00-\u9fff]/.test(f) });
      }
    } else if (item && typeof item === 'object') {
      const obj = item as Partial<SystemFontInfo>;
      const f = typeof obj.family === 'string' ? obj.family.trim() : '';
      if (f && !seen.has(f)) {
        seen.add(f);
        const dn = typeof obj.displayName === 'string' && obj.displayName.trim() ? obj.displayName.trim() : f;
        out.push({ family: f, displayName: dn, hasCjk: Boolean(obj.hasCjk) });
      }
    }
  }
  return out;
}

interface ColorControlRowProps {
  label: string;
  value: string;
  modified: boolean;
  supportsAlpha?: boolean;
  rowKey?: string;
  highlighted?: boolean;
  onChange: (next: string) => void;
  onReset: () => void;
}

const ColorControlRow: React.FC<ColorControlRowProps> = ({
  label,
  value,
  modified,
  supportsAlpha,
  rowKey,
  highlighted,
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
    <div
      className={`tl-row ${highlighted ? 'is-inspect-hit' : ''}`}
      data-tl-key={rowKey}
    >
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
          onBlur={(e) => commitText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitText(e.currentTarget.value);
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

interface InlineTypographyRowProps {
  label?: string;
  sizeLabel?: string;
  sizeRowKey?: string;
  highlightedKeys?: Set<string>;
  fontValue?: string;
  sizeValue?: number;
  defaultSize?: number;
  sizeOptions?: number[];
  weightValue?: FontWeightPreset;
  showWeight?: boolean;
  fonts: SystemFontInfo[];
  preferCjk?: boolean;
  onFontChange: (next: string | undefined) => void;
  onSizeChange?: (next: number | undefined) => void;
  onWeightChange?: (next: FontWeightPreset | undefined) => void;
  onJumpToBrowser: () => void;
}

const InlineTypographyRow: React.FC<InlineTypographyRowProps> = ({
  label = '字体',
  sizeLabel = '字号',
  sizeRowKey,
  highlightedKeys,
  fontValue,
  sizeValue,
  defaultSize = 11,
  sizeOptions = [10, 11, 12, 13, 14],
  weightValue,
  showWeight = true,
  fonts,
  preferCjk = false,
  onFontChange,
  onSizeChange,
  onWeightChange,
  onJumpToBrowser,
}) => {
  const quickFonts = useMemo(() => {
    const map = new Map(fonts.map((f) => [f.family, f]));
    const preferred = preferCjk ? PREFERRED_CJK_FAMILIES : PREFERRED_NUM_FAMILIES;
    const top: SystemFontInfo[] = [];
    const seen = new Set<string>();
    if (!preferCjk) {
      top.push({ family: 'Inter Variable', displayName: 'Inter Variable', hasCjk: false });
      seen.add('Inter Variable');
    }
    for (const fam of preferred) {
      const hit = map.get(fam);
      if (hit && !seen.has(hit.family)) {
        top.push(hit);
        seen.add(hit.family);
      }
    }
    for (const f of fonts) {
      if (preferCjk && !f.hasCjk) continue;
      if (!seen.has(f.family)) {
        top.push(f);
        seen.add(f.family);
      }
    }
    if (fontValue && !seen.has(fontValue)) {
      top.unshift({ family: fontValue, displayName: fontValue, hasCjk: false });
    }
    return top;
  }, [fonts, preferCjk, fontValue]);

  const effectiveSize = sizeValue ?? defaultSize;
  const effectiveWeight = weightValue ?? 'normal';

  return (
    <>
      <div className="tl-row">
        <span className={`tl-label ${fontValue ? 'modified' : ''}`}>{label}</span>
        <div className="tl-inline-font-ctrl">
          <select
            className="tl-select"
            value={fontValue ?? ''}
            aria-label={label}
            onChange={(e) => onFontChange(e.target.value || undefined)}
          >
            <option value="">跟随默认</option>
            {quickFonts.map((f) => (
              <option key={f.family} value={f.family}>
                {f.displayName !== f.family ? `${f.displayName} (${f.family})` : f.family}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="tl-mini-btn"
            onClick={onJumpToBrowser}
          >
            预览
          </button>
          <button
            type="button"
            className={`tl-reset-dot ${fontValue ? 'visible' : ''}`}
            disabled={!fontValue}
            aria-label={`恢复${label}`}
            onClick={() => onFontChange(undefined)}
          >
            <RotateCcw size={11} />
          </button>
        </div>
      </div>

      {onSizeChange && (
        <div
          className={`tl-row ${sizeRowKey && highlightedKeys?.has(sizeRowKey) ? 'is-inspect-hit' : ''}`}
          data-tl-key={sizeRowKey}
        >
          <span className={`tl-label ${sizeValue !== undefined ? 'modified' : ''}`}>{sizeLabel}</span>
          <div className="tl-controls">
            <div className="dm-seg">
              {sizeOptions.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={`dm-seg-btn tl-seg-text mono ${effectiveSize === sz ? 'active' : ''}`}
                  onClick={() => onSizeChange(sz === defaultSize ? undefined : sz)}
                >
                  {sz}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`tl-reset-dot ${sizeValue !== undefined ? 'visible' : ''}`}
              disabled={sizeValue === undefined}
              aria-label="恢复字号"
              onClick={() => onSizeChange(undefined)}
            >
              <RotateCcw size={11} />
            </button>
          </div>
        </div>
      )}

      {showWeight && onWeightChange && (
        <div className="tl-row">
          <span className={`tl-label ${weightValue ? 'modified' : ''}`}>字重</span>
          <div className="tl-controls">
            <div className="dm-seg">
              {WEIGHT_OPTIONS.map((w) => (
                <button
                  key={w.val}
                  type="button"
                  className={`dm-seg-btn tl-seg-text ${effectiveWeight === w.val ? 'active' : ''}`}
                  onClick={() => onWeightChange(w.val === 'normal' ? undefined : w.val)}
                >
                  {w.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`tl-reset-dot ${weightValue ? 'visible' : ''}`}
              disabled={!weightValue}
              aria-label="恢复字重"
              onClick={() => onWeightChange(undefined)}
            >
              <RotateCcw size={11} />
            </button>
          </div>
        </div>
      )}
    </>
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
    sidebarTab,
    setSidebarTab,
    fundamentalsDrawerOpen,
    setFundamentalsDrawerOpen,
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
      sidebarTab: s.sidebarTab,
      setSidebarTab: s.setSidebarTab,
      fundamentalsDrawerOpen: s.fundamentalsDrawerOpen,
      setFundamentalsDrawerOpen: s.setFundamentalsDrawerOpen,
      showToast: s.showToast,
    })),
  );

  const [tab, setTab] = useState<LabTab>('ui');
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [labState, setLabState] = useState<ThemeLabState>(() => loadThemeLabState());
  const labStateRef = useRef(labState);
  labStateRef.current = labState;
  const [systemFonts, setSystemFonts] = useState<SystemFontInfo[]>([]);
  const [fontFilter, setFontFilter] = useState('');
  const [fontTarget, setFontTarget] = useState<FontSlotKey>('cjkFont');
  const [cjkOnly, setCjkOnly] = useState(true);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [picking, setPicking] = useState(false);
  const [hoverInspect, setHoverInspect] = useState<{
    result: ThemeInspectResult;
    x: number;
    y: number;
  } | null>(null);
  const [pickedResult, setPickedResult] = useState<ThemeInspectResult | null>(null);
  const [highlightedKeys, setHighlightedKeys] = useState<Set<string>>(() => new Set());
  const [pendingScrollKey, setPendingScrollKey] = useState<string | null>(null);
  const ruleIndexRef = useRef<CssRuleIndex | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const skipTabScrollResetRef = useRef(false);

  // Floating position (docked neatly near right edge so chart & Y-axis stay visible)
  const [pos, setPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== 'undefined' ? Math.max(16, window.innerWidth - 384) : 880,
    y: 76,
  }));
  const posRef = useRef(pos);
  posRef.current = pos;

  useEffect(() => {
    if (!themeLabOpen || systemFonts.length > 0) return;
    let cancelled = false;
    window.tradingAPI?.listSystemFonts?.().then((list) => {
      if (!cancelled) {
        setSystemFonts(normalizeSystemFonts(list));
      }
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [themeLabOpen, systemFonts.length]);

  useEffect(() => {
    if (!themeLabOpen) {
      setPicking(false);
      setHoverInspect(null);
      return;
    }
    const loaded = loadThemeLabState();
    labStateRef.current = loaded;
    setLabState(loaded);
  }, [themeLabOpen]);

  // Settings → K 线颜色 writes the same state; pick up external commits while open.
  const themeLabRev = useAppStore((s) => s.themeLabRev);
  useEffect(() => {
    if (!themeLabOpen) return;
    const latest = loadThemeLabState();
    if (latest !== labStateRef.current) {
      labStateRef.current = latest;
      setLabState(latest);
    }
  }, [themeLabRev, themeLabOpen]);

  useEffect(() => {
    if (skipTabScrollResetRef.current) {
      skipTabScrollResetRef.current = false;
      return;
    }
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [tab]);

  const flashHighlightKeys = useCallback((keys: string[]) => {
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setHighlightedKeys(new Set(keys));
    if (keys.length > 0) {
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedKeys(new Set());
        highlightTimerRef.current = null;
      }, 2800);
    }
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingScrollKey || collapsed) return;
    const rafId = window.requestAnimationFrame(() => {
      const body = bodyRef.current;
      if (!body) return;
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
          ? CSS.escape(pendingScrollKey)
          : pendingScrollKey.replace(/"/g, '\\"');
      const targetEl = body.querySelector(`[data-tl-key="${escaped}"]`);
      if (targetEl instanceof HTMLElement) {
        targetEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      setPendingScrollKey(null);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pendingScrollKey, tab, collapsed]);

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

  const selectFontSlot = useCallback((slotKey: FontSlotKey, jumpToTab = false) => {
    const def = FONT_SLOTS.find((s) => s.key === slotKey);
    setFontTarget(slotKey);
    setCjkOnly(Boolean(def?.preferCjk));
    setFontFilter('');
    if (jumpToTab) setTab('font');
  }, []);

  const applyInspectResult = useCallback(
    (result: ThemeInspectResult) => {
      setPicking(false);
      setHoverInspect(null);
      setCollapsed(false);
      setPickedResult(result);

      const keysToHighlight = result.items
        .map((i) => i.rowKey)
        .filter((k): k is string => Boolean(k));
      flashHighlightKeys(keysToHighlight);

      if (result.primaryFontSlot) {
        selectFontSlot(result.primaryFontSlot, false);
      }
      if (result.primaryRowKey) {
        skipTabScrollResetRef.current = true;
        setPendingScrollKey(result.primaryRowKey);
      }
      setTab(result.primaryTab);
    },
    [flashHighlightKeys, selectFontSlot],
  );

  const jumpToInspectItem = useCallback(
    (item: InspectorTargetItem) => {
      setCollapsed(false);
      if (item.kind === 'font' && item.fontSlot) {
        selectFontSlot(item.fontSlot, true);
        flashHighlightKeys([`font:${item.fontSlot}`]);
        return;
      }
      if (item.rowKey) {
        skipTabScrollResetRef.current = true;
        setPendingScrollKey(item.rowKey);
        flashHighlightKeys([item.rowKey]);
      }
      setTab(item.tab);
    },
    [flashHighlightKeys, selectFontSlot],
  );

  useEffect(() => {
    if (!picking) {
      document.body.classList.remove('tl-picking-active');
      return;
    }

    ruleIndexRef.current = buildCssRuleIndex();
    document.body.classList.add('tl-picking-active');

    let rafId = 0;
    let lastClientX = 0;
    let lastClientY = 0;

    const inspectAt = (x: number, y: number): ThemeInspectResult | null => {
      const idx = ruleIndexRef.current;
      if (!idx) return null;
      const target = document.elementFromPoint(x, y);
      return inspectElementForThemeLab(target, x, y, idx);
    };

    const onMouseMove = (e: MouseEvent) => {
      lastClientX = e.clientX;
      lastClientY = e.clientY;
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        const result = inspectAt(lastClientX, lastClientY);
        setHoverInspect(result ? { result, x: lastClientX, y: lastClientY } : null);
      });
    };

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('.theme-lab-panel')) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onClick = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (target?.closest('.theme-lab-panel')) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const result = inspectAt(e.clientX, e.clientY);
      if (result) {
        applyInspectResult(result);
      } else {
        setPicking(false);
        setHoverInspect(null);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setPicking(false);
      setHoverInspect(null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPicking(false);
        setHoverInspect(null);
      }
    };

    window.addEventListener('mousemove', onMouseMove, true);
    window.addEventListener('mousedown', onMouseDown, true);
    window.addEventListener('click', onClick, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      document.body.classList.remove('tl-picking-active');
      window.removeEventListener('mousemove', onMouseMove, true);
      window.removeEventListener('mousedown', onMouseDown, true);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [picking, applyInspectResult]);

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
    const axisLine = isDark ? 'rgba(255, 255, 255, 0.08)' : '#dfe2e8';
    const tickLine = isDark ? 'rgba(255, 255, 255, 0.09)' : '#cfd4dc';
    const tickText = DEFAULT_TICK_TEXT_COLOR[isDark ? 'dark' : 'light'];
    const crossBg = isDark ? '#2c2c30' : '#18181b';
    return {
      upColor,
      downColor,
      upBorderColor: upColor,
      downBorderColor: downColor,
      upWickColor: upColor,
      downWickColor: downColor,
      noChangeColor: isDark ? '#68686d' : '#8b919e',
      gridColor: isDark ? 'rgba(255, 255, 255, 0.045)' : 'rgba(15, 23, 42, 0.06)',
      separatorColor: axisLine,
      lineColor: isDark ? '#d4d4d8' : '#18181b',
      areaVwapColor: isDark ? 'rgba(245, 180, 65, 0.85)' : 'rgba(217, 119, 6, 0.85)',
      areaBaselineColor: isDark ? 'rgba(161, 161, 170, 0.42)' : 'rgba(100, 116, 139, 0.42)',
      axisLineColor: axisLine,
      tickTextColor: tickText,
      yAxisLineColor: axisLine,
      yAxisTickLineColor: tickLine,
      yAxisTickTextColor: tickText,
      xAxisLineColor: axisLine,
      xAxisTickLineColor: tickLine,
      xAxisTickTextColor: tickText,
      crosshairLineColor: isDark ? '#525258' : '#9ca3af',
      crosshairPriceBg: crossBg,
      crosshairPriceColor: '#ffffff',
      crosshairTimeBg: crossBg,
      crosshairTimeColor: '#ffffff',
      overlayTagBg: crossBg,
      overlayTagColor: '#ffffff',
      highColor: isDark ? '#9c9ca0' : '#5a606d',
      lowColor: isDark ? '#9c9ca0' : '#5a606d',
      lastLineColor: upColor,
      lastTagBg: upColor,
      lastTagTextColor: '#ffffff',
      lastTagBorderColor: isDark ? 'rgba(255, 255, 255, 0.2)' : 'rgba(15, 23, 42, 0.18)',
      countdownBg: isDark ? '#26262a' : '#2c2e34',
      countdownTextColor: '#ffffff',
      countdownBorderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : '#cfd4dc',
    };
  }, [settings.colorScheme, isDark]);

  const activeSlotDef = useMemo(
    () => FONT_SLOTS.find((s) => s.key === fontTarget) ?? FONT_SLOTS[0],
    [fontTarget],
  );

  const fontDisplayMap = useMemo(() => {
    const map = new Map<string, string>();
    map.set('Inter Variable', 'Inter Variable');
    for (const f of systemFonts) {
      map.set(f.family, f.displayName);
    }
    return map;
  }, [systemFonts]);

  const filteredFonts = useMemo(() => {
    const q = fontFilter.trim().toLowerCase();
    const baseList: SystemFontInfo[] = [
      { family: 'Inter Variable', displayName: 'Inter Variable', hasCjk: false },
      ...systemFonts.filter((f) => f.family !== 'Inter Variable'),
    ];
    const filtered = baseList.filter((f) => {
      if (cjkOnly && !f.hasCjk) return false;
      if (!q) return true;
      return (
        f.family.toLowerCase().includes(q) ||
        f.displayName.toLowerCase().includes(q)
      );
    });

    const preferredOrder = activeSlotDef.preferCjk
      ? PREFERRED_CJK_FAMILIES
      : PREFERRED_NUM_FAMILIES;
    const rankOf = (family: string) => {
      const idx = preferredOrder.indexOf(family);
      return idx === -1 ? 999 : idx;
    };

    return filtered.sort((a, b) => {
      const ra = rankOf(a.family);
      const rb = rankOf(b.family);
      if (ra !== rb) return ra - rb;
      if (activeSlotDef.preferCjk && a.hasCjk !== b.hasCjk) {
        return a.hasCjk ? -1 : 1;
      }
      return a.displayName.localeCompare(b.displayName, 'zh-CN');
    });
  }, [systemFonts, fontFilter, cjkOnly, activeSlotDef.preferCjk]);

  const specimenStyles = useMemo(() => {
    const stacks = buildFontStacks(labState.fonts);
    const baseMono = stacks.mono ?? APP_FONT_STACK.num;
    const globalAxisSize = labState.fonts.axisTextSize ?? 11;
    const yFont = buildSingleFontStack(labState.fonts.yAxisFont, baseMono) ?? baseMono;
    const lastFont = buildSingleFontStack(labState.fonts.lastPriceFont, yFont) ?? yFont;
    const cdFont = buildSingleFontStack(labState.fonts.countdownFont, lastFont) ?? lastFont;
    const xFont = buildSingleFontStack(labState.fonts.xAxisFont, baseMono) ?? baseMono;
    const crossTimeFont = buildSingleFontStack(labState.fonts.crosshairTimeFont, xFont) ?? xFont;

    const lastBg =
      layer.chart.lastTagMode === 'custom' && layer.chart.lastTagBg
        ? layer.chart.lastTagBg
        : (layer.chart.upColor ?? layer.css['--up-color'] ?? chartDefaults.upColor);
    const cdBg =
      layer.chart.countdownMode === 'custom' && layer.chart.countdownBg
        ? layer.chart.countdownBg
        : lastBg;
    const cdGap = layer.chart.countdownGap ?? 0;
    const lastR = layer.chart.lastTagRadius ?? 3;
    const cdR = layer.chart.countdownRadius ?? lastR;

    return {
      yFont,
      ySize: labState.fonts.yAxisSize ?? globalAxisSize,
      yWeight: labState.fonts.yAxisWeight ?? 'normal',
      yColor: layer.chart.yAxisTickTextColor ?? layer.chart.tickTextColor ?? chartDefaults.yAxisTickTextColor,
      lastFont,
      lastSize: labState.fonts.lastPriceSize ?? labState.fonts.yAxisSize ?? globalAxisSize,
      lastWeight: labState.fonts.lastPriceWeight ?? 'normal',
      lastBg,
      lastColor: layer.chart.lastTagTextColor ?? chartDefaults.lastTagTextColor,
      lastRadius: cdGap === 0 ? `${lastR}px ${lastR}px 0 0` : `${lastR}px`,
      cdFont,
      cdSize: labState.fonts.countdownSize ?? labState.fonts.lastPriceSize ?? globalAxisSize,
      cdWeight: labState.fonts.countdownWeight ?? 'normal',
      cdBg,
      cdColor: layer.chart.countdownTextColor ?? chartDefaults.countdownTextColor,
      cdBorder:
        layer.chart.countdownMode === 'custom' && layer.chart.countdownBorderColor
          ? `1px solid ${layer.chart.countdownBorderColor}`
          : 'none',
      cdGap,
      cdRadius: cdGap === 0 ? `0 0 ${cdR}px ${cdR}px` : `${cdR}px`,
      xFont,
      xSize: labState.fonts.xAxisSize ?? globalAxisSize,
      xWeight: labState.fonts.xAxisWeight ?? 'normal',
      xColor: layer.chart.xAxisTickTextColor ?? layer.chart.tickTextColor ?? chartDefaults.xAxisTickTextColor,
      crossTimeFont,
      crossTimeSize: labState.fonts.crosshairTimeSize ?? labState.fonts.xAxisSize ?? globalAxisSize,
      crossTimeWeight: labState.fonts.crosshairTimeWeight ?? 'normal',
      crossTimeBg: layer.chart.crosshairTimeBg ?? layer.chart.crosshairTextBg ?? chartDefaults.crosshairTimeBg,
      crossTimeColor: layer.chart.crosshairTimeColor ?? layer.chart.crosshairTextColor ?? chartDefaults.crosshairTimeColor,
    };
  }, [labState.fonts, layer.chart, layer.css, chartDefaults]);

  if (!themeLabOpen) return null;

  const isReplayActive = replaySlotId === activeSlotId;
  const lastLineMode = layer.chart.lastLineMode ?? (layer.chart.lastLineColor ? 'custom' : 'follow');
  const lastTagMode = layer.chart.lastTagMode ?? (layer.chart.lastTagBg ? 'custom' : 'follow');
  const countdownMode = layer.chart.countdownMode ?? 'follow';
  const globalAxisSize = labState.fonts.axisTextSize ?? 11;

  const sampleTextForSlot = (kind: FontSlotDef['sampleKind']) => {
    switch (kind) {
      case 'cjk':
        return '贵州茅台 涨跌';
      case 'latin':
        return 'NVDA · XAUUSD';
      case 'countdown':
        return '00:35 · 04:59';
      case 'time':
        return '14:28 · 11/30';
      case 'price':
      default:
        return '3,642.10';
    }
  };

  const renderCssRows = (items: CssTokenDef[]) =>
    items.map((item) => {
      const val =
        layer.css[item.key] ?? readComputedCssColor(item.fallbackVar ?? item.key);
      const rowKey = `css:${item.key}`;
      return (
        <ColorControlRow
          key={item.key}
          label={item.label}
          value={val}
          modified={Boolean(layer.css[item.key])}
          supportsAlpha={item.supportsAlpha}
          rowKey={rowKey}
          highlighted={highlightedKeys.has(rowKey)}
          onChange={(next) => setCssToken(item.key, next)}
          onReset={() => setCssToken(item.key, null)}
        />
      );
    });

  const renderChartColorRow = (
    key: keyof ThemeLabChartOverrides,
    label: string,
    fallbackVal: string,
    supportsAlpha = false,
  ) => {
    const saved = layer.chart[key];
    const val = typeof saved === 'string' ? saved : fallbackVal;
    const rowKey = `chart:${String(key)}`;
    return (
      <ColorControlRow
        key={String(key)}
        label={label}
        value={val}
        modified={typeof saved === 'string'}
        supportsAlpha={supportsAlpha}
        rowKey={rowKey}
        highlighted={highlightedKeys.has(rowKey)}
        onChange={(next) => setChartToken(key, next as never)}
        onReset={() => setChartToken(key, undefined)}
      />
    );
  };

  const tooltipPos = hoverInspect
    ? {
        left: Math.min(
          Math.max(8, hoverInspect.x + 14),
          (typeof window !== 'undefined' ? window.innerWidth : 1280) - 276,
        ),
        top:
          hoverInspect.y + 84 > (typeof window !== 'undefined' ? window.innerHeight : 800)
            ? Math.max(8, hoverInspect.y - 78)
            : hoverInspect.y + 14,
      }
    : null;

  return (
    <>
    <div
      className={`theme-lab-panel ${collapsed ? 'is-collapsed' : ''} ${picking ? 'is-picking' : ''}`}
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
            className={`tl-pick-btn ${picking ? 'active' : ''}`}
            title="指哪调哪：点击界面任意位置定位对应颜色和字体 (Esc 退出)"
            aria-label="指哪调哪"
            onClick={() => {
              setPicking((p) => !p);
              setHoverInspect(null);
            }}
          >
            <Crosshair size={12} />
            <span>{picking ? '点选...' : '指哪调哪'}</span>
          </button>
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
                { key: 'axes' as LabTab, label: '坐标轴' },
                { key: 'components' as LabTab, label: '组件' },
                { key: 'company' as LabTab, label: '公司' },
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

          {pickedResult && (
            <div className="tl-inspect-bar">
              <div className="tl-inspect-head">
                <span className="tl-inspect-title">
                  <Crosshair size={11} />
                  <span>{pickedResult.regionName}</span>
                </span>
                <div className="tl-inspect-actions">
                  <button
                    type="button"
                    className="tl-link-btn"
                    onClick={() => {
                      setPicking(true);
                      setHoverInspect(null);
                    }}
                  >
                    再选
                  </button>
                  <button
                    type="button"
                    className="tl-inspect-close"
                    aria-label="关闭定位条"
                    onClick={() => {
                      setPickedResult(null);
                      setHighlightedKeys(new Set());
                    }}
                  >
                    <X size={11} />
                  </button>
                </div>
              </div>
              <div className="tl-inspect-chips">
                {pickedResult.items.map((item) => {
                  const isActive =
                    (item.kind === 'font' && tab === 'font' && fontTarget === item.fontSlot) ||
                    (item.rowKey !== undefined && highlightedKeys.has(item.rowKey) && tab === item.tab);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`tl-inspect-chip kind-${item.kind} ${isActive ? 'active' : ''}`}
                      title={`跳转到「${item.tabLabel}」→ ${item.label}`}
                      onClick={() => jumpToInspectItem(item)}
                    >
                      <span className="tl-inspect-chip-tag">
                        {item.kind === 'color' ? item.tabLabel : item.kind === 'font' ? '字体' : '字号'}
                      </span>
                      <span className="tl-inspect-chip-label">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'font' && (
            <div className="tl-specimen-dock">
              <div className="tl-specimen">
                <div className="tl-specimen-row">
                  <span className="tl-specimen-tag">界面</span>
                  <span className="tl-specimen-text">贵州茅台 600519 · NVDA</span>
                </div>
                <div className="tl-specimen-row">
                  <span className="tl-specimen-tag">数字</span>
                  <span className="mono tl-specimen-num">26,966.39 +284.48 (+1.07%)</span>
                </div>
                <div className="tl-specimen-row tl-specimen-axis-row">
                  <span className="tl-specimen-tag">价格轴</span>
                  <div className="tl-specimen-axis-preview">
                    <span
                      style={{
                        fontFamily: specimenStyles.yFont,
                        fontSize: specimenStyles.ySize,
                        fontWeight: specimenStyles.yWeight,
                        color: specimenStyles.yColor,
                      }}
                    >
                      3,644.00
                    </span>
                    <span
                      className="tl-specimen-pill-stack"
                      style={{ gap: specimenStyles.cdGap }}
                    >
                      <span
                        className="tl-specimen-pill"
                        style={{
                          fontFamily: specimenStyles.lastFont,
                          fontSize: specimenStyles.lastSize,
                          fontWeight: specimenStyles.lastWeight,
                          background: specimenStyles.lastBg,
                          color: specimenStyles.lastColor,
                          borderRadius: specimenStyles.lastRadius,
                        }}
                      >
                        3,642.10
                      </span>
                      <span
                        className="tl-specimen-pill"
                        style={{
                          fontFamily: specimenStyles.cdFont,
                          fontSize: specimenStyles.cdSize,
                          fontWeight: specimenStyles.cdWeight,
                          background: specimenStyles.cdBg,
                          color: specimenStyles.cdColor,
                          border: specimenStyles.cdBorder,
                          borderRadius: specimenStyles.cdRadius,
                        }}
                      >
                        00:35
                      </span>
                    </span>
                  </div>
                </div>
                <div className="tl-specimen-row">
                  <span className="tl-specimen-tag">时间轴</span>
                  <div className="tl-specimen-axis-preview">
                    <span
                      style={{
                        fontFamily: specimenStyles.xFont,
                        fontSize: specimenStyles.xSize,
                        fontWeight: specimenStyles.xWeight,
                        color: specimenStyles.xColor,
                      }}
                    >
                      14:00 &nbsp; 14:14 &nbsp; 14:28
                    </span>
                    <span
                      className="tl-specimen-pill"
                      style={{
                        fontFamily: specimenStyles.crossTimeFont,
                        fontSize: specimenStyles.crossTimeSize,
                        fontWeight: specimenStyles.crossTimeWeight,
                        background: specimenStyles.crossTimeBg,
                        color: specimenStyles.crossTimeColor,
                        borderRadius: 4,
                      }}
                    >
                      14:35
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <div ref={bodyRef} className={`tl-body ${tab === 'font' ? 'is-font-tab' : ''}`}>
            {tab === 'ui' && (
              <div className="tl-stack">
                {UI_GROUPS.map((g, gi) => (
                  <div key={g.title} className={`tl-group ${gi === 0 ? 'first' : ''}`}>
                    <div className="tl-group-title">{g.title}</div>
                    {renderCssRows(g.items)}
                  </div>
                ))}
              </div>
            )}

            {tab === 'chart' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">画布与网格</div>
                  <ColorControlRow
                    label="画布背景"
                    value={layer.css['--chart-bg'] ?? readComputedCssColor('--bg-surface')}
                    modified={Boolean(layer.css['--chart-bg'])}
                    rowKey="css:--chart-bg"
                    highlighted={highlightedKeys.has('css:--chart-bg')}
                    onChange={(next) => setCssToken('--chart-bg', next)}
                    onReset={() => setCssToken('--chart-bg', null)}
                  />
                  {renderChartColorRow('gridColor', '网格线', chartDefaults.gridColor, true)}
                  {renderChartColorRow('separatorColor', '副图分隔线', chartDefaults.separatorColor, true)}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">K 线柱体</div>
                  {CANDLE_BODY_ITEMS.map((item) =>
                    renderChartColorRow(
                      item.key,
                      item.label,
                      (chartDefaults as Record<string, string>)[item.key] ?? '#808080',
                      item.supportsAlpha,
                    ),
                  )}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">折线与分时图</div>
                  {renderChartColorRow('lineColor', '折线图线色', chartDefaults.lineColor)}
                  {renderChartColorRow('areaVwapColor', '分时均价线', chartDefaults.areaVwapColor, true)}
                  {renderChartColorRow('areaBaselineColor', '分时基准线', chartDefaults.areaBaselineColor, true)}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">画布高低点标注</div>
                  {renderChartColorRow('highColor', '最高价标注', chartDefaults.highColor)}
                  {renderChartColorRow('lowColor', '最低价标注', chartDefaults.lowColor)}
                  <InlineTypographyRow
                    label="标注字体"
                    fontValue={labState.fonts.highLowFont}
                    sizeValue={labState.fonts.highLowSize}
                    defaultSize={globalAxisSize}
                    showWeight={false}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('highLowFont', v)}
                    onSizeChange={(v) => setFontField('highLowSize', v)}
                    onJumpToBrowser={() => selectFontSlot('highLowFont', true)}
                  />
                </div>
              </div>
            )}

            {tab === 'axes' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">价格轴（Y轴）</div>
                  {renderChartColorRow('yAxisLineColor', '轴线', layer.chart.axisLineColor ?? chartDefaults.yAxisLineColor, true)}
                  {renderChartColorRow('yAxisTickLineColor', '刻度短线', chartDefaults.yAxisTickLineColor, true)}
                  {renderChartColorRow('yAxisTickTextColor', '价格文字', layer.chart.tickTextColor ?? chartDefaults.yAxisTickTextColor)}
                  <InlineTypographyRow
                    label="价格字体"
                    fontValue={labState.fonts.yAxisFont}
                    sizeValue={labState.fonts.yAxisSize}
                    defaultSize={globalAxisSize}
                    weightValue={labState.fonts.yAxisWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('yAxisFont', v)}
                    onSizeChange={(v) => setFontField('yAxisSize', v)}
                    onWeightChange={(v) => setFontField('yAxisWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('yAxisFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">最新价线与标签框</div>
                  <div className="tl-row">
                    <span className="tl-label">价格线模式</span>
                    <div className="dm-seg">
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${lastLineMode === 'follow' ? 'active' : ''}`}
                        onClick={() => {
                          const cur = labStateRef.current;
                          const curLayer = cur[resolvedTheme];
                          const nextChart = { ...curLayer.chart, lastLineMode: 'follow' as const };
                          delete nextChart.lastLineColor;
                          commit({ ...cur, [resolvedTheme]: { ...curLayer, chart: nextChart } });
                        }}
                      >
                        跟随涨跌
                      </button>
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${lastLineMode === 'custom' ? 'active' : ''}`}
                        onClick={() => {
                          const cur = labStateRef.current;
                          const curLayer = cur[resolvedTheme];
                          const nextChart: ThemeLabChartOverrides = {
                            ...curLayer.chart,
                            lastLineMode: 'custom',
                            lastLineColor: curLayer.chart.lastLineColor ?? chartDefaults.lastLineColor,
                          };
                          commit({ ...cur, [resolvedTheme]: { ...curLayer, chart: nextChart } });
                        }}
                      >
                        自定义
                      </button>
                    </div>
                  </div>
                  {lastLineMode === 'custom' &&
                    renderChartColorRow('lastLineColor', '最新价线', chartDefaults.lastLineColor)}

                  <div
                    className={`tl-row ${lastTagMode !== 'custom' && highlightedKeys.has('chart:lastTagBg') ? 'is-inspect-hit' : ''}`}
                    data-tl-key={lastTagMode !== 'custom' ? 'chart:lastTagBg' : undefined}
                  >
                    <span className="tl-label">标签框背景</span>
                    <div className="dm-seg">
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${lastTagMode === 'follow' ? 'active' : ''}`}
                        onClick={() => {
                          const cur = labStateRef.current;
                          const curLayer = cur[resolvedTheme];
                          const nextChart = { ...curLayer.chart, lastTagMode: 'follow' as const };
                          delete nextChart.lastTagBg;
                          commit({ ...cur, [resolvedTheme]: { ...curLayer, chart: nextChart } });
                        }}
                      >
                        跟随涨跌
                      </button>
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${lastTagMode === 'custom' ? 'active' : ''}`}
                        onClick={() => {
                          const cur = labStateRef.current;
                          const curLayer = cur[resolvedTheme];
                          const nextChart: ThemeLabChartOverrides = {
                            ...curLayer.chart,
                            lastTagMode: 'custom',
                            lastTagBg: curLayer.chart.lastTagBg ?? chartDefaults.lastTagBg,
                          };
                          commit({ ...cur, [resolvedTheme]: { ...curLayer, chart: nextChart } });
                        }}
                      >
                        自定义
                      </button>
                    </div>
                  </div>
                  {lastTagMode === 'custom' && (
                    <>
                      {renderChartColorRow('lastTagBg', '标签底色', chartDefaults.lastTagBg)}
                      {renderChartColorRow('lastTagBorderColor', '标签边框', chartDefaults.lastTagBorderColor, true)}
                    </>
                  )}
                  {renderChartColorRow('lastTagTextColor', '标签文字', chartDefaults.lastTagTextColor)}

                  <div className="tl-row">
                    <span className={`tl-label ${layer.chart.lastTagRadius !== undefined ? 'modified' : ''}`}>框圆角</span>
                    <div className="tl-controls">
                      <div className="dm-seg">
                        {[0, 2, 3, 4, 6].map((r) => (
                          <button
                            key={r}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${(layer.chart.lastTagRadius ?? 3) === r ? 'active' : ''}`}
                            onClick={() => setChartToken('lastTagRadius', r === 3 ? undefined : r)}
                          >
                            {r}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`tl-reset-dot ${layer.chart.lastTagRadius !== undefined ? 'visible' : ''}`}
                        disabled={layer.chart.lastTagRadius === undefined}
                        aria-label="恢复框圆角"
                        onClick={() => setChartToken('lastTagRadius', undefined)}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  <div className="tl-row">
                    <span className={`tl-label ${layer.chart.lastTagPadX !== undefined ? 'modified' : ''}`}>框左右留白</span>
                    <div className="tl-controls">
                      <div className="dm-seg">
                        {[3, 5, 7, 9].map((px) => (
                          <button
                            key={px}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${(layer.chart.lastTagPadX ?? 5) === px ? 'active' : ''}`}
                            onClick={() => setChartToken('lastTagPadX', px === 5 ? undefined : px)}
                          >
                            {px}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`tl-reset-dot ${layer.chart.lastTagPadX !== undefined ? 'visible' : ''}`}
                        disabled={layer.chart.lastTagPadX === undefined}
                        aria-label="恢复左右留白"
                        onClick={() => setChartToken('lastTagPadX', undefined)}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  <InlineTypographyRow
                    label="价格框字体"
                    fontValue={labState.fonts.lastPriceFont}
                    sizeValue={labState.fonts.lastPriceSize}
                    defaultSize={labState.fonts.yAxisSize ?? globalAxisSize}
                    weightValue={labState.fonts.lastPriceWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('lastPriceFont', v)}
                    onSizeChange={(v) => setFontField('lastPriceSize', v)}
                    onWeightChange={(v) => setFontField('lastPriceWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('lastPriceFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">倒计时框</div>
                  <div
                    className={`tl-row ${countdownMode !== 'custom' && highlightedKeys.has('chart:countdownBg') ? 'is-inspect-hit' : ''}`}
                    data-tl-key={countdownMode !== 'custom' ? 'chart:countdownBg' : undefined}
                  >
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
                          commit({ ...cur, [resolvedTheme]: { ...curLayer, chart: nextChart } });
                        }}
                      >
                        自定义
                      </button>
                    </div>
                  </div>
                  {countdownMode === 'custom' && (
                    <>
                      {renderChartColorRow('countdownBg', '倒计时背景', chartDefaults.countdownBg, true)}
                      {renderChartColorRow('countdownBorderColor', '倒计时边框', chartDefaults.countdownBorderColor, true)}
                    </>
                  )}
                  {renderChartColorRow('countdownTextColor', '倒计时文字', chartDefaults.countdownTextColor)}

                  <div className="tl-row">
                    <span className={`tl-label ${layer.chart.countdownGap !== undefined ? 'modified' : ''}`}>与价格框间距</span>
                    <div className="tl-controls">
                      <div className="dm-seg">
                        {[0, 1, 2, 3, 4].map((g) => (
                          <button
                            key={g}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${(layer.chart.countdownGap ?? 0) === g ? 'active' : ''}`}
                            onClick={() => setChartToken('countdownGap', g === 0 ? undefined : g)}
                          >
                            {g}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`tl-reset-dot ${layer.chart.countdownGap !== undefined ? 'visible' : ''}`}
                        disabled={layer.chart.countdownGap === undefined}
                        aria-label="恢复间距"
                        onClick={() => setChartToken('countdownGap', undefined)}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>

                  <InlineTypographyRow
                    label="倒计时字体"
                    fontValue={labState.fonts.countdownFont}
                    sizeValue={labState.fonts.countdownSize}
                    defaultSize={labState.fonts.lastPriceSize ?? globalAxisSize}
                    weightValue={labState.fonts.countdownWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('countdownFont', v)}
                    onSizeChange={(v) => setFontField('countdownSize', v)}
                    onWeightChange={(v) => setFontField('countdownWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('countdownFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">时间轴（X轴）</div>
                  {renderChartColorRow('xAxisLineColor', '轴线', layer.chart.axisLineColor ?? chartDefaults.xAxisLineColor, true)}
                  {renderChartColorRow('xAxisTickLineColor', '刻度短线', chartDefaults.xAxisTickLineColor, true)}
                  {renderChartColorRow('xAxisTickTextColor', '时间文字', layer.chart.tickTextColor ?? chartDefaults.xAxisTickTextColor)}
                  <InlineTypographyRow
                    label="时间字体"
                    fontValue={labState.fonts.xAxisFont}
                    sizeValue={labState.fonts.xAxisSize}
                    defaultSize={globalAxisSize}
                    weightValue={labState.fonts.xAxisWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('xAxisFont', v)}
                    onSizeChange={(v) => setFontField('xAxisSize', v)}
                    onWeightChange={(v) => setFontField('xAxisWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('xAxisFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">十字线与坐标浮标</div>
                  {renderChartColorRow('crosshairLineColor', '十字线颜色', chartDefaults.crosshairLineColor, true)}
                  {renderChartColorRow('crosshairPriceBg', '价格浮标底', layer.chart.crosshairTextBg ?? chartDefaults.crosshairPriceBg)}
                  {renderChartColorRow('crosshairPriceColor', '价格浮标字', layer.chart.crosshairTextColor ?? chartDefaults.crosshairPriceColor)}
                  <InlineTypographyRow
                    label="价格标字体"
                    fontValue={labState.fonts.crosshairPriceFont}
                    sizeValue={labState.fonts.crosshairPriceSize}
                    defaultSize={labState.fonts.yAxisSize ?? globalAxisSize}
                    weightValue={labState.fonts.crosshairPriceWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('crosshairPriceFont', v)}
                    onSizeChange={(v) => setFontField('crosshairPriceSize', v)}
                    onWeightChange={(v) => setFontField('crosshairPriceWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('crosshairPriceFont', true)}
                  />

                  <div className="tl-subsep" />
                  {renderChartColorRow('crosshairTimeBg', '时间浮标底', layer.chart.crosshairTextBg ?? chartDefaults.crosshairTimeBg)}
                  {renderChartColorRow('crosshairTimeColor', '时间浮标字', layer.chart.crosshairTextColor ?? chartDefaults.crosshairTimeColor)}
                  <InlineTypographyRow
                    label="时间标字体"
                    fontValue={labState.fonts.crosshairTimeFont}
                    sizeValue={labState.fonts.crosshairTimeSize}
                    defaultSize={labState.fonts.xAxisSize ?? globalAxisSize}
                    weightValue={labState.fonts.crosshairTimeWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('crosshairTimeFont', v)}
                    onSizeChange={(v) => setFontField('crosshairTimeSize', v)}
                    onWeightChange={(v) => setFontField('crosshairTimeWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('crosshairTimeFont', true)}
                  />

                  <div className="tl-subsep" />
                  {renderChartColorRow(
                    'overlayTagBg',
                    '画图轴标底',
                    layer.chart.crosshairTimeBg ?? layer.chart.crosshairTextBg ?? chartDefaults.overlayTagBg,
                  )}
                  {renderChartColorRow(
                    'overlayTagColor',
                    '画图轴标字',
                    layer.chart.crosshairTimeColor ?? layer.chart.crosshairTextColor ?? chartDefaults.overlayTagColor,
                  )}
                </div>
              </div>
            )}

            {tab === 'components' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-title">价格轴极值标签框</div>
                  {renderCssRows(EXTREME_TAG_ITEMS)}
                  <InlineTypographyRow
                    label="极值框字体"
                    fontValue={labState.fonts.extremeTagFont}
                    sizeValue={labState.fonts.extremeTagSize}
                    defaultSize={globalAxisSize}
                    weightValue={labState.fonts.extremeTagWeight}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('extremeTagFont', v)}
                    onSizeChange={(v) => setFontField('extremeTagSize', v)}
                    onWeightChange={(v) => setFontField('extremeTagWeight', v)}
                    onJumpToBrowser={() => selectFontSlot('extremeTagFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">底部状态栏（时间轴下方）</div>
                  {renderCssRows(STATUSBAR_ITEMS)}
                  <InlineTypographyRow
                    label="状态栏字体"
                    fontValue={labState.fonts.statusbarFont}
                    sizeValue={labState.fonts.statusbarSize}
                    defaultSize={11}
                    sizeOptions={[11, 12, 13]}
                    showWeight={false}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('statusbarFont', v)}
                    onSizeChange={(v) => setFontField('statusbarSize', v)}
                    onJumpToBrowser={() => selectFontSlot('statusbarFont', true)}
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
                  {renderCssRows(REPLAY_ITEMS)}
                  <InlineTypographyRow
                    label="回放条字体"
                    sizeLabel="回放条字号"
                    sizeRowKey="size:replayBarSize"
                    highlightedKeys={highlightedKeys}
                    fontValue={labState.fonts.replayBarFont}
                    sizeValue={labState.fonts.replayBarSize}
                    defaultSize={12}
                    sizeOptions={[11, 12, 13, 14]}
                    showWeight={false}
                    fonts={systemFonts}
                    preferCjk
                    onFontChange={(v) => setFontField('replayBarFont', v)}
                    onSizeChange={(v) => setFontField('replayBarSize', v)}
                    onJumpToBrowser={() => selectFontSlot('replayBarFont', true)}
                  />
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">图表读数栏与浮层</div>
                  {renderCssRows(HUD_OVERLAY_ITEMS)}
                  <InlineTypographyRow
                    label="读数栏字体"
                    sizeLabel="读数栏字号"
                    sizeRowKey="size:hudSize"
                    highlightedKeys={highlightedKeys}
                    fontValue={labState.fonts.hudFont}
                    sizeValue={labState.fonts.hudSize}
                    defaultSize={11}
                    sizeOptions={[11, 12, 13, 14]}
                    showWeight={false}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('hudFont', v)}
                    onSizeChange={(v) => setFontField('hudSize', v)}
                    onJumpToBrowser={() => selectFontSlot('hudFont', true)}
                  />
                </div>
              </div>
            )}

            {tab === 'company' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-head">
                    <span className="tl-group-title">面板与卡片</span>
                    <div className="tl-quick-actions">
                      <button
                        type="button"
                        className={`pill-btn ${sidebarTab === 'company' ? 'active' : ''}`}
                        style={{ padding: '1px 8px', fontSize: 11 }}
                        onClick={() => setSidebarTab(sidebarTab === 'company' ? 'watchlist' : 'company')}
                      >
                        {sidebarTab === 'company' ? '切回行情' : '侧栏公司'}
                      </button>
                      <button
                        type="button"
                        className={`pill-btn ${fundamentalsDrawerOpen ? 'active' : ''}`}
                        style={{ padding: '1px 8px', fontSize: 11 }}
                        onClick={() => setFundamentalsDrawerOpen(!fundamentalsDrawerOpen)}
                      >
                        {fundamentalsDrawerOpen ? '关闭完整面板' : '完整面板'}
                      </button>
                    </div>
                  </div>
                  {renderCssRows(COMPANY_SURFACE_ITEMS)}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">趋势与提示色</div>
                  {renderCssRows(COMPANY_ACCENT_ITEMS)}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">营收 / 净利 / 业务构成</div>
                  {renderCssRows(COMPANY_SEG_ITEMS)}
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">公司板块字体与字号</div>
                  <div
                    className={`tl-row ${highlightedKeys.has('size:fundTitleSize') ? 'is-inspect-hit' : ''}`}
                    data-tl-key="size:fundTitleSize"
                  >
                    <span className={`tl-label ${labState.fonts.fundTitleSize !== undefined ? 'modified' : ''}`}>
                      标题字号
                    </span>
                    <div className="tl-controls">
                      <div className="dm-seg">
                        {[13, 14, 15, 16, 18].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${(labState.fonts.fundTitleSize ?? 15) === sz ? 'active' : ''}`}
                            onClick={() => setFontField('fundTitleSize', sz === 15 ? undefined : sz)}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`tl-reset-dot ${labState.fonts.fundTitleSize !== undefined ? 'visible' : ''}`}
                        disabled={labState.fonts.fundTitleSize === undefined}
                        aria-label="恢复标题字号"
                        onClick={() => setFontField('fundTitleSize', undefined)}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>
                  <div
                    className={`tl-row ${highlightedKeys.has('size:fundChipSize') ? 'is-inspect-hit' : ''}`}
                    data-tl-key="size:fundChipSize"
                  >
                    <span className={`tl-label ${labState.fonts.fundChipSize !== undefined ? 'modified' : ''}`}>
                      品种标字号
                    </span>
                    <div className="tl-controls">
                      <div className="dm-seg">
                        {[11, 12, 13, 14, 15].map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            className={`dm-seg-btn tl-seg-text mono ${(labState.fonts.fundChipSize ?? 12) === sz ? 'active' : ''}`}
                            onClick={() => setFontField('fundChipSize', sz === 12 ? undefined : sz)}
                          >
                            {sz}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        className={`tl-reset-dot ${labState.fonts.fundChipSize !== undefined ? 'visible' : ''}`}
                        disabled={labState.fonts.fundChipSize === undefined}
                        aria-label="恢复品种标字号"
                        onClick={() => setFontField('fundChipSize', undefined)}
                      >
                        <RotateCcw size={11} />
                      </button>
                    </div>
                  </div>
                  <InlineTypographyRow
                    label="公司正文"
                    sizeLabel="正文字号"
                    sizeRowKey="size:fundSize"
                    highlightedKeys={highlightedKeys}
                    fontValue={labState.fonts.fundFont}
                    sizeValue={labState.fonts.fundSize}
                    defaultSize={12}
                    sizeOptions={[11, 12, 13, 14, 15]}
                    showWeight={false}
                    fonts={systemFonts}
                    preferCjk
                    onFontChange={(v) => setFontField('fundFont', v)}
                    onSizeChange={(v) => setFontField('fundSize', v)}
                    onJumpToBrowser={() => selectFontSlot('fundFont', true)}
                  />
                  <InlineTypographyRow
                    label="公司数字"
                    sizeLabel="大数字字号"
                    sizeRowKey="size:fundNumSize"
                    highlightedKeys={highlightedKeys}
                    fontValue={labState.fonts.fundNumFont}
                    sizeValue={labState.fonts.fundNumSize}
                    defaultSize={20}
                    sizeOptions={[16, 18, 20, 22, 26]}
                    showWeight={false}
                    fonts={systemFonts}
                    onFontChange={(v) => setFontField('fundNumFont', v)}
                    onSizeChange={(v) => setFontField('fundNumSize', v)}
                    onJumpToBrowser={() => selectFontSlot('fundNumFont', true)}
                  />
                </div>
              </div>
            )}

            {tab === 'font' && (
              <div className="tl-stack">
                <div className="tl-group first">
                  <div className="tl-group-head">
                    <span className="tl-group-title">应用位置</span>
                    {labState.fonts[fontTarget] && (
                      <button
                        type="button"
                        className="tl-link-btn"
                        onClick={() => setFontField(fontTarget, undefined)}
                      >
                        恢复「{activeSlotDef.shortLabel}」默认
                      </button>
                    )}
                  </div>
                  <div className="tl-slot-grid">
                    {FONT_SLOTS.map((slot) => {
                      const assigned = Boolean(labState.fonts[slot.key]);
                      const selected = fontTarget === slot.key;
                      return (
                        <button
                          key={slot.key}
                          type="button"
                          className={`tl-slot-chip ${selected ? 'active' : ''} ${assigned ? 'modified' : ''}`}
                          onClick={() => selectFontSlot(slot.key, false)}
                        >
                          <span>{slot.shortLabel}</span>
                          {assigned && <span className="tl-slot-dot" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="tl-slot-current">
                    <span className="tl-slot-current-label">{activeSlotDef.label}</span>
                    <span className="tl-slot-current-val">
                      {labState.fonts[fontTarget]
                        ? fontDisplayMap.get(labState.fonts[fontTarget]!) ?? labState.fonts[fontTarget]
                        : activeSlotDef.placeholder}
                    </span>
                  </div>
                </div>

                <div className="tl-group">
                  <div className="tl-group-head">
                    <span className="tl-group-title">本机字体（{filteredFonts.length}）</span>
                    <div className="dm-seg">
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${cjkOnly ? 'active' : ''}`}
                        onClick={() => setCjkOnly(true)}
                      >
                        仅中文
                      </button>
                      <button
                        type="button"
                        className={`dm-seg-btn tl-seg-text ${!cjkOnly ? 'active' : ''}`}
                        onClick={() => setCjkOnly(false)}
                      >
                        全部
                      </button>
                    </div>
                  </div>
                  <input
                    type="text"
                    className="tl-font-search"
                    value={fontFilter}
                    placeholder="搜索中文或英文字体名..."
                    onChange={(e) => setFontFilter(e.target.value)}
                  />
                  <div className="tl-font-list">
                    {filteredFonts.map((f) => {
                      const active = labState.fonts[fontTarget] === f.family;
                      const showSub = f.displayName !== f.family;
                      return (
                        <button
                          key={f.family}
                          type="button"
                          className={`tl-font-item ${active ? 'active' : ''}`}
                          onClick={() =>
                            setFontField(fontTarget, active ? undefined : f.family)
                          }
                        >
                          <span className="tl-font-item-meta">
                            <span className="tl-font-item-name">{f.displayName}</span>
                            {showSub && <span className="tl-font-item-sub">{f.family}</span>}
                          </span>
                          <span
                            className="tl-font-item-sample"
                            style={{ fontFamily: `${quoteFontName(f.family)}, sans-serif` }}
                          >
                            {sampleTextForSlot(activeSlotDef.sampleKind)}
                          </span>
                        </button>
                      );
                    })}
                    {filteredFonts.length === 0 && (
                      <div className="tl-font-empty">无匹配字体</div>
                    )}
                  </div>
                </div>

                <div className="tl-group">
                  <div className="tl-group-title">全局字号</div>
                  <div
                    className={`tl-row ${highlightedKeys.has('size:uiFontSize') ? 'is-inspect-hit' : ''}`}
                    data-tl-key="size:uiFontSize"
                  >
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
                  <div
                    className={`tl-row ${highlightedKeys.has('size:axisTextSize') ? 'is-inspect-hit' : ''}`}
                    data-tl-key="size:axisTextSize"
                  >
                    <span className="tl-label">K线全局刻度</span>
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

    {picking &&
      typeof document !== 'undefined' &&
      createPortal(
        <>
          {hoverInspect && (
            <>
              <div
                className="tl-picker-overlay"
                style={{
                  left: hoverInspect.result.rect.left,
                  top: hoverInspect.result.rect.top,
                  width: Math.max(4, hoverInspect.result.rect.width),
                  height: Math.max(4, hoverInspect.result.rect.height),
                }}
              />
              {tooltipPos && (
                <div
                  className="tl-picker-tooltip"
                  style={{ left: tooltipPos.left, top: tooltipPos.top }}
                >
                  <div className="tl-picker-tooltip-head">
                    <span className="tl-picker-tooltip-region">
                      {hoverInspect.result.regionName}
                    </span>
                    <span className="tl-picker-tooltip-hint">左键定位 · Esc取消</span>
                  </div>
                  <div className="tl-picker-tooltip-tags">
                    {hoverInspect.result.items.slice(0, 6).map((item) => (
                      <span
                        key={item.id}
                        className={`tl-picker-tag kind-${item.kind}`}
                      >
                        {item.kind === 'font' ? `字:${item.label}` : item.label}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </>,
        document.body,
      )}
    </>
  );
};
