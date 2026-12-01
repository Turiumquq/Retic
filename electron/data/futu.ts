/// <reference path="./futu-api.d.ts" />
import type ftWebsocket from 'futu-api';
import type {
  Candle,
  DataSourceHealth,
  ExtendedHoursQuote,
  ExtendedSessionKind,
  Instrument,
  OrderBookLevel,
  OrderBookSnapshot,
  Quote,
  Timeframe,
  TradeTick,
} from '../../src/shared/types.js';
import { classifyUsSession } from '../../src/shared/sessionUtils.js';
import { parseEastmoneyTimestamp, toFiniteNumber } from './eastmoney.js';
import { parseUsEasternTimestamp } from './sina.js';

export interface FutuConfig {
  enabled: boolean;
  host: string;
  port: number;
  wsKey: string;
  useSsl: boolean;
}

export interface FutuSecurity {
  market: number;
  code: string;
}

export const FUTU_MARKET = {
  HK: 1,
  US: 11,
  CN_SH: 21,
  CN_SZ: 22,
} as const;

const KL_TYPE_MAP: Partial<Record<Timeframe, number>> = {
  '1m': 1,
  '5m': 6,
  '15m': 7,
  '30m': 8,
  '1h': 9,
  '4h': 15,
  '1d': 2,
  '1w': 3,
  '1M': 4,
};

const SUB_TYPE_MAP: Partial<Record<Timeframe, number>> = {
  '1m': 11,
  '5m': 7,
  '15m': 8,
  '30m': 9,
  '1h': 10,
  '4h': 21,
  '1d': 6,
  '1w': 12,
  '1M': 13,
};

const FUTU_CMD_UPDATE_KL = 3007;
const FUTU_CMD_UPDATE_TICKER = 3011;
const FUTU_CMD_UPDATE_ORDERBOOK = 3013;
const FUTU_SUB_ORDERBOOK = 2;
const FUTU_SUB_TICKER = 4;
const FUTU_CONNECT_TIMEOUT_MS = 3000;
const FUTU_FAIL_COOLDOWN_MS = 30_000;

export function instrumentToFutuSecurity(instrument: Instrument): FutuSecurity | null {
  if (
    instrument.source === 'local' ||
    instrument.market === 'CRYPTO' ||
    instrument.market === 'FUTURES' ||
    instrument.market === 'FOREX'
  ) {
    return null;
  }

  const secid = (instrument.secid || instrument.id).trim();
  const dot = secid.indexOf('.');
  const mkt = dot > 0 ? secid.slice(0, dot) : '';
  const sym = (dot > 0 ? secid.slice(dot + 1) : instrument.symbol).trim();
  if (!sym) return null;

  if (mkt === '1') {
    return { market: FUTU_MARKET.CN_SH, code: sym };
  }
  if (mkt === '0') {
    return { market: FUTU_MARKET.CN_SZ, code: sym };
  }
  if (mkt === '100') {
    const upper = sym.toUpperCase();
    if (upper === 'HSI') return { market: FUTU_MARKET.HK, code: '800000' };
    if (upper === 'NDX') return { market: FUTU_MARKET.US, code: '.NDX' };
    if (upper === 'IXIC') return { market: FUTU_MARKET.US, code: '.IXIC' };
    if (upper === 'SPX') return { market: FUTU_MARKET.US, code: '.SPX' };
    if (upper === 'DJIA') return { market: FUTU_MARKET.US, code: '.DJI' };
    return null;
  }
  if (mkt === '116' || instrument.market === 'HK') {
    return { market: FUTU_MARKET.HK, code: sym.padStart(5, '0') };
  }
  if (mkt === '105' || mkt === '106' || mkt === '107' || instrument.market === 'US') {
    return { market: FUTU_MARKET.US, code: sym.toUpperCase().replace(/_/g, '.') };
  }

  return null;
}

export function timeframeToFutuKLType(tf: Timeframe): number {
  return KL_TYPE_MAP[tf] ?? 2;
}

export function timeframeToFutuSubType(tf: Timeframe): number {
  return SUB_TYPE_MAP[tf] ?? 6;
}

function formatCstDateString(ms: number): string {
  const cst = new Date(ms + 8 * 60 * 60 * 1000);
  const y = cst.getUTCFullYear();
  const m = String(cst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(cst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeFutuHistoryDateRange(
  tf: Timeframe,
  limit: number,
  endTime?: number,
): { beginTime: string; endTime: string } {
  const safeLimit = Math.max(1, limit);
  const endMs = endTime && Number.isFinite(endTime) ? endTime : Date.now() + 24 * 60 * 60 * 1000;

  let lookbackDays: number;
  switch (tf) {
    case '1m':
      lookbackDays = Math.max(5, Math.ceil(safeLimit / 180) + 4);
      break;
    case '5m':
      lookbackDays = Math.max(18, Math.ceil(safeLimit / 36) + 7);
      break;
    case '15m':
      lookbackDays = Math.max(45, Math.ceil(safeLimit / 12) + 12);
      break;
    case '30m':
      lookbackDays = Math.max(90, Math.ceil(safeLimit / 6) + 15);
      break;
    case '1h':
      lookbackDays = Math.max(180, Math.ceil(safeLimit / 3) + 20);
      break;
    case '4h':
      lookbackDays = Math.max(400, safeLimit * 2);
      break;
    case '1d':
      lookbackDays = Math.max(60, Math.ceil(safeLimit * 1.7) + 15);
      break;
    case '1w':
      lookbackDays = Math.max(180, safeLimit * 8 + 30);
      break;
    case '1M':
      lookbackDays = Math.max(365, safeLimit * 35 + 60);
      break;
    default:
      lookbackDays = Math.max(60, Math.ceil(safeLimit * 1.7) + 15);
  }

  const cappedDays = Math.min(lookbackDays, 365 * 20);
  const beginMs = endMs - cappedDays * 24 * 60 * 60 * 1000;

  return {
    beginTime: formatCstDateString(beginMs),
    endTime: formatCstDateString(endMs),
  };
}

function fromProtobufNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === 'string') {
    return toFiniteNumber(val, 0);
  }
  if (val && typeof val === 'object') {
    const obj = val as { toNumber?: unknown; low?: unknown; high?: unknown };
    if (typeof obj.toNumber === 'function') {
      const n = (obj.toNumber as () => number)();
      return Number.isFinite(n) ? n : 0;
    }
    if (typeof obj.low === 'number' && typeof obj.high === 'number') {
      const n = obj.high * 4294967296 + (obj.low >>> 0);
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

export function parseFutuKLine(kl: Record<string, unknown>, market: number): Candle | null {
  if (!kl || kl.isBlank === true) return null;

  const tsSec = Number(kl.timestamp);
  let timestamp: number;
  if (Number.isFinite(tsSec) && tsSec > 0) {
    timestamp = Math.round(tsSec * 1000);
  } else {
    const timeStr = String(kl.time ?? '').trim();
    if (!timeStr) return null;
    timestamp =
      market === FUTU_MARKET.US
        ? parseUsEasternTimestamp(timeStr)
        : parseEastmoneyTimestamp(timeStr);
  }

  const open = Number(kl.openPrice);
  const high = Number(kl.highPrice);
  const low = Number(kl.lowPrice);
  const close = Number(kl.closePrice);

  if (
    !Number.isFinite(timestamp) ||
    !Number.isFinite(open) ||
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close)
  ) {
    return null;
  }

  const hpVol = Number(kl.hpVolume);
  const volume = Number.isFinite(hpVol) && hpVol > 0 ? hpVol : fromProtobufNumber(kl.volume);
  const turnover = toFiniteNumber(kl.turnover, 0);

  return {
    timestamp,
    open,
    high,
    low,
    close,
    volume,
    turnover,
  };
}

function parseFutuExtendedData(
  raw: unknown,
  session: ExtendedSessionKind,
  regularPrice: number,
  updatedAt: number,
): ExtendedHoursQuote | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const extPrice = toFiniteNumber(obj.price, 0);
  if (extPrice <= 0) return undefined;
  const hasChangeVal = obj.changeVal !== undefined && Number.isFinite(Number(obj.changeVal));
  const change = hasChangeVal ? Number(obj.changeVal) : extPrice - regularPrice;
  const hasChangeRate = obj.changeRate !== undefined && Number.isFinite(Number(obj.changeRate));
  const changePercent = hasChangeRate
    ? Number(obj.changeRate)
    : regularPrice > 0
      ? (change / regularPrice) * 100
      : 0;
  const volume = fromProtobufNumber(obj.volume);
  return {
    session,
    price: extPrice,
    change,
    changePercent,
    volume: volume > 0 ? volume : undefined,
    updatedAt,
  };
}

export function parseFutuSnapshot(
  snapshot: Record<string, unknown>,
  inst: Instrument,
  nowMs = Date.now(),
): Quote | null {
  const basic = snapshot?.basic as Record<string, unknown> | undefined;
  if (!basic) return null;

  const price = toFiniteNumber(basic.curPrice, 0);
  if (price <= 0) return null;

  const prevClose = toFiniteNumber(basic.lastClosePrice, price);
  const open = toFiniteNumber(basic.openPrice, price);
  const high = toFiniteNumber(basic.highPrice, price);
  const low = toFiniteNumber(basic.lowPrice, price);
  const volume = fromProtobufNumber(basic.volume);
  const change = price - prevClose;
  const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;
  const upd = Number(basic.updateTimestamp);
  const updatedAt = Number.isFinite(upd) && upd > 0 ? Math.round(upd * 1000) : nowMs;

  let extendedQuote: ExtendedHoursQuote | undefined;
  if (inst.market === 'US') {
    const usSession = classifyUsSession(nowMs);
    if (usSession !== 'regular') {
      const pre = parseFutuExtendedData(basic.preMarket, 'pre', price, updatedAt);
      const post = parseFutuExtendedData(basic.afterMarket, 'post', price, updatedAt);
      const overnight = parseFutuExtendedData(basic.overnight, 'overnight', price, updatedAt);
      if (usSession === 'pre') {
        extendedQuote = pre ?? overnight ?? post;
      } else if (usSession === 'post') {
        extendedQuote = post;
      } else {
        extendedQuote = overnight ?? post;
      }
    }
  }

  return {
    id: inst.id,
    symbol: inst.symbol,
    name: inst.name,
    price,
    prevClose,
    change,
    changePercent,
    high,
    low,
    open,
    volume,
    updatedAt,
    extendedQuote,
  };
}

interface KlPushListener {
  subId: string;
  security: FutuSecurity;
  klType: number;
  subType: number;
  rehabType: number;
  onCandle: (candle: Candle) => void;
}

interface OrderBookPushListener {
  subId: string;
  security: FutuSecurity;
  instrument: Instrument;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  trades: TradeTick[];
  onSnapshot: (snapshot: OrderBookSnapshot) => void;
}

function parseFutuOrderBookSide(
  rows: unknown,
  side: 'bid' | 'ask',
): OrderBookLevel[] {
  if (!Array.isArray(rows)) return [];
  const out: OrderBookLevel[] = [];
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const price = Number(item.price);
    const hpVol = Number(item.hpVolume);
    const volume =
      Number.isFinite(hpVol) && hpVol > 0 ? hpVol : fromProtobufNumber(item.volume);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
      continue;
    }
    const orderCount = Number(item.orederCount);
    out.push(
      Number.isFinite(orderCount) && orderCount > 0
        ? { price, volume, orderCount }
        : { price, volume },
    );
  }
  out.sort((a, b) => (side === 'bid' ? b.price - a.price : a.price - b.price));
  return out;
}

export function parseFutuOrderBook(
  s2c: Record<string, unknown>,
  inst: Instrument,
): OrderBookSnapshot | null {
  if (!s2c || typeof s2c !== 'object') return null;
  const bids = parseFutuOrderBookSide(s2c.orderBookBidList, 'bid');
  const asks = parseFutuOrderBookSide(s2c.orderBookAskList, 'ask');
  if (bids.length === 0 && asks.length === 0) return null;
  const maxLen = Math.max(bids.length, asks.length);
  return {
    instrumentId: inst.id,
    source: 'futu',
    sourceLabel: `富途 · ${maxLen}档`,
    transport: 'ws',
    depthKind: maxLen > 1 ? 'l2' : 'bbo',
    unitLabel: '股',
    bids,
    asks,
    supportsTrades: true,
    updatedAt: Date.now(),
  };
}

export function parseFutuTickerList(
  tickerList: Array<Record<string, unknown>>,
  market: number,
): TradeTick[] {
  if (!Array.isArray(tickerList)) return [];
  const out: TradeTick[] = [];
  for (const row of tickerList) {
    if (!row || typeof row !== 'object') continue;
    const price = Number(row.price);
    const hpVol = Number(row.hpVolume);
    const volume =
      Number.isFinite(hpVol) && hpVol > 0 ? hpVol : fromProtobufNumber(row.volume);
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(volume) || volume <= 0) {
      continue;
    }
    const tsSec = Number(row.timestamp);
    const timeStr = String(row.time ?? '').trim();
    let time: number;
    if (Number.isFinite(tsSec) && tsSec > 0) {
      time = Math.round(tsSec * 1000);
    } else if (timeStr) {
      const parsed =
        market === FUTU_MARKET.US
          ? parseUsEasternTimestamp(timeStr)
          : parseEastmoneyTimestamp(timeStr);
      time = Number.isFinite(parsed) ? parsed : Date.now();
    } else {
      time = Date.now();
    }
    const dir = Number(row.dir);
    const side: TradeTick['side'] = dir === 1 ? 'buy' : dir === 2 ? 'sell' : 'neutral';
    const seq = fromProtobufNumber(row.sequence);
    const timeTextMatch = timeStr.match(/(\d{2}:\d{2}:\d{2})$/);
    out.push({
      id: seq > 0 ? String(seq) : `${time}-${price}-${volume}-${out.length}`,
      time,
      timeText: timeTextMatch ? timeTextMatch[1] : undefined,
      price,
      volume,
      side,
    });
  }
  out.sort((a, b) => b.time - a.time);
  return out.slice(0, 50);
}

export class FutuOpenDClient {
  private config: FutuConfig;
  private client: ftWebsocket | null = null;
  private loggedIn = false;
  private connectingPromise: Promise<ftWebsocket> | null = null;
  private failCooldownUntil = 0;
  private readonly listeners = new Map<string, KlPushListener>();
  private readonly orderBookListeners = new Map<string, OrderBookPushListener>();

  constructor(initialConfig: FutuConfig) {
    this.config = { ...initialConfig };
  }

  updateConfig(next: FutuConfig): void {
    const changed =
      this.config.enabled !== next.enabled ||
      this.config.host !== next.host ||
      this.config.port !== next.port ||
      this.config.wsKey !== next.wsKey ||
      this.config.useSsl !== next.useSsl;

    this.config = { ...next };
    if (changed) {
      this.failCooldownUntil = 0;
      this.disconnect();
    }
  }

  disconnect(): void {
    this.loggedIn = false;
    this.connectingPromise = null;
    if (this.client) {
      try {
        this.client.stop();
      } catch {
        // ignore
      }
      try {
        this.client.websock?.close?.();
      } catch {
        // ignore
      }
      this.client = null;
    }
  }

  dispose(): void {
    this.listeners.clear();
    this.orderBookListeners.clear();
    this.disconnect();
  }

  private async ensureConnected(bypassCooldown = false): Promise<ftWebsocket> {
    if (!this.config.enabled) {
      throw new Error('FutuOpenD 未启用');
    }
    if (!bypassCooldown && Date.now() < this.failCooldownUntil) {
      throw new Error('FutuOpenD cooldown active');
    }

    if (this.client && this.loggedIn && this.client.websock?.isReadyConnect?.()) {
      return this.client;
    }

    if (this.connectingPromise) {
      return this.connectingPromise;
    }

    this.connectingPromise = (async () => {
      this.disconnect();

      const mod = await import('futu-api');
      const FtWebsocketCtor = mod.default;
      const wsClient = new FtWebsocketCtor();
      this.client = wsClient;

      const host = this.config.host.trim() || '127.0.0.1';
      const port =
        Number.isFinite(this.config.port) && this.config.port > 0
          ? Math.floor(this.config.port)
          : 33333;

      wsClient.onPush = (cmd, response) => {
        const s2c = response?.s2c as Record<string, unknown> | undefined;
        const security = s2c?.security as { market?: number; code?: string } | undefined;
        if (!security) return;

        if (cmd === FUTU_CMD_UPDATE_KL) {
          const klType = Number(s2c?.klType);
          const rehabType = Number(s2c?.rehabType);
          const klList = Array.isArray(s2c?.klList)
            ? (s2c.klList as Array<Record<string, unknown>>)
            : [];
          if (klList.length === 0) return;

          for (const listener of this.listeners.values()) {
            if (
              listener.security.market === security.market &&
              listener.security.code === security.code &&
              listener.klType === klType &&
              listener.rehabType === rehabType
            ) {
              for (const kl of klList) {
                const candle = parseFutuKLine(kl, listener.security.market);
                if (candle) listener.onCandle(candle);
              }
            }
          }
          return;
        }

        if (cmd === FUTU_CMD_UPDATE_ORDERBOOK && s2c) {
          for (const listener of this.orderBookListeners.values()) {
            if (
              listener.security.market === security.market &&
              listener.security.code === security.code
            ) {
              const snap = parseFutuOrderBook(s2c, listener.instrument);
              if (snap) {
                listener.bids = snap.bids;
                listener.asks = snap.asks;
                listener.onSnapshot({
                  ...snap,
                  lastPrice: listener.trades[0]?.price,
                  trades: listener.trades,
                });
              }
            }
          }
          return;
        }

        if (cmd === FUTU_CMD_UPDATE_TICKER && s2c) {
          const tickerList = Array.isArray(s2c.tickerList)
            ? (s2c.tickerList as Array<Record<string, unknown>>)
            : [];
          if (tickerList.length === 0) return;
          for (const listener of this.orderBookListeners.values()) {
            if (
              listener.security.market === security.market &&
              listener.security.code === security.code
            ) {
              const incoming = parseFutuTickerList(tickerList, listener.security.market);
              if (incoming.length === 0) continue;
              const seen = new Set(incoming.map((t) => t.id));
              const merged = [...incoming, ...listener.trades.filter((t) => !seen.has(t.id))].slice(0, 50);
              listener.trades = merged;
              if (listener.bids.length > 0 || listener.asks.length > 0) {
                const maxLen = Math.max(listener.bids.length, listener.asks.length);
                listener.onSnapshot({
                  instrumentId: listener.instrument.id,
                  source: 'futu',
                  sourceLabel: `富途 · ${maxLen}档`,
                  transport: 'ws',
                  depthKind: maxLen > 1 ? 'l2' : 'bbo',
                  unitLabel: '股',
                  bids: listener.bids,
                  asks: listener.asks,
                  lastPrice: merged[0]?.price,
                  trades: merged,
                  supportsTrades: true,
                  updatedAt: Date.now(),
                });
              }
            }
          }
        }
      };

      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finishError = (reason: string) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          this.failCooldownUntil = Date.now() + FUTU_FAIL_COOLDOWN_MS;
          this.disconnect();
          reject(new Error(reason));
        };

        const timer = setTimeout(() => {
          finishError(`FutuOpenD 连接超时 (${host}:${port})`);
        }, FUTU_CONNECT_TIMEOUT_MS);

        wsClient.onlogin = (ret, msg) => {
          if (settled) return;
          if (ret) {
            settled = true;
            clearTimeout(timer);
            this.loggedIn = true;
            this.failCooldownUntil = 0;
            if (wsClient.websock) {
              wsClient.websock.onclose = () => {
                this.loggedIn = false;
                try {
                  wsClient.websock?.killReconnectTimer?.();
                } catch {
                  // ignore
                }
              };
            }
            resolve();
          } else {
            finishError(`FutuOpenD 登录失败: ${String(msg ?? 'unknown')}`);
          }
        };

        try {
          wsClient.start(host, port, Boolean(this.config.useSsl), this.config.wsKey || '');
          if (wsClient.websock) {
            wsClient.websock.onerror = () => {
              finishError(`无法连接 FutuOpenD (${host}:${port})`);
            };
            wsClient.websock.onclose = () => {
              if (!settled) {
                finishError(`FutuOpenD 连接关闭 (${host}:${port})`);
              }
            };
          }
        } catch (err) {
          finishError(err instanceof Error ? err.message : String(err));
        }
      });

      return wsClient;
    })();

    try {
      return await this.connectingPromise;
    } finally {
      this.connectingPromise = null;
    }
  }

  async getKlines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit = 500,
    endTime?: number,
    fqt: 0 | 1 | 2 = 1,
  ): Promise<Candle[]> {
    const security = instrumentToFutuSecurity(instrument);
    if (!security) return [];

    const client = await this.ensureConnected();
    const klType = timeframeToFutuKLType(timeframe);
    const { beginTime, endTime: endDateStr } = computeFutuHistoryDateRange(
      timeframe,
      limit,
      endTime,
    );

    const res = await client.RequestHistoryKL({
      c2s: {
        rehabType: fqt,
        klType,
        security,
        beginTime,
        endTime: endDateStr,
        maxAckKLNum: Math.min(Math.max(limit, 50), 1000),
      },
    });

    const s2c = res?.s2c as { klList?: Array<Record<string, unknown>> } | undefined;
    const klList = Array.isArray(s2c?.klList) ? s2c.klList : [];

    const dedup = new Map<number, Candle>();
    for (const row of klList) {
      const candle = parseFutuKLine(row, security.market);
      if (!candle) continue;
      if (endTime && candle.timestamp >= endTime) continue;
      dedup.set(candle.timestamp, candle);
    }

    const sorted = Array.from(dedup.values()).sort((a, b) => a.timestamp - b.timestamp);
    return sorted.slice(-limit);
  }

  async getQuotes(instruments: Instrument[]): Promise<Record<string, Quote>> {
    const pairs: Array<{ inst: Instrument; security: FutuSecurity }> = [];
    for (const inst of instruments) {
      const security = instrumentToFutuSecurity(inst);
      if (security) pairs.push({ inst, security });
    }
    if (pairs.length === 0) return {};

    const client = await this.ensureConnected();
    const byKey = new Map<string, Instrument>();
    for (const { inst, security } of pairs) {
      byKey.set(`${security.market}:${security.code}`, inst);
    }

    const quotes: Record<string, Quote> = {};
    const chunkSize = 100;
    for (let i = 0; i < pairs.length; i += chunkSize) {
      const chunk = pairs.slice(i, i + chunkSize);
      const res = await client.GetSecuritySnapshot({
        c2s: {
          securityList: chunk.map((item) => item.security),
        },
      });
      const s2c = res?.s2c as { snapshotList?: Array<Record<string, unknown>> } | undefined;
      for (const snap of s2c?.snapshotList ?? []) {
        const basic = snap?.basic as { security?: { market?: number; code?: string } } | undefined;
        const sec = basic?.security;
        if (!sec || sec.market === undefined || !sec.code) continue;
        const inst = byKey.get(`${sec.market}:${sec.code}`);
        if (!inst) continue;
        const q = parseFutuSnapshot(snap, inst);
        if (q) quotes[inst.id] = q;
      }
    }

    return quotes;
  }

  async subscribeKline(
    subId: string,
    instrument: Instrument,
    timeframe: Timeframe,
    fqt: 0 | 1 | 2,
    onCandle: (candle: Candle) => void,
    _onQuote?: (quote: Quote) => void,
  ): Promise<() => void> {
    const security = instrumentToFutuSecurity(instrument);
    if (!security) {
      throw new Error('FutuOpenD unsupported instrument');
    }

    const client = await this.ensureConnected();
    const klType = timeframeToFutuKLType(timeframe);
    const subType = timeframeToFutuSubType(timeframe);

    await client.Sub({
      c2s: {
        securityList: [security],
        subTypeList: [subType],
        isSubOrUnSub: true,
        isRegOrUnRegPush: true,
        regPushRehabTypeList: [fqt],
        isFirstPush: false,
      },
    });

    this.listeners.set(subId, {
      subId,
      security,
      klType,
      subType,
      rehabType: fqt,
      onCandle,
    });

    return () => {
      const removed = this.listeners.get(subId);
      if (!removed) return;
      this.listeners.delete(subId);

      let stillNeeded = false;
      for (const other of this.listeners.values()) {
        if (
          other.security.market === removed.security.market &&
          other.security.code === removed.security.code &&
          other.subType === removed.subType
        ) {
          stillNeeded = true;
          break;
        }
      }

      if (!stillNeeded && this.client && this.loggedIn) {
        void this.client
          .Sub({
            c2s: {
              securityList: [removed.security],
              subTypeList: [removed.subType],
              isSubOrUnSub: false,
              isRegOrUnRegPush: false,
            },
          })
          .catch(() => {});
      }
    };
  }

  async subscribeOrderBook(
    subId: string,
    instrument: Instrument,
    onSnapshot: (snapshot: OrderBookSnapshot) => void,
  ): Promise<() => void> {
    const security = instrumentToFutuSecurity(instrument);
    if (!security) {
      throw new Error('FutuOpenD unsupported instrument');
    }

    const client = await this.ensureConnected();
    await client.Sub({
      c2s: {
        securityList: [security],
        subTypeList: [FUTU_SUB_ORDERBOOK, FUTU_SUB_TICKER],
        isSubOrUnSub: true,
        isRegOrUnRegPush: true,
        isFirstPush: false,
      },
    });

    const listener: OrderBookPushListener = {
      subId,
      security,
      instrument,
      bids: [],
      asks: [],
      trades: [],
      onSnapshot,
    };
    this.orderBookListeners.set(subId, listener);

    void Promise.allSettled([
      client.GetOrderBook({ c2s: { security, num: 10 } }),
      client.GetTicker({ c2s: { security, maxRetNum: 40 } }),
    ]).then(([bookRes, tickerRes]) => {
      if (!this.orderBookListeners.has(subId)) return;
      if (tickerRes.status === 'fulfilled') {
        const s2c = tickerRes.value?.s2c as { tickerList?: Array<Record<string, unknown>> } | undefined;
        if (Array.isArray(s2c?.tickerList)) {
          listener.trades = parseFutuTickerList(s2c.tickerList, security.market);
        }
      }
      if (bookRes.status === 'fulfilled') {
        const s2c = bookRes.value?.s2c as Record<string, unknown> | undefined;
        const snap = s2c ? parseFutuOrderBook(s2c, instrument) : null;
        if (snap) {
          listener.bids = snap.bids;
          listener.asks = snap.asks;
          onSnapshot({
            ...snap,
            lastPrice: listener.trades[0]?.price,
            trades: listener.trades,
          });
        }
      }
    });

    return () => {
      const removed = this.orderBookListeners.get(subId);
      if (!removed) return;
      this.orderBookListeners.delete(subId);

      let stillNeeded = false;
      for (const other of this.orderBookListeners.values()) {
        if (
          other.security.market === removed.security.market &&
          other.security.code === removed.security.code
        ) {
          stillNeeded = true;
          break;
        }
      }

      if (!stillNeeded && this.client && this.loggedIn) {
        void this.client
          .Sub({
            c2s: {
              securityList: [removed.security],
              subTypeList: [FUTU_SUB_ORDERBOOK, FUTU_SUB_TICKER],
              isSubOrUnSub: false,
              isRegOrUnRegPush: false,
            },
          })
          .catch(() => {});
      }
    };
  }

  async checkHealth(): Promise<DataSourceHealth> {
    const name = '富途 OpenD (本地网关 · 港美A股)';
    if (!this.config.enabled) {
      return {
        id: 'futu',
        name,
        ok: false,
        latencyMs: 0,
        detail: '未启用（可在上方开启）',
      };
    }

    const host = this.config.host.trim() || '127.0.0.1';
    const port =
      Number.isFinite(this.config.port) && this.config.port > 0
        ? Math.floor(this.config.port)
        : 33333;
    const proto = this.config.useSsl ? 'wss' : 'ws';
    const start = Date.now();

    try {
      const client = await this.ensureConnected(true);
      const res = await client.GetGlobalState({ c2s: { userID: 0 } });
      const s2c = res?.s2c as { serverVer?: number; qotLogined?: boolean } | undefined;
      const ver = s2c?.serverVer ? `v${s2c.serverVer}` : '';
      const qotStatus = s2c?.qotLogined ? '行情已登录' : '行情未登录';
      return {
        id: 'futu',
        name,
        ok: true,
        latencyMs: Date.now() - start,
        detail: `已连接 OpenD ${ver} (${qotStatus})`.trim(),
      };
    } catch {
      return {
        id: 'futu',
        name,
        ok: false,
        latencyMs: Date.now() - start,
        detail: `未连接 ${proto}://${host}:${port}（请确认 FutuOpenD 已启动并开启 WebSocket）`,
      };
    }
  }
}
