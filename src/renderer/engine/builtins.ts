import type {
  IndicatorInstance,
  IndicatorLineStyleConfig,
} from '../../shared/types.js';

export const DEFAULT_INDICATOR_COLORS: string[] = [
  '#2962ff',
  '#f59e0b',
  '#c084fc',
  '#22d3ee',
  '#fb7185',
  '#10b981',
  '#f97316',
  '#e879f9',
];

export interface BuiltinIndicatorMeta {
  name: string;
  title: string;
  paneType: 'overlay' | 'sub';
  description: string;
  paramLabels: string[];
  defaultParams: number[];
  variablePeriods?: boolean;
  minPeriods?: number;
  linePrefix?: string;
  lineLabels?: string[];
  periodPresets?: Array<{ label: string; periods: number[] }>;
}

export const BUILTIN_INDICATORS: BuiltinIndicatorMeta[] = [
  // 主图叠加
  {
    name: 'MA',
    title: '均线 MA',
    paneType: 'overlay',
    description: '多周期简单移动平均线',
    paramLabels: ['周期1', '周期2', '周期3', '周期4'],
    defaultParams: [5, 10, 20, 60],
    variablePeriods: true,
    minPeriods: 1,
    linePrefix: 'MA',
    periodPresets: [
      { label: '单线 20', periods: [20] },
      { label: '双线 20/60', periods: [20, 60] },
      { label: '经典四线', periods: [5, 10, 20, 60] },
      { label: '全周期', periods: [5, 10, 20, 60, 120, 250] },
    ],
  },
  {
    name: 'EMA',
    title: '指数均线 EMA',
    paneType: 'overlay',
    description: '指数平滑移动平均线',
    paramLabels: ['周期'],
    defaultParams: [20],
    variablePeriods: true,
    minPeriods: 1,
    linePrefix: 'EMA',
    periodPresets: [
      { label: '单线 20', periods: [20] },
      { label: '双线 20/50', periods: [20, 50] },
      { label: '三线 12/26/60', periods: [12, 26, 60] },
      { label: '维加斯通道 144/169', periods: [144, 169] },
    ],
  },
  {
    name: 'SMA',
    title: '加权平滑均线 SMA',
    paneType: 'overlay',
    description: '简单加权移动平均线',
    paramLabels: ['周期', '权重'],
    defaultParams: [12, 2],
    lineLabels: ['SMA 线'],
  },
  {
    name: 'BBI',
    title: '多空指数 BBI',
    paneType: 'overlay',
    description: '4条不同周期均线的均值综合多空趋势',
    paramLabels: ['周期1', '周期2', '周期3', '周期4'],
    defaultParams: [3, 6, 12, 24],
    lineLabels: ['BBI 多空线'],
  },
  {
    name: 'BOLL',
    title: '布林带 BOLL',
    paneType: 'overlay',
    description: '标准差通道衡量波动率与支撑阻力',
    paramLabels: ['周期', '倍数'],
    defaultParams: [20, 2],
    lineLabels: ['上轨 UP', '中轨 MID', '下轨 DN'],
  },
  {
    name: 'SAR',
    title: '抛物线转向 SAR',
    paneType: 'overlay',
    description: '停损转向操作点指标',
    paramLabels: ['起始步长 ×100', '递增步长 ×100', '极值 ×100'],
    defaultParams: [2, 2, 20],
  },

  // 副图指标
  {
    name: 'VOL',
    title: '成交量 VOL',
    paneType: 'sub',
    description: '成交量柱状图与可选均量线',
    paramLabels: ['均量1', '均量2'],
    defaultParams: [5, 10],
    variablePeriods: true,
    minPeriods: 0,
    linePrefix: 'MA',
    periodPresets: [
      { label: '纯量柱', periods: [] },
      { label: '双均量 5/10', periods: [5, 10] },
      { label: '三均量 5/10/20', periods: [5, 10, 20] },
    ],
  },
  {
    name: 'MACD',
    title: '指数平滑异同平均 MACD',
    paneType: 'sub',
    description: '经典趋势动量双线及红绿柱指标',
    paramLabels: ['快线', '慢线', '信号'],
    defaultParams: [12, 26, 9],
    lineLabels: ['快线 DIF', '信号线 DEA'],
  },
  {
    name: 'KDJ',
    title: '随机指标 KDJ',
    paneType: 'sub',
    description: '短线超买超卖与交叉信号指标',
    paramLabels: ['周期', 'K平滑', 'D平滑'],
    defaultParams: [9, 3, 3],
    lineLabels: ['K 线', 'D 线', 'J 线'],
  },
  {
    name: 'RSI',
    title: '相对强弱指标 RSI',
    paneType: 'sub',
    description: '多周期涨跌动量强弱',
    paramLabels: ['周期'],
    defaultParams: [14],
    variablePeriods: true,
    minPeriods: 1,
    linePrefix: 'RSI',
    periodPresets: [
      { label: '单线 14', periods: [14] },
      { label: '双线 6/14', periods: [6, 14] },
      { label: '三线 6/12/24', periods: [6, 12, 24] },
    ],
  },
  {
    name: 'BIAS',
    title: '乖离率 BIAS',
    paneType: 'sub',
    description: '股价偏离移动平均线的百分比',
    paramLabels: ['周期1', '周期2', '周期3'],
    defaultParams: [6, 12, 24],
    variablePeriods: true,
    minPeriods: 1,
    linePrefix: 'BIAS',
  },
  {
    name: 'CCI',
    title: '顺势指标 CCI',
    paneType: 'sub',
    description: '衡量价格偏离统计平均的极值程度',
    paramLabels: ['周期'],
    defaultParams: [13],
    lineLabels: ['CCI 线'],
  },
  {
    name: 'DMI',
    title: '趋向指标 DMI',
    paneType: 'sub',
    description: 'PDI/MDI/ADX 判断趋势强度',
    paramLabels: ['周期', '平滑'],
    defaultParams: [14, 6],
    lineLabels: ['PDI +DI', 'MDI -DI', 'ADX', 'ADXR'],
  },
  {
    name: 'OBV',
    title: '能量潮 OBV',
    paneType: 'sub',
    description: '累计成交量捕捉资金流入流出',
    paramLabels: ['均线周期'],
    defaultParams: [30],
    lineLabels: ['OBV 线', 'MAOBV 均线'],
  },
  {
    name: 'WR',
    title: '威廉指标 WR',
    paneType: 'sub',
    description: '区间位置超买超卖摆动指标',
    paramLabels: ['周期'],
    defaultParams: [14],
    variablePeriods: true,
    minPeriods: 1,
    linePrefix: 'WR',
    periodPresets: [
      { label: '单线 14', periods: [14] },
      { label: '双线 6/14', periods: [6, 14] },
    ],
  },
  {
    name: 'MTM',
    title: '动量指标 MTM',
    paneType: 'sub',
    description: '价格变化速度与动量均线',
    paramLabels: ['周期', '均线'],
    defaultParams: [12, 6],
    lineLabels: ['MTM 线', 'MAMTM 均线'],
  },
  {
    name: 'ROC',
    title: '变动率 ROC',
    paneType: 'sub',
    description: '价格变动速率百分比',
    paramLabels: ['周期', '均线'],
    defaultParams: [12, 6],
    lineLabels: ['ROC 线', 'MAROC 均线'],
  },
  {
    name: 'TRIX',
    title: '三重指数平滑 TRIX',
    paneType: 'sub',
    description: '过滤短期噪音的中长线趋势指标',
    paramLabels: ['周期', '均线'],
    defaultParams: [12, 9],
    lineLabels: ['TRIX 线', 'MATRIX 均线'],
  },
  {
    name: 'PSY',
    title: '心理线 PSY',
    paneType: 'sub',
    description: '上涨天数占比情绪指标',
    paramLabels: ['周期', '均线'],
    defaultParams: [12, 6],
    lineLabels: ['PSY 线', 'MAPSY 均线'],
  },
  {
    name: 'DMA',
    title: '平均线差 DMA',
    paneType: 'sub',
    description: '长短均线差值趋势',
    paramLabels: ['短期', '长期', '信号'],
    defaultParams: [10, 50, 10],
    lineLabels: ['DMA 线', 'AMA 均线'],
  },
  {
    name: 'VR',
    title: '成交量变异率 VR',
    paneType: 'sub',
    description: '上涨日与下跌日成交量比值',
    paramLabels: ['周期', '均线'],
    defaultParams: [26, 6],
    lineLabels: ['VR 线', 'MAVR 均线'],
  },
  {
    name: 'CR',
    title: '能量指标 CR',
    paneType: 'sub',
    description: '多空力量对比能量带',
    paramLabels: ['周期', '均1', '均2', '均3', '均4'],
    defaultParams: [26, 10, 20, 40, 62],
    lineLabels: ['CR 线', 'MA1', 'MA2', 'MA3', 'MA4'],
  },
  {
    name: 'BRAR',
    title: '情绪指标 BRAR',
    paneType: 'sub',
    description: '人气意愿指标',
    paramLabels: ['周期'],
    defaultParams: [26],
    lineLabels: ['BR 线', 'AR 线'],
  },
  {
    name: 'EMV',
    title: '简易波动指标 EMV',
    paneType: 'sub',
    description: '量价关系推动波动难易度',
    paramLabels: ['周期', '均线'],
    defaultParams: [14, 9],
    lineLabels: ['EMV 线', 'MAEMV 均线'],
  },
  {
    name: 'PVT',
    title: '量价趋势 PVT',
    paneType: 'sub',
    description: '结合涨跌幅加权的累计成交量',
    paramLabels: [],
    defaultParams: [],
    lineLabels: ['PVT 线'],
  },
  {
    name: 'AO',
    title: '动量震荡 AO',
    paneType: 'sub',
    description: 'Awesome Oscillator 鳄鱼动量柱',
    paramLabels: ['快线', '慢线'],
    defaultParams: [5, 34],
  },
];

export function builtinParamsRecordToArray(
  meta: BuiltinIndicatorMeta,
  params: Record<string, number | string | boolean>,
): number[] {
  return meta.defaultParams.map((defVal, idx) => {
    const val = params[`p${idx}`];
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
      return Number(val);
    }
    return defVal;
  });
}

export function builtinArrayToParamsRecord(arr: number[]): Record<string, number> {
  const rec: Record<string, number> = {};
  arr.forEach((v, idx) => {
    rec[`p${idx}`] = v;
  });
  return rec;
}

export function resolveBuiltinCalcParams(
  meta: BuiltinIndicatorMeta,
  inst: Pick<IndicatorInstance, 'params' | 'dynamicPeriods'>,
): number[] {
  if (!meta.variablePeriods) {
    return builtinParamsRecordToArray(meta, inst.params ?? {});
  }

  const minCount = meta.minPeriods ?? 1;
  if (Array.isArray(inst.dynamicPeriods)) {
    const cleaned = inst.dynamicPeriods
      .map((n) => (typeof n === 'number' && Number.isFinite(n) ? Math.max(1, Math.round(n)) : NaN))
      .filter((n) => Number.isFinite(n));
    if (cleaned.length >= minCount) {
      return cleaned;
    }
    return minCount === 0 ? [] : [...meta.defaultParams];
  }

  // Fallback for legacy persisted instances using { p0, p1, ... }
  const indexed: Array<{ idx: number; val: number }> = [];
  for (const [k, raw] of Object.entries(inst.params ?? {})) {
    const m = /^p(\d+)$/.exec(k);
    if (!m) continue;
    const num = typeof raw === 'number' ? raw : Number(raw);
    if (Number.isFinite(num)) {
      indexed.push({ idx: Number(m[1]), val: Math.max(1, Math.round(num)) });
    }
  }
  if (indexed.length > 0) {
    indexed.sort((a, b) => a.idx - b.idx);
    return indexed.map((item) => item.val);
  }

  return [...meta.defaultParams];
}

export function resolveIndicatorLineStyles(
  count: number,
  saved?: IndicatorLineStyleConfig[],
): IndicatorLineStyleConfig[] {
  const out: IndicatorLineStyleConfig[] = [];
  for (let i = 0; i < count; i++) {
    const item = saved?.[i];
    const color =
      typeof item?.color === 'string' && item.color.trim()
        ? item.color.trim()
        : DEFAULT_INDICATOR_COLORS[i % DEFAULT_INDICATOR_COLORS.length];
    const size =
      typeof item?.size === 'number' && Number.isFinite(item.size) && item.size > 0
        ? item.size
        : 1.5;
    const style: 'solid' | 'dashed' = item?.style === 'dashed' ? 'dashed' : 'solid';
    out.push({ color, size, style });
  }
  return out;
}

const SUGGESTED_PERIODS = [5, 10, 20, 30, 50, 60, 120, 144, 169, 200, 250];

export function suggestNextPeriod(existing: number[]): number {
  const used = new Set(existing.map((n) => Math.round(n)));
  const maxExisting = existing.length > 0 ? Math.max(...existing) : 0;

  for (const cand of SUGGESTED_PERIODS) {
    if (!used.has(cand) && cand > maxExisting) {
      return cand;
    }
  }
  for (const cand of SUGGESTED_PERIODS) {
    if (!used.has(cand)) {
      return cand;
    }
  }
  const last = existing[existing.length - 1] ?? 10;
  return Math.min(999, Math.max(20, Math.round(last * 2)));
}
