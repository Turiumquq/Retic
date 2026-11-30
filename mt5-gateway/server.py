from __future__ import annotations

import asyncio
import json
import os
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Callable, Optional, TypeVar

import MetaTrader5 as mt5
from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

T = TypeVar("T")

GATEWAY_DIR = Path(__file__).resolve().parent
CACHE_DB_PATH = Path(os.environ.get("MT5_CACHE_DB", str(GATEWAY_DIR / "cache.db")))

DEFAULT_TZ_OFFSET_SEC = 7200
TZ_CACHE_TTL_SEC = 300.0
CATALOG_CACHE_TTL_SEC = 300.0
DAILY_REF_CACHE_TTL_SEC = 60.0
RECONNECT_COOLDOWN_SEC = 5.0
WS_POLL_INTERVAL_SEC = 0.35
# Max time one MT5 IPC call may take before callers get 503 instead of waiting.
MT5_CALL_TIMEOUT_SEC = float(os.environ.get("MT5_CALL_TIMEOUT_SEC", "20"))
MT5_INIT_TIMEOUT_MS = 10000

INTERVAL_SECONDS: dict[str, int] = {
    "1m": 60,
    "2m": 120,
    "3m": 180,
    "4m": 240,
    "5m": 300,
    "6m": 360,
    "10m": 600,
    "12m": 720,
    "15m": 900,
    "20m": 1200,
    "30m": 1800,
    "1h": 3600,
    "2h": 7200,
    "3h": 10800,
    "4h": 14400,
    "6h": 21600,
    "8h": 28800,
    "12h": 43200,
    "1d": 86400,
    "1w": 604800,
    "1M": 2592000,
}

INTERVAL_MAP: dict[str, int] = {
    "1m": int(getattr(mt5, "TIMEFRAME_M1", 1)),
    "2m": int(getattr(mt5, "TIMEFRAME_M2", 2)),
    "3m": int(getattr(mt5, "TIMEFRAME_M3", 3)),
    "4m": int(getattr(mt5, "TIMEFRAME_M4", 4)),
    "5m": int(getattr(mt5, "TIMEFRAME_M5", 5)),
    "6m": int(getattr(mt5, "TIMEFRAME_M6", 6)),
    "10m": int(getattr(mt5, "TIMEFRAME_M10", 10)),
    "12m": int(getattr(mt5, "TIMEFRAME_M12", 12)),
    "15m": int(getattr(mt5, "TIMEFRAME_M15", 15)),
    "20m": int(getattr(mt5, "TIMEFRAME_M20", 20)),
    "30m": int(getattr(mt5, "TIMEFRAME_M30", 30)),
    "1h": int(getattr(mt5, "TIMEFRAME_H1", 16385)),
    "2h": int(getattr(mt5, "TIMEFRAME_H2", 16386)),
    "3h": int(getattr(mt5, "TIMEFRAME_H3", 16387)),
    "4h": int(getattr(mt5, "TIMEFRAME_H4", 16388)),
    "6h": int(getattr(mt5, "TIMEFRAME_H6", 16390)),
    "8h": int(getattr(mt5, "TIMEFRAME_H8", 16392)),
    "12h": int(getattr(mt5, "TIMEFRAME_H12", 16396)),
    "1d": int(getattr(mt5, "TIMEFRAME_D1", 16408)),
    "1w": int(getattr(mt5, "TIMEFRAME_W1", 32769)),
    "1M": int(getattr(mt5, "TIMEFRAME_MN1", 49153)),
}


def _top_folder(path: str) -> str:
    if not path:
        return ""
    return path.replace("/", "\\").split("\\", 1)[0].strip().lower()


def is_crypto_symbol(path: str, symbol: str = "") -> bool:
    top = _top_folder(path)
    if top in {"bitcoin", "altcoins", "crypto", "cryptocurrency", "cryptocurrencies", "digital currency"}:
        return True
    if "crypto" in top or "bitcoin" in top or "altcoin" in top:
        return True
    sym_upper = symbol.strip().upper()
    if not top and sym_upper in {"BTCUSD", "ETHUSD", "SOLUSD", "XRPUSD", "BNBUSD", "ADAUSD", "DOGEUSD", "LTCUSD", "BCHUSD"}:
        return True
    return False


def map_mt5_market(path: str, symbol: str = "") -> str:
    if is_crypto_symbol(path, symbol):
        return "CRYPTO"
    top = _top_folder(path)
    if top.startswith("forex"):
        return "FOREX"
    if top.startswith("us stock") or top == "etf" or top.startswith("etf"):
        return "US"
    if top.startswith("hk stock"):
        return "HK"
    if top.startswith("index"):
        return "INDEX"
    if (
        top.startswith("precious metal")
        or top.startswith("oil")
        or top.startswith("gold")
        or top.startswith("commodity")
        or top.startswith("commodities")
        or top.startswith("metals")
        or top.startswith("energy")
        or top.startswith("futures")
    ):
        return "FUTURES"
    return "INDEX"


def derive_exchange(path: str, symbol: str) -> str:
    upper = symbol.strip().upper()
    if upper.endswith(".NAS"):
        return "NASDAQ"
    if upper.endswith(".NYS"):
        return "NYSE"
    if upper.endswith(".HKG"):
        return "HKEX"
    if upper.endswith(".BAT"):
        return "BATS"
    top = _top_folder(path)
    if top.startswith("forex"):
        return "FX"
    if top.startswith("precious metal") or top.startswith("oil") or top.startswith("gold"):
        return "CFD"
    return "MT5"


def compute_tz_offset_seconds(
    tick_time: int,
    now_utc: float,
    fallback: int = DEFAULT_TZ_OFFSET_SEC,
) -> int:
    if tick_time <= 0 or now_utc <= 0:
        return fallback
    diff = float(tick_time) - float(now_utc)
    rounded = int(round(diff / 1800.0) * 1800)
    if -43200 <= rounded <= 50400:
        return rounded
    return fallback


def normalize_to_utc_seconds(raw_to: Optional[int]) -> Optional[int]:
    if raw_to is None:
        return None
    val = int(raw_to)
    if val <= 0:
        return None
    if val > 10**11:
        return val // 1000
    return val


def rate_to_bar(rate: Any, offset_sec: int) -> dict[str, Any]:
    if isinstance(rate, dict):
        raw_t = int(rate["time"])
        o = float(rate["open"])
        h = float(rate["high"])
        l = float(rate["low"])
        c = float(rate["close"])
        v = float(rate.get("tick_volume", rate.get("volume", 0.0)))
    else:
        raw_t = int(rate["time"])
        o = float(rate["open"])
        h = float(rate["high"])
        l = float(rate["low"])
        c = float(rate["close"])
        try:
            v = float(rate["tick_volume"])
        except (KeyError, IndexError, ValueError, TypeError):
            v = 0.0
    return {
        "time": raw_t - int(offset_sec),
        "open": o,
        "high": h,
        "low": l,
        "close": c,
        "volume": v,
    }


class KlineSqliteCache:
    """Thread-safe WAL SQLite cache for closed MT5 historical klines."""

    def __init__(self, db_path: Path) -> None:
        self._db_path = db_path
        self._lock = threading.Lock()
        self._conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self._conn.execute("PRAGMA journal_mode=WAL;")
        self._conn.execute("PRAGMA synchronous=NORMAL;")
        self._conn.execute(
            """
            CREATE TABLE IF NOT EXISTS klines (
                symbol TEXT NOT NULL,
                interval TEXT NOT NULL,
                time INTEGER NOT NULL,
                open REAL NOT NULL,
                high REAL NOT NULL,
                low REAL NOT NULL,
                close REAL NOT NULL,
                volume REAL NOT NULL,
                PRIMARY KEY (symbol, interval, time)
            );
            """
        )
        self._conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_klines_lookup ON klines(symbol, interval, time DESC);"
        )
        self._conn.commit()

    def upsert_bars(self, symbol: str, interval: str, bars: list[dict[str, Any]]) -> None:
        if not bars:
            return
        rows = [
            (
                symbol,
                interval,
                int(b["time"]),
                float(b["open"]),
                float(b["high"]),
                float(b["low"]),
                float(b["close"]),
                float(b["volume"]),
            )
            for b in bars
        ]
        with self._lock:
            self._conn.executemany(
                """
                INSERT INTO klines(symbol, interval, time, open, high, low, close, volume)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(symbol, interval, time) DO UPDATE SET
                    open = excluded.open,
                    high = excluded.high,
                    low = excluded.low,
                    close = excluded.close,
                    volume = excluded.volume;
                """,
                rows,
            )
            self._conn.commit()

    def get_bars_before(
        self, symbol: str, interval: str, to_sec: int, limit: int
    ) -> list[dict[str, Any]]:
        with self._lock:
            cur = self._conn.execute(
                """
                SELECT time, open, high, low, close, volume
                FROM klines
                WHERE symbol = ? AND interval = ? AND time < ?
                ORDER BY time DESC
                LIMIT ?;
                """,
                (symbol, interval, int(to_sec), int(limit)),
            )
            rows = cur.fetchall()
        rows.reverse()
        return [
            {
                "time": int(r[0]),
                "open": float(r[1]),
                "high": float(r[2]),
                "low": float(r[3]),
                "close": float(r[4]),
                "volume": float(r[5]),
            }
            for r in rows
        ]

    def close(self) -> None:
        with self._lock:
            self._conn.close()


class Mt5Bridge:
    """Serialized single-thread IPC bridge to the local MT5 desktop terminal."""

    def __init__(self) -> None:
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mt5-ipc")
        self._lock = threading.Lock()
        self._last_reconnect_attempt = 0.0
        # monotonic start time of the MT5 call currently running on the IPC thread
        self._inflight_since: Optional[float] = None
        self._tz_offset_sec = DEFAULT_TZ_OFFSET_SEC
        self._tz_ref_symbol = "BTCUSD"
        self._tz_cached_at = 0.0
        self._catalog_items: list[dict[str, Any]] = []
        self._catalog_by_symbol: dict[str, dict[str, Any]] = {}
        self._catalog_cached_at = 0.0
        self._all_symbol_count = 0
        # sym -> (cached_at_monotonic, prev_close, day_open, day_high, day_low, day_vol)
        self._daily_ref_cache: dict[str, tuple[float, float, float, float, float, float]] = {}
        self._book_symbols: set[str] = set()

    def _ensure_connected_sync(self) -> bool:
        info = mt5.terminal_info()
        if info is not None and bool(getattr(info, "connected", False)):
            return True
        now = time.monotonic()
        if now - self._last_reconnect_attempt < RECONNECT_COOLDOWN_SEC:
            return info is not None and bool(getattr(info, "connected", False))
        self._last_reconnect_attempt = now
        try:
            mt5.shutdown()
        except Exception:
            pass
        if not mt5.initialize(timeout=MT5_INIT_TIMEOUT_MS):
            return False
        info = mt5.terminal_info()
        return info is not None and bool(getattr(info, "connected", False))

    def _run_sync(self, fn: Callable[..., T], *args: Any) -> T:
        with self._lock:
            self._inflight_since = time.monotonic()
            try:
                return fn(*args)
            finally:
                self._inflight_since = None

    def stuck_seconds(self) -> float:
        """How long the current MT5 call has been running (0 when idle)."""
        started = self._inflight_since
        return 0.0 if started is None else time.monotonic() - started

    async def run_mt5(self, fn: Callable[..., T], *args: Any) -> T:
        # If the IPC thread is already wedged, fail fast instead of queueing behind it.
        if self.stuck_seconds() > MT5_CALL_TIMEOUT_SEC:
            raise HTTPException(status_code=503, detail="MT5 IPC is stuck; gateway restart pending")
        loop = asyncio.get_running_loop()
        fut = loop.run_in_executor(self._executor, self._run_sync, fn, *args)
        try:
            return await asyncio.wait_for(asyncio.shield(fut), timeout=MT5_CALL_TIMEOUT_SEC)
        except asyncio.TimeoutError:
            raise HTTPException(
                status_code=503, detail=f"MT5 call timed out after {MT5_CALL_TIMEOUT_SEC:.0f}s"
            ) from None

    def _refresh_tz_offset_sync(self, force: bool = False) -> tuple[int, str]:
        now_mono = time.monotonic()
        if not force and (now_mono - self._tz_cached_at) < TZ_CACHE_TTL_SEC and self._tz_cached_at > 0:
            return self._tz_offset_sec, self._tz_ref_symbol

        if not self._ensure_connected_sync():
            return self._tz_offset_sec, self._tz_ref_symbol

        candidates = ["BTCUSD", "BTCUSDm", "BTCUSD.", "XAUUSD", "EURUSD"]
        chosen_ref: Optional[str] = None
        for cand in candidates:
            if mt5.symbol_info(cand) is not None:
                chosen_ref = cand
                break
        if chosen_ref is None:
            syms = mt5.symbols_get() or []
            for s in syms:
                if s.name.upper().startswith("BTC"):
                    chosen_ref = s.name
                    break

        if chosen_ref:
            mt5.symbol_select(chosen_ref, True)
            tick = mt5.symbol_info_tick(chosen_ref)
            if tick is not None and int(getattr(tick, "time", 0)) > 0:
                self._tz_offset_sec = compute_tz_offset_seconds(
                    int(tick.time), time.time(), self._tz_offset_sec
                )
                self._tz_ref_symbol = chosen_ref
                self._tz_cached_at = now_mono

        return self._tz_offset_sec, self._tz_ref_symbol

    def _get_catalog_sync(self, force_refresh: bool = False) -> tuple[list[dict[str, Any]], dict[str, dict[str, Any]]]:
        now_mono = time.monotonic()
        if (
            not force_refresh
            and self._catalog_items
            and (now_mono - self._catalog_cached_at) < CATALOG_CACHE_TTL_SEC
        ):
            return self._catalog_items, self._catalog_by_symbol

        if not self._ensure_connected_sync():
            return self._catalog_items, self._catalog_by_symbol

        raw_syms = mt5.symbols_get() or []
        self._all_symbol_count = len(raw_syms)
        items: list[dict[str, Any]] = []
        by_symbol: dict[str, dict[str, Any]] = {}
        for s in raw_syms:
            path = str(getattr(s, "path", "") or "")
            name = str(getattr(s, "name", "") or "")
            if not name:
                continue
            desc = str(getattr(s, "description", "") or name)
            digits = int(getattr(s, "digits", 2))
            category = path.replace("/", "\\").split("\\", 1)[0] if path else "Other"
            market = map_mt5_market(path, name)
            crypto_flag = is_crypto_symbol(path, name)
            row = {
                "symbol": name,
                "name": name,
                "description": desc,
                "category": category,
                "market": market,
                "path": path,
                "digits": digits,
                "exchange": derive_exchange(path, name),
                "is_crypto": crypto_flag,
            }
            items.append(row)
            by_symbol[name] = row

        if items:
            self._catalog_items = items
            self._catalog_by_symbol = by_symbol
            self._catalog_cached_at = now_mono

        return self._catalog_items, self._catalog_by_symbol

    def health_sync(self) -> dict[str, Any]:
        connected = self._ensure_connected_sync()
        ti = mt5.terminal_info() if connected else None
        ai = mt5.account_info() if connected else None
        offset_sec, ref_sym = self._refresh_tz_offset_sync()
        items, _ = self._get_catalog_sync()
        non_crypto_count = sum(1 for item in items if not item["is_crypto"])
        return {
            "service": "antitrade-mt5-gateway",
            "ok": bool(connected),
            "connected": bool(connected),
            "trade_allowed": bool(getattr(ti, "trade_allowed", False)) if ti else False,
            "server": str(getattr(ai, "server", "") or "") if ai else "",
            "symbol_count": non_crypto_count,
            "total_terminal_symbols": self._all_symbol_count or len(items),
            "tz_offset_sec": offset_sec,
            "tz_ref_symbol": ref_sym,
        }

    def symbols_sync(self, force_refresh: bool = False) -> list[dict[str, Any]]:
        items, _ = self._get_catalog_sync(force_refresh=force_refresh)
        return items

    def is_symbol_crypto_sync(self, symbol: str) -> bool:
        _, by_sym = self._get_catalog_sync()
        row = by_sym.get(symbol)
        if row is not None:
            return bool(row["is_crypto"])
        si = mt5.symbol_info(symbol) if self._ensure_connected_sync() else None
        if si is not None:
            return is_crypto_symbol(str(getattr(si, "path", "") or ""), symbol)
        return is_crypto_symbol("", symbol)

    def fetch_klines_sync(
        self,
        symbol: str,
        tf_code: int,
        limit: int,
        to_utc_sec: Optional[int],
    ) -> tuple[Optional[list[dict[str, Any]]], int, int]:
        if not self._ensure_connected_sync():
            return None, 2, self._tz_offset_sec

        offset_sec, _ = self._refresh_tz_offset_sync()
        si = mt5.symbol_info(symbol)
        if si is None:
            return [], 2, offset_sec

        digits = int(getattr(si, "digits", 2))
        mt5.symbol_select(symbol, True)

        if to_utc_sec is None:
            rates = mt5.copy_rates_from_pos(symbol, tf_code, 0, limit)
        else:
            server_cursor = int(to_utc_sec) + int(offset_sec) - 1
            rates = mt5.copy_rates_from(symbol, tf_code, server_cursor, limit)

        if rates is None:
            return None, digits, offset_sec

        bars = [rate_to_bar(r, offset_sec) for r in rates]
        return bars, digits, offset_sec

    def fetch_quotes_sync(self, symbols: list[str]) -> dict[str, dict[str, Any]]:
        if not self._ensure_connected_sync():
            return {}
        offset_sec, _ = self._refresh_tz_offset_sync()
        now_mono = time.monotonic()
        _, by_sym = self._get_catalog_sync()
        result: dict[str, dict[str, Any]] = {}

        for sym in symbols:
            row = by_sym.get(sym)
            if row and row["is_crypto"]:
                continue
            si = mt5.symbol_info(sym)
            if si is None:
                continue
            if is_crypto_symbol(str(getattr(si, "path", "") or ""), sym):
                continue

            mt5.symbol_select(sym, True)
            tick = mt5.symbol_info_tick(sym)
            if tick is None:
                continue

            bid = float(getattr(tick, "bid", 0.0) or 0.0)
            ask = float(getattr(tick, "ask", 0.0) or 0.0)
            last = float(getattr(tick, "last", 0.0) or 0.0)
            price = last if last > 0 else bid
            if price <= 0 and ask > 0:
                price = ask
            if price <= 0:
                continue

            tick_vol = float(getattr(tick, "volume", 0.0) or 0.0)
            tick_time = int(getattr(tick, "time", 0) or 0)
            utc_time = (tick_time - offset_sec) if tick_time > 0 else int(time.time())

            prev_close = 0.0
            day_open = price
            day_high = price
            day_low = price
            day_vol = tick_vol

            # Cache the WHOLE daily reference, not just prev_close: previously a
            # cache hit fell back to open=high=low=price and volume=tick volume,
            # so most polls reported a nonsense day range.
            cached_ref = self._daily_ref_cache.get(sym)
            if cached_ref and (now_mono - cached_ref[0]) < DAILY_REF_CACHE_TTL_SEC:
                _, prev_close, day_open, day_high, day_low, day_vol = cached_ref
            else:
                d_rates = mt5.copy_rates_from_pos(sym, INTERVAL_MAP["1d"], 0, 2)
                if d_rates is not None and len(d_rates) >= 2:
                    prev_close = float(d_rates[-2]["close"])
                    day_open = float(d_rates[-1]["open"])
                    day_high = float(d_rates[-1]["high"])
                    day_low = float(d_rates[-1]["low"])
                    day_vol = float(d_rates[-1]["tick_volume"])
                elif d_rates is not None and len(d_rates) == 1:
                    prev_close = float(d_rates[-1]["open"])
                    day_open = float(d_rates[-1]["open"])
                    day_high = float(d_rates[-1]["high"])
                    day_low = float(d_rates[-1]["low"])
                    day_vol = float(d_rates[-1]["tick_volume"])
                if prev_close > 0:
                    self._daily_ref_cache[sym] = (
                        now_mono,
                        prev_close,
                        day_open,
                        day_high,
                        day_low,
                        day_vol,
                    )

            if prev_close <= 0:
                prev_close = price

            change = price - prev_close
            change_pct = (change / prev_close) * 100.0 if prev_close > 0 else 0.0

            result[sym] = {
                "symbol": sym,
                "price": price,
                "bid": bid,
                "ask": ask,
                "prev_close": prev_close,
                "open": day_open,
                "high": max(day_high, price),
                "low": min(day_low, price),
                "change": change,
                "change_percent": change_pct,
                "volume": day_vol,
                "time": utc_time,
                "digits": int(getattr(si, "digits", 2)),
            }

        return result

    def fetch_orderbook_sync(self, symbol: str) -> Optional[dict[str, Any]]:
        if not self._ensure_connected_sync():
            return None
        offset_sec, _ = self._refresh_tz_offset_sync()
        si = mt5.symbol_info(symbol)
        if si is None:
            return None

        mt5.symbol_select(symbol, True)
        if symbol not in self._book_symbols:
            try:
                if mt5.market_book_add(symbol):
                    self._book_symbols.add(symbol)
            except Exception:
                pass

        tick = mt5.symbol_info_tick(symbol)
        bid = float(getattr(tick, "bid", 0.0) or 0.0) if tick is not None else 0.0
        ask = float(getattr(tick, "ask", 0.0) or 0.0) if tick is not None else 0.0
        last = float(getattr(tick, "last", 0.0) or 0.0) if tick is not None else 0.0
        tick_time = int(getattr(tick, "time", 0) or 0) if tick is not None else 0
        utc_time = (tick_time - offset_sec) if tick_time > 0 else int(time.time())

        bids: list[dict[str, float]] = []
        asks: list[dict[str, float]] = []
        is_dom = False

        try:
            book_entries = mt5.market_book_get(symbol)
        except Exception:
            book_entries = None

        if book_entries:
            sell_types = {
                int(getattr(mt5, "BOOK_TYPE_SELL", 1)),
                int(getattr(mt5, "BOOK_TYPE_SELL_MARKET", 3)),
            }
            buy_types = {
                int(getattr(mt5, "BOOK_TYPE_BUY", 2)),
                int(getattr(mt5, "BOOK_TYPE_BUY_MARKET", 4)),
            }
            for entry in book_entries:
                btype = int(getattr(entry, "type", 0) or 0)
                price = float(getattr(entry, "price", 0.0) or 0.0)
                vol_real = float(getattr(entry, "volume_real", 0.0) or 0.0)
                vol = vol_real if vol_real > 0 else float(getattr(entry, "volume", 0.0) or 0.0)
                if price <= 0 or vol <= 0:
                    continue
                if btype in sell_types:
                    asks.append({"price": price, "volume": vol})
                elif btype in buy_types:
                    bids.append({"price": price, "volume": vol})
            if bids or asks:
                bids.sort(key=lambda x: x["price"], reverse=True)
                asks.sort(key=lambda x: x["price"])
                is_dom = len(bids) > 1 or len(asks) > 1

        if not bids and bid > 0:
            bids = [{"price": bid, "volume": 0.0}]
        if not asks and ask > 0:
            asks = [{"price": ask, "volume": 0.0}]

        if not bids and not asks:
            return None

        return {
            "symbol": symbol,
            "digits": int(getattr(si, "digits", 2)),
            "is_dom": is_dom,
            "last": last if last > 0 else (bid if bid > 0 else ask),
            "bid": bid,
            "ask": ask,
            "time": utc_time,
            "bids": bids,
            "asks": asks,
        }

    def poll_subscriptions_sync(
        self, keys: list[tuple[str, str]]
    ) -> dict[tuple[str, str], dict[str, Any]]:
        if not keys or not self._ensure_connected_sync():
            return {}
        offset_sec, _ = self._refresh_tz_offset_sync()
        out: dict[tuple[str, str], dict[str, Any]] = {}

        for sym, iv in keys:
            tf_code = INTERVAL_MAP.get(iv)
            if tf_code is None:
                continue
            mt5.symbol_select(sym, True)
            rates = mt5.copy_rates_from_pos(sym, tf_code, 0, 2)
            if rates is None or len(rates) == 0:
                continue
            bars = [rate_to_bar(r, offset_sec) for r in rates]
            bars.sort(key=lambda b: b["time"])
            current = bars[-1]
            prev = bars[-2] if len(bars) >= 2 else None
            out[(sym, iv)] = {
                "current": current,
                "prev": prev,
            }
        return out

    def shutdown(self) -> None:
        with self._lock:
            for sym in list(self._book_symbols):
                try:
                    mt5.market_book_release(sym)
                except Exception:
                    pass
            self._book_symbols.clear()
            try:
                mt5.shutdown()
            except Exception:
                pass
        self._executor.shutdown(wait=False)


class WsSubscriptionHub:
    """Centralized WebSocket subscription hub with single-loop MT5 polling."""

    def __init__(self, bridge: Mt5Bridge) -> None:
        self._bridge = bridge
        self._clients: dict[WebSocket, set[tuple[str, str]]] = {}
        self._key_clients: dict[tuple[str, str], set[WebSocket]] = {}
        self._last_state: dict[tuple[str, str], dict[str, Any]] = {}
        self._task: Optional[asyncio.Task[None]] = None
        self._lock = asyncio.Lock()

    def _ensure_poller_locked(self) -> None:
        if self._key_clients and (self._task is None or self._task.done()):
            self._task = asyncio.create_task(self._poll_loop())

    async def register_client(self, ws: WebSocket) -> None:
        async with self._lock:
            self._clients.setdefault(ws, set())

    async def unregister_client(self, ws: WebSocket) -> None:
        async with self._lock:
            keys = self._clients.pop(ws, set())
            for key in keys:
                subs = self._key_clients.get(key)
                if subs is not None:
                    subs.discard(ws)
                    if not subs:
                        self._key_clients.pop(key, None)
                        self._last_state.pop(key, None)

    async def subscribe(self, ws: WebSocket, symbol: str, interval: str) -> None:
        key = (symbol, interval)
        async with self._lock:
            if ws not in self._clients:
                self._clients[ws] = set()
            self._clients[ws].add(key)
            self._key_clients.setdefault(key, set()).add(ws)
            cached = self._last_state.get(key)
            self._ensure_poller_locked()

        if cached is not None:
            await self._safe_send(
                ws,
                {
                    "type": "kline",
                    "symbol": symbol,
                    "interval": interval,
                    "bar": cached["bar"],
                },
            )
        else:
            polled = await self._bridge.run_mt5(self._bridge.poll_subscriptions_sync, [key])
            item = polled.get(key)
            if item is not None:
                bar = item["current"]
                sig = self._sig(bar)
                async with self._lock:
                    self._last_state[key] = {"bar": bar, "sig": sig}
                await self._safe_send(
                    ws,
                    {
                        "type": "kline",
                        "symbol": symbol,
                        "interval": interval,
                        "bar": bar,
                    },
                )

    async def unsubscribe(self, ws: WebSocket, symbol: str, interval: str) -> None:
        key = (symbol, interval)
        async with self._lock:
            if ws in self._clients:
                self._clients[ws].discard(key)
            subs = self._key_clients.get(key)
            if subs is not None:
                subs.discard(ws)
                if not subs:
                    self._key_clients.pop(key, None)
                    self._last_state.pop(key, None)

    @staticmethod
    def _sig(bar: dict[str, Any]) -> tuple[int, float, float, float, float, float]:
        return (
            int(bar["time"]),
            float(bar["open"]),
            float(bar["high"]),
            float(bar["low"]),
            float(bar["close"]),
            float(bar["volume"]),
        )

    @staticmethod
    async def _safe_send(ws: WebSocket, payload: dict[str, Any]) -> bool:
        try:
            await ws.send_text(json.dumps(payload, separators=(",", ":")))
            return True
        except Exception:
            return False

    async def _poll_loop(self) -> None:
        try:
            while True:
                async with self._lock:
                    keys = list(self._key_clients.keys())
                if not keys:
                    break

                try:
                    polled = await self._bridge.run_mt5(self._bridge.poll_subscriptions_sync, keys)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    # MT5 temporarily unavailable or stuck; keep the loop alive and retry.
                    await asyncio.sleep(1.0)
                    continue
                deliveries: list[tuple[list[WebSocket], dict[str, Any]]] = []

                async with self._lock:
                    for key, item in polled.items():
                        subs = list(self._key_clients.get(key, ()))
                        if not subs:
                            continue
                        current = item["current"]
                        prev_from_mt5 = item["prev"]
                        new_sig = self._sig(current)
                        old_entry = self._last_state.get(key)

                        if old_entry is not None and old_entry["sig"] == new_sig:
                            continue

                        closed_bar: Optional[dict[str, Any]] = None
                        if old_entry is not None:
                            old_bar = old_entry["bar"]
                            if int(current["time"]) > int(old_bar["time"]):
                                if (
                                    prev_from_mt5 is not None
                                    and int(prev_from_mt5["time"]) == int(old_bar["time"])
                                ):
                                    closed_bar = prev_from_mt5
                                else:
                                    closed_bar = old_bar

                        self._last_state[key] = {"bar": current, "sig": new_sig}
                        payload: dict[str, Any] = {
                            "type": "kline",
                            "symbol": key[0],
                            "interval": key[1],
                            "bar": current,
                        }
                        if closed_bar is not None:
                            payload["closed_bar"] = closed_bar
                        deliveries.append((subs, payload))

                for targets, payload in deliveries:
                    results = await asyncio.gather(
                        *(self._safe_send(ws, payload) for ws in targets),
                        return_exceptions=True,
                    )
                    for ws, ok in zip(targets, results):
                        if ok is not True:
                            await self.unregister_client(ws)

                await asyncio.sleep(WS_POLL_INTERVAL_SEC)
        except asyncio.CancelledError:
            pass

    async def stop(self) -> None:
        if self._task is not None and not self._task.done():
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass


bridge = Mt5Bridge()
kline_cache = KlineSqliteCache(CACHE_DB_PATH)
ws_hub = WsSubscriptionHub(bridge)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        await bridge.run_mt5(bridge.health_sync)
    except HTTPException:
        pass  # MT5 not ready yet; endpoints reconnect lazily
    try:
        yield
    finally:
        await ws_hub.stop()
        kline_cache.close()
        bridge.shutdown()


app = FastAPI(title="AntiTrade MT5 Local Gateway", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/api/ping")
async def get_ping() -> dict[str, Any]:
    """Liveness probe that never touches MT5; used by supervisor.py."""
    return {"ok": True, "mt5_stuck_sec": round(bridge.stuck_seconds(), 1)}


@app.get("/api/health")
async def get_health() -> dict[str, Any]:
    return await bridge.run_mt5(bridge.health_sync)


@app.get("/api/symbols")
async def get_symbols(
    q: str = Query("", description="Search keyword"),
    market: str = Query("ALL", description="Market filter"),
    include_crypto: bool = Query(False, description="Include crypto symbols"),
    refresh: bool = Query(False, description="Force refresh from MT5"),
) -> dict[str, Any]:
    items = await bridge.run_mt5(bridge.symbols_sync, refresh)
    q_lower = q.strip().lower()
    mkt_upper = market.strip().upper()

    filtered: list[dict[str, Any]] = []
    for item in items:
        if not include_crypto and item["is_crypto"]:
            continue
        if mkt_upper != "ALL" and item["market"] != mkt_upper:
            continue
        if q_lower:
            if (
                q_lower not in item["symbol"].lower()
                and q_lower not in item["description"].lower()
                and q_lower not in item["category"].lower()
            ):
                continue
        filtered.append(
            {
                "symbol": item["symbol"],
                "name": item["name"],
                "description": item["description"],
                "category": item["category"],
                "market": item["market"],
                "path": item["path"],
                "digits": item["digits"],
                "exchange": item["exchange"],
            }
        )

    return {"count": len(filtered), "symbols": filtered}


@app.get("/api/klines")
async def get_klines(
    symbol: str = Query(..., min_length=1),
    interval: str = Query("1d"),
    limit: int = Query(500, ge=1, le=5000),
    to: Optional[int] = Query(None, description="Exclusive upper UTC timestamp (sec or ms)"),
) -> dict[str, Any]:
    sym = symbol.strip()
    tf_code = INTERVAL_MAP.get(interval)
    if tf_code is None:
        raise HTTPException(status_code=400, detail=f"Unsupported interval: {interval}")

    is_crypto = await bridge.run_mt5(bridge.is_symbol_crypto_sync, sym)
    if is_crypto:
        raise HTTPException(status_code=400, detail="Crypto symbols are disabled on MT5 gateway")

    to_sec = normalize_to_utc_seconds(to)
    iv_sec = INTERVAL_SECONDS.get(interval, 60)

    if to_sec is not None:
        cached_bars = kline_cache.get_bars_before(sym, interval, to_sec, limit)
        if (
            len(cached_bars) >= limit
            and (to_sec - int(cached_bars[-1]["time"])) <= iv_sec * 3
        ):
            return {
                "symbol": sym,
                "interval": interval,
                "digits": 2,
                "offset_sec": bridge._tz_offset_sec,
                "cached": True,
                "bars": cached_bars,
            }

    bars: Optional[list[dict[str, Any]]] = None
    digits = 2
    offset_sec = DEFAULT_TZ_OFFSET_SEC

    for attempt in range(3):
        bars, digits, offset_sec = await bridge.run_mt5(
            bridge.fetch_klines_sync, sym, tf_code, limit, to_sec
        )
        if bars is not None and len(bars) > 0:
            break
        if attempt < 2:
            await asyncio.sleep(0.45)

    if bars is None:
        if to_sec is not None:
            fallback_bars = kline_cache.get_bars_before(sym, interval, to_sec, limit)
            if fallback_bars:
                return {
                    "symbol": sym,
                    "interval": interval,
                    "digits": digits,
                    "offset_sec": offset_sec,
                    "cached": True,
                    "bars": fallback_bars,
                }
        raise HTTPException(status_code=503, detail=f"MT5 failed to fetch klines for {sym}")

    dedup: dict[int, dict[str, Any]] = {}
    for b in bars:
        t = int(b["time"])
        if to_sec is not None and t >= to_sec:
            continue
        dedup[t] = b

    sorted_bars = [dedup[k] for k in sorted(dedup.keys())]
    if len(sorted_bars) > limit:
        sorted_bars = sorted_bars[-limit:]

    if to_sec is not None:
        if sorted_bars:
            kline_cache.upsert_bars(sym, interval, sorted_bars)
        else:
            sorted_bars = kline_cache.get_bars_before(sym, interval, to_sec, limit)
    elif len(sorted_bars) > 1:
        kline_cache.upsert_bars(sym, interval, sorted_bars[:-1])

    return {
        "symbol": sym,
        "interval": interval,
        "digits": digits,
        "offset_sec": offset_sec,
        "bars": sorted_bars,
    }


@app.get("/api/quotes")
async def get_quotes(
    symbols: str = Query(..., description="Comma-separated MT5 symbols"),
) -> dict[str, Any]:
    raw_list = [s.strip() for s in symbols.split(",") if s.strip()]
    unique_syms = list(dict.fromkeys(raw_list))[:100]
    if not unique_syms:
        return {"quotes": {}}
    quotes = await bridge.run_mt5(bridge.fetch_quotes_sync, unique_syms)
    return {"quotes": quotes}


@app.get("/api/orderbook")
async def get_orderbook(
    symbol: str = Query(..., min_length=1),
) -> dict[str, Any]:
    sym = symbol.strip()
    if await bridge.run_mt5(bridge.is_symbol_crypto_sync, sym):
        raise HTTPException(status_code=400, detail="Crypto symbols are disabled on MT5 gateway")
    book = await bridge.run_mt5(bridge.fetch_orderbook_sync, sym)
    if book is None:
        raise HTTPException(status_code=404, detail=f"Order book unavailable for {sym}")
    return book


@app.websocket("/ws/kline")
async def ws_kline(
    websocket: WebSocket,
    symbol: Optional[str] = Query(None),
    interval: str = Query("1m"),
) -> None:
    await websocket.accept()
    await ws_hub.register_client(websocket)
    try:
        if symbol:
            sym = symbol.strip()
            if interval not in INTERVAL_MAP:
                await websocket.send_text(
                    json.dumps({"type": "error", "message": f"Unsupported interval: {interval}"})
                )
            elif await bridge.run_mt5(bridge.is_symbol_crypto_sync, sym):
                await websocket.send_text(
                    json.dumps({"type": "error", "message": "Crypto symbols are disabled on MT5 gateway"})
                )
            else:
                await ws_hub.subscribe(websocket, sym, interval)

        while True:
            raw_msg = await websocket.receive_text()
            try:
                msg = json.loads(raw_msg)
            except json.JSONDecodeError:
                continue
            if not isinstance(msg, dict):
                continue
            action = str(msg.get("action") or "").lower()
            req_sym = str(msg.get("symbol") or "").strip()
            req_iv = str(msg.get("interval") or "1m").strip()
            if not req_sym:
                continue

            if action == "subscribe":
                if req_iv not in INTERVAL_MAP:
                    await websocket.send_text(
                        json.dumps({"type": "error", "message": f"Unsupported interval: {req_iv}"})
                    )
                    continue
                if await bridge.run_mt5(bridge.is_symbol_crypto_sync, req_sym):
                    await websocket.send_text(
                        json.dumps({"type": "error", "message": "Crypto symbols are disabled on MT5 gateway"})
                    )
                    continue
                await ws_hub.subscribe(websocket, req_sym, req_iv)
            elif action == "unsubscribe":
                await ws_hub.unsubscribe(websocket, req_sym, req_iv)
    except WebSocketDisconnect:
        pass
    finally:
        await ws_hub.unregister_client(websocket)
