"""Windows display scaling (100-175%): window numbers in real pixels, crops in the right place.

The bug this guards (v0.1.8-0.1.10, found live at 125% on a 2560 x 1440 screen): the engine wasn't
DPI aware, so Windows told it the game's client area was 2048 x 1152 while the window's frame
bounds (and the captured video) were 2560 x 1440. The crop then covered only the top-left 80% of
each frame and the match HUD was never found.

These tests imitate the capture page (src/renderer/src/capture/main.ts) on the owner's 1-5
screenshot: a captured image, the game's place in it (client_in_frame), then the regions.
"""

from __future__ import annotations

import subprocess
import sys

import cv2
import numpy as np
import pytest

from conftest import ENGINE, FIXTURES
from squire_engine.detect import client_in_frame
from squire_engine.frame import Frame
from squire_engine.reader import Reader

SCALES = [1.0, 1.25, 1.5, 1.75]
SCREENS = [(2560, 1440), (1920, 1080), (3840, 2160)]


@pytest.fixture(scope="module")
def reader(paths) -> Reader:
    return Reader(paths)


def _game(width: int, height: int) -> np.ndarray:
    img = cv2.imread(str(FIXTURES / "stage-1-5-1440p.png"))
    return cv2.resize(img, (width, height), interpolation=cv2.INTER_AREA if width < img.shape[1] else cv2.INTER_CUBIC)


def _capture(image: np.ndarray, crop: dict) -> Frame:
    """What the capture page does: cut the client area out of the captured image, then the regions."""
    h, w = image.shape[:2]
    x0, y0 = round(crop["x"] * w), round(crop["y"] * h)
    x1, y1 = round((crop["x"] + crop["w"]) * w), round((crop["y"] + crop["h"]) * h)
    return Frame.from_screenshot(image[y0:y1, x0:x1])


def _assert_reads(reader: Reader, frame: Frame, label: str) -> None:
    got = reader.read(frame)
    assert got["hud"]["value"] is True and got["hud"]["found"] >= 5, f"{label}: {got['hud']}"
    assert got["gold"]["value"] == 11 and got["gold"]["certain"], f"{label}: {got['gold']}"
    assert len(got["units"]) == 7, label


@pytest.mark.parametrize("scale", SCALES)
@pytest.mark.parametrize("screen", SCREENS, ids=lambda s: f"{s[0]}x{s[1]}")
def test_fullscreen_any_scale(reader, screen, scale):
    """Fullscreen at any scaling: with real pixels, client = frame = the screen, the whole image."""
    w, h = screen
    rect = {"x": 0, "y": 0, "width": w, "height": h}
    crop = client_in_frame(rect, rect)
    assert crop == {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
    _assert_reads(reader, _capture(_game(w, h), crop), f"{w}x{h} at {scale:.0%}")


@pytest.mark.parametrize("scale", SCALES)
def test_windowed_any_scale(reader, scale):
    """A windowed game on a 2560 x 1440 screen: border and title bar grow with the scaling."""
    border, title = round(1 * scale), round(31 * scale)
    cw, ch = 1920, 1080
    frame = {"x": 200, "y": 100, "width": cw + 2 * border, "height": ch + title + border}
    client = {"x": 200 + border, "y": 100 + title, "width": cw, "height": ch}
    captured = np.full((frame["height"], frame["width"], 3), 40, np.uint8)  # the window's chrome
    captured[title : title + ch, border : border + cw] = _game(cw, ch)
    _assert_reads(reader, _capture(captured, client_in_frame(client, frame)), f"windowed at {scale:.0%}")


@pytest.mark.parametrize("scale", [1.25, 1.5, 1.75])
def test_scaled_window_numbers_missed_the_hud(reader, scale):
    """The old bug: a client size scaled down by Windows against real frame bounds crops only the
    top-left part of the frame, and the HUD is never found. (Why the engine must be DPI aware.)"""
    w, h = 2560, 1440
    client = {"x": 0, "y": 0, "width": round(w / scale), "height": round(h / scale)}  # 2048 x 1152 at 125%
    crop = client_in_frame(client, {"x": 0, "y": 0, "width": w, "height": h})
    assert crop["w"] == pytest.approx(1 / scale, abs=0.001)
    got = reader.read(_capture(_game(w, h), crop))
    assert got["hud"]["found"] <= 1, got["hud"]


@pytest.mark.parametrize("size", [(2048, 1152), (1707, 960), (1463, 823), (1536, 864)])
def test_reads_at_scaled_sizes(reader, size):
    """The game drawn at the sizes scaling produces (2560 / 1.25, / 1.5, / 1.75; 1920 / 1.25)."""
    _assert_reads(reader, Frame.from_screenshot(_game(*size)), f"{size[0]}x{size[1]}")


def test_client_in_frame_guards():
    full = {"x": 0.0, "y": 0.0, "w": 1.0, "h": 1.0}
    assert client_in_frame({"x": 0, "y": 0, "width": 0, "height": 0}, {"x": 0, "y": 0, "width": 0, "height": 0}) == full
    # A client bigger than its frame can't be: take the whole image rather than crop past it.
    assert client_in_frame({"x": 0, "y": 0, "width": 2560, "height": 1440}, {"x": 0, "y": 0, "width": 2048, "height": 1152}) == full


@pytest.mark.skipif(sys.platform != "win32", reason="Windows only")
def test_engine_is_dpi_aware():
    """The engine process asks Windows for real pixels before its first window call."""
    code = (
        "import ctypes; from squire_engine.detect import make_dpi_aware, detect; "
        "mode = make_dpi_aware(); detect(); u = ctypes.windll.user32; "
        "u.GetThreadDpiAwarenessContext.restype = ctypes.c_void_p; "
        "u.GetAwarenessFromDpiAwarenessContext.argtypes = [ctypes.c_void_p]; "
        "print(mode, u.GetAwarenessFromDpiAwarenessContext(u.GetThreadDpiAwarenessContext()))"
    )
    out = subprocess.run([sys.executable, "-c", code], cwd=ENGINE, capture_output=True, text=True, check=True).stdout.split()
    assert out[0] == "per-monitor-v2"
    assert out[1] == "2"  # DPI_AWARENESS_PER_MONITOR_AWARE
