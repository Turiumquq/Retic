import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Candle, SecurityKlineRequest } from '../src/shared/types.js';
import {
  clearPineSecurityCache,
  detectScriptLanguage,
  executeScriptAsync,
  extractPineMeta,
  probeScript,
  scriptSignals,
  upgradePineV4ToV5,
} from '../src/renderer/engine/scriptEngine.js';
import { timeToBarIndex, trimCompiledPlotResult } from '../src/renderer/engine/pine/renderer.js';
import {
  ANY_ALERT_CALL_SIGNAL,
  disposePineSession,
  executePineScript,
} from '../src/renderer/engine/pine/adapter.js';
import {
  inferCurrencyPair,
  pineTimeframeToRetic,
  reticTimeframeToPine,
} from '../src/renderer/engine/pine/provider.js';
import { parseSecuritySymbol, resolveSecurityKlines } from '../electron/data/securityData.js';

function makeIntradayCandles(days = 4, barsPerDay = 24): Candle[] {
  const out: Candle[] = [];
  const startMs = Date.UTC(2026, 0, 5, 0, 0, 0); // Monday UTC
  let idx = 0;
  for (let d = 0; d < days; d++) {
    for (let b = 0; b < barsPerDay; b++) {
      const ts = startMs + d * 86_400_000 + b * 15 * 60_000;
      const base = 90000 + Math.sin(idx / 6) * 800 + idx * 15;
      const open = base - 40;
      const close = base + Math.cos(idx / 4) * 120;
      const high = Math.max(open, close) + 90;
      const low = Math.min(open, close) - 85;
      out.push({ timestamp: ts, open, high, low, close, volume: 1200 + idx * 30 });
      idx++;
    }
  }
  return out;
}

const USER_SCRIPT_BAR_COUNT_V4 = `//@version=4
study("Bar Count", overlay=true, max_labels_count=500)

sizeOption = input(title="Label Size", type=input.string,
     options=["Auto", "Huge", "Large", "Normal", "Small", "Tiny"],
     defval="Normal")
     
labelSize = (sizeOption == "Huge") ? size.huge :
     (sizeOption == "Large") ? size.large :
     (sizeOption == "Small") ? size.small :
     (sizeOption == "Tiny") ? size.tiny :
     (sizeOption == "Auto") ? size.auto :
         size.normal     

color c_labelColor = input(color.orange, "Text Color", input.color)
c_contador = input(title="Display at every X bars", type=input.integer, defval=2)

is_new_day() => 
    d=dayofweek
    na(d[1]) or d != d[1]

var count = 1

if is_new_day()
    count := 1
else
    count := count + 1

if count % c_contador == 0
    label1 = label.new(bar_index, 0, style=label.style_none, text=tostring(count))
    label.set_textcolor(label1, c_labelColor)
    label.set_yloc(label1, yloc.belowbar)
    label.set_size(label1, labelSize)
`;

const USER_SCRIPT_AGG_OI_V5 = `//@version=5
indicator("Aggregated Open Interest [Alpha Extract]", format=format.volume)

g2 = "Display Settings"
g3 = "Analysis Tools"
g5 = "OI Divergence Detection"

display_mode = input.string("Open Interest", "Display Mode",
               options=["Open Interest", "OI Change", "OI Delta", "OI Delta × Volume", "OI RSI", "OI Heatmap"],
               group=g2)
currency_unit = input.string("USD", "Currency Units", options=["USD", "COIN"], group=g2)
up_color = input.color(#26a69a, "Up Color", group=g2)
down_color = input.color(#ef5350, "Down Color", group=g2)

use_binance_usdt = input.bool(true, "Binance USDT Perpetuals", group = "Binance")
use_binance_usd = input.bool(true, "Binance USD Perpetuals", group = "Binance")
use_binance_busd = input.bool(true, "Binance BUSD Perpetuals", group = "Binance")
use_bitmex_usd = input.bool(true, "BitMEX USD Perpetuals", group = "Bitmex")
use_bitmex_usdt = input.bool(true, "BitMEX USDT Perpetuals", group = "Bitmex")
use_kraken_usd = input.bool(true, "Kraken USD Perpetuals" , group = "Kraken")

show_ma = input.bool(false, "Show MA", group=g3, inline="ma")
ma_length = input.int(50, "", group=g3, inline="ma", minval=1)
ma_color = input.color(color.gray, "", group=g3, inline="ma")
rsi_length = input.int(14, "RSI Length", group=g3, inline="rsi")
rsi_color = input.color(color.gray, "", group=g3, inline="rsi")

show_divergence = input.bool(false, "Show Divergence Signals", group=g5)
div_lookback = input.int(20, "Lookback Period", group=g5)
div_threshold = input.float(5, "Divergence Threshold (%)", group=g5, step=0.1)
div_bull_color = input.color(#26a69a, "Bullish Divergence", group=g5, inline="div_color1")
div_bear_color = input.color(#ef5350, "Bearish Divergence", group=g5, inline="div_color2")

base_currency = syminfo.basecurrency
bitmex_currency = base_currency == "BTC" ? "XBT" : base_currency
current_price = close

[oidBinanceUsdt, oicBinanceUsdt, oioBinanceUsdt, oihBinanceUsdt, oilBinanceUsdt] = request.security("BINANCE:" + base_currency + "USDT.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)
[oidBinanceUsd, oicBinanceUsd, oioBinanceUsd, oihBinanceUsd, oilBinanceUsd] = request.security("BINANCE:" + base_currency + "USD.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)
[oidBinanceBusd, oicBinanceBusd, oioBinanceBusd, oihBinanceBusd, oilBinanceBusd] = request.security("BINANCE:" + base_currency + "BUSD.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)
[oidBitmexUsd, oicBitmexUsd, oioBitmexUsd, oihBitmexUsd, oilBitmexUsd] = request.security("BITMEX:" + bitmex_currency + "USD.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)
[oidBitmexUsdt, oicBitmexUsdt, oioBitmexUsdt, oihBitmexUsdt, oilBitmexUsdt] = request.security("BITMEX:" + bitmex_currency + "USDT.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)
[oidKrakenUsd, oicKrakenUsd, oioKrakenUsd, oihKrakenUsd, oilKrakenUsd] = request.security("KRAKEN:" + base_currency + "USD.P_OI", timeframe.period, [close - close[1], close, open, high, low], ignore_invalid_symbol=true)

delta_oi = (use_binance_usdt ? nz(oidBinanceUsdt, 0) : 0) +
           (use_binance_usd ? nz(oidBinanceUsd, 0) / current_price : 0) +
           (use_binance_busd ? nz(oidBinanceBusd, 0) : 0) +
           (use_bitmex_usd ? nz(oidBitmexUsd, 0) / current_price : 0) +
           (use_bitmex_usdt ? nz(oidBitmexUsdt, 0) / current_price : 0) +
           (use_kraken_usd ? nz(oidKrakenUsd, 0) / current_price : 0)

O =  (use_binance_usdt ? nz(oioBinanceUsdt, 0) : 0) +
     (use_binance_usd ? nz(oioBinanceUsd, 0) / current_price : 0) +
     (use_binance_busd ? nz(oioBinanceBusd, 0) : 0) +
     (use_bitmex_usd ? nz(oioBitmexUsd, 0) / current_price : 0) +
     (use_bitmex_usdt ? nz(oioBitmexUsdt, 0) / current_price : 0) +
     (use_kraken_usd ? nz(oioKrakenUsd, 0) / current_price : 0)

H =  (use_binance_usdt ? nz(oihBinanceUsdt, 0) : 0) +
     (use_binance_usd ? nz(oihBinanceUsd, 0) / current_price : 0) +
     (use_binance_busd ? nz(oihBinanceBusd, 0) : 0) +
     (use_bitmex_usd ? nz(oihBitmexUsd, 0) / current_price : 0) +
     (use_bitmex_usdt ? nz(oihBitmexUsdt, 0) / current_price : 0) +
     (use_kraken_usd ? nz(oihKrakenUsd, 0) / current_price : 0)

L =  (use_binance_usdt ? nz(oilBinanceUsdt, 0) : 0) +
     (use_binance_usd ? nz(oilBinanceUsd, 0) / current_price : 0) +
     (use_binance_busd ? nz(oilBinanceBusd, 0) : 0) +
     (use_bitmex_usd ? nz(oilBitmexUsd, 0) / current_price : 0) +
     (use_bitmex_usdt ? nz(oilBitmexUsdt, 0) / current_price : 0) +
     (use_kraken_usd ? nz(oilKrakenUsd, 0) / current_price : 0)

C =  (use_binance_usdt ? nz(oicBinanceUsdt, 0) : 0) +
     (use_binance_usd ? nz(oicBinanceUsd, 0) / current_price : 0) +
     (use_binance_busd ? nz(oicBinanceBusd, 0) : 0) +
     (use_bitmex_usd ? nz(oicBitmexUsd, 0) / current_price : 0) +
     (use_bitmex_usdt ? nz(oicBitmexUsdt, 0) / current_price : 0) +
     (use_kraken_usd ? nz(oicKrakenUsd, 0) / current_price : 0)

O_ = currency_unit == "COIN" ? O : O * current_price
H_ = currency_unit == "COIN" ? H : H * current_price
L_ = currency_unit == "COIN" ? L : L * current_price
C_ = currency_unit == "COIN" ? C : C * current_price
delta_oi_ = currency_unit == "COIN" ? delta_oi : delta_oi * current_price

oi_change = C_ - C_[1]
oi_wick_high = H_ - C_[1]
oi_wick_low = L_ - C_[1]
rel_vol = volume / ta.sma(volume, 20)
vol_weighted_delta = delta_oi_ * rel_vol
oi_rsi = ta.rsi(C_, rsi_length)
oi_ma = ta.ema(C_, ma_length)

show_candles = display_mode == "Open Interest"
show_oi_change = display_mode == "OI Change"
show_delta = display_mode == "OI Delta"
show_vol_delta = display_mode == "OI Delta × Volume"
show_rsi = display_mode == "OI RSI"

candle_color = C_ > O_ ? up_color : down_color
delta_color = delta_oi_ > 0 ? up_color : down_color
oi_change_color = oi_change > 0 ? up_color : down_color
vol_delta_color = vol_weighted_delta > 0 ? up_color : down_color

plotcandle(show_candles ? O_ : na, show_candles ? H_ : na, show_candles ? L_ : na, show_candles ? C_ : na, title="Open Interest", color=candle_color, wickcolor=candle_color, bordercolor=candle_color)
plot(show_oi_change ? oi_change : na, title="OI Change", style=plot.style_columns, color=oi_change_color)
plot(show_delta ? delta_oi_ : show_vol_delta ? vol_weighted_delta : na, title="OI Delta", style=plot.style_columns, color=show_delta ? delta_color : vol_delta_color)
plot(show_rsi ? oi_rsi : na, title="OI RSI", color=rsi_color)
plot(show_ma and (show_candles or show_delta or show_vol_delta or show_oi_change) ? oi_ma : na, title="OI MA", color=ma_color)
hline(show_rsi ? 70 : na, title="RSI Overbought", color=color.new(color.gray, 50))
hline(show_rsi ? 50 : na, title="RSI Midline", color=color.new(color.gray, 50))
hline(show_rsi ? 30 : na, title="RSI Oversold", color=color.new(color.gray, 50))

if barstate.islast
    var table stats = table.new(position.top_right, 2, 3, bgcolor=color.new(color.black, 0), frame_width=1, frame_color=color.gray)
    table.cell(stats, 0, 0, "AE - OI Aggregator", text_color=color.white, bgcolor=#252525, text_halign=text.align_left, text_size=size.normal)
    table.cell(stats, 1, 0, currency_unit == "USD" ? "$" : base_currency, text_color=color.white, bgcolor=#252525, text_halign=text.align_center)
    table.cell(stats, 0, 1, "Aggregate OI:", text_color=color.white, bgcolor=#1E1E1E, text_halign=text.align_left)
    table.cell(stats, 1, 1, str.tostring(C_, format.volume), text_color=C_ > C_[1] ? up_color : down_color, bgcolor=#1E1E1E, text_halign=text.align_right)

g4 = "OI Heatmap"
heat_bull_color = input.color(#008000, "Bullish Signal", group=g4, inline="heat_color1")
heat_bear_color = input.color(#FF0000, "Bearish Signal", group=g4, inline="heat_color2")
var p1 = 3
var float row1 = na
var color row1_color = color.gray
show_oi_heatmap = display_mode == "OI Heatmap"
if show_oi_heatmap
    oi_change_pct1 = ((C_ - C_[p1]) / C_[p1]) * 100
    row1 := 1
    row1_color := oi_change_pct1 > 0 ? heat_bull_color : heat_bear_color
bgcolor(show_oi_heatmap ? color.new(color.black, 10) : na, title="Heatmap Background")
plot(show_oi_heatmap ? row1 : na, title="OI Period 3", color=row1_color, style=plot.style_columns, linewidth=1, display=display.pane)
if show_oi_heatmap and barstate.islast
    label.new(bar_index + 2, 1, str.tostring(p1) + "d", color=color.new(color.black, 100), textcolor=color.white, style=label.style_label_left, size=size.tiny)
`;

describe('Pine Script Compatibility', () => {
  it('detects Pine vs JS and extracts declaration metadata', () => {
    assert.equal(detectScriptLanguage(USER_SCRIPT_BAR_COUNT_V4), 'pine');
    assert.equal(detectScriptLanguage(USER_SCRIPT_AGG_OI_V5), 'pine');
    assert.equal(detectScriptLanguage(`const m = ema(close, 20);\nplot(m);`), 'js');

    const m1 = extractPineMeta(USER_SCRIPT_BAR_COUNT_V4);
    assert.equal(m1.version, 4);
    assert.equal(m1.kind, 'study');
    assert.equal(m1.title, 'Bar Count');
    assert.equal(m1.overlay, true);

    const m2 = extractPineMeta(USER_SCRIPT_AGG_OI_V5);
    assert.equal(m2.version, 5);
    assert.equal(m2.kind, 'indicator');
    assert.equal(m2.title, 'Aggregated Open Interest [Alpha Extract]');
    assert.equal(m2.overlay, false);
  });

  it('upgrades Pine v4 constructs to v5 safely', () => {
    const upgraded = upgradePineV4ToV5(USER_SCRIPT_BAR_COUNT_V4);
    assert.ok(upgraded.includes('//@version=5'));
    assert.ok(upgraded.includes('indicator("Bar Count"'));
    assert.ok(upgraded.includes('input.string('));
    assert.ok(upgraded.includes('input.color('));
    assert.ok(upgraded.includes('input.int('));
    assert.ok(upgraded.includes('str.tostring(count)'));
    // Must not corrupt user-defined functions or v5 scripts
    assert.equal(upgradePineV4ToV5(USER_SCRIPT_AGG_OI_V5), USER_SCRIPT_AGG_OI_V5);
  });

  it('probes and executes user Pine v4 Bar Count script with overrides', async () => {
    const probe = probeScript(USER_SCRIPT_BAR_COUNT_V4);
    assert.equal(probe.ok, true);
    assert.equal(probe.language, 'pine');
    assert.equal(probe.paneType, 'overlay');
    assert.equal(probe.title, 'Bar Count');
    assert.equal(probe.inputs.length, 3);
    assert.equal(probe.inputs[0].type, 'string');
    assert.deepEqual(probe.inputs[0].options, ['Auto', 'Huge', 'Large', 'Normal', 'Small', 'Tiny']);
    assert.equal(probe.inputs[1].type, 'color');
    assert.equal(probe.inputs[2].type, 'int');
    assert.equal(probe.inputs[2].defaultValue, 2);

    const candles = makeIntradayCandles(3, 24); // 72 bars across 3 days
    const resDefault = await executeScriptAsync(
      USER_SCRIPT_BAR_COUNT_V4,
      candles,
      {},
      { ticker: 'BTCUSDT', market: 'CRYPTO', exchange: 'Binance', timeframe: '15m' },
    );
    assert.equal(resDefault.ok, true, resDefault.ok ? '' : resDefault.error);
    if (!resDefault.ok) return;
    const labels = resDefault.result.labels ?? [];
    assert.equal(labels.length, 36); // 12 per day * 3 days
    assert.equal(labels[0].text, '2');
    assert.equal(labels[0].yloc, 'belowbar');
    assert.equal(labels[0].style, 'style_none');
    assert.equal(labels[11].text, '24');
    assert.equal(labels[12].text, '2'); // resets on day 2

    const resStep6 = await executeScriptAsync(
      USER_SCRIPT_BAR_COUNT_V4,
      candles,
      { 'Display at every X bars': 6, 'Text Color': '#00FF00', 'Label Size': 'Large' },
      { ticker: 'BTCUSDT', market: 'CRYPTO', exchange: 'Binance', timeframe: '15m' },
    );
    assert.equal(resStep6.ok, true);
    if (!resStep6.ok) return;
    const labels6 = resStep6.result.labels ?? [];
    assert.equal(labels6.length, 12); // 4 per day * 3 days
    assert.equal(labels6[0].text, '6');
    assert.equal(labels6[0].size, 'large');
    assert.equal(labels6[0].textColor.toUpperCase(), '#00FF00');
  });

  it('probes and executes user Pine v5 Aggregated Open Interest script with request.security OI data', async () => {
    clearPineSecurityCache();
    const probe = probeScript(USER_SCRIPT_AGG_OI_V5);
    assert.equal(probe.ok, true, probe.error ?? '');
    assert.equal(probe.paneType, 'sub');
    assert.ok(probe.inputs.length >= 15);
    assert.equal(probe.inputs[0].group, 'Display Settings');

    const candles = makeIntradayCandles(3, 24);
    const requestedSymbols: string[] = [];
    const mockFetcher = async (req: SecurityKlineRequest): Promise<Candle[]> => {
      requestedSymbols.push(req.symbol);
      if (req.symbol.endsWith('BTCUSDT.P_OI')) {
        return candles.map((c, i) => ({
          timestamp: c.timestamp,
          open: 80_000 + i * 100,
          high: 80_200 + i * 100,
          low: 79_900 + i * 100,
          close: 80_100 + i * 100,
          volume: 0,
        }));
      }
      if (req.symbol.endsWith('BTCUSD.P_OI')) {
        return candles.map((c, i) => ({
          timestamp: c.timestamp,
          open: 1_800_000_000 + i * 1_000_000,
          high: 1_805_000_000 + i * 1_000_000,
          low: 1_795_000_000 + i * 1_000_000,
          close: 1_802_000_000 + i * 1_000_000,
          volume: 0,
        }));
      }
      return [];
    };

    const resCandle = await executeScriptAsync(
      USER_SCRIPT_AGG_OI_V5,
      candles,
      {},
      { ticker: 'BTCUSDT.P', market: 'CRYPTO', exchange: 'Binance', timeframe: '15m' },
      { securityFetcher: mockFetcher },
    );
    assert.equal(resCandle.ok, true, resCandle.ok ? '' : resCandle.error);
    if (!resCandle.ok) return;

    assert.ok(requestedSymbols.some((s) => s.endsWith('BTCUSDT.P_OI')));
    assert.ok(requestedSymbols.some((s) => s.endsWith('BTCUSD.P_OI')));
    assert.ok(requestedSymbols.some((s) => s.endsWith('XBTUSD.P_OI')));
    assert.equal(resCandle.result.indicatorMeta?.format, 'volume');
    assert.equal(resCandle.result.candles?.length, 1);
    const oiCandle = resCandle.result.candles![0];
    assert.ok((oiCandle.close[candles.length - 1] ?? 0) > 1_000_000_000);
    assert.equal(resCandle.result.tables?.length, 1);
    assert.equal(resCandle.result.tables![0].cells[0]?.[0]?.text, 'AE - OI Aggregator');

    // Heatmap mode
    const resHeat = await executeScriptAsync(
      USER_SCRIPT_AGG_OI_V5,
      candles,
      { 'Display Mode': 'OI Heatmap' },
      { ticker: 'BTCUSDT.P', market: 'CRYPTO', exchange: 'Binance', timeframe: '15m' },
      { securityFetcher: mockFetcher },
    );
    assert.equal(resHeat.ok, true);
    if (!resHeat.ok) return;
    assert.ok((resHeat.result.bgColors?.length ?? 0) >= 1);
    assert.ok((resHeat.result.labels?.length ?? 0) >= 1);
    assert.equal(resHeat.result.labels![0].x, candles.length - 1 + 2);

    // RSI mode
    const resRsi = await executeScriptAsync(
      USER_SCRIPT_AGG_OI_V5,
      candles,
      { 'Display Mode': 'OI RSI' },
      { ticker: 'BTCUSDT.P', market: 'CRYPTO', exchange: 'Binance', timeframe: '15m' },
      { securityFetcher: mockFetcher },
    );
    assert.equal(resRsi.ok, true);
    if (!resRsi.ok) return;
    assert.equal(resRsi.result.hlines.length, 3);
  });

  it('supports fill(), line.new, box.new, barcolor, alertcondition, and strategy markers', async () => {
    const candles = makeIntradayCandles(2, 24);

    const richIndicator = `//@version=5
indicator("Rich Test", overlay=true)
p1 = plot(ta.ema(close, 5), "Fast", color=color.green)
p2 = plot(ta.ema(close, 12), "Slow", color=color.red, display=display.none)
fill(p1, p2, color=color.new(color.blue, 85))
barcolor(close > open ? color.lime : na)
alertcondition(ta.crossover(ta.ema(close, 5), ta.ema(close, 12)), title="Golden Cross")
if barstate.islast
    line.new(bar_index - 5, low[5], bar_index, high, color=color.orange, extend=extend.right)
    box.new(bar_index - 4, high[2], bar_index - 1, low[2], border_color=color.aqua, bgcolor=color.new(color.aqua, 80), text="OB")
`;
    const r = await executeScriptAsync(richIndicator, candles);
    assert.equal(r.ok, true, r.ok ? '' : r.error);
    if (!r.ok) return;
    assert.equal(r.result.plots.length, 2);
    assert.equal(r.result.plots[1].displayNone, true);
    assert.equal(r.result.areas.length, 1);
    assert.equal(r.result.barColors?.length, 1);
    assert.equal(r.result.lines?.length, 1);
    assert.equal(r.result.boxes?.length, 1);
    assert.equal(r.result.boxes![0].text, 'OB');

    const trimmed = trimCompiledPlotResult(r.result, 10);
    assert.equal(trimmed.lines![0].x2, r.result.lines![0].x2 - 10);
    assert.equal(trimmed.boxes![0].left, r.result.boxes![0].left - 10);

    const stratCode = `//@version=5
strategy("MA Strat", overlay=true)
if ta.crossover(ta.ema(close, 3), ta.ema(close, 8))
    strategy.entry("Long", strategy.long)
if ta.crossunder(ta.ema(close, 3), ta.ema(close, 8))
    strategy.close("Long")
`;
    const rs = await executeScriptAsync(stratCode, candles);
    assert.equal(rs.ok, true, rs.ok ? '' : rs.error);
    if (!rs.ok) return;
    assert.ok(rs.result.markers.length >= 1);
  });

  it('maps timeframes, currency pairs, and security symbols accurately', async () => {
    assert.equal(reticTimeframeToPine('15m'), '15');
    assert.equal(reticTimeframeToPine('1h'), '60');
    assert.equal(reticTimeframeToPine('4h'), '240');
    assert.equal(reticTimeframeToPine('1d'), 'D');
    assert.equal(pineTimeframeToRetic('60', '1d'), '1h');
    assert.equal(pineTimeframeToRetic('240', '1d'), '4h');
    assert.equal(pineTimeframeToRetic('D', '15m'), '1d');

    assert.equal(inferCurrencyPair('BTCUSDT.P', 'CRYPTO').basecurrency, 'BTC');
    assert.equal(inferCurrencyPair('ETH_USDT', 'CRYPTO').basecurrency, 'ETH');

    const oiParsed = parseSecuritySymbol('BINANCE:BTCUSDT.P_OI');
    assert.equal(oiParsed.kind, 'oi');
    if (oiParsed.kind === 'oi') {
      assert.equal(oiParsed.exchange, 'BINANCE');
      assert.equal(oiParsed.base, 'BTC');
      assert.equal(oiParsed.quote, 'USDT');
      assert.equal(oiParsed.isCoinMargined, false);
    }

    const coinMParsed = parseSecuritySymbol('BINANCE:BTCUSD.P_OI');
    assert.equal(coinMParsed.kind, 'oi');
    if (coinMParsed.kind === 'oi') {
      assert.equal(coinMParsed.isCoinMargined, true);
    }

    // Same-symbol MTF resolution via resolveSecurityKlines
    let fetchedTf = '';
    const mtfCandles = await resolveSecurityKlines(
      {
        symbol: '',
        timeframe: '1d',
        currentInstrument: {
          id: 'BTCUSDT',
          symbol: 'BTCUSDT',
          market: 'CRYPTO',
          source: 'binance',
          exchange: 'Binance',
        },
      },
      {
        getKlines: async (p) => {
          fetchedTf = p.timeframe;
          return makeIntradayCandles(1, 5);
        },
        searchSymbols: async () => [],
        getGateRestUrl: () => 'https://api.gateio.ws',
      },
    );
    assert.equal(fetchedTf, '1d');
    assert.equal(mtfCandles.length, 5);
  });

  it('shifts plot, plotshape and bgcolor by offset', async () => {
    const candles = makeIntradayCandles(1, 40);
    const res = await executeScriptAsync(
      `//@version=5
indicator("Offset", overlay=true)
plot(close, "c0")
plot(close, "c5", offset=5)
plotshape(bar_index == 10, "s", offset=-2)
bgcolor(bar_index == 20 ? color.red : na, offset=3)`,
      candles,
      {},
      { ticker: 'BTCUSDT', timeframe: '15m' },
      { language: 'pine' },
    );
    assert.ok(res.ok, res.ok ? '' : res.error);
    const [c0, c5] = res.result.plots;
    assert.equal(c5.values[15], c0.values[10]);
    assert.ok(c5.values.slice(0, 5).every((v) => v === null));
    assert.equal(res.result.markers[0].condition.indexOf(true), 8);
    assert.equal(res.result.bgColors?.[0].colors.findIndex(Boolean), 23);
  });

  it('folds v4 transp into colors without painting na', async () => {
    const code = `//@version=4
study("Transp", overlay=true)
plot(close, "a", color.orange, 2, plot.style_line, 50)
p1 = plot(open, transp=100)
p2 = plot(close,
     color=close > open ? color.green : color.red,
     transp=70,
     linewidth=1)
bgcolor(close > open ? color.green : na, 80)
fill(p1, p2, color.blue, 85)`;
    const upgraded = upgradePineV4ToV5(code);
    assert.ok(!/transp\s*=/.test(upgraded));
    assert.equal(upgraded.split('\n').length, code.split('\n').length + 1);

    const res = await executeScriptAsync(code, makeIntradayCandles(1, 30), {}, { ticker: 'BTCUSDT', timeframe: '15m' }, { language: 'pine' });
    assert.ok(res.ok, res.ok ? '' : res.error);
    const [a, hidden, p2] = res.result.plots;
    assert.match(a.color, /80$/i);
    assert.match(hidden.color, /00$/);
    assert.ok(p2.colors?.every((c) => c === null || /4D$/i.test(c)));
    const bg = res.result.bgColors?.[0].colors ?? [];
    assert.ok(bg.some((c) => c === null));
    assert.ok(bg.filter(Boolean).every((c) => /33$/.test(c!)));
    assert.match(res.result.areas[0].color, /26$/);
  });

  it('maps linefill and polyline drawings', async () => {
    const candles = makeIntradayCandles(1, 40);
    const res = await executeScriptAsync(
      `//@version=5
indicator("Drawings", overlay=true)
if barstate.islast
    a = line.new(bar_index - 20, low, bar_index, low)
    b = line.new(bar_index - 20, high, bar_index, high, extend=extend.right)
    linefill.new(a, b, color.new(color.blue, 80))
    pts = array.new<chart.point>()
    pts.push(chart.point.from_index(bar_index - 10, low))
    pts.push(chart.point.from_index(bar_index - 5, high))
    pts.push(chart.point.from_index(bar_index, low))
    polyline.new(pts, closed=true, line_color=color.red, fill_color=color.new(color.red, 85))
plot(na)`,
      candles,
      {},
      { ticker: 'BTCUSDT', timeframe: '15m' },
      { language: 'pine' },
    );
    assert.ok(res.ok, res.ok ? '' : res.error);
    const lf = res.result.linefills?.[0];
    assert.ok(lf);
    assert.equal(lf.line1.x1, 19);
    assert.equal(lf.line2.extend, 'right');
    const pl = res.result.polylines?.[0];
    assert.ok(pl);
    assert.deepEqual(pl.points.map((p) => p.x), [29, 34, 39]);
    assert.equal(pl.closed, true);

    const trimmed = trimCompiledPlotResult(res.result, 10);
    assert.equal(trimmed.linefills?.[0].line1.x1, 9);
    assert.deepEqual(trimmed.polylines?.[0].points.map((p) => p.x), [19, 24, 29]);
  });

  it('gives labels Pine default colors unless set to na', async () => {
    const res = await executeScriptAsync(
      `//@version=5
indicator("Labels", overlay=true)
if barstate.islast
    label.new(bar_index, high, "default")
    label.new(bar_index, high, "na", color=na)
    label.new(bar_index, high, "set", color=color.red, textcolor=color.black)
    label.new(bar_index, high, "notext", textcolor=na)
plot(na)`,
      makeIntradayCandles(1, 20),
      {},
      { ticker: 'BTCUSDT', timeframe: '15m' },
      { language: 'pine' },
    );
    assert.ok(res.ok, res.ok ? '' : res.error);
    const byText = new Map(res.result.labels?.map((l) => [l.text, l]));
    assert.equal(byText.get('default')?.color, '#2962FF');
    assert.equal(byText.get('default')?.textColor, '#ffffff');
    assert.equal(byText.get('na')?.color, '');
    assert.equal(byText.get('set')?.color, '#F23645');
    assert.equal(byText.get('notext')?.textColor, '');
  });

  it('leaves box colors set to na undrawn', async () => {
    const res = await executeScriptAsync(
      `//@version=5
indicator("Boxes", overlay=true)
if barstate.islast
    box.new(bar_index - 3, high, bar_index, low, text="default")
    box.new(bar_index - 3, high, bar_index, low, bgcolor=na, border_color=na, text_color=na, text="na")
    b = box.new(bar_index - 3, high, bar_index, low, text="setter")
    box.set_bgcolor(b, na)
plot(na)`,
      makeIntradayCandles(1, 20),
      {},
      { ticker: 'BTCUSDT', timeframe: '15m' },
      { language: 'pine' },
    );
    assert.ok(res.ok, res.ok ? '' : res.error);
    const byText = new Map(res.result.boxes?.map((b) => [b.text, b]));
    assert.match(byText.get('default')?.bgColor ?? '', /^#2962ff$/i);
    assert.match(byText.get('default')?.borderColor ?? '', /^#2962ff$/i);
    assert.equal(byText.get('na')?.bgColor, '');
    assert.equal(byText.get('na')?.borderColor, '');
    assert.equal(byText.get('na')?.textColor, '');
    assert.equal(byText.get('setter')?.bgColor, '');
  });

  it('exposes alert() calls, unfired alertconditions and plotshape titles as signals', async () => {
    const candles = makeIntradayCandles(1, 60);
    const res = await executeScriptAsync(
      `//@version=5
indicator("Signals", overlay=true)
f = ta.ema(close, 5)
s = ta.ema(close, 20)
buy = ta.crossover(f, s)
plotshape(buy, "Buy", shape.triangleup, location.belowbar, color.green)
plotshape(close > 1e9, "Never", shape.circle)
alertcondition(buy, "Buy alert", "Buy {{close}}")
alertcondition(close > 1e9, title="Never fires", message="x")
// alert("in a comment")
if ta.crossunder(f, s)
    alert("Sell " + str.tostring(close), alert.freq_once_per_bar_close)`,
      candles,
      {},
      { ticker: 'BTCUSDT', timeframe: '15m' },
      { language: 'pine' },
    );
    assert.ok(res.ok, res.ok ? '' : res.error);
    const alerts = new Map(res.result.alerts?.map((a) => [a.title, a.condition]));
    assert.ok(alerts.get('Buy alert')?.some(Boolean));
    assert.deepEqual(alerts.get('Never fires')?.some(Boolean), false);
    assert.ok(alerts.get(ANY_ALERT_CALL_SIGNAL)?.some(Boolean));
    assert.deepEqual(res.result.markers.map((m) => m.title), ['Buy', 'Never']);
  });

  it('confirms the last bar when alerts pass only closed bars', async () => {
    // A daily bar stamped today: by its timestamp it would close tomorrow.
    const day = 86_400_000;
    const today = Math.floor(Date.now() / day) * day;
    const candles: Candle[] = Array.from({ length: 30 }, (_, i) => ({
      timestamp: today - (29 - i) * day,
      open: 100,
      high: 101,
      low: 99,
      close: 100 + i,
      volume: 1,
    }));
    const code = `//@version=5
indicator("Confirmed")
plot(barstate.isconfirmed ? 1 : 0, "c")
plot(timeframe.in_seconds(), "tf")`;
    const sym = { ticker: 'AAPL', market: 'US', timeframe: '1d' as const };
    const live = await executeScriptAsync(code, candles, {}, sym, { language: 'pine' });
    const closed = await executeScriptAsync(code, candles, {}, sym, { language: 'pine', lastBarClosed: true });
    assert.ok(live.ok && closed.ok);
    assert.equal(live.result.plots[0].values.at(-1), 0);
    assert.equal(closed.result.plots[0].values.at(-1), 1);
    assert.equal(closed.result.plots[1].values.at(-1), 86400);
  });

  it('lists alert signals the way TradingView does', async () => {
    const run = (code: string) =>
      executeScriptAsync(code, makeIntradayCandles(1, 60), {}, { ticker: 'BTCUSDT', timeframe: '15m' }, { language: 'pine' });
    const signalsOf = async (code: string) => {
      const res = await run(code);
      assert.ok(res.ok, res.ok ? '' : res.error);
      return Object.keys(scriptSignals(res.result, 'pine'));
    };

    // Declared alerts: only they are listed, not the shapes that draw the same thing.
    const withAlerts = `//@version=5
indicator("A", overlay=true)
buy = ta.crossover(ta.ema(close, 5), ta.ema(close, 20))
plotshape(buy, "Buy", shape.triangleup)
plotchar(ta.rsi(close, 14), "RSI", "", location.top, display=display.data_window)
alertcondition(buy, "Buy Alert", "Buy")
if buy
    alert("buy")`;
    assert.deepEqual(await signalsOf(withAlerts), ['Buy Alert', ANY_ALERT_CALL_SIGNAL]);

    // No alerts declared: visible shapes stand in; data-window and hidden ones do not.
    const shapesOnly = `//@version=5
indicator("B", overlay=true)
buy = ta.crossover(ta.ema(close, 5), ta.ema(close, 20))
plotshape(buy, "Breakout", shape.triangleup)
plotshape(buy, "Hidden", display=display.none)
plotchar(ta.rsi(close, 14), "RSI", "", location.top, display=display.data_window)`;
    assert.deepEqual(await signalsOf(shapesOnly), ['Breakout']);
    // "alert(" inside a string is not an alert() call.
    assert.deepEqual(
      await signalsOf(`${shapesOnly}\nif barstate.islast\n    label.new(bar_index, high, "alert(1)")`),
      ['Breakout'],
    );
    const res = await run(shapesOnly);
    assert.ok(res.ok);
    assert.deepEqual(res.result.markers.map((m) => m.offChart), [false, true, true]);
  });

  it('places bar_time coordinates past the last bar to its right', () => {
    const candles = makeIntradayCandles(1, 10);
    const list = candles.map((c) => ({ ...c }));
    const step = candles[1].timestamp - candles[0].timestamp;
    const last = candles[candles.length - 1].timestamp;
    assert.equal(timeToBarIndex(last + 5 * step, list), 14);
    assert.equal(timeToBarIndex(candles[3].timestamp, list), 3);
    assert.equal(timeToBarIndex(candles[0].timestamp - 2 * step, list), -2);
  });

  it('updates the last bars incrementally with the same result as a full run', async () => {
    const code = `//@version=5
indicator("Incremental", overlay=true)
f = ta.ema(close, 5)
s = ta.sma(close, 12)
p1 = plot(f, "Fast")
p2 = plot(s, "Slow")
fill(p1, p2, color=color.new(color.blue, 85))
bgcolor(close > open ? color.new(color.green, 80) : na)
label.new(bar_index, high, str.tostring(bar_index))
if barstate.islast
    line.new(bar_index - 3, low, bar_index, high)
alertcondition(close > open, "Up bar")
if close < open
    alert("down")
plotshape(ta.crossover(f, s), "Cross", shape.triangleup, location.belowbar)`;
    const symbol = { ticker: 'TEST', timeframe: '15m' as const };
    const key = 'test-chart::incremental';
    const series = makeIntradayCandles(3, 24);
    const live = series.slice(0, 60);
    // Alerts are left out: in real time an alert that fired on a tick stays fired for the bar.
    const withoutAlerts = (result: object) => JSON.stringify({ ...result, alerts: undefined });
    const fresh = async () => {
      const r = await executePineScript(code, live.slice(), {}, symbol);
      assert.equal(r.ok, true, r.ok ? '' : r.error);
      return r.ok ? withoutAlerts(r.result) : '';
    };
    let lastAlerts: Array<{ title: string; condition: boolean[] }> = [];
    const step = async (label: string) => {
      const r = await executePineScript(code, live.slice(), {}, symbol, { sessionKey: key });
      assert.equal(r.ok, true, r.ok ? '' : r.error);
      if (!r.ok) return;
      assert.equal(withoutAlerts(r.result), await fresh(), label);
      lastAlerts = r.result.alerts ?? [];
    };

    await step('first run');
    for (let i = 0; i < 6; i++) {
      // The last bar flips between up and down, so its alerts fire and clear again.
      const last = live[live.length - 1];
      const close = i % 2 === 0 ? last.open + 50 : last.open - 50;
      live[live.length - 1] = { ...last, close, high: Math.max(last.high, close), low: Math.min(last.low, close) };
      await step(`tick ${i}`);
    }
    const fired = (title: string) => lastAlerts.find((a) => a.title === title)?.condition[live.length - 1];
    assert.equal(fired('Up bar'), true);
    assert.equal(fired(ANY_ALERT_CALL_SIGNAL), true);
    live.push(series[60]);
    await step('new bar');
    live.push(series[61], series[62], series[63]);
    await step('three new bars');
    live[10] = { ...live[10], close: live[10].close + 30 };
    await step('revised history');
    disposePineSession(key);

    // varip keeps counting across updates of the same bar, which only an incremental run does.
    const varipCode = `//@version=5
indicator("Ticks")
varip int ticks = 0
ticks += 1
plot(ticks)`;
    const bars = series.slice(0, 20);
    const vk = 'test-chart::varip';
    await executePineScript(varipCode, bars.slice(), {}, symbol, { sessionKey: vk });
    bars[19] = { ...bars[19], close: bars[19].close + 1 };
    const r = await executePineScript(varipCode, bars.slice(), {}, symbol, { sessionKey: vk });
    assert.equal(r.ok, true);
    if (r.ok) assert.equal(r.result.plots[0].values[19], 21);
    disposePineSession(vk);
  });

  // The script runs again on every tick of the forming bar; nothing from the discarded run may stay.
  const LIVE_STATE_SCRIPTS: Record<string, string> = {
    'history of a call result': `
plot(ta.highest(high, 10)[1])
plot(ta.sma(volume, 8)[1])
plot((close - open)[1])
plot(ta.change(ta.ema(close, 5)[2]))`,
    'history of a call result inside a function': `
f(n) =>
    var float acc = 0.0
    acc += (high - low)[1] > 0 ? ta.highest(close, n)[1] : 0
    acc
plot(f(5))
plot(f(9))`,
    'calls and variables first reached on the forming bar': `
if bar_index >= 60 and close > open
    var int n = 0
    n += 1
    plot(n)
x = bar_index >= 60 and close > open ? ta.highest(high, 3)[1] : 0
plot(x)`,
    'calls reached only on some ticks': `
float e = na
float r = na
float h = na
if close > open
    e := ta.ema(close, 5)
    r := ta.rsi(close, 4)
    h := ta.highest(high, 4)
plot(e)
plot(r)
plot(h)
plot(ta.valuewhen(close > open, high, 1))
plot(ta.barssince(close > open))
plot(ta.cum(volume))
plot(ta.vwap(hlc3))
plot(ta.pivothigh(high, 3, 2))`,
    'arrays': `
var a = array.new_float()
array.push(a, close)
if array.size(a) > 7
    array.shift(a)
plot(array.avg(a))
plot(array.size(a))`,
    'maps and matrices': `
var m = map.new<int, float>()
if close > open
    map.put(m, bar_index, close)
var x = matrix.new<float>(2, 2, 0.0)
matrix.set(x, 0, 1, matrix.get(x, 0, 1) + volume)
if close > open
    matrix.add_row(x)
plot(map.size(m))
plot(matrix.get(x, 0, 1))
plot(matrix.rows(x))`,
    'objects inside arrays': `
type Zone
    float top
    int hits = 0
var zones = array.new<Zone>()
if bar_index % 10 == 0
    zones.push(Zone.new(high))
for z in zones
    if close > open
        z.hits += 1
        z.top := math.max(z.top, close)
last = zones.last()
plot(last.hits)
plot(last.top)`,
    'older drawings moved or deleted': `
var ln = line.new(0, low, 1, low)
var lb = label.new(0, high, "a")
var bx = box.new(0, high, 1, low)
if close > open
    line.set_y2(ln, close)
    label.set_text(lb, str.tostring(close))
    box.set_right(bx, bar_index)
if close > open and bar_index >= 60
    label.delete(lb)`,
    'table cells': `
var t = table.new(position.top_right, 2, 2)
if close > open
    table.cell(t, 0, 0, str.tostring(close))
table.cell(t, 1, 1, "x")`,
  };
  for (const [name, body] of Object.entries(LIVE_STATE_SCRIPTS)) {
    it(`matches a full run on every tick: ${name}`, async () => {
      const code = `//@version=5\nindicator("Live state", overlay=true)${body}`;
      const symbol = { ticker: 'TEST', timeframe: '15m' as const };
      const key = `test-chart::live-state::${name}`;
      const series = makeIntradayCandles(3, 24);
      const live = series.slice(0, 60);
      const step = async (label: string) => {
        const [tick, full] = [
          await executePineScript(code, live.slice(), {}, symbol, { sessionKey: key }),
          await executePineScript(code, live.slice(), {}, symbol),
        ];
        assert.ok(tick.ok && full.ok, `${label}: ${(!tick.ok && tick.error) || (!full.ok && full.error)}`);
        assert.deepEqual(tick.result, full.result, label);
      };
      await step('first run');
      for (let bar = 60; bar < 66; bar++) {
        const done = series[bar];
        live.push(done);
        for (const move of [40, -40, 70, -10]) {
          const close = done.open + move;
          live[bar] = { ...done, close, high: Math.max(done.open, close) + 5, low: Math.min(done.open, close) - 5, volume: 500 };
          await step(`bar ${bar}, ${move}`);
        }
        live[bar] = done;
        await step(`bar ${bar} closed`);
      }
      disposePineSession(key);
    });
  }

  it('reads the chart colors it is given and reruns when they change', async () => {
    const code = `//@version=5
indicator("Colors", overlay=true)
var table t = table.new(position.top_left, 2, 2, bgcolor = color.new(chart.bg_color, 0))
if barstate.isfirst
    table.merge_cells(t, 0, 0, 1, 0)
if barstate.islast
    table.cell(t, 0, 0, "head", text_color = chart.fg_color)
    table.cell(t, 0, 1, "a")
    table.cell(t, 1, 1, "b")`;
    const symbol = { ticker: 'TEST', timeframe: '15m' as const };
    const candles = makeIntradayCandles(1, 24);
    const key = 'test-chart::colors';
    const run = async (chartColors?: { bg: string; fg: string }) => {
      const res = await executePineScript(code, candles.slice(), {}, symbol, { sessionKey: key, chartColors });
      assert.ok(res.ok, res.ok ? '' : res.error);
      return res.result.tables![0];
    };
    const light = await run({ bg: '#ffffff', fg: '#141518' });
    assert.equal(light.bgColor.toLowerCase(), '#ffffffff');
    assert.equal(light.cells[0][0]?.textColor, '#141518');
    assert.deepEqual(light.merges, [{ startCol: 0, startRow: 0, endCol: 1, endRow: 0 }]);
    assert.equal(light.cells[0][1] ?? null, null);
    assert.equal(light.cells[1][1]?.text, 'b');

    const dark = await run({ bg: '#141415', fg: '#ececed' });
    assert.equal(dark.bgColor.toLowerCase(), '#141415ff');
    assert.equal(dark.cells[0][0]?.textColor, '#ececed');
    disposePineSession(key);
  });

  it('reruns scripts that call request.* in full', async () => {
    const candles = makeIntradayCandles(2, 24);
    const fetcher = async (_req: SecurityKlineRequest) => candles.map((c) => ({ ...c, close: c.close * 2 }));
    const code = `//@version=5
indicator("Sec")
plot(request.security("OTHER:XYZ", "15", close))`;
    const symbol = { ticker: 'TEST', timeframe: '15m' as const };
    const key = 'test-chart::security';
    await executePineScript(code, candles.slice(), {}, symbol, { sessionKey: key, securityFetcher: fetcher });
    const last = candles[candles.length - 1];
    candles[candles.length - 1] = { ...last, close: last.close + 10 };
    clearPineSecurityCache();
    const r = await executePineScript(code, candles.slice(), {}, symbol, { sessionKey: key, securityFetcher: fetcher });
    assert.equal(r.ok, true, r.ok ? '' : r.error);
    if (r.ok) assert.equal(r.result.plots[0].values.at(-1), (last.close + 10) * 2);
    disposePineSession(key);
  });

  it('reports syntax error lines in the user source', () => {
    const v5 = probeScript(`//@version=5
indicator("bad")
plot(close)
x = ta.sma(close, 14))
plot(x)`, 'pine');
    assert.equal(v5.ok, false);
    assert.equal(v5.line, 4);

    // No version line: //@version=5 is prepended before parsing.
    const bare = probeScript(`indicator("bad")
plot(close)
x = ta.sma(close, 14))
plot(x)`, 'pine');
    assert.equal(bare.ok, false);
    assert.equal(bare.line, 3);
  });
});
