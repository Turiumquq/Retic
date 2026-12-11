"""Keeps the MT5 gateway alive.

The MetaTrader5 Python extension can hang inside an IPC call (e.g. when the
terminal is restarted) while holding the GIL, which freezes the whole gateway
process. Nothing inside that process can recover, so this supervisor runs the
gateway as a child process, probes /api/ping, and kills + restarts it when the
probe fails repeatedly or MT5 reports a call stuck for too long.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

HOST = os.environ.get("MT5_GATEWAY_HOST", "127.0.0.1")
PORT = int(os.environ.get("MT5_GATEWAY_PORT", "18765"))
PING_URL = f"http://{HOST}:{PORT}/api/ping"

PROBE_INTERVAL_SEC = 5.0
PROBE_TIMEOUT_SEC = 5.0
MAX_FAILED_PROBES = 3
STARTUP_GRACE_SEC = 45.0
MAX_MT5_STUCK_SEC = 60.0
RESTART_DELAY_SEC = 3.0
FAST_CRASH_SEC = 15.0
MAX_FAST_CRASHES = 3

GATEWAY_DIR = Path(__file__).resolve().parent

# Set by the desktop app: when that process is gone, stop the gateway and exit.
_parent_env = os.environ.get("MT5_SUPERVISOR_PARENT_PID", "").strip()
PARENT_PID = int(_parent_env) if _parent_env.isdigit() else None


def pid_alive(pid: int) -> bool:
    if sys.platform == "win32":
        import ctypes

        kernel32 = ctypes.windll.kernel32
        SYNCHRONIZE = 0x00100000
        handle = kernel32.OpenProcess(SYNCHRONIZE, False, pid)
        if not handle:
            return False
        try:
            return kernel32.WaitForSingleObject(handle, 0) == 0x102  # WAIT_TIMEOUT
        finally:
            kernel32.CloseHandle(handle)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def log(msg: str) -> None:
    print(f"[supervisor {time.strftime('%Y-%m-%d %H:%M:%S')}] {msg}", flush=True)


def start_gateway() -> subprocess.Popen:
    cmd = [
        sys.executable,
        "-u",
        "-m",
        "uvicorn",
        "server:app",
        "--app-dir",
        str(GATEWAY_DIR),
        "--host",
        HOST,
        "--port",
        str(PORT),
    ]
    log(f"starting gateway: {' '.join(cmd)}")
    return subprocess.Popen(cmd, cwd=str(GATEWAY_DIR))


def probe() -> tuple[bool, str]:
    try:
        with urllib.request.urlopen(PING_URL, timeout=PROBE_TIMEOUT_SEC) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:  # timeout, refused, bad JSON
        return False, f"ping failed: {exc}"
    stuck = float(data.get("mt5_stuck_sec", 0) or 0)
    if stuck > MAX_MT5_STUCK_SEC:
        return False, f"MT5 call stuck for {stuck:.0f}s"
    return True, "ok"


def stop_gateway(proc: subprocess.Popen) -> None:
    if proc.poll() is None:
        proc.kill()  # TerminateProcess on Windows; works even if the child is frozen
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            log(f"gateway pid {proc.pid} did not exit after kill")


def main() -> None:
    fast_crashes = 0
    while True:
        proc = start_gateway()
        started = time.monotonic()
        failures = 0
        ever_healthy = False
        try:
            while True:
                # Poll faster during initial startup so immediate import/config crashes fail fast.
                wait_sec = 1.0 if not ever_healthy and (time.monotonic() - started) < FAST_CRASH_SEC else PROBE_INTERVAL_SEC
                time.sleep(wait_sec)
                if PARENT_PID is not None and not pid_alive(PARENT_PID):
                    log(f"parent process {PARENT_PID} is gone; stopping")
                    stop_gateway(proc)
                    return
                code = proc.poll()
                if code is not None:
                    elapsed = time.monotonic() - started
                    log(f"gateway exited with code {code} after {elapsed:.1f}s")
                    if not ever_healthy and elapsed < FAST_CRASH_SEC:
                        fast_crashes += 1
                        if fast_crashes >= MAX_FAST_CRASHES:
                            log(
                                f"gateway crashed {fast_crashes} times right after startup "
                                "(missing MetaTrader5/uvicorn dependency?); stopping supervisor"
                            )
                            sys.exit(1)
                    else:
                        fast_crashes = 0
                    break
                ok, reason = probe()
                if ok:
                    if failures:
                        log("gateway healthy again")
                    failures = 0
                    ever_healthy = True
                    fast_crashes = 0
                    continue
                if time.monotonic() - started < STARTUP_GRACE_SEC:
                    continue
                failures += 1
                log(f"probe {failures}/{MAX_FAILED_PROBES} failed: {reason}")
                if failures >= MAX_FAILED_PROBES:
                    log(f"killing unresponsive gateway pid {proc.pid}")
                    stop_gateway(proc)
                    break
        except KeyboardInterrupt:
            log("stopping")
            stop_gateway(proc)
            return
        time.sleep(RESTART_DELAY_SEC)


if __name__ == "__main__":
    main()
