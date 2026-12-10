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
import {
  formatFutuUsTime,
  FUTU_US_INTRADAY_MINUTES,
  futuUsBarOpenMs,
} from './futuIntraday.js';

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

const FUTU_CMD_UPDATE_KL = 3007;
const FUTU_CMD_UPDATE_TICKER = 3011;
const FUTU_CMD_UPDATE_ORDERBOOK = 3013;
const FUTU_SUB_ORDERBOOK = 2;
const FUTU_SUB_TICKER = 4;
const FUTU_CONNECT_TIMEOUT_MS = 3000;
const FUTU_FAIL_COOLDOWN_MS = 30_000;
const FUTU_SUB_KL_1M = 11;
/** Qot_Common.Session_ALL: pre, regular, post and overnight. */
const FUTU_SESSION_ALL = 3;
/** OpenD refuses to unsubscribe within a minute of subscribing. */
const FUTU_MIN_SUB_MS = 61_000;
/** Keep an unused subscription this long so switching back reuses it. */
const FUTU_UNSUB_GRACE_MS = 60_000;
/** History requests: 60 first pages per 30 s; stay a little under. */
const FUTU_HISTORY_WINDOW_MS = 30_000;
const FUTU_HISTORY_MAX_PER_WINDOW = 55;
const FUTU_HISTORY_PAGE = 1000;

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
    // OpenAPI has no US index quotes, so only the Hang Seng maps here.
    if (upper === 'HSI') return { market: FUTU_MARKET.HK, code: '800000' };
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

interface MinuteBarListener {
  security: FutuSecurity;
  rehabType: number;
  /** Receives open-stamped 1m bars. */
  onBar: (bar: Candle) => void;
}

interface SubEntry {
  security: FutuSecurity;
  subType: number;
  extra: Record<string, unknown>;
  rehab: Set<number>;
  users: number;
  subscribedAt: number;
  unsubTimer: ReturnType<typeof setTimeout> | null;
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

/** Deep books report a level count that changes every push, so they get a fixed label. */
export function futuDepthLabel(levels: number): string {
  return levels > 10 ? '富途 · 深度' : `富途 · ${levels}档`;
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
    sourceLabel: futuDepthLabel(maxLen),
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
  private readonly minuteListeners = new Map<string, MinuteBarListener>();
  private readonly subs = new Map<string, SubEntry>();
  private historyRequestTimes: number[] = [];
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
    this.minuteListeners.clear();
    for (const entry of this.subs.values()) {
      if (entry.unsubTimer) clearTimeout(entry.unsubTimer);
    }
    this.subs.clear();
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
          if (Number(s2c?.klType) !== 1) return;
          const rehabType = Number(s2c?.rehabType);
          const klList = Array.isArray(s2c?.klList)
            ? (s2c.klList as Array<Record<string, unknown>>)
            : [];
          if (klList.length === 0) return;
          for (const listener of this.minuteListeners.values()) {
            if (
              listener.security.market !== security.market ||
              listener.security.code !== security.code ||
              listener.rehabType !== rehabType
            ) {
              continue;
            }
            for (const kl of klList) {
              const bar = parseFutuKLine(kl, listener.security.market);
              if (bar) listener.onBar({ ...bar, timestamp: futuUsBarOpenMs(bar.timestamp, '1m') });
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
                  sourceLabel: futuDepthLabel(maxLen),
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
            // A new connection starts without subscriptions; restore the ones in use.
            void this.restoreSubscriptions(wsClient);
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

  /** Waits for a slot under OpenD's history request limit (first pages only). */
  private async takeHistorySlot(): Promise<void> {
    for (;;) {
      const now = Date.now();
      this.historyRequestTimes = this.historyRequestTimes.filter(
        (t) => now - t < FUTU_HISTORY_WINDOW_MS,
      );
      if (this.historyRequestTimes.length < FUTU_HISTORY_MAX_PER_WINDOW) {
        this.historyRequestTimes.push(now);
        return;
      }
      const wait = this.historyRequestTimes[0] + FUTU_HISTORY_WINDOW_MS - now + 50;
      await new Promise((r) => setTimeout(r, Math.max(50, wait)));
    }
  }

  /** One history range, all pages, as Futu returns it (close-stamped). */
  private async fetchHistoryRange(
    client: ftWebsocket,
    security: FutuSecurity,
    klType: number,
    rehabType: number,
    beginMs: number,
    endMs: number,
  ): Promise<Candle[]> {
    const out: Candle[] = [];
    let nextReqKey: unknown = undefined;
    for (let page = 0; page < 50; page += 1) {
      if (page === 0) await this.takeHistorySlot();
      const res = await client.RequestHistoryKL({
        c2s: {
          rehabType,
          klType,
          security,
          beginTime: formatFutuUsTime(beginMs),
          endTime: formatFutuUsTime(endMs),
          maxAckKLNum: FUTU_HISTORY_PAGE,
          session: FUTU_SESSION_ALL,
          ...(nextReqKey ? { nextReqKey } : {}),
        },
      });
      const s2c = res?.s2c as
        | { klList?: Array<Record<string, unknown>>; nextReqKey?: unknown }
        | undefined;
      for (const row of s2c?.klList ?? []) {
        const candle = parseFutuKLine(row, security.market);
        if (candle) out.push(candle);
      }
      const key = s2c?.nextReqKey as { length?: number } | undefined;
      if (!key || !key.length) break;
      nextReqKey = key;
    }
    return out;
  }

  /**
   * US intraday bars (1m–1h) across all sessions, stamped at the bar open. Ranges are
   * walked back from `endTime` until `limit` bars are found, since weekends and
   * holidays leave gaps a fixed lookback cannot predict.
   */
  async getUsIntradayKlines(
    instrument: Instrument,
    timeframe: Timeframe,
    limit: number,
    endTime: number | undefined,
    fqt: 0 | 1 | 2,
  ): Promise<Candle[]> {
    const security = instrumentToFutuSecurity(instrument);
    const minutes = FUTU_US_INTRADAY_MINUTES[timeframe];
    if (!security || security.market !== FUTU_MARKET.US || minutes === undefined) return [];

    const client = await this.ensureConnected();
    const klType = timeframeToFutuKLType(timeframe);
    const want = Math.max(1, limit);
    const barMs = minutes * 60_000;
    // Close stamps run one bar past the open, so the range ends one bar later.
    let cursorEnd = (endTime ?? Date.now()) + barMs;
    // Up to 24 bars an hour of trading; pad for gaps, then widen on each retry.
    let spanMs = Math.max(want * barMs * 1.4, 6 * 3600_000);
    const floorMs = cursorEnd - 8 * 365 * 86_400_000;
    const collected = new Map<number, Candle>();

    for (let round = 0; round < 6 && collected.size < want && cursorEnd > floorMs; round += 1) {
      const beginMs = Math.max(floorMs, cursorEnd - spanMs);
      const rows = await this.fetchHistoryRange(client, security, klType, fqt, beginMs, cursorEnd);
      for (const row of rows) {
        const open = futuUsBarOpenMs(row.timestamp, timeframe);
        if (endTime !== undefined && open >= endTime) continue;
        collected.set(open, { ...row, timestamp: open });
      }
      cursorEnd = beginMs - 60_000;
      spanMs *= 2;
    }

    const sorted = Array.from(collected.values()).sort((a, b) => a.timestamp - b.timestamp);
    return sorted.slice(-want);
  }

  private subKey(security: FutuSecurity, subType: number): string {
    return `${security.market}:${security.code}:${subType}`;
  }

  private async sendSub(client: ftWebsocket, entry: SubEntry): Promise<void> {
    await client.Sub({
      c2s: {
        securityList: [entry.security],
        subTypeList: [entry.subType],
        isSubOrUnSub: true,
        isRegOrUnRegPush: true,
        ...(entry.rehab.size > 0 ? { regPushRehabTypeList: Array.from(entry.rehab) } : {}),
        isFirstPush: false,
        ...entry.extra,
      },
    });
  }

  /**
   * Shares one OpenD subscription per security and type. Releasing keeps it for a
   * grace period (and at least OpenD's one-minute minimum) before unsubscribing, so a
   * quick switch away and back costs no extra quota.
   */
  private async acquireSub(
    security: FutuSecurity,
    subType: number,
    options: { rehab?: number; extra?: Record<string, unknown> } = {},
  ): Promise<() => void> {
    const client = await this.ensureConnected();
    const key = this.subKey(security, subType);
    let entry = this.subs.get(key);
    if (entry) {
      if (entry.unsubTimer) {
        clearTimeout(entry.unsubTimer);
        entry.unsubTimer = null;
      }
      if (options.rehab !== undefined && !entry.rehab.has(options.rehab)) {
        entry.rehab.add(options.rehab);
        await this.sendSub(client, entry);
      }
    } else {
      entry = {
        security,
        subType,
        extra: options.extra ?? {},
        rehab: new Set(options.rehab !== undefined ? [options.rehab] : []),
        users: 0,
        subscribedAt: Date.now(),
        unsubTimer: null,
      };
      await this.sendSub(client, entry);
      this.subs.set(key, entry);
    }
    entry.users += 1;

    let released = false;
    const held = entry;
    return () => {
      if (released) return;
      released = true;
      held.users -= 1;
      if (held.users > 0 || held.unsubTimer) return;
      const delay = Math.max(FUTU_UNSUB_GRACE_MS, held.subscribedAt + FUTU_MIN_SUB_MS - Date.now());
      held.unsubTimer = setTimeout(() => {
        held.unsubTimer = null;
        if (held.users > 0 || this.subs.get(key) !== held) return;
        this.subs.delete(key);
        if (!this.client || !this.loggedIn) return;
        void this.client
          .Sub({
            c2s: {
              securityList: [held.security],
              subTypeList: [held.subType],
              isSubOrUnSub: false,
              isRegOrUnRegPush: false,
            },
          })
          .catch(() => {});
      }, delay);
    };
  }

  private async restoreSubscriptions(client: ftWebsocket): Promise<void> {
    for (const [key, entry] of this.subs) {
      if (entry.users <= 0) {
        if (entry.unsubTimer) clearTimeout(entry.unsubTimer);
        this.subs.delete(key);
        continue;
      }
      entry.subscribedAt = Date.now();
      await this.sendSub(client, entry).catch(() => {});
    }
  }

  /** Live 1m bars (open-stamped) for a US security, all sessions. */
  async subscribeUsMinuteBars(
    subId: string,
    instrument: Instrument,
    fqt: 0 | 1 | 2,
    onBar: (bar: Candle) => void,
  ): Promise<() => void> {
    const security = instrumentToFutuSecurity(instrument);
    if (!security || security.market !== FUTU_MARKET.US) {
      throw new Error('FutuOpenD unsupported instrument');
    }
    const release = await this.acquireSub(security, FUTU_SUB_KL_1M, {
      rehab: fqt,
      extra: { extendedTime: true, session: FUTU_SESSION_ALL },
    });
    this.minuteListeners.set(subId, { security, rehabType: fqt, onBar });
    return () => {
      this.minuteListeners.delete(subId);
      release();
    };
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
    const releaseBook = await this.acquireSub(security, FUTU_SUB_ORDERBOOK);
    let releaseTicker: () => void;
    try {
      releaseTicker = await this.acquireSub(security, FUTU_SUB_TICKER);
    } catch (err) {
      releaseBook();
      throw err;
    }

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
      if (!this.orderBookListeners.delete(subId)) return;
      releaseBook();
      releaseTicker();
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
        detail: '未启用（可在下方开启）',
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
    } catch (err) {
      const loginRejected = err instanceof Error && err.message.startsWith('FutuOpenD 登录失败');
      return {
        id: 'futu',
        name,
        ok: false,
        latencyMs: Date.now() - start,
        detail: loginRejected
          ? 'OpenD 拒绝连接：WebSocket 密钥与 OpenD 设置里的不一致'
          : port === 11111
            ? '11111 是 OpenD 的 API 端口，这里要填 WebSocket 端口（默认 33333）'
            : `未连接 ${proto}://${host}:${port}（请确认 FutuOpenD 已启动并开启 WebSocket）`,
      };
    }
  }
}
