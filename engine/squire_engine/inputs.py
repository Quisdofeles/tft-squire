"""Mouse and hotkey events in the TFT window, for following units exactly (tracker.py).

A background thread asks Windows 100 times a second whether the left mouse button or one of TFT's
hotkeys is down (GetAsyncKeyState: the same global state any program can read; nothing is hooked
or injected, the game is never touched) and notes each change with the cursor's position. Only
while the TFT window is the foreground window, and only these keys: never what's typed anywhere
else, never other keys.

    E  sell the unit under the cursor      D  reroll the shop
    F  buy XP                              W  move the little legend (ignored, but kept: it
                                              tells a click on the board apart from a drag)

Each event: {"t": ms since 1970 (the frames' clock), "kind": "down" | "up" | "key", "button":
"left", or "key": "E" | "D" | "F" | "W", "x", "y": the cursor in screen pixels, "fg": the
foreground window}. The engine turns x / y into fractions of the TFT window's client area
(`to_client`) and hands them to the tracker with each read.
"""

from __future__ import annotations

import ctypes
import sys
import threading
import time
from collections import deque

#: Polls a second: a click lasts ~50-150 ms, so none is missed.
POLL_HZ = 100
KEYS = {"E": 0x45, "D": 0x44, "F": 0x46, "W": 0x57}
VK_LBUTTON = 0x01
#: Events kept until the engine takes them (a minute of busy clicking).
MAX_EVENTS = 2000


class POINT(ctypes.Structure):
    _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]


class InputWatcher:
    """Polls the mouse button and the hotkeys on its own thread; `drain()` hands the events over."""

    def __init__(self) -> None:
        self.events: deque = deque(maxlen=MAX_EVENTS)
        self.target: int | None = None  # the TFT window's handle (set from detect)
        self._lock = threading.Lock()
        self._thread: threading.Thread | None = None
        self.error: str | None = None

    def start(self) -> bool:
        if sys.platform != "win32" or self._thread is not None:
            return False
        self._thread = threading.Thread(target=self._run, name="squire-input", daemon=True)
        self._thread.start()
        return True

    def _run(self) -> None:
        try:
            user32 = ctypes.windll.user32
            user32.GetAsyncKeyState.restype = ctypes.c_short
            user32.GetForegroundWindow.restype = ctypes.c_void_p
            down: dict[str, bool] = {}
            pt = POINT()
            while True:
                time.sleep(1 / POLL_HZ)
                target = self.target
                fg = user32.GetForegroundWindow() or 0
                if not target or int(fg) != target:
                    down.clear()  # nothing while another window is in front
                    continue
                states = {"left": bool(user32.GetAsyncKeyState(VK_LBUTTON) & 0x8000)}
                for name, vk in KEYS.items():
                    states[name] = bool(user32.GetAsyncKeyState(vk) & 0x8000)
                changed = [k for k, v in states.items() if v != down.get(k, False)]
                if not changed:
                    continue
                user32.GetCursorPos(ctypes.byref(pt))
                now = time.time() * 1000
                with self._lock:
                    for k in changed:
                        if k == "left":
                            self.events.append({"t": now, "kind": "down" if states[k] else "up", "button": "left",
                                                "x": pt.x, "y": pt.y, "fg": int(fg)})
                        elif states[k]:  # a key: its press only
                            self.events.append({"t": now, "kind": "key", "key": k, "x": pt.x, "y": pt.y, "fg": int(fg)})
                down = states
        except Exception as e:  # never take the engine down: no input, the tracker works as before
            self.error = repr(e)

    def drain(self) -> list[dict]:
        with self._lock:
            out = list(self.events)
            self.events.clear()
        return out


def to_client(events: list[dict], window: dict | None) -> list[dict]:
    """Events as fractions of the TFT window's client area (the readers' layout); events from
    another window, or outside it, are dropped."""
    if not window or not events:
        return []
    c = window.get("client") or {}
    x0, y0, w, h = c.get("x"), c.get("y"), c.get("width"), c.get("height")
    if not w or not h or x0 is None or y0 is None:
        return []
    out = []
    for e in events:
        if e.get("fg") != window.get("hwnd"):
            continue
        fx, fy = (e["x"] - x0) / w, (e["y"] - y0) / h
        if not (0 <= fx <= 1 and 0 <= fy <= 1):
            continue
        out.append({k: v for k, v in e.items() if k not in ("x", "y", "fg")} | {"x": round(fx, 5), "y": round(fy, 5)})
    return out
