import type { DeepPartial, OverlayEvent, OverlayStyle } from 'klinecharts';

export interface FibLevelItem {
  value: number;
  color: string;
  enabled: boolean;
}

/** Font keys saved before any installed font could be picked: label and CSS family list. */
export const DRAWING_TEXT_FONTS: Record<string, { label: string; family: string }> = {
  yahei: { label: '微软雅黑', family: "'Microsoft YaHei UI', 'Microsoft YaHei', 'PingFang SC', sans-serif" },
  hei: { label: '黑体', family: "SimHei, 'Heiti SC', sans-serif" },
  song: { label: '宋体', family: "SimSun, 'Songti SC', serif" },
  kai: { label: '楷体', family: "KaiTi, STKaiti, 'Kaiti SC', serif" },
  mono: { label: '等宽', family: "'Cascadia Mono', 'JetBrains Mono', Consolas, 'Microsoft YaHei UI', monospace" },
};

/** Weight and family for a drawing's text; unset fields keep the chart's. */
export function resolveDrawingTextFont(
  cfg: Pick<DrawingConfig, 'textBold' | 'textItalic' | 'textFont'>,
  baseWeight: string | number = 'normal',
): { weight?: string; family?: string } {
  const out: { weight?: string; family?: string } = {};
  if (cfg.textBold || cfg.textItalic) {
    out.weight = `${cfg.textItalic ? 'italic ' : ''}${cfg.textBold ? 700 : baseWeight}`;
  }
  if (cfg.textFont) {
    out.family =
      DRAWING_TEXT_FONTS[cfg.textFont]?.family ?? `"${cfg.textFont.replace(/["\\]/g, '')}", sans-serif`;
  }
  return out;
}

export interface DrawingConfig {
  color?: string;
  lineWidth?: number;
  lineStyle?: 'solid' | 'dashed';
  fillOpacity?: number;
  /** Background on/off; off keeps `fillOpacity` for when it is turned back on. */
  showFill?: boolean;
  extendLeft?: boolean;
  extendRight?: boolean;
  showMidline?: boolean;
  text?: string;
  /** Label color / size for `text`; unset follows the line color and the tool's size. */
  textColor?: string;
  textSize?: number;
  textBold?: boolean;
  textItalic?: boolean;
  /** Installed font family (or an older DRAWING_TEXT_FONTS key); unset uses the chart's font. */
  textFont?: string;
  /** Box behind plain text (the text tool); unset draws none. */
  textBackground?: string;
  fibLevels?: FibLevelItem[];
  fibReverse?: boolean;
  fibShowPrices?: boolean;
  fibShowPercents?: boolean;
  fibPercentMode?: 'ratio' | 'percent';
  fibShowTrendline?: boolean;
  fibLabelAlign?: 'left' | 'center' | 'right';
  fibLabelVAlign?: 'top' | 'middle' | 'bottom';
  fibFontSize?: number;
  /** One color for every level line and band; unset keeps each level's own color. */
  fibOneColor?: string;
  /** Trend line stroke; its color is `color`. Level lines use `lineWidth` / `lineStyle`. */
  fibTrendWidth?: number;
  fibTrendStyle?: 'solid' | 'dashed';
  /** Space levels by log price; applies only while the price axis is logarithmic. */
  fibLogScale?: boolean;
  /** Pitchfork median line; unset follows the main line. */
  medianColor?: string;
  medianWidth?: number;
  medianStyle?: 'solid' | 'dashed';
  /** Regression trend: upper / lower deviation lines and the Pearson's R badge. */
  showUpper?: boolean;
  showLower?: boolean;
  showPearson?: boolean;
  /** Gann box: horizontal (price) and vertical (time) levels, their ratio labels, direction. */
  gannShowPrice?: boolean;
  gannShowTime?: boolean;
  gannShowLabels?: boolean;
  gannReverse?: boolean;
  /** Long / short position: account size, risk per trade and leverage. */
  posAccount?: number;
  posRisk?: number;
  posRiskUnit?: 'percent' | 'amount';
  posLeverage?: number;
}

export type PositionSizing = Required<
  Pick<DrawingConfig, 'posAccount' | 'posRisk' | 'posRiskUnit' | 'posLeverage'>
>;

const POSITION_DEFAULTS_STORAGE_KEY = 'antitrade:position-defaults-v1';
const BUILTIN_POSITION_SIZING: PositionSizing = {
  posAccount: 10000,
  posRisk: 1,
  posRiskUnit: 'percent',
  posLeverage: 1,
};

function positiveOr(val: unknown, fallback: number): number {
  return typeof val === 'number' && Number.isFinite(val) && val > 0 ? val : fallback;
}

function parsePositionSizing(obj: Record<string, unknown>, base: PositionSizing): PositionSizing {
  return {
    posAccount: positiveOr(obj.posAccount, base.posAccount),
    posRisk: positiveOr(obj.posRisk, base.posRisk),
    posRiskUnit:
      obj.posRiskUnit === 'amount' || obj.posRiskUnit === 'percent' ? obj.posRiskUnit : base.posRiskUnit,
    posLeverage: positiveOr(obj.posLeverage, base.posLeverage),
  };
}

/** Last sizing confirmed in a position's settings; new positions start from it. */
export function loadPositionDefaults(): PositionSizing {
  if (typeof window === 'undefined' || !window.localStorage) return { ...BUILTIN_POSITION_SIZING };
  try {
    const raw = window.localStorage.getItem(POSITION_DEFAULTS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...BUILTIN_POSITION_SIZING };
    }
    return parsePositionSizing(parsed as Record<string, unknown>, BUILTIN_POSITION_SIZING);
  } catch {
    return { ...BUILTIN_POSITION_SIZING };
  }
}

export function savePositionDefaults(cfg: DrawingConfig): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean = parsePositionSizing(cfg as Record<string, unknown>, loadPositionDefaults());
    window.localStorage.setItem(POSITION_DEFAULTS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export interface SelectedDrawingSnapshot {
  id: string;
  name: string;
  lock: boolean;
  points: Array<{ timestamp?: number; dataIndex?: number; value?: number }>;
  extendData: DrawingConfig;
  styles: Record<string, unknown>;
}

export interface DrawingToolMeta {
  label: string;
  supportsFill?: boolean;
  supportsExtend?: boolean;
  supportsExtendLeft?: boolean;
  supportsMidline?: boolean;
  supportsText?: boolean;
  isFib?: boolean;
  fibPreset?: 'retracement' | 'extension' | 'channel';
  isFreehand?: boolean;
  isPosition?: boolean;
  /** Has a median line with its own stroke and optional extra lines (pitchforks). */
  isPitchfork?: boolean;
  /** Label of the `showMidline` option when it is not a middle line. */
  midlineLabel?: string;
  /** Draws only its text: no line width or style to set. */
  textOnly?: boolean;
  /** Filled marks (bubbles, pins, flags): a color, but no line width or style. */
  colorOnly?: boolean;
  /** Plain text that can get a box behind it (`textBackground`). */
  textBackgroundOption?: boolean;
  defaultColor?: string;
  defaultLineWidth?: number;
  defaultFillOpacity?: number;
  /** The fill is the drawing itself (volume profile bars), not a background: no on/off. */
  fillIsBody?: boolean;
  defaultShowMidline?: boolean;
  defaultText?: string;
  pointLabels: string[];
}

export const DEFAULT_FIB_LEVELS: FibLevelItem[] = [
  { value: 0, color: '#787b86', enabled: true },
  { value: 0.236, color: '#f44336', enabled: true },
  { value: 0.382, color: '#ff9800', enabled: true },
  { value: 0.5, color: '#4caf50', enabled: true },
  { value: 0.618, color: '#009688', enabled: true },
  { value: 0.786, color: '#2196f3', enabled: true },
  { value: 1, color: '#787b86', enabled: true },
  { value: 1.272, color: '#9c27b0', enabled: false },
  { value: 1.618, color: '#2962ff', enabled: false },
  { value: 2.618, color: '#e91e63', enabled: false },
];

export const DEFAULT_FIB_EXT_LEVELS: FibLevelItem[] = [
  { value: 0, color: '#787b86', enabled: true },
  { value: 0.236, color: '#f44336', enabled: true },
  { value: 0.382, color: '#ff9800', enabled: true },
  { value: 0.5, color: '#4caf50', enabled: true },
  { value: 0.618, color: '#009688', enabled: true },
  { value: 0.786, color: '#2196f3', enabled: true },
  { value: 1, color: '#787b86', enabled: true },
  { value: 1.618, color: '#2962ff', enabled: true },
  { value: 2.618, color: '#e91e63', enabled: false },
  { value: 3.618, color: '#9c27b0', enabled: false },
  { value: 4.236, color: '#e0a629', enabled: false },
];

export const DEFAULT_FIB_CHANNEL_LEVELS: FibLevelItem[] = [
  { value: 0, color: '#787b86', enabled: true },
  { value: 0.236, color: '#f44336', enabled: true },
  { value: 0.382, color: '#ff9800', enabled: true },
  { value: 0.5, color: '#4caf50', enabled: true },
  { value: 0.618, color: '#009688', enabled: true },
  { value: 0.786, color: '#2196f3', enabled: true },
  { value: 1, color: '#787b86', enabled: true },
  { value: 1.618, color: '#2962ff', enabled: false },
  { value: 2.618, color: '#e91e63', enabled: false },
];

export type PointEditField = 'both' | 'price' | 'time';

/**
 * Which coordinates of each anchor can be edited. A 4-point long / short box
 * keeps target and stop on the entry's bar and the right edge on its price,
 * so those fields are hidden instead of offered and then ignored.
 */
export function getPointEditFields(toolName: string, pointCount: number): PointEditField[] {
  const fields: PointEditField[] = Array.from({ length: pointCount }, () => 'both');
  if ((toolName === 'longPosition' || toolName === 'shortPosition') && pointCount >= 4) {
    fields[1] = 'price';
    fields[2] = 'price';
    fields[3] = 'time';
  }
  return fields;
}

export function getDefaultFibLevelsForTool(toolName: string): FibLevelItem[] {
  const preset = DRAWING_TOOL_META[toolName]?.fibPreset;
  if (preset === 'extension') return cloneFibLevels(DEFAULT_FIB_EXT_LEVELS);
  if (preset === 'channel') return cloneFibLevels(DEFAULT_FIB_CHANNEL_LEVELS);
  return cloneFibLevels(DEFAULT_FIB_LEVELS);
}

export const DRAWING_TOOL_META: Record<string, DrawingToolMeta> = {
  // ===== 1. Trend Lines, Channels & Pitchforks =====
  segment: {
    label: '趋势线段',
    supportsExtend: true,
    supportsExtendLeft: true,
    supportsText: true,
    pointLabels: ['起点', '终点'],
  },
  rayLine: {
    label: '射线',
    supportsText: true,
    pointLabels: ['起点', '方向点'],
  },
  infoLine: {
    label: '信息线',
    supportsText: true,
    pointLabels: ['起点', '终点'],
  },
  straightLine: {
    label: '延长线',
    supportsText: true,
    pointLabels: ['锚点 1', '锚点 2'],
  },
  trendAngle: {
    label: '趋势角度',
    supportsText: true,
    pointLabels: ['起点', '角度方向点'],
  },
  horizontalStraightLine: {
    label: '水平线',
    supportsText: true,
    pointLabels: ['价格线'],
  },
  horizontalRayLine: {
    label: '水平射线',
    supportsExtendLeft: true,
    supportsText: true,
    pointLabels: ['起点'],
  },
  priceLine: {
    label: '价格线',
    supportsText: true,
    pointLabels: ['价格线'],
  },
  verticalStraightLine: {
    label: '垂直线',
    supportsText: true,
    pointLabels: ['时间点'],
  },
  crossLine: {
    label: '十字线',
    supportsText: true,
    pointLabels: ['交叉点'],
  },
  parallelStraightLine: {
    label: '平行通道',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    defaultShowMidline: false,
    pointLabels: ['通道起点', '通道终点', '通道宽度点'],
  },
  priceChannelLine: {
    label: '等距价格通道',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    defaultShowMidline: true,
    pointLabels: ['通道起点', '通道终点', '通道宽度点'],
  },
  regressionTrend: {
    label: '回归趋势',
    supportsFill: true,
    supportsExtend: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.11,
    defaultShowMidline: true,
    pointLabels: ['样本起点', '样本终点'],
  },
  flatTopBottom: {
    label: '平顶 / 平底通道',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.12,
    defaultShowMidline: true,
    pointLabels: ['斜边起点', '斜边终点', '水平边价格点'],
  },
  disjointChannel: {
    label: '不相交通道',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.12,
    defaultShowMidline: false,
    pointLabels: ['边界 1 起点', '边界 1 终点', '边界 2 锚点'],
  },
  pitchfork: {
    isPitchfork: true,
    midlineLabel: '附加线',
    label: '干草叉',
    supportsFill: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.08,
    defaultShowMidline: true,
    pointLabels: ['枢纽原点', '上轨锚点', '下轨锚点'],
  },
  schiffPitchfork: {
    isPitchfork: true,
    midlineLabel: '附加线',
    label: '希夫干草叉',
    supportsFill: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.08,
    defaultShowMidline: true,
    pointLabels: ['枢纽原点', '上轨锚点', '下轨锚点'],
  },
  modifiedSchiffPitchfork: {
    isPitchfork: true,
    midlineLabel: '附加线',
    label: '调整希夫干草叉',
    supportsFill: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.08,
    defaultShowMidline: true,
    pointLabels: ['枢纽原点', '上轨锚点', '下轨锚点'],
  },
  insidePitchfork: {
    isPitchfork: true,
    midlineLabel: '附加线',
    label: '内部分叉线',
    supportsFill: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.08,
    defaultShowMidline: true,
    pointLabels: ['基线点 1', '基线点 2', '中线方向点'],
  },

  // ===== 2. Fibonacci & Gann =====
  fibonacciLine: {
    label: '斐波那契回调',
    isFib: true,
    fibPreset: 'retracement',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    defaultLineWidth: 1.25,
    defaultFillOpacity: 0.1,
    pointLabels: ['起始极值', '结束极值'],
  },
  fibExtension: {
    label: '斐波那契趋势扩展',
    isFib: true,
    fibPreset: 'extension',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    defaultLineWidth: 1.25,
    defaultFillOpacity: 0.09,
    pointLabels: ['趋势起点', '趋势终点', '回调点'],
  },
  fibChannel: {
    label: '斐波那契通道',
    isFib: true,
    fibPreset: 'channel',
    supportsFill: true,
    supportsExtend: true,
    supportsExtendLeft: true,
    defaultLineWidth: 1.25,
    defaultFillOpacity: 0.09,
    pointLabels: ['通道起点', '通道终点', '通道宽度点'],
  },
  fibTimeZone: {
    label: '斐波那契时区',
    supportsText: true,
    defaultLineWidth: 1.25,
    pointLabels: ['起始时间', '基准周期点'],
  },
  fibSpeedFan: {
    label: '斐波那契速度阻力扇',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.2,
    defaultFillOpacity: 0.08,
    pointLabels: ['扇形原点', '参考极值点'],
  },
  fibTrendTime: {
    label: '斐波那契趋势时间',
    supportsText: true,
    defaultLineWidth: 1.2,
    pointLabels: ['基准起点', '基准终点', '投影起点'],
  },
  fibCircles: {
    label: '斐波那契圈',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.2,
    defaultFillOpacity: 0.06,
    pointLabels: ['圆心', '参考半径点'],
  },
  fibSpiral: {
    label: '斐波那契螺旋',
    supportsText: true,
    defaultLineWidth: 1.4,
    pointLabels: ['螺旋中心', '起始半径点'],
  },
  fibSpeedArcs: {
    label: '斐波那契速度阻力弧',
    supportsText: true,
    defaultLineWidth: 1.25,
    pointLabels: ['起始点', '弧心极值点'],
  },
  fibWedge: {
    label: '斐波那契楔形',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.2,
    defaultFillOpacity: 0.08,
    pointLabels: ['楔形顶点', '边界点 1', '边界点 2'],
  },
  pitchfan: {
    label: '倾斜扇形',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.2,
    defaultFillOpacity: 0.08,
    pointLabels: ['扇形顶点', '边界点 1', '边界点 2'],
  },
  gannBox: {
    label: '江恩箱',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.15,
    defaultFillOpacity: 0.09,
    pointLabels: ['对角线起点', '对角线终点'],
  },
  gannSquareFixed: {
    label: '固定江恩正方',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.15,
    defaultFillOpacity: 0.08,
    pointLabels: ['正方原点', '边长参考点'],
  },
  gannSquare: {
    label: '江恩正方',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.15,
    defaultFillOpacity: 0.08,
    pointLabels: ['对角线起点', '对角线终点'],
  },
  gannFan: {
    label: '江恩扇',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.2,
    defaultFillOpacity: 0.06,
    pointLabels: ['扇形原点', '1×1 基准点'],
  },

  // ===== 3. Chart Patterns, Elliott Waves & Cycles =====
  xabcdPattern: {
    label: 'XABCD 形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['X 点', 'A 点', 'B 点', 'C 点', 'D 点'],
  },
  cypherPattern: {
    label: 'Cypher 赛福形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['X 点', 'A 点', 'B 点', 'C 点', 'D 点'],
  },
  abcdPattern: {
    label: 'ABCD 形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.12,
    pointLabels: ['A 点', 'B 点', 'C 点', 'D 点'],
  },
  trianglePattern: {
    label: '三角形形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['A 点', 'B 点', 'C 点', 'D 点'],
  },
  threeDrivesPattern: {
    label: '三驱动形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.12,
    pointLabels: ['起点', '驱动 1', '回调 A', '驱动 2', '回调 B', '驱动 3', '终点'],
  },
  headShouldersPattern: {
    label: '头肩形态',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['起点', '左肩', '左颈线', '头部', '右颈线', '右肩', '终点'],
  },
  elliottImpulse: {
    label: '艾略特驱动浪 (12345)',
    supportsText: true,
    pointLabels: ['(0) 起点', '(1) 浪', '(2) 浪', '(3) 浪', '(4) 浪', '(5) 浪'],
  },
  elliottCorrection: {
    label: '艾略特调整浪 (ABC)',
    supportsText: true,
    pointLabels: ['(0) 起点', '(A) 浪', '(B) 浪', '(C) 浪'],
  },
  elliottTriangle: {
    label: '艾略特三角浪 (ABCDE)',
    supportsText: true,
    pointLabels: ['(0) 起点', '(A) 浪', '(B) 浪', '(C) 浪', '(D) 浪', '(E) 浪'],
  },
  elliottDoubleCombo: {
    label: '艾略特双重联合浪 (WXY)',
    supportsText: true,
    pointLabels: ['(0) 起点', '(W) 浪', '(X) 浪', '(Y) 浪'],
  },
  elliottTripleCombo: {
    label: '艾略特三重联合浪 (WXYXZ)',
    supportsText: true,
    pointLabels: ['(0) 起点', '(W) 浪', '(X) 浪', '(Y) 浪', '(XX) 浪', '(Z) 浪'],
  },
  cyclicLines: {
    label: '循环周期线',
    supportsText: true,
    defaultLineWidth: 1.25,
    pointLabels: ['周期起点', '周期终点'],
  },
  timeCycles: {
    label: '时间周期弧',
    supportsFill: true,
    supportsText: true,
    defaultLineWidth: 1.25,
    defaultFillOpacity: 0.08,
    pointLabels: ['周期起点', '周期终点'],
  },
  sineLine: {
    label: '正弦波',
    supportsText: true,
    defaultLineWidth: 1.5,
    pointLabels: ['波峰 / 波谷 1', '波谷 / 波峰 2'],
  },

  // ===== 4. Prediction, Volume & Measurement =====
  longPosition: {
    label: '多头仓位',
    isPosition: true,
    supportsFill: true,
    supportsText: true,
    defaultColor: '#12b886',
    defaultFillOpacity: 0.16,
    pointLabels: ['开仓入场价', '止盈目标价', '止损价', '右边界'],
  },
  shortPosition: {
    label: '空头仓位',
    isPosition: true,
    supportsFill: true,
    supportsText: true,
    defaultColor: '#f23645',
    defaultFillOpacity: 0.16,
    pointLabels: ['开仓入场价', '止盈目标价', '止损价', '右边界'],
  },
  forecast: {
    label: '仓位预测',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['预测起点', '目标终点'],
  },
  barsPattern: {
    label: 'K线形态克隆',
    supportsText: true,
    defaultLineWidth: 1.25,
    pointLabels: ['样本区间起点', '样本区间终点', '投影落点'],
  },
  ghostFeed: {
    label: '模拟K线',
    supportsText: true,
    defaultLineWidth: 1.25,
    pointLabels: ['模拟起点', '模拟终点'],
  },
  projectionArc: {
    label: '扇形投影',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['投影顶点', '边线点 1', '边线点 2'],
  },
  anchoredVwap: {
    label: '锚定 VWAP',
    supportsFill: true,
    supportsText: true,
    defaultColor: '#e0a629',
    defaultFillOpacity: 0.08,
    pointLabels: ['锚定起始K线'],
  },
  fixedRangeVolumeProfile: {
    fillIsBody: true,
    label: '固定范围成交量分布图',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.35,
    pointLabels: ['范围起点', '范围终点'],
  },
  anchoredVolumeProfile: {
    fillIsBody: true,
    label: '锚定成交量分布图',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.35,
    pointLabels: ['锚定起始K线'],
  },
  priceRange: {
    label: '价格范围',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['起始价格', '结束价格'],
  },
  dateRange: {
    label: '日期范围',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.14,
    pointLabels: ['起始时间', '结束时间'],
  },
  measureRange: {
    label: '测量',
    supportsText: true,
    pointLabels: ['测距起点', '测距终点'],
  },

  // ===== 5. Brushes, Arrows & Geometric Shapes =====
  brush: {
    label: '自由画笔',
    isFreehand: true,
    defaultLineWidth: 2,
    pointLabels: ['起点'],
  },
  highlighter: {
    label: '荧光笔',
    isFreehand: true,
    defaultColor: '#e0a629',
    defaultLineWidth: 14,
    pointLabels: ['起点'],
  },
  arrowLine: {
    label: '箭头线',
    supportsText: true,
    pointLabels: ['箭尾', '箭头'],
  },
  arrowMarker: {
    label: '箭头标记',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.28,
    pointLabels: ['起点', '箭头方向'],
  },
  arrowMarkUp: {
    label: '向上箭头标记',
    supportsText: true,
    defaultColor: '#12b886',
    pointLabels: ['标记点'],
  },
  arrowMarkDown: {
    label: '向下箭头标记',
    supportsText: true,
    defaultColor: '#f23645',
    pointLabels: ['标记点'],
  },
  arrowMarkLeft: {
    label: '向左箭头标记',
    supportsText: true,
    defaultColor: '#5e8bff',
    pointLabels: ['标记点'],
  },
  arrowMarkRight: {
    label: '向右箭头标记',
    supportsText: true,
    defaultColor: '#5e8bff',
    pointLabels: ['标记点'],
  },
  rectBox: {
    label: '矩形',
    supportsFill: true,
    supportsExtend: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    defaultShowMidline: true,
    pointLabels: ['对角线起点', '对角线终点'],
  },
  rotatedRect: {
    label: '旋转矩形',
    supportsFill: true,
    supportsMidline: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    defaultShowMidline: false,
    pointLabels: ['底边起点', '底边终点', '高度点'],
  },
  pathTool: {
    label: '路径折线',
    supportsText: true,
    pointLabels: ['节点 1', '节点 2', '节点 3', '节点 4', '终点'],
  },
  circleShape: {
    label: '圆',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    pointLabels: ['圆心', '圆周半径点'],
  },
  ellipseShape: {
    label: '椭圆',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    pointLabels: ['长轴起点', '长轴终点', '短轴半径点'],
  },
  polylineShape: {
    label: '多边形',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    pointLabels: ['顶点 1', '顶点 2', '顶点 3', '顶点 4', '顶点 5'],
  },
  triangleShape: {
    label: '三角形',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.13,
    pointLabels: ['顶点 1', '顶点 2', '顶点 3'],
  },
  arcShape: {
    label: '弧形',
    supportsFill: true,
    supportsText: true,
    defaultFillOpacity: 0.08,
    pointLabels: ['弧起点', '弧终点', '弧度控制点'],
  },
  curveShape: {
    label: '曲线',
    supportsText: true,
    pointLabels: ['起点', '终点', '弯曲控制点'],
  },
  doubleCurveShape: {
    label: '双曲线',
    supportsText: true,
    pointLabels: ['起点', '终点', '控制点 1', '控制点 2'],
  },

  // ===== 6. Text & Annotations =====
  textNote: {
    label: '文字',
    supportsText: true,
    textOnly: true,
    textBackgroundOption: true,
    defaultText: '文字标注',
    pointLabels: ['文字位置'],
  },
  simpleAnnotation: {
    label: '文字气泡标注',
    supportsText: true,
    colorOnly: true,
    defaultText: '关键位',
    pointLabels: ['标注锚点'],
  },
  notePin: {
    label: '注释便签',
    supportsText: true,
    colorOnly: true,
    textBackgroundOption: true,
    defaultText: '注释',
    pointLabels: ['注释锚点'],
  },
  signpost: {
    label: '指示牌',
    supportsText: true,
    colorOnly: true,
    defaultText: '指示牌',
    pointLabels: ['锚点'],
  },
  callout: {
    label: '对话框标注',
    supportsText: true,
    colorOnly: true,
    defaultText: '备注说明',
    pointLabels: ['指向锚点', '对话框位置'],
  },
  priceLabel: {
    label: '价签',
    supportsText: true,
    colorOnly: true,
    pointLabels: ['价格点'],
  },
  simpleTag: {
    label: '价格标签线',
    supportsText: true,
    pointLabels: ['价格点'],
  },
  flagMark: {
    label: '旗形标记',
    supportsText: true,
    colorOnly: true,
    defaultColor: '#f23645',
    pointLabels: ['旗杆锚点'],
  },
};

export const ALL_DRAWING_TOOL_NAMES = Object.keys(DRAWING_TOOL_META);

const FIB_TEMPLATE_STORAGE_KEY = 'antitrade:fib-default-v1';

export function cloneFibLevels(levels: FibLevelItem[]): FibLevelItem[] {
  return levels.map((lv) => ({
    value: Number(lv.value),
    color: String(lv.color || '#787b86'),
    enabled: Boolean(lv.enabled),
  }));
}

function clampFillOpacity(val: unknown, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(0, Math.min(0.5, val));
}

export function normalizeDrawingConfig(
  toolName: string,
  rawExtendData: unknown,
  defaultColor = '#5e8bff',
): DrawingConfig {
  let obj: Record<string, unknown> = {};
  if (typeof rawExtendData === 'string') {
    obj = { text: rawExtendData };
  } else if (rawExtendData && typeof rawExtendData === 'object' && !Array.isArray(rawExtendData)) {
    obj = rawExtendData as Record<string, unknown>;
  }

  const meta = DRAWING_TOOL_META[toolName];
  const isFib = Boolean(meta?.isFib);
  const hasFill = Boolean(meta?.supportsFill);

  const lineWidth =
    typeof obj.lineWidth === 'number' && Number.isFinite(obj.lineWidth) && obj.lineWidth > 0
      ? obj.lineWidth
      : meta?.defaultLineWidth ?? (isFib ? 1.25 : 1.5);

  const lineStyle: 'solid' | 'dashed' =
    obj.lineStyle === 'dashed' ? 'dashed' : 'solid';

  const color =
    typeof obj.color === 'string' && obj.color.trim()
      ? obj.color.trim()
      : meta?.defaultColor || defaultColor;

  const cfg: DrawingConfig = {
    color,
    lineWidth,
    lineStyle,
  };

  if (typeof obj.text === 'string') {
    cfg.text = obj.text;
  } else if (meta?.defaultText) {
    cfg.text = meta.defaultText;
  }

  if (typeof obj.textColor === 'string' && obj.textColor.trim()) {
    cfg.textColor = obj.textColor.trim();
  }
  if (typeof obj.textSize === 'number' && Number.isFinite(obj.textSize) && obj.textSize > 0) {
    cfg.textSize = obj.textSize;
  }
  if (obj.textBold === true) cfg.textBold = true;
  if (obj.textItalic === true) cfg.textItalic = true;
  if (typeof obj.textFont === 'string' && obj.textFont.trim()) {
    cfg.textFont = obj.textFont.trim();
  }
  if (typeof obj.textBackground === 'string' && obj.textBackground.trim()) {
    cfg.textBackground = obj.textBackground.trim();
  }

  if (typeof obj.extendLeft === 'boolean') {
    cfg.extendLeft = obj.extendLeft;
  }
  if (typeof obj.extendRight === 'boolean') {
    cfg.extendRight = obj.extendRight;
  }

  if (hasFill) {
    cfg.fillOpacity = clampFillOpacity(
      obj.fillOpacity,
      meta?.defaultFillOpacity ?? (isFib ? 0.1 : 0.13),
    );
    if (!meta?.fillIsBody) {
      cfg.showFill = obj.showFill !== false;
      // Drawings saved before the on/off switch hid their background with opacity 0.
      if (obj.showFill === undefined && cfg.fillOpacity === 0) {
        cfg.showFill = false;
        cfg.fillOpacity = meta?.defaultFillOpacity ?? (isFib ? 0.1 : 0.13);
      }
    }
  }

  if (meta?.supportsMidline) {
    cfg.showMidline =
      typeof obj.showMidline === 'boolean'
        ? obj.showMidline
        : Boolean(meta.defaultShowMidline);
  }

  if (meta?.isPosition) {
    Object.assign(cfg, parsePositionSizing(obj, loadPositionDefaults()));
  }

  if (meta?.isPitchfork) {
    if (typeof obj.medianColor === 'string' && obj.medianColor.trim()) {
      cfg.medianColor = obj.medianColor.trim();
    }
    if (typeof obj.medianWidth === 'number' && Number.isFinite(obj.medianWidth) && obj.medianWidth > 0) {
      cfg.medianWidth = obj.medianWidth;
    }
    if (obj.medianStyle === 'solid' || obj.medianStyle === 'dashed') cfg.medianStyle = obj.medianStyle;
  }

  if (toolName === 'regressionTrend') {
    cfg.showUpper = obj.showUpper !== false;
    cfg.showLower = obj.showLower !== false;
    cfg.showPearson = obj.showPearson !== false;
  }

  if (toolName === 'gannBox') {
    cfg.gannShowPrice = obj.gannShowPrice !== false;
    cfg.gannShowTime = obj.gannShowTime !== false;
    cfg.gannShowLabels = obj.gannShowLabels !== false;
    cfg.gannReverse = obj.gannReverse === true;
  }

  if (isFib) {
    const rawLevels = Array.isArray(obj.fibLevels) ? obj.fibLevels : [];
    const parsedLevels: FibLevelItem[] = [];
    for (const item of rawLevels) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<FibLevelItem>;
      if (typeof rec.value === 'number' && Number.isFinite(rec.value)) {
        parsedLevels.push({
          value: rec.value,
          color:
            typeof rec.color === 'string' && rec.color.trim()
              ? rec.color.trim()
              : '#787b86',
          enabled: rec.enabled !== false,
        });
      }
    }

    cfg.fibLevels =
      parsedLevels.length > 0 ? parsedLevels : getDefaultFibLevelsForTool(toolName);
    cfg.fibReverse = Boolean(obj.fibReverse);
    cfg.fibShowPrices = obj.fibShowPrices !== false;
    cfg.fibShowPercents = obj.fibShowPercents !== false;
    cfg.fibPercentMode = obj.fibPercentMode === 'percent' ? 'percent' : 'ratio';
    cfg.fibShowTrendline = obj.fibShowTrendline !== false;
    cfg.fibLabelAlign =
      obj.fibLabelAlign === 'right' || obj.fibLabelAlign === 'center' ? obj.fibLabelAlign : 'left';
    cfg.fibLabelVAlign =
      obj.fibLabelVAlign === 'middle' || obj.fibLabelVAlign === 'bottom' ? obj.fibLabelVAlign : 'top';
    cfg.fibFontSize = positiveOr(obj.fibFontSize, 11);
    if (typeof obj.fibOneColor === 'string' && obj.fibOneColor.trim()) {
      cfg.fibOneColor = obj.fibOneColor.trim();
    }
    cfg.fibTrendWidth = positiveOr(obj.fibTrendWidth, 1);
    cfg.fibTrendStyle = obj.fibTrendStyle === 'solid' ? 'solid' : 'dashed';
    cfg.fibLogScale = obj.fibLogScale === true;
  }

  return cfg;
}

/** Fill alpha to draw with: 0 while the background is switched off. */
export function fillAlpha(cfg: DrawingConfig): number | undefined {
  return cfg.showFill === false ? 0 : cfg.fillOpacity;
}

export function computeFibLevelPrices(
  p0: number,
  p1: number,
  levels: FibLevelItem[],
  reverse: boolean,
  logScale = false,
): Array<FibLevelItem & { price: number }> {
  const result: Array<FibLevelItem & { price: number }> = [];
  // Log spacing needs positive prices; otherwise fall back to linear.
  const useLog = logScale && p0 > 0 && p1 > 0;
  const [from, to] = reverse ? [p0, p1] : [p1, p0];
  for (const lv of levels) {
    if (!lv.enabled || !Number.isFinite(lv.value)) continue;
    const price = useLog
      ? Math.exp(Math.log(from) + (Math.log(to) - Math.log(from)) * lv.value)
      : from + (to - from) * lv.value;
    result.push({
      value: lv.value,
      color: lv.color,
      enabled: lv.enabled,
      price,
    });
  }
  return result;
}

/** A level's color, or the drawing's single color when one is set. */
export function fibLevelColor(cfg: DrawingConfig, levelColor: string): string {
  return cfg.fibOneColor || levelColor;
}

/** Each Fibonacci tool remembers its own last settings (the retracement keeps the old key). */
function fibDefaultsKey(toolName: string): string {
  return toolName === 'fibonacciLine' ? FIB_TEMPLATE_STORAGE_KEY : `${FIB_TEMPLATE_STORAGE_KEY}:${toolName}`;
}

/** Settings a new drawing of this Fibonacci tool starts with; {} until one was saved. */
export function loadFibDefaults(toolName: string): Partial<DrawingConfig> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(fibDefaultsKey(toolName));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return normalizeDrawingConfig(toolName, parsed);
  } catch {
    return {};
  }
}

/** Remembers a Fibonacci drawing's settings for the next one of the same tool. */
export function saveFibDefaults(toolName: string, cfg: Partial<DrawingConfig>): void {
  if (!DRAWING_TOOL_META[toolName]?.isFib) return;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const clean: Partial<DrawingConfig> = normalizeDrawingConfig(toolName, cfg);
    delete clean.text;
    window.localStorage.setItem(fibDefaultsKey(toolName), JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export function buildOverlayStylesPatch(cfg: DrawingConfig): DeepPartial<OverlayStyle> {
  const linePatch: Record<string, unknown> = {};
  if (typeof cfg.color === 'string' && cfg.color) {
    linePatch.color = cfg.color;
  }
  if (typeof cfg.lineWidth === 'number' && Number.isFinite(cfg.lineWidth)) {
    linePatch.size = cfg.lineWidth;
  }
  if (cfg.lineStyle === 'dashed' || cfg.lineStyle === 'solid') {
    linePatch.style = cfg.lineStyle;
    linePatch.dashedValue = [4, 4];
  }
  return {
    line: linePatch,
  } as DeepPartial<OverlayStyle>;
}

export interface RightClickDrawingCallbacks {
  onCanceled?: () => void;
}

/**
 * Right-click on a drawing. While a tool is armed or a shape is half drawn it keeps or
 * cancels that shape; a finished drawing is left alone (never deleted) and the chart's
 * own menu opens as anywhere else. Returns whether the click was used here.
 */
export function createOverlayRightClickHandler(params: {
  removeOverlay: (id: string) => void;
  callbacks: RightClickDrawingCallbacks;
}) {
  const { removeOverlay, callbacks } = params;
  return (ev: OverlayEvent<unknown>): boolean => {
    // klinecharts deletes the overlay on right-click unless this is called.
    const prevent = (ev as { preventDefault?: () => void }).preventDefault;
    prevent?.();

    const step = ev.overlay.currentStep;
    // Armed (waiting for first point): keep the tool armed so left-click can draw.
    if (step === 1) {
      return true;
    }

    // Mid-drawing (placed at least 1 point, not yet finished): cancel current shape & re-arm tool.
    if (step !== -1) {
      removeOverlay(ev.overlay.id);
      callbacks.onCanceled?.();
      return true;
    }

    return false;
  };
}
