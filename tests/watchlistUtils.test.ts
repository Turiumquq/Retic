import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  Instrument,
  Quote,
  WatchlistCollection,
  WatchlistItemMeta,
} from '../src/shared/types.js';
import { buildWatchlistFromInstruments } from '../src/shared/defaults.js';
import {
  addInstrumentToCollection,
  computeWatchlistColumnWidths,
  getExtendedChangePercent,
  resolveWatchlistColumns,
  filterWatchlist,
  getEffectivePrecision,
  getUncategorizedInstruments,
  groupWatchlist,
  moveFolderOrder,
  moveInstrumentToFolder,
  removeInstrumentFromCollection,
  reorderInstrumentInCollection,
  reorderWatchlist,
  sortWatchlist,
} from '../src/renderer/utils/watchlistUtils.js';

const ITEMS: Instrument[] = [
  {
    id: 'cn1',
    symbol: '600519',
    name: '贵州茅台',
    market: 'CN_A',
    source: 'eastmoney',
    pricePrecision: 2,
  },
  {
    id: 'us1',
    symbol: 'NVDA',
    name: '英伟达',
    market: 'US',
    source: 'eastmoney',
    pricePrecision: 2,
  },
  {
    id: 'cr1',
    symbol: 'BTCUSDT',
    name: 'Bitcoin / USDT',
    market: 'CRYPTO',
    source: 'binance',
    pricePrecision: 2,
  },
  {
    id: 'fx1',
    symbol: 'EURUSD',
    name: '欧元兑美元',
    market: 'FOREX',
    source: 'eastmoney',
    pricePrecision: 4,
  },
];

const QUOTES: Record<string, Quote> = {
  cn1: {
    id: 'cn1',
    symbol: '600519',
    name: '贵州茅台',
    price: 1500,
    prevClose: 1480,
    change: 20,
    changePercent: 1.35,
    updatedAt: 1,
  },
  us1: {
    id: 'us1',
    symbol: 'NVDA',
    name: '英伟达',
    price: 140,
    prevClose: 145,
    change: -5,
    changePercent: -3.45,
    updatedAt: 1,
  },
  cr1: {
    id: 'cr1',
    symbol: 'BTCUSDT',
    name: 'Bitcoin / USDT',
    price: 92000,
    prevClose: 88000,
    change: 4000,
    changePercent: 4.55,
    updatedAt: 1,
  },
};

describe('Watchlist Utilities', () => {
  it('resolves custom precision before instrument default', () => {
    assert.equal(getEffectivePrecision(ITEMS[3]), 4);
    assert.equal(getEffectivePrecision(ITEMS[3], { customPrecision: 5 }), 5);
    assert.equal(getEffectivePrecision(ITEMS[0], { customPrecision: 0 }), 0);
  });

  it('sorts while keeping pinned items at top and missing quotes at bottom', () => {
    const meta: Record<string, WatchlistItemMeta> = {
      us1: { pinned: true },
    };

    const byPctDesc = sortWatchlist(ITEMS, meta, QUOTES, 'changePercent', 'desc');
    assert.deepEqual(
      byPctDesc.map((i) => i.id),
      ['us1', 'cr1', 'cn1', 'fx1'],
    );

    const byPriceAsc = sortWatchlist(ITEMS, meta, QUOTES, 'price', 'asc');
    assert.deepEqual(
      byPriceAsc.map((i) => i.id),
      ['us1', 'cn1', 'cr1', 'fx1'],
    );

    const bySymbolAsc = sortWatchlist(ITEMS, meta, QUOTES, 'symbol', 'asc');
    assert.deepEqual(
      bySymbolAsc.map((i) => i.id),
      ['us1', 'cn1', 'cr1', 'fx1'],
    );
  });

  it('filters by market tab, color flag, and symbol/name/note query', () => {
    const meta: Record<string, WatchlistItemMeta> = {
      us1: { flag: 'red', note: 'AI 算力龙头' },
      cr1: { flag: 'yellow' },
    };

    assert.equal(
      filterWatchlist(ITEMS, meta, { tab: 'US', flagFilter: 'ALL', query: '' }).length,
      1,
    );
    assert.deepEqual(
      filterWatchlist(ITEMS, meta, { tab: 'ALL', flagFilter: 'red', query: '' }).map(
        (i) => i.id,
      ),
      ['us1'],
    );
    assert.deepEqual(
      filterWatchlist(ITEMS, meta, { tab: 'ALL', flagFilter: 'ALL', query: '算力' }).map(
        (i) => i.id,
      ),
      ['us1'],
    );
  });

  it('groups by non-empty market categories and custom groups with ungrouped fallback', () => {
    const marketBuckets = groupWatchlist(ITEMS, {}, 'market', []);
    assert.deepEqual(
      marketBuckets.map((b) => b.key),
      ['market:CN_A', 'market:US', 'market:FOREX', 'market:CRYPTO'],
    );

    const meta: Record<string, WatchlistItemMeta> = {
      cn1: { group: '核心持仓' },
      us1: { group: '不存在的旧组' },
    };
    const customBuckets = groupWatchlist(ITEMS, meta, 'custom', ['核心持仓', '短线观察']);
    assert.deepEqual(
      customBuckets.map((b) => [b.label, b.items.map((x) => x.id)]),
      [
        ['核心持仓', ['cn1']],
        ['短线观察', []],
        ['未分组', ['us1', 'cr1', 'fx1']],
      ],
    );
  });

  it('reorders items before and after target cleanly', () => {
    const movedBefore = reorderWatchlist(ITEMS, 'fx1', 'us1', 'before');
    assert.deepEqual(
      movedBefore.map((i) => i.id),
      ['cn1', 'fx1', 'us1', 'cr1'],
    );

    const movedAfter = reorderWatchlist(ITEMS, 'cn1', 'cr1', 'after');
    assert.deepEqual(
      movedAfter.map((i) => i.id),
      ['us1', 'cr1', 'cn1', 'fx1'],
    );

    assert.equal(reorderWatchlist(ITEMS, 'cn1', 'cn1', 'before'), ITEMS);
  });

  it('builds watchlist with market folders and manages add/remove with auto-pruning', () => {
    const col: WatchlistCollection = buildWatchlistFromInstruments('wl-1', '主自选', [
      ITEMS[0],
      ITEMS[2],
    ]);
    assert.deepEqual(
      col.folders.map((f) => [f.name, f.instrumentIds]),
      [
        ['A股', ['cn1']],
        ['加密', ['cr1']],
      ],
    );

    // Add a US symbol -> creates US folder automatically
    const withUs = addInstrumentToCollection(col, ITEMS[1]);
    assert.equal(withUs.instruments.length, 3);
    assert.ok(withUs.folders.some((f) => f.marketHint === 'US' && f.instrumentIds.includes('us1')));

    // Add a custom empty folder (no marketHint)
    const withCustom: WatchlistCollection = {
      ...withUs,
      folders: [
        ...withUs.folders,
        { id: 'fld-custom', name: '我的核心池', collapsed: false, instrumentIds: [] },
      ],
    };

    // Removing the only US symbol auto-prunes the empty market folder, but keeps empty custom folder
    const afterRemoveUs = removeInstrumentFromCollection(withCustom, 'us1');
    assert.ok(!afterRemoveUs.folders.some((f) => f.marketHint === 'US'));
    assert.ok(afterRemoveUs.folders.some((f) => f.id === 'fld-custom'));
  });

  it('moves instruments between folders and top-level uncategorized cleanly', () => {
    const base = buildWatchlistFromInstruments('wl-1', '主自选', [ITEMS[0], ITEMS[1]]);
    const withCustom: WatchlistCollection = {
      ...base,
      folders: [
        ...base.folders,
        { id: 'fld-core', name: '持仓', collapsed: true, instrumentIds: [] },
      ],
    };

    // Move cn1 into collapsed custom folder -> expands folder & prunes empty auto A股 folder
    const movedIn = moveInstrumentToFolder(withCustom, 'cn1', 'fld-core');
    assert.ok(!movedIn.folders.some((f) => f.marketHint === 'CN_A'));
    const core = movedIn.folders.find((f) => f.id === 'fld-core');
    assert.equal(core?.collapsed, false);
    assert.deepEqual(core?.instrumentIds, ['cn1']);

    // Move cn1 to top-level (null) -> appears in uncategorized
    const movedTop = moveInstrumentToFolder(movedIn, 'cn1', null);
    assert.deepEqual(
      getUncategorizedInstruments(movedTop).map((i) => i.id),
      ['cn1'],
    );
  });

  it('reorders instruments across folders and swaps folder order', () => {
    const col: WatchlistCollection = {
      id: 'wl-1',
      name: '主自选',
      instruments: [ITEMS[0], ITEMS[1], ITEMS[2]],
      folders: [
        { id: 'f1', name: '组一', collapsed: false, instrumentIds: ['cn1'] },
        { id: 'f2', name: '组二', collapsed: true, instrumentIds: ['us1', 'cr1'] },
      ],
    };

    const reordered = reorderInstrumentInCollection(col, 'cn1', 'cr1', 'before');
    assert.deepEqual(reordered.folders[0].instrumentIds, []);
    assert.equal(reordered.folders[1].collapsed, false);
    assert.deepEqual(reordered.folders[1].instrumentIds, ['us1', 'cn1', 'cr1']);

    const swapped = moveFolderOrder(reordered, 'f2', 'up');
    assert.deepEqual(
      swapped.folders.map((f) => f.id),
      ['f2', 'f1'],
    );
  });

  it('expands numeric column widths for long quotes so numbers never truncate', () => {
    const base = computeWatchlistColumnWidths(ITEMS, {}, QUOTES, ['price', 'pct']);
    const withChange = computeWatchlistColumnWidths(ITEMS, {}, QUOTES, ['price', 'change', 'pct']);
    assert.ok(withChange.tableMinWidth > base.tableMinWidth);

    const tinyCrypto: Instrument = {
      id: 'pepe',
      symbol: 'PEPEUSDT',
      name: 'PEPE',
      market: 'CRYPTO',
      source: 'binance',
      pricePrecision: 8,
    };
    const wideQuotes: Record<string, Quote> = {
      ...QUOTES,
      pepe: {
        id: 'pepe',
        symbol: 'PEPEUSDT',
        name: 'PEPE',
        price: 0.00001234,
        prevClose: 0.00001,
        change: 0.00000234,
        changePercent: 123.45,
        updatedAt: 1,
      },
    };
    const expanded = computeWatchlistColumnWidths(
      [...ITEMS, tinyCrypto],
      {},
      wideQuotes,
      ['price', 'change', 'pct'],
    );
    assert.ok(expanded.price > withChange.price);
    assert.ok(expanded.change > withChange.change);
    assert.ok(expanded.pct > withChange.pct);

    const enlarged = computeWatchlistColumnWidths(
      [...ITEMS, tinyCrypto],
      {},
      wideQuotes,
      ['price', 'change', 'pct'],
      14 / 12,
    );
    assert.ok(enlarged.price > expanded.price);
    assert.ok(enlarged.pct > expanded.pct);
  });

  it('adds volume and extended-hours columns to the table width only when shown', () => {
    const base = computeWatchlistColumnWidths(ITEMS, {}, QUOTES, ['price', 'pct']);
    const more = computeWatchlistColumnWidths(ITEMS, {}, QUOTES, [
      'price',
      'pct',
      'volume',
      'extended',
    ]);
    assert.equal(more.tableMinWidth, base.tableMinWidth + more.volume + more.extended + 12);
  });

  it('keeps the legacy 涨跌 toggle when no column list is saved', () => {
    assert.deepEqual(resolveWatchlistColumns({}), ['price', 'pct']);
    assert.deepEqual(resolveWatchlistColumns({ watchlistShowChange: true }), [
      'price',
      'change',
      'pct',
    ]);
    assert.deepEqual(
      resolveWatchlistColumns({ watchlistColumns: ['extended', 'price'], watchlistShowChange: true }),
      ['price', 'extended'],
    );
  });

  it('reads the extended-hours change only for US quotes that have one', () => {
    const us = ITEMS.find((i) => i.market === 'US')!;
    const q = QUOTES[us.id];
    assert.equal(getExtendedChangePercent(us, q), null);
    assert.equal(
      getExtendedChangePercent(us, {
        ...q,
        extendedQuote: { session: 'pre', price: 10, change: 0.1, changePercent: 1.01, updatedAt: 1 },
      } as Quote),
      1.01,
    );
    const nonUs = ITEMS.find((i) => i.market !== 'US')!;
    assert.equal(getExtendedChangePercent(nonUs, QUOTES[nonUs.id]), null);
  });
});
