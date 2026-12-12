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
import traceback
from pathlib import Path

import cv2
import numpy as np

from . import __version__
from .confidence import THRESHOLD
from .detect import detect
from .frame import Frame
from .layout import REGIONS
from .reader import Paths, Reader


def log(*args) -> None:
    print("[engine]", *args, file=sys.stderr, flush=True)


def lower_priority() -> None:
    """Below-normal priority and one thread, so reading never competes with the game."""
    cv2.setNumThreads(1)
    if sys.platform == "win32":
        BELOW_NORMAL_PRIORITY_CLASS = 0x4000
        ctypes.windll.kernel32.SetPriorityClass(ctypes.windll.kernel32.GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS)


def default_cache() -> Path:
    # Packaged (PyInstaller): the cache ships inside the bundle. From source: engine/cache.
    base = getattr(sys, "_MEIPASS", None)
    return Path(base) / "cache" if base else Path(__file__).resolve().parent.parent / "cache"


def read_exact(stream, n: int) -> bytes:
    chunks, got = [], 0
    while got < n:
        chunk = stream.read(n - got)
        if not chunk:
            raise EOFError("stdin closed in the middle of a frame")
        chunks.append(chunk)
        got += len(chunk)
    return b"".join(chunks)


def handle(reader: Reader, msg: dict, blobs: list[bytes]) -> dict:
    cmd = msg.get("cmd")
    if cmd == "hello":
        return {
            "version": __version__,
            "regions": {name: rect.to_json() for name, rect in REGIONS.items()},
            "threshold": THRESHOLD,
            "icons": reader.icon_count,
        }
    if cmd == "detect":
        return detect()
    if cmd == "read":
        crops = {}
        for spec, data in zip(msg.get("regions", []), blobs):
            w, h = int(spec["width"]), int(spec["height"])
            if len(data) != w * h * 4:
                raise ValueError(f"region {spec.get('name')}: expected {w * h * 4} bytes, got {len(data)}")
            crops[spec["name"]] = np.frombuffer(data, dtype=np.uint8).reshape(h, w, 4)
        return reader.read(Frame.from_crops(int(msg["width"]), int(msg["height"]), crops))
    raise ValueError(f"unknown command: {cmd}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--assets", required=True, type=Path)
    ap.add_argument("--data", required=True, type=Path)
    ap.add_argument("--cache", type=Path, default=default_cache())
    args = ap.parse_args()
    lower_priority()
    try:
        reader = Reader(Paths(args.assets, args.data, args.cache))
    except Exception as e:
        # Tell the app why, once, then exit: it shows "engine unavailable".
        print(json.dumps({"id": 0, "error": f"engine failed to start: {e}"}), flush=True)
        log(traceback.format_exc())
        return 1
    log(f"ready: {reader.icon_count} item icons")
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
            out = {"id": msg.get("id"), "result": handle(reader, msg, blobs)}
        except Exception as e:
            log(traceback.format_exc())
            out = {"id": msg.get("id"), "error": str(e)}
        stdout.write(json.dumps(out) + "\n")
        stdout.flush()


if __name__ == "__main__":
    sys.exit(main())
