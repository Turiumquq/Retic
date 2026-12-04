export type InspectorTab = 'ui' | 'chart' | 'axes' | 'components' | 'company' | 'font';

export type InspectorFontSlotKey =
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

export interface InspectorTargetItem {
  id: string;
  kind: 'color' | 'font' | 'size';
  tab: InspectorTab;
  tabLabel: string;
  label: string;
  role: string;
  rowKey?: string;
  fontSlot?: InspectorFontSlotKey;
}

export interface InspectorHighlightRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ThemeInspectResult {
  regionName: string;
  primaryTab: InspectorTab;
  primaryRowKey?: string;
  primaryFontSlot?: InspectorFontSlotKey;
  rect: InspectorHighlightRect;
  items: InspectorTargetItem[];
}

export const TAB_LABELS: Record<InspectorTab, string> = {
  ui: '界面',
  chart: 'K线',
  axes: '坐标轴',
  components: '组件',
  company: '公司',
  font: '字体',
};

interface CssVarMeta {
  tab: InspectorTab;
  label: string;
  defaultRole: string;
}

const CSS_VAR_META: Record<string, CssVarMeta> = {
  // Core UI surfaces
  '--bg-shell': { tab: 'ui', label: '窗口底色', defaultRole: '背景' },
  '--bg-titlebar': { tab: 'ui', label: '顶栏底色', defaultRole: '背景' },
  '--bg-surface': { tab: 'ui', label: '主面板', defaultRole: '背景' },
  '--bg-surface-2': { tab: 'ui', label: '次面板', defaultRole: '背景' },
  '--bg-elevated': { tab: 'ui', label: '浮层弹窗', defaultRole: '背景' },
  '--bg-input': { tab: 'ui', label: '输入框', defaultRole: '背景' },
  '--bg-subtle': { tab: 'ui', label: '轻底块', defaultRole: '背景' },
  '--bg-hover': { tab: 'ui', label: '悬停底色', defaultRole: '背景' },
  '--bg-active-row': { tab: 'ui', label: '选中行底色', defaultRole: '背景' },
  '--bg-footer': { tab: 'ui', label: '底部操作栏', defaultRole: '背景' },

  // Text & icons
  '--text-primary': { tab: 'ui', label: '主文字', defaultRole: '文字' },
  '--text-secondary': { tab: 'ui', label: '次文字', defaultRole: '文字' },
  '--text-muted': { tab: 'ui', label: '弱文字', defaultRole: '文字' },
  '--icon-fg': { tab: 'ui', label: '图标静止色', defaultRole: '图标' },

  // Borders & accents
  '--border-subtle': { tab: 'ui', label: '细边框', defaultRole: '边框' },
  '--border-row': { tab: 'ui', label: '行分割线', defaultRole: '边框' },
  '--border-strong': { tab: 'ui', label: '强边框', defaultRole: '边框' },
  '--scrollbar-thumb': { tab: 'ui', label: '滚动条', defaultRole: '边框' },
  '--accent': { tab: 'ui', label: '强调色', defaultRole: '强调' },
  '--accent-soft': { tab: 'ui', label: '强调色', defaultRole: '强调' },
  '--accent-border': { tab: 'ui', label: '强调色', defaultRole: '强调' },
  '--accent-fg': { tab: 'ui', label: '强调按钮字', defaultRole: '文字' },
  '--accent-text': { tab: 'ui', label: '强调文字', defaultRole: '文字' },

  // Market up/down
  '--up-color': { tab: 'ui', label: '上涨色', defaultRole: '涨跌' },
  '--up-soft': { tab: 'ui', label: '上涨色', defaultRole: '涨跌' },
  '--down-color': { tab: 'ui', label: '下跌色', defaultRole: '涨跌' },
  '--down-soft': { tab: 'ui', label: '下跌色', defaultRole: '涨跌' },

  // Chart & components
  '--chart-bg': { tab: 'chart', label: '画布背景', defaultRole: '背景' },
  '--tooltip-bg': { tab: 'components', label: '悬停数据卡底', defaultRole: '背景' },
  '--tooltip-border': { tab: 'components', label: '悬停卡边框', defaultRole: '边框' },
  '--watermark-color': { tab: 'components', label: '画布水印字', defaultRole: '文字' },

  '--extreme-tag-bg': { tab: 'components', label: '标签背景', defaultRole: '背景' },
  '--extreme-tag-color': { tab: 'components', label: '标签文字', defaultRole: '文字' },
  '--extreme-tag-border': { tab: 'components', label: '标签边框', defaultRole: '边框' },

  '--statusbar-bg': { tab: 'components', label: '底栏背景', defaultRole: '背景' },
  '--statusbar-border': { tab: 'components', label: '顶部分割线', defaultRole: '边框' },
  '--statusbar-fg': { tab: 'components', label: '文字颜色', defaultRole: '文字' },
  '--statusbar-active-bg': { tab: 'components', label: '激活底色', defaultRole: '背景' },
  '--statusbar-active-fg': { tab: 'components', label: '激活文字', defaultRole: '文字' },

  '--replay-bar-bg': { tab: 'components', label: '工具条背景', defaultRole: '背景' },
  '--replay-bar-border': { tab: 'components', label: '工具条边框', defaultRole: '边框' },
  '--replay-bar-fg': { tab: 'components', label: '主文字与图标', defaultRole: '文字' },
  '--replay-bar-muted': { tab: 'components', label: '进度弱文字', defaultRole: '文字' },
  '--replay-cursor-color': { tab: 'components', label: '选点竖线', defaultRole: '线条' },

  // Company / fundamentals
  '--fund-drawer-bg': { tab: 'company', label: '完整面板底色', defaultRole: '背景' },
  '--fund-card-bg': { tab: 'company', label: '卡片底色', defaultRole: '背景' },
  '--fund-card-hover-bg': { tab: 'company', label: '卡片悬停底', defaultRole: '背景' },
  '--fund-card-border': { tab: 'company', label: '卡片边框', defaultRole: '边框' },
  '--bento-spotlight': { tab: 'company', label: '悬停高光', defaultRole: '高光' },
  '--market-blue': { tab: 'company', label: '指标曲线主色', defaultRole: '强调' },
  '--amber': { tab: 'company', label: '预测 / 分红色', defaultRole: '强调' },
  '--seg-0': { tab: 'company', label: '营收 / 业务 1', defaultRole: '色块' },
  '--seg-1': { tab: 'company', label: '业务 2', defaultRole: '色块' },
  '--seg-2': { tab: 'company', label: '业务 3', defaultRole: '色块' },
  '--seg-3': { tab: 'company', label: '净利 / 业务 4', defaultRole: '色块' },
  '--seg-4': { tab: 'company', label: '业务 5', defaultRole: '色块' },
  '--seg-5': { tab: 'company', label: '业务 6', defaultRole: '色块' },
  '--seg-6': { tab: 'company', label: '业务 7', defaultRole: '色块' },
  '--seg-7': { tab: 'company', label: '其他业务', defaultRole: '色块' },
};

const CANONICAL_CSS_VAR: Record<string, string> = {
  '--accent-soft': '--accent',
  '--accent-border': '--accent',
  '--up-soft': '--up-color',
  '--down-soft': '--down-color',
};

const FONT_SLOT_LABELS: Record<InspectorFontSlotKey, string> = {
  cjkFont: '界面中文',
  latinFont: '界面英文',
  numFont: '数字 / 全局',
  yAxisFont: '价格轴刻度',
  lastPriceFont: '最新价框',
  countdownFont: '倒计时框',
  xAxisFont: '时间轴刻度',
  crosshairPriceFont: '十字价格标',
  crosshairTimeFont: '十字时间标',
  highLowFont: '高低点标注',
  extremeTagFont: '极值标签框',
  statusbarFont: '底部状态栏',
  replayBarFont: '回放工具条',
  hudFont: '图表读数栏',
  fundFont: '公司正文',
  fundNumFont: '公司数字',
};

const FONT_CSS_VAR_TO_SLOT: Record<string, InspectorFontSlotKey> = {
  '--extreme-tag-font': 'extremeTagFont',
  '--statusbar-font': 'statusbarFont',
  '--replay-bar-font': 'replayBarFont',
  '--hud-font': 'hudFont',
  '--fund-font': 'fundFont',
  '--fund-num-font': 'fundNumFont',
  '--font-mono': 'numFont',
};

const UI_FONT_SIZE_VARS = new Set([
  '--ui-font-size',
  '--ui-font-sm',
  '--ui-font-xs',
  '--ui-font-lg',
  '--ui-font-title',
  '--ui-font-xl',
]);

type PropBucket = 'text' | 'bg' | 'border' | 'font' | 'size' | 'other';

interface ExtractedToken {
  varName: string;
  bucket: PropBucket;
}

interface IndexedCssRule {
  selector: string;
  tokens: ExtractedToken[];
}

export interface CssRuleIndex {
  rules: IndexedCssRule[];
}

const VAR_RE = /var\(\s*(--[a-zA-Z0-9_-]+)/g;

function classifyProperty(prop: string): PropBucket {
  if (prop === 'color' || prop === 'fill' || prop === 'stroke') return 'text';
  if (prop === 'background' || prop === 'background-color') return 'bg';
  if (prop.startsWith('border') || prop === 'outline' || prop === 'outline-color') return 'border';
  if (prop === 'font-family') return 'font';
  if (prop === 'font-size') return 'size';
  return 'other';
}

function extractTokensFromStyle(style: CSSStyleDeclaration): ExtractedToken[] {
  const out: ExtractedToken[] = [];
  const seen = new Set<string>();
  const len = style.length;
  for (let i = 0; i < len; i++) {
    const prop = style[i];
    if (!prop) continue;
    const val = style.getPropertyValue(prop);
    if (!val || !val.includes('var(--')) continue;
    const bucket = classifyProperty(prop);
    VAR_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = VAR_RE.exec(val)) !== null) {
      const varName = m[1];
      const isRelevant =
        Boolean(CSS_VAR_META[varName]) ||
        Boolean(FONT_CSS_VAR_TO_SLOT[varName]) ||
        UI_FONT_SIZE_VARS.has(varName) ||
        varName === '--font-sans' ||
        varName === '--font-cjk' ||
        varName === '--axis-font-size';
      if (!isRelevant) continue;
      const dedupKey = `${bucket}:${varName}`;
      if (!seen.has(dedupKey)) {
        seen.add(dedupKey);
        out.push({ varName, bucket });
      }
    }
  }
  return out;
}

function collectStyleRules(list: CSSRuleList, out: IndexedCssRule[]): void {
  for (let i = 0; i < list.length; i++) {
    const rule = list[i];
    if (rule instanceof CSSStyleRule) {
      const sel = rule.selectorText;
      if (!sel || sel.includes('.theme-lab-panel') || sel.includes('.tl-')) continue;
      const tokens = extractTokensFromStyle(rule.style);
      if (tokens.length > 0) {
        out.push({ selector: sel, tokens });
      }
    } else if ('cssRules' in rule && (rule as CSSGroupingRule).cssRules) {
      try {
        collectStyleRules((rule as CSSGroupingRule).cssRules, out);
      } catch {
        // Ignore cross-origin or restricted nested rules
      }
    }
  }
}

/**
 * Builds a lightweight index of CSS rules referencing ThemeLab variables.
 * Built once when picker mode is activated so mousemove hit-testing stays 60fps.
 */
export function buildCssRuleIndex(): CssRuleIndex {
  const rules: IndexedCssRule[] = [];
  if (typeof document === 'undefined') return { rules };
  for (let i = 0; i < document.styleSheets.length; i++) {
    const sheet = document.styleSheets[i];
    try {
      if (sheet.cssRules) {
        collectStyleRules(sheet.cssRules, rules);
      }
    } catch {
      // Skip cross-origin sheets
    }
  }
  return { rules };
}

function makeCssItem(varName: string, roleOverride?: string): InspectorTargetItem | null {
  const canonical = CANONICAL_CSS_VAR[varName] ?? varName;
  const meta = CSS_VAR_META[canonical];
  if (!meta) return null;
  return {
    id: `css:${canonical}`,
    kind: 'color',
    tab: meta.tab,
    tabLabel: TAB_LABELS[meta.tab],
    label: meta.label,
    role: roleOverride ?? meta.defaultRole,
    rowKey: `css:${canonical}`,
  };
}

function makeChartItem(
  key: string,
  tab: InspectorTab,
  label: string,
  role: string,
): InspectorTargetItem {
  return {
    id: `chart:${key}`,
    kind: 'color',
    tab,
    tabLabel: TAB_LABELS[tab],
    label,
    role,
    rowKey: `chart:${key}`,
  };
}

function makeFontItem(slot: InspectorFontSlotKey, role = '字体'): InspectorTargetItem {
  return {
    id: `font:${slot}`,
    kind: 'font',
    tab: 'font',
    tabLabel: TAB_LABELS.font,
    label: FONT_SLOT_LABELS[slot],
    role,
    fontSlot: slot,
  };
}

function makeSizeItem(
  key:
    | 'uiFontSize'
    | 'axisTextSize'
    | 'fundTitleSize'
    | 'fundChipSize'
    | 'fundSize'
    | 'fundNumSize'
    | 'replayBarSize'
    | 'hudSize',
  label: string,
  tab: InspectorTab = 'font',
): InspectorTargetItem {
  return {
    id: `size:${key}`,
    kind: 'size',
    tab,
    tabLabel: TAB_LABELS[tab],
    label,
    role: '字号',
    rowKey: `size:${key}`,
  };
}

function addUnique(list: InspectorTargetItem[], item: InspectorTargetItem | null): void {
  if (!item) return;
  if (list.some((x) => x.id === item.id)) return;
  list.push(item);
}

function toRect(r: DOMRect): InspectorHighlightRect {
  return {
    left: Math.round(r.left),
    top: Math.round(r.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

function resolveRegionName(el: Element): string {
  const checks: Array<[string, string]> = [
    ['.axis-extreme-tag', '价格轴极值标签框'],
    ['.replay-bar', '回放工具条'],
    ['.bottom-statusbar', '底部状态栏'],
    ['.hud-ohlc', '图表读数栏（HUD）'],
    ['.kline-tooltip-card', '悬停数据卡'],
    ['.chart-watermark', '画布水印'],
    ['.bento-card', '公司基本面 · 卡片'],
    ['.fund-trend-company-chip, .fund-drawer-code', '公司基本面 · 品种标识'],
    ['.fund-trend-title, .fund-drawer-name, .fund-compact-name', '公司基本面 · 标题'],
    ['.fund-trend-modal', '公司基本面 · 趋势弹窗'],
    ['.fund-drawer-sheet', '公司基本面 · 完整面板'],
    ['.fund-compact-shell', '公司基本面 · 侧栏'],
    ['.wl-flag-strip', '自选表 · 旗标筛选'],
    ['.wl-table-head', '自选表 · 表头'],
    ['.wl-folder-row', '自选表 · 分组标题'],
    ['.wl-row', '自选表 · 行情行'],
    ['.wl-header', '自选表 · 顶栏'],
    ['.sd-header, .sd-card, .sd-panel, .symbol-details', '品种详情区'],
    ['.tab-bar', '顶部标签栏'],
    ['.top-toolbar', '顶部工具栏'],
    ['.left-drawing-bar, .rail-flyout', '左侧画图工具栏'],
    ['.dropdown-menu, .context-menu', '下拉 / 右键菜单'],
    ['.modal-card, .modal-sheet, .settings-modal, [role="dialog"]', '弹窗面板'],
  ];
  for (const [sel, name] of checks) {
    if (el.closest(sel)) return name;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return '输入框 / 下拉框';
  if (tag === 'button' || el.closest('button')) return '按钮';
  if (tag === 'svg' || el.closest('svg')) return '图标';
  return '界面区域';
}

function inspectChartCanvas(
  el: Element,
  host: Element,
  clientX: number,
  clientY: number,
): ThemeInspectResult {
  const hostRect = host.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();

  // Detect Y-axis (right strip) vs X-axis (bottom strip) vs main candle area
  const isSeparateYCanvas =
    el.tagName === 'CANVAS' &&
    elRect.width > 16 &&
    elRect.width < hostRect.width * 0.32 &&
    elRect.right >= hostRect.right - 10;

  const isSeparateXCanvas =
    el.tagName === 'CANVAS' &&
    elRect.height > 12 &&
    elRect.height < 48 &&
    elRect.bottom >= hostRect.bottom - 10;

  const fallbackYWidth = Math.min(76, Math.max(56, Math.round(hostRect.width * 0.1)));
  const fallbackXHeight = 28;

  const isYAxis =
    isSeparateYCanvas ||
    (!isSeparateXCanvas &&
      clientX >= hostRect.right - fallbackYWidth &&
      clientY < hostRect.bottom - fallbackXHeight);

  const isXAxis =
    isSeparateXCanvas || (!isYAxis && clientY >= hostRect.bottom - fallbackXHeight);

  if (isYAxis) {
    const rect: InspectorHighlightRect = isSeparateYCanvas
      ? toRect(elRect)
      : {
          left: Math.round(hostRect.right - fallbackYWidth),
          top: Math.round(hostRect.top),
          width: fallbackYWidth,
          height: Math.max(0, Math.round(hostRect.height - fallbackXHeight)),
        };

    const items: InspectorTargetItem[] = [
      makeChartItem('yAxisTickTextColor', 'axes', '价格文字', '文字'),
      makeChartItem('yAxisLineColor', 'axes', '轴线', '线条'),
      makeChartItem('yAxisTickLineColor', 'axes', '刻度短线', '线条'),
      makeChartItem('lastTagBg', 'axes', '最新价标签底', '背景'),
      makeChartItem('countdownBg', 'axes', '倒计时底色', '背景'),
      makeChartItem('overlayTagBg', 'axes', '画图轴标底', '背景'),
      makeChartItem('overlayTagColor', 'axes', '画图轴标字', '文字'),
      makeFontItem('yAxisFont'),
      makeFontItem('lastPriceFont'),
      makeFontItem('countdownFont'),
      makeFontItem('crosshairPriceFont'),
      makeSizeItem('axisTextSize', 'K线全局刻度'),
    ];

    return {
      regionName: '价格轴（Y轴）',
      primaryTab: 'axes',
      primaryRowKey: 'chart:yAxisTickTextColor',
      rect,
      items,
    };
  }

  if (isXAxis) {
    const rect: InspectorHighlightRect = isSeparateXCanvas
      ? toRect(elRect)
      : {
          left: Math.round(hostRect.left),
          top: Math.round(hostRect.bottom - fallbackXHeight),
          width: Math.round(hostRect.width),
          height: fallbackXHeight,
        };

    const items: InspectorTargetItem[] = [
      makeChartItem('xAxisTickTextColor', 'axes', '时间文字', '文字'),
      makeChartItem('xAxisLineColor', 'axes', '轴线', '线条'),
      makeChartItem('xAxisTickLineColor', 'axes', '刻度短线', '线条'),
      makeChartItem('crosshairTimeBg', 'axes', '时间浮标底', '背景'),
      makeChartItem('overlayTagBg', 'axes', '画图轴标底', '背景'),
      makeChartItem('overlayTagColor', 'axes', '画图轴标字', '文字'),
      makeFontItem('xAxisFont'),
      makeFontItem('crosshairTimeFont'),
      makeSizeItem('axisTextSize', 'K线全局刻度'),
    ];

    return {
      regionName: '时间轴（X轴）',
      primaryTab: 'axes',
      primaryRowKey: 'chart:xAxisTickTextColor',
      rect,
      items,
    };
  }

  // Main K-line canvas
  const rect: InspectorHighlightRect = {
    left: Math.round(hostRect.left),
    top: Math.round(hostRect.top),
    width: Math.max(0, Math.round(hostRect.width - fallbackYWidth)),
    height: Math.max(0, Math.round(hostRect.height - fallbackXHeight)),
  };

  const items: InspectorTargetItem[] = [];
  addUnique(items, makeCssItem('--chart-bg', '背景'));
  items.push(
    makeChartItem('gridColor', 'chart', '网格线', '线条'),
    makeChartItem('upColor', 'chart', '阳线实体', 'K线'),
    makeChartItem('downColor', 'chart', '阴线实体', 'K线'),
    makeChartItem('highColor', 'chart', '最高价标注', '文字'),
    makeChartItem('crosshairLineColor', 'axes', '十字线颜色', '线条'),
    makeFontItem('highLowFont'),
  );

  return {
    regionName: 'K 线主画布',
    primaryTab: 'chart',
    primaryRowKey: 'css:--chart-bg',
    rect,
    items,
  };
}

function getElementVisibleText(el: Element): string {
  // Only inspect shallow text to avoid grabbing huge container text
  const raw = (el.textContent ?? '').trim();
  if (raw.length <= 120) return raw;
  return raw.slice(0, 120);
}

/**
 * Inspects a DOM element (or chart canvas region) and returns the ThemeLab tabs,
 * color tokens, and font slots that control it.
 */
export function inspectElementForThemeLab(
  rawTarget: Element | null,
  clientX: number,
  clientY: number,
  index: CssRuleIndex,
): ThemeInspectResult | null {
  if (!rawTarget) return null;
  if (rawTarget.closest('.theme-lab-panel, .tl-picker-overlay, .tl-picker-tooltip')) {
    return null;
  }

  // Normalize SVG sub-elements (<path>, <rect>, <line>, etc.) to their <svg> or enclosing button
  let el: Element = rawTarget;
  const svgOwner = el.closest('svg');
  if (svgOwner) {
    el = svgOwner.closest('button') ?? svgOwner;
  }

  // Check overlays sitting on top of the chart before falling through to canvas host
  const specialOverlay = el.closest(
    '.axis-extreme-tag, .replay-bar, .hud-ohlc, .kline-tooltip-card, .chart-watermark',
  );

  if (!specialOverlay) {
    const canvasHost = el.closest('.chart-canvas-host');
    if (canvasHost) {
      return inspectChartCanvas(el, canvasHost, clientX, clientY);
    }
  }

  const items: InspectorTargetItem[] = [];
  const regionName = resolveRegionName(el);

  // 1. Semantic high-confidence items for specialized components
  if (el.closest('.axis-extreme-tag')) {
    addUnique(items, makeCssItem('--extreme-tag-bg'));
    addUnique(items, makeCssItem('--extreme-tag-color'));
    addUnique(items, makeCssItem('--extreme-tag-border'));
    addUnique(items, makeFontItem('extremeTagFont'));
  } else if (el.closest('.bottom-statusbar')) {
    addUnique(items, makeCssItem('--statusbar-bg'));
    addUnique(items, makeCssItem('--statusbar-fg'));
    addUnique(items, makeCssItem('--statusbar-border'));
    if (el.closest('.status-pill-btn')) {
      addUnique(items, makeCssItem('--statusbar-active-bg'));
      addUnique(items, makeCssItem('--statusbar-active-fg'));
    }
    addUnique(items, makeFontItem('statusbarFont'));
  } else if (el.closest('.replay-bar')) {
    addUnique(items, makeCssItem('--replay-bar-bg'));
    addUnique(items, makeCssItem('--replay-bar-fg'));
    addUnique(items, makeCssItem('--replay-bar-muted'));
    addUnique(items, makeCssItem('--replay-bar-border'));
    addUnique(items, makeFontItem('replayBarFont'));
    addUnique(items, makeSizeItem('replayBarSize', '回放条字号', 'components'));
  } else if (el.closest('.hud-ohlc')) {
    addUnique(items, makeFontItem('hudFont'));
    addUnique(items, makeSizeItem('hudSize', '读数栏字号', 'components'));
    addUnique(items, makeCssItem('--text-primary'));
    addUnique(items, makeCssItem('--text-muted'));
  } else if (el.closest('.kline-tooltip-card')) {
    addUnique(items, makeCssItem('--tooltip-bg'));
    addUnique(items, makeCssItem('--tooltip-border'));
    addUnique(items, makeFontItem('cjkFont'));
    addUnique(items, makeFontItem('numFont'));
  } else if (el.closest('.chart-watermark')) {
    addUnique(items, makeCssItem('--watermark-color'));
  } else if (el.closest('.fund-drawer-sheet, .fund-compact-shell, .fund-trend-modal')) {
    if (el.closest('.fund-trend-company-chip, .fund-drawer-code, .fund-compact-sub')) {
      addUnique(items, makeSizeItem('fundChipSize', '品种标字号', 'company'));
    } else if (el.closest('.fund-trend-title, .fund-drawer-name, .fund-compact-name')) {
      addUnique(items, makeSizeItem('fundTitleSize', '标题字号', 'company'));
    } else if (el.closest('.fund-metric-value, .fund-trend-hero-val')) {
      addUnique(items, makeSizeItem('fundNumSize', '大数字字号', 'company'));
    } else {
      addUnique(items, makeSizeItem('fundSize', '正文字号', 'company'));
    }
    if (el.closest('.bento-card')) {
      addUnique(items, makeCssItem('--fund-card-bg'));
      addUnique(items, makeCssItem('--fund-card-border'));
      addUnique(items, makeCssItem('--fund-card-hover-bg'));
    } else if (el.closest('.fund-drawer-sheet')) {
      addUnique(items, makeCssItem('--fund-drawer-bg'));
    }
    const isMono = Boolean(el.closest('.mono'));
    if (isMono) {
      addUnique(items, makeFontItem('fundNumFont'));
    }
    addUnique(items, makeFontItem('fundFont'));
    if (!isMono) {
      addUnique(items, makeFontItem('fundNumFont'));
    }
  }

  // 2. Dynamic CSS rule & inline style variable extraction (element + up to 4 ancestors)
  let foundTextColor = false;
  let foundBgColor = false;
  let foundBorderColor = false;
  let foundFontVar = false;
  let foundUiFontSize = false;

  let cur: Element | null = el;
  for (let depth = 0; cur && depth < 5; depth++, cur = cur.parentElement) {
    if (cur === document.body || cur === document.documentElement) break;

    // Inline styles first (highest specificity)
    if (cur instanceof HTMLElement && cur.style.length > 0) {
      const inlineTokens = extractTokensFromStyle(cur.style);
      for (const tok of inlineTokens) {
        if (UI_FONT_SIZE_VARS.has(tok.varName)) {
          foundUiFontSize = true;
          continue;
        }
        const fontSlot = FONT_CSS_VAR_TO_SLOT[tok.varName];
        if (fontSlot) {
          foundFontVar = true;
          addUnique(items, makeFontItem(fontSlot));
          continue;
        }
        if (tok.bucket === 'text' && (!foundTextColor || depth === 0)) {
          foundTextColor = true;
          addUnique(items, makeCssItem(tok.varName, '文字'));
        } else if (tok.bucket === 'bg' && (!foundBgColor || depth === 0)) {
          foundBgColor = true;
          addUnique(items, makeCssItem(tok.varName, '背景'));
        } else if (tok.bucket === 'border' && depth <= 1 && !foundBorderColor) {
          foundBorderColor = true;
          addUnique(items, makeCssItem(tok.varName, '边框'));
        } else if (depth === 0) {
          addUnique(items, makeCssItem(tok.varName));
        }
      }
    }

    // Matched stylesheet rules
    for (let r = 0; r < index.rules.length; r++) {
      const rule = index.rules[r];
      let matched = false;
      try {
        matched = cur.matches(rule.selector);
      } catch {
        continue;
      }
      if (!matched) continue;

      for (const tok of rule.tokens) {
        if (UI_FONT_SIZE_VARS.has(tok.varName)) {
          foundUiFontSize = true;
          continue;
        }
        const fontSlot = FONT_CSS_VAR_TO_SLOT[tok.varName];
        if (fontSlot) {
          foundFontVar = true;
          addUnique(items, makeFontItem(fontSlot));
          continue;
        }
        if (tok.varName === '--font-sans' || tok.varName === '--font-cjk') {
          foundFontVar = true;
          continue;
        }
        if (tok.bucket === 'text') {
          if (depth === 0 || !foundTextColor) {
            foundTextColor = true;
            addUnique(items, makeCssItem(tok.varName, '文字'));
          }
        } else if (tok.bucket === 'bg') {
          if (depth === 0 || !foundBgColor) {
            foundBgColor = true;
            addUnique(items, makeCssItem(tok.varName, '背景'));
          }
        } else if (tok.bucket === 'border') {
          if (depth <= 1 && !foundBorderColor) {
            foundBorderColor = true;
            addUnique(items, makeCssItem(tok.varName, '边框'));
          }
        } else if (depth === 0) {
          addUnique(items, makeCssItem(tok.varName));
        }
      }
    }

    // Stop walking up once we have the primary surface & text context
    if (foundTextColor && foundBgColor && depth >= 1) break;
  }

  // 3. Icon detection
  if (rawTarget.closest('svg') || el.querySelector(':scope > svg')) {
    addUnique(items, makeCssItem('--icon-fg', '图标'));
  }

  // 4. Typography detection based on actual visible text & .mono class
  const text = getElementVisibleText(el);
  const inCompany = Boolean(el.closest('.fund-drawer-sheet, .fund-compact-shell, .fund-trend-modal'));
  const inSpecializedFontComp = Boolean(
    el.closest('.axis-extreme-tag, .bottom-statusbar, .replay-bar, .hud-ohlc'),
  );
  const hasMono = Boolean(el.closest('.mono'));

  if (!inCompany && !inSpecializedFontComp) {
    const hasCjk = /[\u4e00-\u9fff]/.test(text);
    const hasLatinOrSym = /[A-Za-z0-9%]/.test(text);

    if (hasMono) {
      addUnique(items, makeFontItem('numFont'));
    }
    if (hasCjk) {
      addUnique(items, makeFontItem('cjkFont'));
    }
    if (hasLatinOrSym && !hasMono) {
      addUnique(items, makeFontItem('latinFont'));
    }
    // If element has text but only matched via fallback
    if (text.length > 0 && !hasCjk && !hasLatinOrSym && !hasMono && foundFontVar) {
      addUnique(items, makeFontItem('cjkFont'));
    }
  }

  if (foundUiFontSize || (text.length > 0 && !inSpecializedFontComp)) {
    addUnique(items, makeSizeItem('uiFontSize', '界面正文'));
  }

  // Fallback if element didn't match any explicit variable
  if (items.length === 0) {
    addUnique(items, makeCssItem('--bg-surface', '背景'));
    addUnique(items, makeCssItem('--text-primary', '文字'));
    addUnique(items, makeFontItem('cjkFont'));
  }

  // Limit to clean top items (keep colors + fonts balanced, max 8)
  const colorItems = items.filter((i) => i.kind === 'color').slice(0, 5);
  const fontItems = items.filter((i) => i.kind !== 'color').slice(0, 4);
  const finalItems = [...colorItems, ...fontItems];

  // Determine primary navigation target:
  // Specialized tabs (components / company / chart / axes) take precedence over generic 'ui'
  const specializedItem =
    finalItems.find((i) => i.tab !== 'ui' && i.tab !== 'font') ??
    finalItems.find((i) => i.kind === 'color') ??
    finalItems[0];

  return {
    regionName,
    primaryTab: specializedItem.tab,
    primaryRowKey: specializedItem.rowKey,
    primaryFontSlot: specializedItem.fontSlot,
    rect: toRect(el.getBoundingClientRect()),
    items: finalItems,
  };
}
