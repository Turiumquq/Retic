import { MARKET_LABELS } from '../../shared/defaults.js';
import type {
  Instrument,
  MarketCategory,
  Quote,
  WatchlistCollection,
  WatchlistFlag,
  WatchlistFolder,
  WatchlistItemMeta,
  WatchlistSortDir,
  WatchlistSortKey,
  WatchlistColumnKey,
  PersistedUiState,
} from '../../shared/types.js';

const MARKET_ORDER: MarketCategory[] = [
  'CN_A',
  'US',
  'HK',
  'FUTURES',
  'FOREX',
  'CRYPTO',
  'INDEX',
  'LOCAL',
];

export interface WatchlistGroupBucket {
  key: string;
  label: string;
  items: Instrument[];
}

export function getEffectivePrecision(
  inst: Instrument,
  meta?: WatchlistItemMeta,
): number {
  const custom = meta?.customPrecision;
  if (
    typeof custom === 'number' &&
    Number.isInteger(custom) &&
    custom >= 0 &&
    custom <= 8
  ) {
    return custom;
  }
  return inst.pricePrecision ?? 2;
}

export function filterWatchlist(
  items: Instrument[],
  metaMap: Record<string, WatchlistItemMeta>,
  opts: {
    tab: MarketCategory | 'ALL';
    flagFilter: WatchlistFlag | 'ALL';
    query: string;
  },
): Instrument[] {
  const q = opts.query.trim().toLowerCase();
  return items.filter((item) => {
    if (opts.tab !== 'ALL' && item.market !== opts.tab) return false;
    const meta = metaMap[item.id];
    if (opts.flagFilter !== 'ALL' && meta?.flag !== opts.flagFilter) return false;
    if (!q) return true;
    return (
      item.symbol.toLowerCase().includes(q) ||
      item.name.toLowerCase().includes(q) ||
      (meta?.note ? meta.note.toLowerCase().includes(q) : false)
    );
  });
}

export function sortWatchlist(
  items: Instrument[],
  metaMap: Record<string, WatchlistItemMeta>,
  quotes: Record<string, Quote>,
  sortKey: WatchlistSortKey,
  sortDir: WatchlistSortDir,
): Instrument[] {
  const indexMap = new Map<string, number>();
  items.forEach((item, idx) => indexMap.set(item.id, idx));

  const dir = sortDir === 'asc' ? 1 : -1;

  return [...items].sort((a, b) => {
    const pinA = metaMap[a.id]?.pinned ? 1 : 0;
    const pinB = metaMap[b.id]?.pinned ? 1 : 0;
    if (pinA !== pinB) return pinB - pinA;

    if (sortKey === 'custom') {
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    }

    if (sortKey === 'symbol') {
      const cmp = a.symbol.localeCompare(b.symbol, undefined, {
        sensitivity: 'base',
        numeric: true,
      });
      if (cmp !== 0) return cmp * dir;
      return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
    }

    const qa = quotes[a.id];
    const qb = quotes[b.id];
    const va = sortKey === 'price' ? qa?.price : qa?.changePercent;
    const vb = sortKey === 'price' ? qb?.price : qb?.changePercent;

    const hasA = typeof va === 'number' && Number.isFinite(va);
    const hasB = typeof vb === 'number' && Number.isFinite(vb);
    if (hasA !== hasB) return hasA ? -1 : 1;
    if (hasA && hasB && va !== vb) {
      return (va! - vb!) * dir;
    }

    return (indexMap.get(a.id) ?? 0) - (indexMap.get(b.id) ?? 0);
  });
}

export function groupWatchlist(
  items: Instrument[],
  metaMap: Record<string, WatchlistItemMeta>,
  groupBy: 'market' | 'custom',
  customGroups: string[],
): WatchlistGroupBucket[] {
  if (groupBy === 'market') {
    const byMarket = new Map<MarketCategory, Instrument[]>();
    for (const item of items) {
      const arr = byMarket.get(item.market);
      if (arr) arr.push(item);
      else byMarket.set(item.market, [item]);
    }
    const buckets: WatchlistGroupBucket[] = [];
    for (const cat of MARKET_ORDER) {
      const list = byMarket.get(cat);
      if (list && list.length > 0) {
        buckets.push({
          key: `market:${cat}`,
          label: MARKET_LABELS[cat],
          items: list,
        });
      }
    }
    return buckets;
  }

  const groupSet = new Set(customGroups);
  const byCustom = new Map<string, Instrument[]>();
  for (const g of customGroups) {
    byCustom.set(g, []);
  }
  const ungrouped: Instrument[] = [];

  for (const item of items) {
    const g = metaMap[item.id]?.group;
    if (g && groupSet.has(g)) {
      byCustom.get(g)!.push(item);
    } else {
      ungrouped.push(item);
    }
  }

  const buckets: WatchlistGroupBucket[] = customGroups.map((g) => ({
    key: `custom:${g}`,
    label: g,
    items: byCustom.get(g) ?? [],
  }));

  if (ungrouped.length > 0 || buckets.length === 0) {
    buckets.push({
      key: '__ungrouped__',
      label: '未分组',
      items: ungrouped,
    });
  }

  return buckets;
}

export function reorderWatchlist(
  list: Instrument[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
): Instrument[] {
  if (!draggedId || !targetId || draggedId === targetId) return list;
  const draggedIdx = list.findIndex((item) => item.id === draggedId);
  const targetIdx = list.findIndex((item) => item.id === targetId);
  if (draggedIdx === -1 || targetIdx === -1) return list;

  const dragged = list[draggedIdx];
  const remaining = list.filter((item) => item.id !== draggedId);
  const nextTargetIdx = remaining.findIndex((item) => item.id === targetId);
  if (nextTargetIdx === -1) return list;

  const insertAt = position === 'after' ? nextTargetIdx + 1 : nextTargetIdx;
  const result = [...remaining];
  result.splice(insertAt, 0, dragged);
  return result;
}

/* ============================================================================
   Multi-Watchlist & Folder Tree Helpers
   ============================================================================ */

function pruneEmptyMarketFolders(folders: WatchlistFolder[]): WatchlistFolder[] {
  return folders.filter((f) => !(f.marketHint && f.instrumentIds.length === 0));
}

export function addInstrumentToCollection(
  col: WatchlistCollection,
  inst: Instrument,
  targetFolderId?: string,
): WatchlistCollection {
  if (col.instruments.some((w) => w.id === inst.id)) {
    return targetFolderId
      ? moveInstrumentToFolder(col, inst.id, targetFolderId)
      : col;
  }

  const nextInstruments = [inst, ...col.instruments];
  let matchedFolderId: string | undefined;

  if (targetFolderId && col.folders.some((f) => f.id === targetFolderId)) {
    matchedFolderId = targetFolderId;
  } else {
    matchedFolderId = col.folders.find((f) => f.marketHint === inst.market)?.id;
  }

  let nextFolders: WatchlistFolder[];
  if (matchedFolderId) {
    nextFolders = col.folders.map((f) =>
      f.id === matchedFolderId
        ? {
            ...f,
            collapsed: false,
            instrumentIds: [
              inst.id,
              ...f.instrumentIds.filter((id) => id !== inst.id),
            ],
          }
        : f,
    );
  } else {
    const baseId = `fld-${inst.market.toLowerCase()}`;
    const folderId = col.folders.some((f) => f.id === baseId)
      ? `${baseId}-${Date.now().toString(36)}`
      : baseId;
    nextFolders = [
      ...col.folders,
      {
        id: folderId,
        name: MARKET_LABELS[inst.market],
        collapsed: false,
        marketHint: inst.market,
        instrumentIds: [inst.id],
      },
    ];
  }

  return {
    ...col,
    instruments: nextInstruments,
    folders: nextFolders,
  };
}

export function removeInstrumentFromCollection(
  col: WatchlistCollection,
  instId: string,
): WatchlistCollection {
  const nextInstruments = col.instruments.filter((w) => w.id !== instId);
  const nextFolders = pruneEmptyMarketFolders(
    col.folders.map((f) => ({
      ...f,
      instrumentIds: f.instrumentIds.filter((id) => id !== instId),
    })),
  );
  return {
    ...col,
    instruments: nextInstruments,
    folders: nextFolders,
  };
}

export function moveInstrumentToFolder(
  col: WatchlistCollection,
  instId: string,
  targetFolderId: string | null,
): WatchlistCollection {
  if (!col.instruments.some((w) => w.id === instId)) return col;

  const clearedFolders = col.folders.map((f) => ({
    ...f,
    instrumentIds: f.instrumentIds.filter((id) => id !== instId),
  }));

  const updatedFolders =
    targetFolderId === null
      ? clearedFolders
      : clearedFolders.map((f) =>
          f.id === targetFolderId
            ? {
                ...f,
                collapsed: false,
                instrumentIds: [...f.instrumentIds, instId],
              }
            : f,
        );

  return {
    ...col,
    folders: pruneEmptyMarketFolders(updatedFolders),
  };
}

export function reorderInstrumentInCollection(
  col: WatchlistCollection,
  draggedId: string,
  targetId: string,
  position: 'before' | 'after',
  /** 不分组 view: folders are hidden, so only the flat order changes. */
  keepFolders = false,
): WatchlistCollection {
  if (!draggedId || !targetId || draggedId === targetId) return col;
  const nextInstruments = reorderWatchlist(
    col.instruments,
    draggedId,
    targetId,
    position,
  );
  if (keepFolders) return { ...col, instruments: nextInstruments };

  const targetFolder = col.folders.find((f) => f.instrumentIds.includes(targetId));

  const clearedFolders = col.folders.map((f) => ({
    ...f,
    instrumentIds: f.instrumentIds.filter((id) => id !== draggedId),
  }));

  const updatedFolders = targetFolder
    ? clearedFolders.map((f) => {
        if (f.id !== targetFolder.id) return f;
        const targetIdx = f.instrumentIds.indexOf(targetId);
        if (targetIdx === -1) return f;
        const insertAt = position === 'after' ? targetIdx + 1 : targetIdx;
        const nextIds = [...f.instrumentIds];
        nextIds.splice(insertAt, 0, draggedId);
        return { ...f, collapsed: false, instrumentIds: nextIds };
      })
    : clearedFolders;

  return {
    ...col,
    instruments: nextInstruments,
    folders: pruneEmptyMarketFolders(updatedFolders),
  };
}

export function moveFolderOrder(
  col: WatchlistCollection,
  folderId: string,
  direction: 'up' | 'down',
): WatchlistCollection {
  const idx = col.folders.findIndex((f) => f.id === folderId);
  if (idx === -1) return col;
  const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (targetIdx < 0 || targetIdx >= col.folders.length) return col;

  const nextFolders = [...col.folders];
  const [moved] = nextFolders.splice(idx, 1);
  nextFolders.splice(targetIdx, 0, moved);
  return { ...col, folders: nextFolders };
}

export function getUncategorizedInstruments(
  col: WatchlistCollection,
): Instrument[] {
  const categorized = new Set<string>();
  for (const f of col.folders) {
    for (const id of f.instrumentIds) {
      categorized.add(id);
    }
  }
  return col.instruments.filter((inst) => !categorized.has(inst.id));
}

/**
 * Human-readable venue for an instrument. Older saved instruments may carry
 * Eastmoney's numeric exchange code (e.g. "2"); never show a bare number.
 */
export function displayExchange(inst: Instrument): string {
  const ex = (inst.exchange ?? '').trim();
  if (ex && !/^\d+$/.test(ex)) return ex;
  if (inst.market === 'CN_A' && inst.secid) {
    const [mkt, code = ''] = inst.secid.split('.');
    if (mkt === '1') return '上交所';
    if (/^(8|4|92)/.test(code)) return '北交所';
    return '深交所';
  }
  return '';
}

export interface DayRangeBar {
  /** Percent positions (0–100) along the track; 50 is the previous close. */
  lowPos: number;
  highPos: number;
  pricePos: number;
}

/**
 * Lay out a day-range bar centred on the previous close. The scale is
 * symmetric (the larger of the up/down excursions maps to the track edge), so
 * moves below 昨收 extend left and moves above extend right.
 */
export function computeDayRangeBar(
  prevClose: number,
  low: number,
  high: number,
  price: number,
): DayRangeBar {
  const lo = Math.min(low, high, price);
  const hi = Math.max(low, high, price);
  const span = Math.max(hi - prevClose, prevClose - lo);
  if (!(prevClose > 0) || !(span > 0)) return { lowPos: 50, highPos: 50, pricePos: 50 };
  const pos = (v: number) => Math.max(0, Math.min(100, 50 + ((v - prevClose) / span) * 50));
  return { lowPos: pos(lo), highPos: pos(hi), pricePos: pos(price) };
}

/** Display order of the optional numeric columns. */
export const WATCHLIST_COLUMN_ORDER: WatchlistColumnKey[] = [
  'price',
  'change',
  'pct',
  'volume',
  'extended',
];

/** Columns to show; falls back to the pre-`watchlistColumns` 涨跌 toggle. */
export function resolveWatchlistColumns(
  ui: Pick<PersistedUiState, 'watchlistColumns' | 'watchlistShowChange'>,
): WatchlistColumnKey[] {
  const chosen = Array.isArray(ui.watchlistColumns)
    ? ui.watchlistColumns
    : ui.watchlistShowChange
      ? ['price', 'change', 'pct']
      : ['price', 'pct'];
  return WATCHLIST_COLUMN_ORDER.filter((k) => chosen.includes(k));
}

export function formatWatchlistVolume(vol?: number): string {
  if (!vol || !Number.isFinite(vol) || vol <= 0) return '--';
  if (vol >= 1e8) return `${(vol / 1e8).toFixed(2)}亿`;
  if (vol >= 1e4) return `${(vol / 1e4).toFixed(2)}万`;
  if (vol >= 1000) return `${(vol / 1000).toFixed(1)}K`;
  return vol.toFixed(0);
}

/** US pre/post/overnight change %, or null when there is no extended quote. */
export function getExtendedChangePercent(item: Instrument, q?: Quote): number | null {
  if (item.market !== 'US') return null;
  const ext = q?.extendedQuote;
  if (!ext || !(ext.price > 0) || !Number.isFinite(ext.changePercent)) return null;
  return ext.changePercent;
}

export type WatchlistColumnWidths = Record<WatchlistColumnKey, number> & {
  tableMinWidth: number;
};

const WL_NAME_COL_MIN_WIDTH = 92;
const WL_COL_GAP = 6;
const WL_ROW_PADDING_X = 20;

function estimateNumericCellWidth(text: string, fontScale = 1): number {
  let w = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '.' || ch === ',') w += 4;
    else if (ch === '%') w += 10.5;
    else if (ch.charCodeAt(0) > 0x2e80) w += 12;
    else w += 7.8;
  }
  return Math.ceil(w * fontScale) + 6;
}

const signed = (v: number, digits: number) => `${v >= 0 ? '+' : ''}${v.toFixed(digits)}`;

/**
 * Compute numeric column widths wide enough to fit every visible quote without
 * truncation, plus the minimum table width before horizontal scrolling begins.
 */
export function computeWatchlistColumnWidths(
  items: Instrument[],
  metaMap: Record<string, WatchlistItemMeta>,
  quotes: Record<string, Quote>,
  columns: WatchlistColumnKey[],
  fontScale = 1,
): WatchlistColumnWidths {
  const s = Number.isFinite(fontScale) && fontScale > 1 ? fontScale : 1;
  const widths: Record<WatchlistColumnKey, number> = {
    price: Math.ceil(64 * s),
    change: Math.ceil(54 * s),
    pct: Math.ceil(58 * s),
    volume: Math.ceil(58 * s),
    extended: Math.ceil(58 * s),
  };
  const fit = (key: WatchlistColumnKey, text: string) => {
    widths[key] = Math.max(widths[key], estimateNumericCellWidth(text, s));
  };

  for (const item of items) {
    const q = quotes[item.id];
    if (!q) continue;
    const prec = getEffectivePrecision(item, metaMap[item.id]);
    fit('price', q.price.toFixed(prec));
    fit('change', signed(q.change, prec));
    fit('pct', `${signed(q.changePercent, 2)}%`);
    fit('volume', formatWatchlistVolume(q.volume));
    const ext = getExtendedChangePercent(item, q);
    if (ext !== null) fit('extended', `${signed(ext, 2)}%`);
  }

  const numTotal = columns.reduce((sum, key) => sum + widths[key] + WL_COL_GAP, 0);
  return {
    ...widths,
    tableMinWidth: WL_ROW_PADDING_X + WL_NAME_COL_MIN_WIDTH + numTotal,
  };
}
