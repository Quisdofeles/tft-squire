"""Is TFT running, and where is its window? Process list and window info only.

Uses two plain Windows lists, nothing inside the game:
- the process list (a snapshot of process names and ids, CreateToolhelp32Snapshot): no handle to
  the game process is ever opened;
- the list of top-level windows (EnumWindows) with each window's owner id, title, size and
  whether it's minimised.

TFT runs on Unreal Engine since Set 18. Riot's patch manifest for the live client lists the game
as TFT/Binaries/Win64/TFTClient-Win64-Shipping.exe, started by a small TFTClient.exe launcher.
Both names count as "running"; the game window belongs to the Shipping one.
"""

from __future__ import annotations

import ctypes
import sys
from ctypes import wintypes

GAME_EXES = ("tftclient-win64-shipping.exe", "tftclient.exe")

if sys.platform == "win32":
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    dwmapi = ctypes.WinDLL("dwmapi")

    TH32CS_SNAPPROCESS = 0x2
    INVALID_HANDLE = wintypes.HANDLE(-1).value
    DWMWA_EXTENDED_FRAME_BOUNDS = 9
    MONITOR_DEFAULTTONEAREST = 2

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
    user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    user32.ClientToScreen.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.POINT)]
    user32.MonitorFromWindow.restype = wintypes.HANDLE
    user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
    user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]


def game_pids() -> list[int]:
    """Process ids whose executable is one of GAME_EXES (from the process list only)."""
    if sys.platform != "win32":
        return []
    snap = kernel32.CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
    if not snap or snap == INVALID_HANDLE:
        return []
    pids: list[int] = []
    try:
        entry = PROCESSENTRY32W()
        entry.dwSize = ctypes.sizeof(PROCESSENTRY32W)
        ok = kernel32.Process32FirstW(snap, ctypes.byref(entry))
        while ok:
            if entry.szExeFile.lower() in GAME_EXES:
                pids.append(int(entry.th32ProcessID))
            ok = kernel32.Process32NextW(snap, ctypes.byref(entry))
    finally:
        kernel32.CloseHandle(snap)
    return pids


def _rect(r) -> dict:
    return {"x": r.left, "y": r.top, "width": r.right - r.left, "height": r.bottom - r.top}


def game_window(pids: list[int]) -> dict | None:
    """The game's biggest visible top-level window, or None."""
    if sys.platform != "win32" or not pids:
        return None
    wanted = set(pids)
    found: list[dict] = []

    def visit(hwnd, _lparam):
        if not user32.IsWindowVisible(hwnd):
            return True
        pid = wintypes.DWORD()
        user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        if pid.value not in wanted:
            return True
        title = ctypes.create_unicode_buffer(256)
        user32.GetWindowTextW(hwnd, title, 256)
        client = wintypes.RECT()
        user32.GetClientRect(hwnd, ctypes.byref(client))
        origin = wintypes.POINT(0, 0)
        user32.ClientToScreen(hwnd, ctypes.byref(origin))
        bounds = wintypes.RECT()
        # The window as it's drawn (without Windows' invisible resize borders).
        dwmapi.DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, ctypes.byref(bounds), ctypes.sizeof(bounds))
        mon = MONITORINFO()
        mon.cbSize = ctypes.sizeof(MONITORINFO)
        user32.GetMonitorInfoW(user32.MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST), ctypes.byref(mon))
        client_rect = {"x": origin.x, "y": origin.y, "width": client.right, "height": client.bottom}
        monitor = _rect(mon.rcMonitor)
        found.append(
            {
                "hwnd": int(hwnd or 0),
                "pid": pid.value,
                "title": title.value,
                "minimized": bool(user32.IsIconic(hwnd)),
                "client": client_rect,
                "frame": _rect(bounds),
                "monitor": monitor,
                # Covers its whole monitor: borderless or exclusive fullscreen.
                "fillsMonitor": client_rect["width"] == monitor["width"] and client_rect["height"] == monitor["height"],
            }
        )
        return True

    user32.EnumWindows(WNDENUMPROC(visit), 0)
    if not found:
        return None
    return max(found, key=lambda w: w["client"]["width"] * w["client"]["height"])


def detect() -> dict:
    pids = game_pids()
    window = game_window(pids)
    return {"running": bool(pids), "window": window}
