import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

import server


class Mt5GatewayUnitTests(unittest.TestCase):
    def test_is_crypto_symbol_and_market_mapping(self) -> None:
        self.assertTrue(server.is_crypto_symbol("Bitcoin\\BTCUSD", "BTCUSD"))
        self.assertTrue(server.is_crypto_symbol("Altcoins\\ETHUSD", "ETHUSD"))
        self.assertFalse(server.is_crypto_symbol("Forex Major\\EURUSD", "EURUSD"))
        self.assertFalse(server.is_crypto_symbol("Precious Metal\\XAUUSD", "XAUUSD"))

        self.assertEqual(server.map_mt5_market("Bitcoin\\BTCUSD", "BTCUSD"), "CRYPTO")
        self.assertEqual(server.map_mt5_market("Forex Minor 8\\AUDCNH", "AUDCNH"), "FOREX")
        self.assertEqual(server.map_mt5_market("US Stock\\NVDA.NAS", "NVDA.NAS"), "US")
        self.assertEqual(server.map_mt5_market("ETF\\EPHE.BAT", "EPHE.BAT"), "US")
        self.assertEqual(server.map_mt5_market("HK Stock\\0700.HKG", "0700.HKG"), "HK")
        self.assertEqual(server.map_mt5_market("Index Asia\\HK50", "HK50"), "INDEX")
        self.assertEqual(server.map_mt5_market("Precious Metal\\XAUUSD", "XAUUSD"), "FUTURES")
        self.assertEqual(server.map_mt5_market("Oil\\XTIUSD", "XTIUSD"), "FUTURES")

    def test_timezone_offset_and_bar_conversion(self) -> None:
        self.assertEqual(server.compute_tz_offset_seconds(1795606993, 1795599792.2), 7200)
        self.assertEqual(server.compute_tz_offset_seconds(1795610592, 1795599792.0), 10800)
        # Out-of-range bogus tick falls back safely
        self.assertEqual(server.compute_tz_offset_seconds(100, 1795599792.0, fallback=7200), 7200)

        self.assertIsNone(server.normalize_to_utc_seconds(None))
        self.assertEqual(server.normalize_to_utc_seconds(1795590000), 1795590000)
        self.assertEqual(server.normalize_to_utc_seconds(1795590000123), 1795590000)

        bar = server.rate_to_bar(
            {
                "time": 1795597200,
                "open": 2650.1,
                "high": 2655.4,
                "low": 2648.0,
                "close": 2653.2,
                "tick_volume": 412,
            },
            7200,
        )
        self.assertEqual(bar["time"], 1795590000)
        self.assertEqual(bar["close"], 2653.2)
        self.assertEqual(bar["volume"], 412.0)

    def test_sqlite_cache_roundtrip(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            cache = server.KlineSqliteCache(Path(tmp) / "test_cache.db")
            try:
                bars = [
                    {"time": 1000, "open": 1, "high": 2, "low": 0.5, "close": 1.5, "volume": 10},
                    {"time": 1060, "open": 1.5, "high": 2.2, "low": 1.2, "close": 2.0, "volume": 20},
                    {"time": 1120, "open": 2.0, "high": 2.5, "low": 1.8, "close": 2.3, "volume": 15},
                ]
                cache.upsert_bars("XAUUSD", "1m", bars)
                fetched = cache.get_bars_before("XAUUSD", "1m", 1120, 10)
                self.assertEqual([b["time"] for b in fetched], [1000, 1060])
            finally:
                cache.close()

    def test_api_endpoints_exclude_crypto_and_return_klines(self) -> None:
        fake_symbols = [
            {
                "symbol": "BTCUSD",
                "name": "BTCUSD",
                "description": "Bitcoin VS USD",
                "category": "Bitcoin",
                "market": "CRYPTO",
                "path": "Bitcoin\\BTCUSD",
                "digits": 2,
                "exchange": "MT5",
                "is_crypto": True,
            },
            {
                "symbol": "XAUUSD",
                "name": "XAUUSD",
                "description": "Gold vs US Dollar / Spot",
                "category": "Precious Metal",
                "market": "FUTURES",
                "path": "Precious Metal\\XAUUSD",
                "digits": 2,
                "exchange": "CFD",
                "is_crypto": False,
            },
            {
                "symbol": "NVDA.NAS",
                "name": "NVDA.NAS",
                "description": "NVIDIA Corp",
                "category": "US Stock",
                "market": "US",
                "path": "US Stock\\NVDA.NAS",
                "digits": 2,
                "exchange": "NASDAQ",
                "is_crypto": False,
            },
        ]

        with (
            patch.object(
                server.bridge,
                "health_sync",
                return_value={
                    "ok": True,
                    "connected": True,
                    "trade_allowed": False,
                    "server": "MockServer",
                    "symbol_count": 2,
                    "tz_offset_sec": 7200,
                    "tz_ref_symbol": "BTCUSD",
                },
            ),
            patch.object(server.bridge, "symbols_sync", return_value=fake_symbols),
            patch.object(
                server.bridge,
                "is_symbol_crypto_sync",
                side_effect=lambda s: s == "BTCUSD",
            ),
            patch.object(
                server.bridge,
                "fetch_klines_sync",
                return_value=(
                    [
                        {"time": 1795586400, "open": 2640, "high": 2650, "low": 2635, "close": 2645, "volume": 100},
                        {"time": 1795590000, "open": 2645, "high": 2655, "low": 2644, "close": 2652, "volume": 120},
                    ],
                    2,
                    7200,
                ),
            ),
            TestClient(server.app) as client,
        ):
            health = client.get("/api/health")
            self.assertEqual(health.status_code, 200)
            self.assertTrue(health.json()["ok"])

            syms = client.get("/api/symbols")
            self.assertEqual(syms.status_code, 200)
            names = [s["symbol"] for s in syms.json()["symbols"]]
            self.assertEqual(names, ["XAUUSD", "NVDA.NAS"])

            crypto_k = client.get("/api/klines?symbol=BTCUSD&interval=15m")
            self.assertEqual(crypto_k.status_code, 400)

            gold_k = client.get("/api/klines?symbol=XAUUSD&interval=1h&limit=10")
            self.assertEqual(gold_k.status_code, 200)
            self.assertEqual(len(gold_k.json()["bars"]), 2)
            self.assertEqual(gold_k.json()["bars"][0]["time"], 1795586400)


    def test_quotes_keep_daily_range_on_cache_hit(self) -> None:
        """Second poll within the cache TTL must still report the real day range."""
        from types import SimpleNamespace

        daily = [
            {"open": 3636.77, "high": 3678.25, "low": 3546.66, "close": 3556.14, "tick_volume": 673963},
            {"open": 3557.04, "high": 3575.10, "low": 3508.89, "close": 3514.77, "tick_volume": 346037},
        ]
        tick = SimpleNamespace(bid=3514.95, ask=3515.2, last=0.0, volume=0, time=1795610000)
        info = SimpleNamespace(path=r"Precious Metal\XAUUSD", digits=2)
        bridge = server.Mt5Bridge.__new__(server.Mt5Bridge)
        bridge._daily_ref_cache = {}

        with (
            patch.object(bridge, "_ensure_connected_sync", return_value=True, create=True),
            patch.object(bridge, "_refresh_tz_offset_sync", return_value=(7200, "XAUUSD"), create=True),
            patch.object(
                bridge,
                "_get_catalog_sync",
                return_value=([], {"XAUUSD": {"is_crypto": False}}),
                create=True,
            ),
            patch.object(server.mt5, "symbol_info", return_value=info, create=True),
            patch.object(server.mt5, "symbol_select", return_value=True, create=True),
            patch.object(server.mt5, "symbol_info_tick", return_value=tick, create=True),
            patch.object(server.mt5, "copy_rates_from_pos", return_value=daily, create=True) as rates,
        ):
            first = bridge.fetch_quotes_sync(["XAUUSD"])["XAUUSD"]
            second = bridge.fetch_quotes_sync(["XAUUSD"])["XAUUSD"]

        self.assertEqual(rates.call_count, 1)  # second call served from cache
        for q in (first, second):
            self.assertEqual(q["prev_close"], 3556.14)
            self.assertEqual(q["open"], 3557.04)
            self.assertEqual(q["high"], 3575.10)
            self.assertEqual(q["low"], 3508.89)
            self.assertEqual(q["volume"], 346037)


if __name__ == "__main__":
    unittest.main()
