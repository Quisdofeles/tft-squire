"""Is TFT running, which windows does it have, and which one should be captured?

Process list and window info only. Uses two plain Windows lists, nothing inside the game:
- the process list (a snapshot of process names and ids, CreateToolhelp32Snapshot): no handle to
  any process is ever opened;
- the list of top-level windows (EnumWindows) with each window's owner id, title, class, size and
  whether it's visible / minimised.

TFT runs on Unreal Engine since Set 18. Riot's patch manifest for the live client lists the game
as TFT/Binaries/Win64/TFTClient-Win64-Shipping.exe, started by a small TFTClient.exe launcher.

A match opens a NEW window next to the lobby's (found in live testing). So the engine doesn't lock
onto one window: every detect lists all windows of TFT / Riot / League processes (the dev panel
and the app's live-windows.log show them), and `WindowPicker` picks the one to capture:

- Candidates: visible windows of a TFT client process (name starts with "tftclient"), at least
  MIN_SIDE pixels each way (skips hidden helper windows). Minimised windows stay candidates: a
  minimised match window pauses capture instead of falling back to the lobby.
- The newest candidate wins (the order windows were first seen): a match window appearing next
  to the lobby's takes over at once, loading screen included (no HUD needed), and when it closes
  the lobby window is the newest left, so capture goes back to it.
- The launcher (TFTClient.exe) only counts when the game has no window.
- Windows already open when the engine starts were first seen together: then the process that
  appears later in the process list (normally the newer one) wins, then the biggest window.

Real pixels, always: the engine makes itself per-monitor DPI aware (`make_dpi_aware`) before its
first window call. A DPI-unaware process gets window sizes scaled down by Windows' display
scaling (2560 x 1440 at 125% reads as 2048 x 1152) while the window's frame bounds and the
captured video stay in real pixels; mixing the two cropped the top-left 80% of every frame
(v0.1.8-0.1.10). `client_in_frame` then places the game inside the captured image.

PROVISIONAL: newest-first is a stand-in until a real match's live-windows.log shows how the match
window differs (process, title, class); then `MATCH_HINTS` names it for certain.
"""

from __future__ import annotations

import ctypes
import os
import sys
from ctypes import wintypes

GAME_EXES = ("tftclient-win64-shipping.exe", "tftclient.exe")
LAUNCHER_EXE = "tftclient.exe"
#: Processes whose windows are listed for diagnostics (lower-case name prefixes).
WATCH_PREFIXES = ("tft", "riot", "league")
#: Our own app ("TFT Squire.exe") starts with "tft" too: never listed, never captured.
OWN_PREFIXES = ("tft squire", "squire-engine")
#: Capture candidates: a TFT client process (not e.g. tftpd64.exe, a TFTP server).
CLIENT_PREFIX = "tftclient"
#: Smaller windows are helper / message windows, never the game.
MIN_SIDE = 200
#: Once the log shows how the match window looks: (process, title, class) fragments, lower case,
#: "" = any. A window matching one is the match window, whatever its age.
MATCH_HINTS: tuple[tuple[str, str, str], ...] = ()

if sys.platform == "win32":
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    dwmapi = ctypes.WinDLL("dwmapi")

    TH32CS_SNAPPROCESS = 0x2
    INVALID_HANDLE = wintypes.HANDLE(-1).value
    DWMWA_EXTENDED_FRAME_BOUNDS = 9
    DWMWA_CLOAKED = 14
    MONITOR_DEFAULTTONEAREST = 2
    GW_OWNER = 4

    class PROCESSENTRY32W(ctypes.Structure):
        _fields_ = [
            ("dwSize", wintypes.DWORD),
            ("cntUsage", wintypes.DWORD),
            ("th32ProcessID", wintypes.DWORD),
            ("th32DefaultHeapID", ctypes.c_size_t),
            ("th32ModuleID", wintypes.DWORD),
            ("cntThreads", wintypes.DWORD),
            ("th32ParentProcessID", wintypes.DWORD),
            ("pcPriClassBase", ctypes.c_long),
            ("dwFlags", wintypes.DWORD),
            ("szExeFile", ctypes.c_wchar * 260),
        ]

    class MONITORINFO(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT), ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]

    kernel32.CreateToolhelp32Snapshot.restype = wintypes.HANDLE
    kernel32.CreateToolhelp32Snapshot.argtypes = [wintypes.DWORD, wintypes.DWORD]
    kernel32.Process32FirstW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    kernel32.Process32NextW.argtypes = [wintypes.HANDLE, ctypes.POINTER(PROCESSENTRY32W)]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    WNDENUMPROC = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
    user32.EnumWindows.argtypes = [WNDENUMPROC, wintypes.LPARAM]
    user32.GetWindowThreadProcessId.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.DWORD)]
    user32.GetWindowTextW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.GetClassNameW.argtypes = [wintypes.HWND, wintypes.LPWSTR, ctypes.c_int]
    user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user32.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
    user32.GetWindow.restype = wintypes.HWND
    user32.GetWindow.argtypes = [wintypes.HWND, wintypes.UINT]
    user32.MonitorFromWindow.restype = wintypes.HANDLE
    user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
    user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
    user32.GetDpiForWindow.argtypes = [wintypes.HWND]
    user32.GetDpiForWindow.restype = wintypes.UINT

_dpi_mode: str | None = None


def make_dpi_aware() -> str:
    """Per-monitor DPI aware (once, before any window call): window sizes in real pixels.

    Returns the mode that worked: "per-monitor-v2", "per-monitor", "system" or "unaware"."""
    global _dpi_mode
    if _dpi_mode is not None:
        return _dpi_mode
    _dpi_mode = "unaware"
    if sys.platform != "win32":
        return _dpi_mode
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4 (Windows 10 1703+).
        if ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4)):
            _dpi_mode = "per-monitor-v2"
            return _dpi_mode
    except (AttributeError, OSError):
        pass
    try:
        if ctypes.windll.shcore.SetProcessDpiAwareness(2) == 0:  # PROCESS_PER_MONITOR_DPI_AWARE
            _dpi_mode = "per-monitor"
            return _dpi_mode
    except (AttributeError, OSError):
        pass
    if ctypes.windll.user32.SetProcessDPIAware():
        _dpi_mode = "system"
    return _dpi_mode


def client_in_frame(client: dict, frame: dict) -> dict:
    """Where the game (the window's client area) sits in the captured image, as fractions.

    The capture is the window as drawn (its frame bounds); a windowed game has a border and a
    title bar around the client area. Both rects must be in the same (real) pixels."""
    fw, fh = frame["width"], frame["height"]
    cw, ch = client["width"], client["height"]
    if fw <= 0 or fh <= 0 or cw <= 0 or ch <= 0 or cw > fw + 2 or ch > fh + 2:
        return {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}

    def clamp(v: float) -> float:
        return min(1.0, max(0.0, v))

    x = clamp((client["x"] - frame["x"]) / fw)
    y = clamp((client["y"] - frame["y"]) / fh)
    return {"x": x, "y": y, "w": clamp(cw / fw), "h": clamp(ch / fh)}


def watched(name: str) -> bool:
    """A TFT / Riot / League process (by its executable name), never our own app."""
    n = name.lower()
    return n.startswith(WATCH_PREFIXES) and not n.startswith(OWN_PREFIXES)


def is_client(name: str) -> bool:
    return name.lower().startswith(CLIENT_PREFIX)


def process_list() -> list[dict]:
    """Watched processes, in process-list order: [{"pid", "name", "order"}] (names only)."""
    if sys.platform != "win32":
        return []
    snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if not snap or snap == INVALID_HANDLE:
        return []
    own = os.getpid()
    procs: list[dict] = []
    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        ok = kernel32.Process32FirstW(snap, ctypes.byref(entry))
        order = 0
        while ok:
            order += 1
            if watched(entry.szExeFile) and entry.th32ProcessID != own:
                procs.append({"pid": int(entry.th32ProcessID), "name": entry.szExeFile, "order": order})
            ok = kernel32.Process32NextW(snap, ctypes.byref(entry))
    finally:
        kernel32.CloseHandle(snap)
    return procs


def _rect(r) -> dict:
    return {"x": r.left, "y": r.top, "width": r.right - r.left, "height": r.bottom - r.top}


def list_windows(procs: list[dict]) -> list[dict]:
    """Every top-level window of these processes (visible or not), in Z-order (top first)."""
    if sys.platform != "win32" or not procs:
        return []
    make_dpi_aware()
    by_pid = {p["pid"]: p for p in procs}
    found: list[dict] = []

    def visit(hwnd, _lparam):
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        proc = by_pid.get(pid.value)
        if proc is None:
            return True
        title = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, title, 256)
        cls = ctypes.create_unicode_buffer(256)
        user32.GetClassNameW(hwnd, cls, 256)
        client = wintypes.RECT()
        user32.GetClientRect(hwnd, ctypes.byref(client))
        origin = wintypes.POINT(0, 0)
        user32.ClientToScreen(hwnd, ctypes.byref(origin))
        bounds = wintypes.RECT()
        # The window as it's drawn (without Windows' invisible resize borders).
        dwmapi.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(bounds), ctypes.sizeof(bounds))
        cloaked = wintypes.DWORD(0)
        dwmapi.DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, ctypes.byref(cloaked), ctypes.sizeof(cloaked))
        mon = MONITORINFO()
        mon.cbSize = ctypes.sizeof(MONITORINFO)
        user32.GetMonitorInfoW(user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), ctypes.byref(mon))
        client_rect = {"x": origin.x, "y": origin.y, "width": client.right, "height": client.bottom}
        monitor = _rect(mon.rcMonitor)
        found.append(
            {
                "hwnd": int(hwnd or 0),
                "pid": pid.value,
                "process": proc["name"],
                "processOrder": proc["order"],
                "title": title.value,
                "className": cls.value,
                "visible": bool(user32.IsWindowVisible(hwnd)),
                "cloaked": bool(cloaked.value),
                "minimized": bool(user32.IsIconic(hwnd)),
                "dpi": int(user32.GetDpiForWindow(hwnd)),
                "owned": bool(user32.GetWindow(hwnd, GW_OWNER)),
                "client": client_rect,
                "frame": _rect(bounds),
                "monitor": monitor,
                # Covers its whole monitor: borderless or exclusive fullscreen.
                "fillsMonitor": client_rect["width"] == monitor["width"] and client_rect["height"] == monitor["height"],
            }
        )
        return True

    user32.EnumWindows(WNDENUMPROC(visit), 0)
    return found


def _hint(w: dict) -> bool:
    p, t, c = w["process"].lower(), w["title"].lower(), w["className"].lower()
    return any(hp in p and ht in t and hc in c for hp, ht, hc in MATCH_HINTS)


def candidate(w: dict) -> bool:
    """Could this window be the game? Visible, a TFT client process, big enough."""
    if not is_client(w["process"]) or not w["visible"] or w.get("cloaked"):
        return False
    if w["minimized"]:
        return True  # a minimised window reports a tiny client area; it's still the game
    return w["client"]["width"] >= MIN_SIDE and w["client"]["height"] >= MIN_SIDE


class WindowPicker:
    """Picks the window to capture from each window list (see the top of this file).

    Keeps when each window was first seen, so it must live as long as the engine does."""

    def __init__(self) -> None:
        self.seen: dict[int, int] = {}
        self.tick = 0

    def pick(self, windows: list[dict]) -> tuple[dict | None, str]:
        self.tick += 1
        live = {w["hwnd"] for w in windows}
        self.seen = {h: t for h, t in self.seen.items() if h in live}  # closed windows forgotten
        for w in windows:
            self.seen.setdefault(w["hwnd"], self.tick)
        cands = [w for w in windows if candidate(w)]
        if not cands:
            return None, "no TFT window"
        game = [w for w in cands if w["process"].lower() != LAUNCHER_EXE] or cands

        def rank(w: dict):
            area = w["client"]["width"] * w["client"]["height"]
            return (_hint(w), self.seen[w["hwnd"]], w.get("processOrder", 0), area)

        best = max(game, key=rank)
        if len(game) == 1:
            reason = "the only TFT window"
        elif _hint(best):
            reason = "matches the match window's description"
        elif self.seen[best["hwnd"]] > min(self.seen[w["hwnd"]] for w in game):
            reason = "the newest of the TFT windows"
        else:
            reason = "TFT windows opened together: the newest process, then the biggest"
        return best, reason


_picker = WindowPicker()


def detect() -> dict:
    procs = process_list()
    windows = list_windows(procs)
    window, reason = _picker.pick(windows)
    if window is not None:
        window = {**window, "crop": client_in_frame(window["client"], window["frame"])}
    return {
        "dpiAware": make_dpi_aware(),
        "running": any(is_client(p["name"]) for p in procs),
        "window": window,
        "reason": reason,
        "windows": windows,
        "processes": [{"pid": p["pid"], "name": p["name"]} for p in procs],
    }
