import React, { useEffect, useMemo, useState } from 'react';
import type { Chart } from 'klinecharts';
import type { CorporateEvents, Instrument, Timeframe } from '../../shared/types.js';
import { useAppStore } from '../store/useAppStore.js';
import {
  type EventMarkItem,
  eventGlyph,
  formatEventAmount,
  formatEventYoY,
  marketTimeZone,
  placeEventMarks,
} from '../utils/eventMarks.js';

interface Props {
  chart: Chart;
  instrument: Instrument;
  timeframe: Timeframe;
  /** Bumped when the underlying bar series changes. */
  dataRev: number;
  /** Bumped when the visible viewport pans, zooms, or resizes. */
  viewRev: number;
}

const MARK = 18;
const BOTTOM_GAP = 6;
const CARD_W = 220;
const MAX_CARD_ITEMS = 4;

function Yoy({ v }: { v: number | undefined }) {
  const text = formatEventYoY(v);
  if (!text) return <span />;
  return <span className={`event-card-yoy ${(v ?? 0) >= 0 ? 'up' : 'down'}`}>{text}</span>;
}

function EventLines({ item, currency }: { item: EventMarkItem; currency: string }) {
  if (item.type === 'next') {
    return (
      <>
        <div className="event-card-title">下次财报</div>
        <div className="event-card-grid">
          <span>预计日期</span>
          <span className="event-card-val wide">{item.date}</span>
        </div>
      </>
    );
  }
  if (item.type === 'split') {
    const e = item.event;
    return (
      <>
        <div className="event-card-title">{e.kind === 'reverse' ? '合股' : e.kind === 'bonus' ? '送转' : '拆股'}</div>
        <div className="event-card-grid">
          <span>除权日</span>
          <span className="event-card-val wide">{e.date}</span>
        </div>
        <div className="event-card-text">{e.text}</div>
      </>
    );
  }
  const e = item.event;
  const rev = formatEventAmount(e.revenue);
  const np = formatEventAmount(e.netProfit);
  return (
    <>
      <div className="event-card-title">
        <span>{e.label}</span>
        {currency && (rev || np) && <span className="event-card-unit">{currency}</span>}
      </div>
      <div className="event-card-grid">
        <span>披露日</span>
        <span className="event-card-val wide">{e.date}</span>
        {rev && (
          <>
            <span>营收</span>
            <span className="event-card-val">{rev}</span>
            <Yoy v={e.revenueYoY} />
          </>
        )}
        {np && (
          <>
            <span>净利润</span>
            <span className="event-card-val">{np}</span>
            <Yoy v={e.netProfitYoY} />
          </>
        )}
      </div>
    </>
  );
}

/** Round marks above the time axis for earnings, splits and the next report. */
export const ChartEventMarks: React.FC<Props> = React.memo(({ chart, instrument, timeframe, dataRev, viewRev }) => {
  const enabled = useAppStore((s) => s.settings.eventMarks !== false);
  const showEarnings = useAppStore((s) => s.settings.eventEarnings !== false);
  const showSplits = useAppStore((s) => s.settings.eventSplits !== false);
  const showNext = useAppStore((s) => s.settings.eventNextEarnings !== false);
  const supported = instrument.market === 'CN_A' || instrument.market === 'HK' || instrument.market === 'US';
  const [events, setEvents] = useState<{ id: string; data: CorporateEvents } | null>(null);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    if (!enabled || !supported) return;
    let alive = true;
    window.tradingAPI
      .getCorporateEvents(instrument)
      .then((data) => {
        if (alive) setEvents({ id: instrument.id, data });
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instrument.id, enabled, supported]);

  // Placing events scans every bar through Intl timezone formatting; only recompute
  // when bars, events, timeframe, or filter toggles change — never during pan/zoom.
  const marks = useMemo(() => {
    void dataRev;
    if (!enabled || !supported || !events || events.id !== instrument.id) return [];
    return placeEventMarks(
      chart.getDataList(),
      events.data,
      {
        earnings: showEarnings,
        splits: showSplits,
        next: showNext,
      },
      marketTimeZone(instrument.market),
      timeframe,
    );
  }, [chart, dataRev, enabled, supported, events, instrument.id, instrument.market, showEarnings, showSplits, showNext, timeframe]);

  if (!enabled || !supported || !events || events.id !== instrument.id || marks.length === 0) return null;
  void viewRev;
  const pane = chart.getSize('candle_pane', 'main');
  if (!pane) return null;
  const top = pane.top + pane.height - MARK - BOTTOM_GAP;

  // Marks too close to tell apart merge into one group.
  type Group = { key: number; x: number; items: EventMarkItem[] };
  const groups: Group[] = [];
  for (const m of marks) {
    const c = chart.convertToPixel({ dataIndex: m.index }, { paneId: 'candle_pane', absolute: true });
    const x = (Array.isArray(c) ? c[0] : c)?.x;
    if (typeof x !== 'number' || x < pane.left || x > pane.left + pane.width) continue;
    const g = groups[groups.length - 1];
    if (g && x - g.x < MARK * 2 + 4) g.items.push(...m.items);
    else groups.push({ key: m.index, x, items: [...m.items] });
  }

  return (
    <>
      {groups.map((g) => {
        const glyphs: { glyph: string; type: EventMarkItem['type']; future: boolean }[] = [];
        for (const item of g.items) {
          const glyph = eventGlyph(item);
          const future = item.type === 'next';
          if (!glyphs.some((v) => v.glyph === glyph && v.future === future)) glyphs.push({ glyph, type: item.type, future });
        }
        const width = MARK * glyphs.length + 2 * (glyphs.length - 1);
        const left = Math.round(g.x - width / 2);
        const open = hover === g.key;
        const cardLeft = Math.min(
          Math.max(pane.left + 4, Math.round(g.x - CARD_W / 2)),
          pane.left + pane.width - CARD_W - 4,
        );
        const listed = g.items.slice(-MAX_CARD_ITEMS).reverse();
        const more = g.items.length - listed.length;
        return (
          <React.Fragment key={g.key}>
            <div
              className="event-marks"
              style={{ left, top }}
              onMouseEnter={() => setHover(g.key)}
              onMouseLeave={() => setHover((h) => (h === g.key ? null : h))}
            >
              {glyphs.map((v, i) => (
                <span key={i} className={`event-mark ${v.type} ${v.future ? 'future' : ''}`}>
                  {v.glyph}
                </span>
              ))}
            </div>
            {open && (
              <div className="event-card" style={{ left: cardLeft, top: top - 6, width: CARD_W }}>
                {listed.map((item, i) => (
                  <div key={i} className="event-card-block">
                    <EventLines item={item} currency={events.data.currency} />
                  </div>
                ))}
                {more > 0 && <div className="event-card-more">另有 {more} 条</div>}
              </div>
            )}
          </React.Fragment>
        );
      })}
    </>
  );
});
