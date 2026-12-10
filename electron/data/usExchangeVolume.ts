import type { Candle, Instrument, Timeframe } from '../../src/shared/types.js';
import { parseTimeframe } from '../../src/shared/timeframeUtils.js';
import {
  classifyUsSession,
  getUsEasternParts,
  isIntradayTimeframe,
  isUsSessionInstrument,
} from '../../src/shared/sessionUtils.js';

/**
 * MT5 serves US stocks as CFDs whose bar volume is tick volume (price-change count),
 * not shares traded. Intraday MT5 bars keep their prices; their volume is rebuilt here
 * from exchange (regular-session) bars, and so is their turnover. Bars with no exchange
 * coverage, such as pre/post-market, get volume 0 rather than tick volume, and no turnover.
 */

export type ExchangeKlineFetcher = (
  instrument: Instrument,
  timeframe: Timeframe,
  limit: number,
  endTime: number | undefined,
) => Promise<Candle[]>;

const MINUTE_MS = 60_000;
const EXCHANGE_STEPS = [30, 15, 5, 1] as const;
const LIVE_REFRESH_MS = 10_000;
const MAX_ENTRIES = 40_000;
const RTH_START_MIN = 570;
const RTH_END_MIN = 960;

/** Exchange bar size that tiles an MT5 bar exactly; null when none does. */
export function pickExchangeVolumeStep(timeframe: Timeframe): number | null {
  const minutes = parseTimeframe(timeframe)?.approxMinutes;
  if (!minutes || minutes >= 1440) return null;
  for (const step of EXCHANGE_STEPS) {
    if (step <= minutes && minutes % step === 0) return step;
  }
  return null;
}

/**
 * Exchange feeds stamp US minute bars either at the bar open (09:30 first) or at the
 * bar close (16:00 last). Returns null when a batch shows neither.
 */
export function detectCloseStamped(bars: readonly Candle[]): boolean | null {
  let sawOpen = false;
  let sawClose = false;
  for (const bar of bars) {
    const { minuteOfDay } = getUsEasternParts(bar.timestamp);
    if (minuteOfDay === RTH_START_MIN) sawOpen = true;
    else if (minuteOfDay === RTH_END_MIN) sawClose = true;
  }
  if (sawOpen === sawClose) return null;
  return sawClose;
}

/** Sum the exchange volume inside one MT5 bar [timestamp, timestamp + tf). */
export function sumBarVolume(
  volumes: ReadonlyMap<number, number>,
  barTs: number,
  barMinutes: number,
  stepMinutes: number,
): number {
  let total = 0;
  for (let t = barTs; t < barTs + barMinutes * MINUTE_MS; t += stepMinutes * MINUTE_MS) {
    total += volumes.get(t) ?? 0;
  }
  return total;
}

interface VolumeSeries {
  /** Exchange bar open timestamp → shares traded. */
  volumes: Map<number, number>;
  /** Exchange bar open timestamp → traded value, for bars whose feed reports it. */
  turnovers: Map<number, number>;
  closeStamped: boolean;
  lastTailFetchAt: number;
  tailInFlight: boolean;
}

export class UsExchangeVolume {
  private readonly series = new Map<string, VolumeSeries>();

  constructor(private readonly fetchExchange: ExchangeKlineFetcher) {}

  /**
   * US stocks and indices whose intraday bars come from MT5, including MT5's own US
   * stock symbols (market US); not MT5 index CFDs such as US500.
   */
  applies(instrument: Instrument, timeframe: Timeframe): boolean {
    return (
      (instrument.source === 'mt5' ? instrument.market === 'US' : isUsSessionInstrument(instrument)) &&
      isIntradayTimeframe(timeframe) &&
      pickExchangeVolumeStep(timeframe) !== null
    );
  }

  /** Replace the volume of a history batch; awaits the exchange bars it needs. */
  async overlayBars(
    instrument: Instrument,
    timeframe: Timeframe,
    bars: Candle[],
    endTime: number | undefined,
  ): Promise<Candle[]> {
    const step = pickExchangeVolumeStep(timeframe);
    const barMinutes = parseTimeframe(timeframe)?.approxMinutes;
    if (!step || !barMinutes || bars.length === 0) return bars;
    if (endTime === undefined && bars.length <= 5) {
      // Live poll for the latest bars: a throttled tail refresh is enough.
      await this.refreshTail(instrument, timeframe);
      return bars.map((bar) => this.applyCandle(instrument, timeframe, bar));
    }
    const firstTs = bars[0].timestamp;
    const lastTs = bars[bars.length - 1].timestamp;
    const spanDays = (lastTs - firstTs) / 86_400_000 + 1;
    const limit = Math.min(Math.ceil((spanDays * 390) / step) + 20, 3000);
    const fetchEnd =
      endTime !== undefined ? Math.max(endTime, lastTs + barMinutes * MINUTE_MS) : undefined;
    try {
      const exchangeBars = await this.fetchExchange(
        instrument,
        `${step}m` as Timeframe,
        limit,
        fetchEnd,
      );
      this.merge(instrument, step, exchangeBars);
    } catch {
      // No exchange bars: volumes fall back to 0, never to tick volume.
    }
    return bars.map((bar) => this.applyCandle(instrument, timeframe, bar));
  }

  /** Volume for one bar from what is already cached. */
  applyCandle(instrument: Instrument, timeframe: Timeframe, candle: Candle): Candle {
    const step = pickExchangeVolumeStep(timeframe);
    const barMinutes = parseTimeframe(timeframe)?.approxMinutes;
    if (!step || !barMinutes) return candle;
    const entry = this.series.get(this.key(instrument, step));
    const volume = entry ? sumBarVolume(entry.volumes, candle.timestamp, barMinutes, step) : 0;
    // Turnover only when every exchange bar with volume inside this bar reported it.
    let turnover: number | undefined;
    if (entry && volume > 0) {
      let total = 0;
      let complete = true;
      for (let t = candle.timestamp; t < candle.timestamp + barMinutes * MINUTE_MS; t += step * MINUTE_MS) {
        if (!((entry.volumes.get(t) ?? 0) > 0)) continue;
        const amount = entry.turnovers.get(t);
        if (amount === undefined) {
          complete = false;
          break;
        }
        total += amount;
      }
      if (complete && total > 0) turnover = total;
    }
    return { ...candle, volume, turnover };
  }

  /**
   * During (or just after) the regular session, refetch the latest exchange bars at
   * most every 10s. Resolves true when new volume arrived.
   */
  async refreshTail(instrument: Instrument, timeframe: Timeframe): Promise<boolean> {
    const step = pickExchangeVolumeStep(timeframe);
    const barMinutes = parseTimeframe(timeframe)?.approxMinutes;
    if (!step || !barMinutes) return false;
    const now = Date.now();
    if (
      classifyUsSession(now) !== 'regular' &&
      classifyUsSession(now - 5 * MINUTE_MS) !== 'regular'
    ) {
      return false;
    }
    const entry = this.ensure(instrument, step);
    if (entry.tailInFlight || now - entry.lastTailFetchAt < LIVE_REFRESH_MS) return false;
    entry.tailInFlight = true;
    entry.lastTailFetchAt = now;
    try {
      const bars = await this.fetchExchange(
        instrument,
        `${step}m` as Timeframe,
        Math.ceil(barMinutes / step) + 3,
        undefined,
      );
      return this.merge(instrument, step, bars);
    } catch {
      return false;
    } finally {
      entry.tailInFlight = false;
    }
  }

  private key(instrument: Instrument, step: number): string {
    return `${instrument.id}|${step}`;
  }

  private ensure(instrument: Instrument, step: number): VolumeSeries {
    const key = this.key(instrument, step);
    let entry = this.series.get(key);
    if (!entry) {
      // Eastmoney and Sina both stamp US minute bars at the close.
      entry = {
        volumes: new Map(),
        turnovers: new Map(),
        closeStamped: true,
        lastTailFetchAt: 0,
        tailInFlight: false,
      };
      this.series.set(key, entry);
    }
    return entry;
  }

  private merge(instrument: Instrument, step: number, bars: readonly Candle[]): boolean {
    if (bars.length === 0) return false;
    const entry = this.ensure(instrument, step);
    const detected = detectCloseStamped(bars);
    if (detected !== null) entry.closeStamped = detected;
    const shift = entry.closeStamped ? step * MINUTE_MS : 0;
    let changed = false;
    for (const bar of bars) {
      if (!Number.isFinite(bar.volume)) continue;
      const openTs = bar.timestamp - shift;
      if (entry.volumes.get(openTs) !== bar.volume) {
        entry.volumes.set(openTs, bar.volume);
        changed = true;
      }
      const amount =
        typeof bar.turnover === 'number' && Number.isFinite(bar.turnover) && bar.turnover > 0
          ? bar.turnover
          : undefined;
      if (amount !== undefined) entry.turnovers.set(openTs, amount);
      else entry.turnovers.delete(openTs);
    }
    if (entry.volumes.size > MAX_ENTRIES) {
      const keep = Array.from(entry.volumes.keys())
        .sort((a, b) => a - b)
        .slice(-MAX_ENTRIES / 2);
      const kept = new Map(keep.map((ts) => [ts, entry.volumes.get(ts) ?? 0]));
      entry.volumes = kept;
      entry.turnovers = new Map(
        keep.filter((ts) => entry.turnovers.has(ts)).map((ts) => [ts, entry.turnovers.get(ts) ?? 0]),
      );
    }
    return changed;
  }
}
