import fs from 'node:fs';
import path from 'node:path';
import type {
  Candle,
  PersistedState,
  WatchlistCollection,
} from '../src/shared/types.js';
import {
  buildWatchlistFromInstruments,
  createDefaultState,
  DEFAULT_SETTINGS,
  DEFAULT_UI_STATE,
  DEFAULT_WATCHLIST_GROUPS,
} from '../src/shared/defaults.js';
import { resolveTabsFromLoaded } from '../src/shared/tabUtils.js';
import { normalizeAlertLog, normalizeAlerts } from '../src/shared/alertEngine.js';
import { sanitizeDetachedWindows } from '../src/shared/multiWindow.js';
import { resolveSharedIndicatorsFromLoaded } from '../src/shared/indicatorLayoutUtils.js';
import {
  sanitizeCustomTimeframes,
  sanitizeFavoriteTimeframes,
} from '../src/shared/timeframeUtils.js';

function sanitizeWatchlistCollection(raw: unknown, idx: number): WatchlistCollection | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Partial<WatchlistCollection>;
  const id = typeof obj.id === 'string' && obj.id ? obj.id : `wl-${idx + 1}`;
  const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim() : `自选 ${idx + 1}`;
  const instruments = Array.isArray(obj.instruments) ? obj.instruments : [];
  const validIds = new Set(instruments.map((inst) => inst.id));
  const seenInFolders = new Set<string>();

  const folders = Array.isArray(obj.folders)
    ? obj.folders
        .filter((f): f is NonNullable<typeof f> => Boolean(f && typeof f === 'object'))
        .map((f, fIdx) => {
          const filteredIds: string[] = [];
          if (Array.isArray(f.instrumentIds)) {
            for (const instId of f.instrumentIds) {
              if (validIds.has(instId) && !seenInFolders.has(instId)) {
                seenInFolders.add(instId);
                filteredIds.push(instId);
              }
            }
          }
          return {
            id: typeof f.id === 'string' && f.id ? f.id : `fld-${fIdx + 1}`,
            name: typeof f.name === 'string' && f.name.trim() ? f.name.trim() : `分类 ${fIdx + 1}`,
            collapsed: Boolean(f.collapsed),
            marketHint: f.marketHint,
            instrumentIds: filteredIds,
          };
        })
    : [];

  return { id, name, instruments, folders };
}

export class LocalStore {
  private readonly userDataDir: string;
  private readonly stateFile: string;
  private readonly csvDir: string;

  constructor(userDataDir: string) {
    this.userDataDir = userDataDir;
    this.stateFile = path.join(userDataDir, 'state.json');
    this.csvDir = path.join(userDataDir, 'local_csv');
    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.mkdirSync(this.csvDir, { recursive: true });
  }

  loadState(): PersistedState {
    const defaults = createDefaultState();
    try {
      if (!fs.existsSync(this.stateFile)) {
        this.saveState(defaults);
        return defaults;
      }
      const raw = fs.readFileSync(this.stateFile, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      const {
        fontPreset: _ignoredFontPreset,
        syncIndicatorsAcrossCharts: _ignoredSyncInd,
        ...restSettings
      } = (parsed.settings ?? {}) as Partial<
        PersistedState['settings'] & { fontPreset?: unknown; syncIndicatorsAcrossCharts?: unknown }
      >;
      const customTimeframes = sanitizeCustomTimeframes(
        parsed.settings?.customTimeframes,
      );
      const mergedSettings = {
        ...DEFAULT_SETTINGS,
        ...restSettings,
        volumeDisplayMode: (restSettings.volumeDisplayMode === 'overlay'
          ? 'overlay'
          : 'sub') as PersistedState['settings']['volumeDisplayMode'],
        customTimeframes,
        favoriteTimeframes: sanitizeFavoriteTimeframes(
          parsed.settings?.favoriteTimeframes,
          customTimeframes,
          DEFAULT_SETTINGS.favoriteTimeframes,
        ),
        favoriteIndicators: Array.isArray(parsed.settings?.favoriteIndicators)
          ? Array.from(
              new Set(
                parsed.settings.favoriteIndicators.filter(
                  (v): v is string => typeof v === 'string' && v.trim().length > 0,
                ),
              ),
            )
          : [],
      };
      const mergedUiState = {
        ...DEFAULT_UI_STATE,
        ...(parsed.uiState ?? {}),
        collapsedGroups: Array.isArray(parsed.uiState?.collapsedGroups)
          ? parsed.uiState.collapsedGroups
          : [],
      };

      let watchlists: WatchlistCollection[] = [];
      if (Array.isArray(parsed.watchlists) && parsed.watchlists.length > 0) {
        watchlists = parsed.watchlists
          .map((item, idx) => sanitizeWatchlistCollection(item, idx))
          .filter((item): item is WatchlistCollection => item !== null);
      }
      if (watchlists.length === 0) {
        const legacy =
          Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0
            ? parsed.watchlist
            : defaults.watchlist;
        watchlists = [buildWatchlistFromInstruments('wl-default', '主自选', legacy)];
      }

      const activeWatchlistId =
        typeof parsed.activeWatchlistId === 'string' &&
        watchlists.some((w) => w.id === parsed.activeWatchlistId)
          ? parsed.activeWatchlistId
          : watchlists[0].id;
      const activeCollection =
        watchlists.find((w) => w.id === activeWatchlistId) ?? watchlists[0];
      const resolvedTabs = resolveTabsFromLoaded(parsed, {
        layout: defaults.layout,
        slots: defaults.slots,
      });
      const resolvedInd = resolveSharedIndicatorsFromLoaded(
        parsed,
        resolvedTabs,
        true,
      );

      return {
        watchlist: activeCollection.instruments,
        watchlists,
        activeWatchlistId,
        watchlistMeta:
          parsed.watchlistMeta && typeof parsed.watchlistMeta === 'object'
            ? parsed.watchlistMeta
            : {},
        watchlistGroups:
          Array.isArray(parsed.watchlistGroups) && parsed.watchlistGroups.length > 0
            ? parsed.watchlistGroups
            : [...DEFAULT_WATCHLIST_GROUPS],
        uiState: mergedUiState,
        scripts:
          Array.isArray(parsed.scripts) && parsed.scripts.length > 0
            ? parsed.scripts
            : defaults.scripts,
        drawings:
          parsed.drawings && typeof parsed.drawings === 'object'
            ? parsed.drawings
            : defaults.drawings,
        settings: mergedSettings,
        layout: resolvedTabs.layout,
        slots: resolvedInd.slots,
        tabs: resolvedInd.tabs,
        activeTabId: resolvedTabs.activeTabId,
        sharedIndicators: resolvedInd.sharedIndicators,
        alerts: normalizeAlerts(parsed.alerts),
        alertLog: normalizeAlertLog(parsed.alertLog, Date.now(), mergedSettings.alertLogRetentionDays),
        alertLogSeenAt: typeof parsed.alertLogSeenAt === 'number' ? parsed.alertLogSeenAt : 0,
        detachedWindows: sanitizeDetachedWindows(parsed.detachedWindows, {
          layout: defaults.layout,
          slots: defaults.slots,
        }),
      };
    } catch {
      return defaults;
    }
  }

  saveState(state: PersistedState): void {
    fs.mkdirSync(this.userDataDir, { recursive: true });
    const tmpFile = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(state, null, 2), 'utf8');
    try {
      fs.renameSync(tmpFile, this.stateFile);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EPERM' || code === 'EBUSY') {
        fs.copyFileSync(tmpFile, this.stateFile);
        try {
          fs.unlinkSync(tmpFile);
        } catch {
          // ignore cleanup failure on Windows lock
        }
      } else {
        try {
          fs.unlinkSync(tmpFile);
        } catch {
          // ignore cleanup failure
        }
        throw err;
      }
    }
  }

  saveLocalCsvCandles(instrumentId: string, candles: Candle[]): void {
    fs.mkdirSync(this.csvDir, { recursive: true });
    const safeName = instrumentId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const target = path.join(this.csvDir, `${safeName}.json`);
    const tmpFile = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(candles), 'utf8');
    fs.renameSync(tmpFile, target);
  }

  loadLocalCsvCandles(instrumentId: string): Candle[] {
    const safeName = instrumentId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const target = path.join(this.csvDir, `${safeName}.json`);
    if (!fs.existsSync(target)) return [];
    try {
      const raw = fs.readFileSync(target, 'utf8');
      const data = JSON.parse(raw) as Candle[];
      return Array.isArray(data) ? data : [];
    } catch {
      return [];
    }
  }
}
