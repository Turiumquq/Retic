import { MARKET_LABELS } from './defaults.js';
import type { CompanyFundamentals, Instrument } from './types.js';
import { cryptoContractKind } from './cryptoContract.js';

export interface SymbolIdentityInfo {
  /** Full company / instrument name (e.g. "Intel Corporation", "贵州茅台酒股份有限公司"). */
  fullName: string;
  /** Exchange / venue label displayed after the dot (e.g. "NASDAQ", "上交所", "HKEX"). */
  exchange: string;
  /** Hierarchical classification parts joined with " · " (e.g. ["信息技术", "半导体产品"]). */
  categories: string[];
  /** Whether clicking the full name opens the Company Fundamentals drawer. */
  canOpenFundamentals: boolean;
}

const INDUSTRY_TO_SECTOR_RULES: ReadonlyArray<[RegExp, string]> = [
  [
    /半导体|软件|电脑|计算机|硬件|储存|存储|电子元件|电子设备|电子制造|技术硬件|通讯设备|通信设备|网络设备|云计算|互联网服务与基础设施|信息科技|资讯科技|数据中心|芯片|集成电路/,
    '信息技术',
  ],
  [
    /互动媒体|媒体|娱乐|电信|无线电|有线电视|广播|电影|游戏|广告|出版|社交|通讯服务|通信服务/,
    '通讯服务',
  ],
  [
    /汽车|零售|百货|酒店|餐饮|餐馆|休闲|旅游|服装|鞋|纺织|奢侈品|家居|家电|消费电子|教育|博彩|电商|非必需消费/,
    '非日常生活消费品',
  ],
  [/食品|饮料|白酒|啤酒|乳制品|烟草|农业|农产品|个人用品|家庭用品|日用品|超市|必需消费/, '日常消费品'],
  [/制药|医药|生物科技|生物技术|医疗|保健|医院|器械|生命科学|诊断/, '医疗保健'],
  [/银行|保险|证券|资本市场|投资银行|资产管理|消费金融|金融服务|信托|期货经纪|多元金融|支付/, '金融'],
  [
    /航空|航天|国防|军工|机械|工业|建筑|工程|铁路|公路|海运|航运|物流|货运|快递|电气设备|电力设备|能源设备|商业服务|专业服务|环保|贸易/,
    '工业',
  ],
  [/石油|天然气|油气|煤炭|炼油|综合能源|能源/, '能源'],
  [/采矿|矿业|金属|黄金|白银|铜|铝|钢铁|化工|化学|建材|水泥|纸|林木|包装|原材料|材料/, '原材料'],
  [/电力|燃气|水务|公用事业|新能源发电|可再生能源/, '公用事业'],
  [/房地产|物业|REIT|不动产|园区开发/, '房地产'],
];

export function isEtfInstrument(inst: Pick<Instrument, 'symbol' | 'name'>): boolean {
  const name = inst.name || '';
  return /(?<![A-Za-z])ETF(?![A-Za-z])/i.test(name) || /交易型开放式指数基金/.test(name);
}

/**
 * Infer a top-level Chinese GICS sector from an Eastmoney Chinese industry label
 * when `profile.sector` is absent (e.g. older cache entries or offline fallback).
 */
export function inferChineseSectorFromIndustry(industry?: string): string | undefined {
  const s = (industry ?? '').trim();
  if (!s) return undefined;
  for (const [pattern, sector] of INDUSTRY_TO_SECTOR_RULES) {
    if (pattern.test(s)) return sector;
  }
  return undefined;
}

/**
 * Format a company's sector + industry into clean classification breadcrumb parts
 * (e.g. `["信息技术", "半导体产品"]` or `["食品饮料", "白酒"]`), avoiding duplicates.
 */
export function formatProfileCategories(
  profile?: Partial<CompanyFundamentals['profile']>,
): string[] {
  if (!profile) return [];
  const rawIndustry = (profile.industry ?? '').trim();
  const rawSector = (profile.sector ?? '').trim();

  if (rawIndustry && /[-—/]/.test(rawIndustry)) {
    const segs = rawIndustry
      .split(/[-—/]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length >= 2) {
      const top = rawSector || segs[0];
      const leaf = segs[segs.length - 1];
      return leaf && leaf !== top ? [top, leaf] : [top];
    }
  }

  const sector = rawSector || inferChineseSectorFromIndustry(rawIndustry);
  if (sector && rawIndustry) {
    return sector === rawIndustry ? [sector] : [sector, rawIndustry];
  }
  if (rawIndustry) return [rawIndustry];
  if (sector) return [sector];
  return [];
}

/**
 * Format a concise, user-facing exchange/venue label for the symbol subheader.
 */
export function resolveSubheaderExchange(inst: Instrument): string {
  const ex = (inst.exchange ?? '').trim();
  if (ex && !/^\d+$/.test(ex)) {
    const upper = ex.toUpperCase();
    if (inst.market === 'CN_A') {
      if (upper === 'SH' || upper === 'SSE') return '上交所';
      if (upper === 'SZ' || upper === 'SZSE') return '深交所';
      if (upper === 'BJ' || upper === 'BSE') return '北交所';
    }
    if (upper === 'QQZS') return '全球指数';
    return ex;
  }
  if (inst.market === 'CN_A' && inst.secid) {
    const [mkt, code = ''] = inst.secid.split('.');
    if (mkt === '1') return '上交所';
    if (/^(8|4|92)/.test(code)) return '北交所';
    return '深交所';
  }
  return MARKET_LABELS[inst.market] || '';
}

function resolveFallbackCategories(inst: Instrument): string[] {
  if (isEtfInstrument(inst)) {
    return ['基金', 'ETF'];
  }
  switch (inst.market) {
    case 'CRYPTO': {
      const kind = cryptoContractKind(inst.symbol);
      return ['加密货币', kind === 'perpetual' ? '永续合约' : kind === 'delivery' ? '交割合约' : '现货'];
    }
    case 'FOREX':
      return ['外汇', '货币对'];
    case 'FUTURES': {
      const text = `${inst.symbol} ${inst.name}`;
      if (/XAU|XAG|GOLD|SILVER|黄金|白银|沪金|沪银/i.test(text)) {
        return ['大宗商品', '贵金属'];
      }
      if (/CFD/i.test(inst.exchange ?? '')) {
        return ['期货', '差价合约'];
      }
      return ['期货', '商品期货'];
    }
    case 'INDEX': {
      const text = `${inst.symbol} ${inst.name}`;
      if (/UDI|DXY|美元指数/i.test(text)) {
        return ['指数', '外汇指数'];
      }
      return ['指数', '股票指数'];
    }
    case 'LOCAL':
      return ['本地数据'];
    default:
      return [];
  }
}

/**
 * Build TradingView-style symbol identity metadata displayed directly beneath
 * the company name in the watchlist symbol details panel.
 */
export function resolveSymbolIdentity(
  inst: Instrument,
  profile?: Partial<CompanyFundamentals['profile']>,
): SymbolIdentityInfo {
  const isEquityMarket =
    inst.market === 'CN_A' || inst.market === 'HK' || inst.market === 'US';
  const isEtf = isEtfInstrument(inst);
  const canOpenFundamentals = isEquityMarket && !isEtf;

  let fullName = inst.name || inst.symbol;
  if (profile) {
    if (inst.market === 'US') {
      fullName = profile.enName || profile.name || fullName;
    } else if (inst.market === 'CN_A' || inst.market === 'HK') {
      fullName = profile.name || profile.enName || fullName;
    }
  }

  const exchange = resolveSubheaderExchange(inst);
  const profileCategories = formatProfileCategories(profile);
  const categories =
    profileCategories.length > 0
      ? profileCategories
      : resolveFallbackCategories(inst);

  return {
    fullName,
    exchange,
    categories,
    canOpenFundamentals,
  };
}
