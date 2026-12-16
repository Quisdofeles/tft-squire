"""The engine process: the app starts it and talks to it over stdin / stdout.

    python -m squire_engine --assets <app assets/> --data <app data/> [--cache <engine cache/>]

Protocol (one request at a time):
- The app writes one JSON line per request. A request with pixels lists their byte sizes in
  "blobs"; exactly that many raw bytes follow the line, in order.
- The engine answers each request with one JSON line on stdout, carrying the request's "id".
  Logs go to stderr, never stdout.

Requests:
  {"id": 1, "cmd": "hello"}   -> engine version, regions to crop (window fractions), threshold
  {"id": 2, "cmd": "detect"}  -> {"running": bool, "window": {...} | null}
  {"id": 3, "cmd": "read", "width": W, "height": H,
   "regions": [{"name": "gold", "width": w, "height": h}, ...], "blobs": [w*h*4, ...]}
       + the regions' RGBA pixels  -> gold, bench, units, augments (each with a confidence)
  {"id": 4, "cmd": "quit"}
"""

from __future__ import annotations

import argparse
import ctypes
import json
import sys
import time
import traceback
from pathlib import Path

import cv2
import numpy as np

from . import __version__
from .confidence import THRESHOLD
from .detect import detect, make_dpi_aware
from .inputs import InputWatcher, to_client
from .frame import Frame
from .tracker import OTHER_WEIGHT, Tracker
from .layout import CAPTURE
from .reader import SET_ID, Paths, Reader
from .traitmath import TraitCheck, TraitMath


def log(*args) -> None:
    print("[engine]", *args, file=sys.stderr, flush=True)


def lower_priority() -> None:
    """Below-normal priority and one thread, so reading never competes with the game."""
    cv2.setNumThreads(1)
    if sys.platform == "win32":
        BELOW_NORMAL_PRIORITY_CLASS = 0x4000
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS)


def own_usage() -> dict:
    """This process's own CPU time (seconds, all threads) and memory (working set, bytes): sent with
    every answer, so the app's dev stats can show the engine's share. Only ever this process."""
    out = {"cpu": time.process_time(), "memory": 0}
    if sys.platform == "win32":

        class Counters(ctypes.Structure):
            _fields_ = [
                ("cb", ctypes.c_ulong),
                ("PageFaultCount", ctypes.c_ulong),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        c = Counters()
        c.cb = ctypes.sizeof(c)
        get = ctypes.windll.psapi.GetProcessMemoryInfo
        get.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_ulong]
        if get(ctypes.windll.kernel32.GetCurrentProcess(), ctypes.byref(c), c.cb):
            out["memory"] = int(c.WorkingSetSize)
    return out


def default_cache() -> Path:
    # Packaged (PyInstaller): the cache ships inside the bundle. From source: engine/cache.
    base = getattr(sys, "_MEIPASS", None)
    return Path(base) / "cache" if base else Path(__file__).resolve().parent.parent / "cache"


def loaded_dlls() -> list[str]:
    """Every DLL this process has loaded (Windows), as full paths."""
    if sys.platform != "win32":
        return []
    from ctypes import wintypes

    psapi, kernel32 = ctypes.WinDLL("psapi"), ctypes.WinDLL("kernel32")
    psapi.EnumProcessModules.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.HMODULE), wintypes.DWORD, ctypes.POINTER(wintypes.DWORD)]
    kernel32.GetModuleFileNameW.argtypes = [wintypes.HMODULE, wintypes.LPWSTR, wintypes.DWORD]
    kernel32.GetCurrentProcess.restype = wintypes.HANDLE
    process = kernel32.GetCurrentProcess()  # a pseudo handle to ourselves, nothing is opened
    modules = (wintypes.HMODULE * 2048)()
    needed = wintypes.DWORD()
    if not psapi.EnumProcessModules(process, modules, ctypes.sizeof(modules), ctypes.byref(needed)):
        return []
    out = []
    for h in modules[: needed.value // ctypes.sizeof(wintypes.HMODULE)]:
        buf = ctypes.create_unicode_buffer(1024)
        if kernel32.GetModuleFileNameW(h, buf, 1024):
            out.append(buf.value)
    return out


def runtime() -> dict:
    """Which Python runs the engine, and whether anything was loaded from outside the engine's own
    folder and Windows. The installed app must run on a PC without Python: the build checks this
    (scripts/engine/build-engine.mjs) on the packaged exe started with a clean environment."""
    import os

    home = Path(getattr(sys, "_MEIPASS", sys.prefix)).resolve()
    windows = Path(os.environ.get("SystemRoot", r"C:\Windows")).resolve()
    dlls = loaded_dlls()
    exe = Path(sys.executable).resolve()

    def inside(p: Path, root: Path) -> bool:
        return p == root or root in p.parents

    # Microsoft's C++ runtime sits in System32 on most PCs, but a fresh Windows doesn't have it
    # (it comes with other programs): it must come from the engine's own folder.
    # (msvcp140.dll, vcruntime140.dll, ...; not msvcp_win.dll, which is part of Windows.)
    import re

    redist = re.compile(r"^(vcruntime|msvcp|concrt|vcomp|vccorlib)\d", re.IGNORECASE)

    # Windows Defender loads its own scanner (MpOav.dll) into processes from its platform folder
    # under ProgramData (seen once onnxruntime came in): part of Windows, never shipped by us, and
    # absent where Defender is off, which is fine.
    defender = Path(os.environ.get("ProgramData", r"C:\ProgramData")).resolve() / "Microsoft" / "Windows Defender" / "Platform"

    def allowed(d: str) -> bool:
        p = Path(d).resolve()
        if inside(p, home) or p == exe or inside(p, defender):
            return True
        return inside(p, windows) and not redist.match(p.name)

    outside = [d for d in dlls if not allowed(d)]
    return {
        "frozen": bool(getattr(sys, "frozen", False)),
        "python": sys.version.split()[0],
        "home": str(home),
        "dlls": len(dlls),
        "outside": outside,
    }


def read_exact(stream, n: int) -> bytes:
    chunks, got = [], 0
    while got < n:
        chunk = stream.read(n - got)
        if not chunk:
            raise EOFError("stdin closed in the middle of a frame")
        chunks.append(chunk)
        got += len(chunk)
    return b"".join(chunks)


#: The game so far (tracker.py): kept between reads, cleared by "reset" (a match starts or ends).
TRACKER = Tracker()
#: Mouse and hotkeys in the TFT window (inputs.py), and the window they're measured against.
INPUT = InputWatcher()
WINDOW: dict = {}


def champion_costs(data: Path) -> dict[str, int]:
    """Champion id -> shop cost (the tracker tells a buy by the gold it costs)."""
    champs = json.loads((data / "sets" / SET_ID / "champions.json").read_text(encoding="utf-8"))
    return {c["id"]: int(c["cost"]) for c in champs if c.get("cost")}


def handle(reader: Reader, msg: dict, blobs: list[bytes]) -> dict:
    cmd = msg.get("cmd")
    if cmd == "hello":
        return {
            "version": __version__,
            "regions": {name: rect.to_json() for name, rect in CAPTURE.items()},
            "threshold": THRESHOLD,
            "icons": reader.icon_count,
            "runtime": runtime(),
            "dpiAware": make_dpi_aware(),
        }
    if cmd == "detect":
        found = detect()
        WINDOW.clear()
        WINDOW.update(found.get("window") or {})
        INPUT.target = WINDOW.get("hwnd") or None
        return found
    if cmd == "read":
        crops = {}
        for spec, data in zip(msg.get("regions", []), blobs):
            w, h = int(spec["width"]), int(spec["height"])
            if len(data) != w * h * 4:
                raise ValueError(f"region {spec.get('name')}: expected {w * h * 4} bytes, got {len(data)}")
            crops[spec["name"]] = np.frombuffer(data, dtype=np.uint8).reshape(h, w, 4)
        # Bench squares to read without bars (combat hides them).
        reader.bench_probe = TRACKER.probe_slots()
        # The trait panel is only compared in planning: no text model runs in combat.
        reader.read_trait_panel = TRACKER.phase in ("planning", "unknown")
        # My units' reads weighed by what I own so far (tracker roster).
        reader.champions.prior = TRACKER.champion_prior()
        reader.champions.prior_other = OTHER_WEIGHT
        reads = reader.read(Frame.from_crops(int(msg["width"]), int(msg["height"]), crops))
        # Clicks and hotkeys since the last read (inputs.py): moves, sells and buys for sure.
        reads["input"] = to_client(INPUT.drain(), WINDOW)
        reads["game"] = TRACKER.update(reads)
        return reads
    if cmd == "reset":
        TRACKER.reset()
        if reader is not None:
            reader.reset_match()  # Double Up's team colour and the mode are per match
        return {"reset": True}
    raise ValueError(f"unknown command: {cmd}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", required=True, type=Path)
    ap.add_argument("--data", required=True, type=Path)
    ap.add_argument("--cache", type=Path, default=default_cache())
    # Build check only (scripts/engine/check-clean.mjs): read one screenshot, print the reads and
    # how the engine runs as one JSON line, exit. The app never uses it.
    ap.add_argument("--selftest", type=Path, help=argparse.SUPPRESS)
    args = ap.parse_args()
    # Before any window call: window sizes in real pixels at any display scaling (detect.py).
    make_dpi_aware()
    lower_priority()
    try:
        reader = Reader(Paths(args.assets, args.data, args.cache))
    except Exception as e:
        # Tell the app why, once, then exit: it shows "engine unavailable".
        print(json.dumps({"id": 0, "error": f"engine failed to start: {e}"}), flush=True)
        log(traceback.format_exc())
        return 1
    log(f"ready: {reader.icon_count} item icons")
    TRACKER.traits = TraitCheck(TraitMath(args.data, SET_ID))
    TRACKER.costs = champion_costs(args.data)
    if args.selftest:
        img = cv2.imdecode(np.fromfile(str(args.selftest), dtype=np.uint8), cv2.IMREAD_COLOR)
        reads = reader.read(Frame.from_screenshot(img))
        reads["game"] = TRACKER.update(reads)
        print(json.dumps({"reads": reads, "runtime": runtime()}), flush=True)
        return 0
    INPUT.start()
    stdin, stdout = sys.stdin.buffer, sys.stdout
    while True:
        line = stdin.readline()
        if not line:
            return 0  # the app closed the pipe: it quit
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            log("bad request line ignored")
            continue
        try:
            blobs = [read_exact(stdin, int(n)) for n in msg.get("blobs", [])]
        except EOFError:
            return 0
        if msg.get("cmd") == "quit":
            return 0
        try:
            out = {"id": msg.get("id"), "result": handle(reader, msg, blobs), "usage": own_usage()}
        except Exception as e:
            log(traceback.format_exc())
            out = {"id": msg.get("id"), "error": str(e)}
        stdout.write(json.dumps(out) + "\n")
        stdout.flush()


if __name__ == "__main__":
    sys.exit(main())
