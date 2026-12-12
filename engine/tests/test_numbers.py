"""Level, XP, health and round (numbers.py) at every window size and display scaling.

The owner's Tocker's Trials frames only ever show health 3, so the other values are drawn into
the real 1-7 frame (tockers-1-7-1440p.png) with the game's own font: the old number is painted
over with its plate's colour and the new one written in its place, at its size and colour. Then
the frame is resized like a real window: 720p-4K, and the client sizes a 2560 x 1440 screen gives
at 125-175% display scaling (the engine is DPI aware, so it gets real pixels; these are the
smaller windows a scaled desktop leaves room for).
"""

from __future__ import annotations

import cv2
import numpy as np
import pytest
from PIL import Image, ImageDraw, ImageFont

from conftest import FIXTURES
from squire_engine import layout as L
from squire_engine.frame import Frame
from squire_engine.reader import Reader

SIZES = [
    (1280, 720),
    (1920, 1080),
    (2560, 1440),
    (3840, 2160),
    (2048, 1152),  # 2560 x 1440 at 125%
    (1707, 960),  # ... at 150%
    (1463, 823),  # ... at 175%
]
IDS = [f"{w}x{h}" for w, h in SIZES]
DIGIT_H = {"level": L.LEVEL_DIGIT_H, "xp": L.XP_DIGIT_H, "health": L.HEALTH_DIGIT_H, "badge": L.BADGE_DIGIT_H, "round": L.ROUND_DIGIT_H}


@pytest.fixture(scope="module")
def reader(paths) -> Reader:
    return Reader(paths)


@pytest.fixture(scope="module")
def base() -> np.ndarray:
    img = cv2.imread(str(FIXTURES / "tockers-1-7-1440p.png"))
    assert img.shape[:2] == (1440, 2560)
    return img


def _box(img: np.ndarray, region: str) -> tuple[int, int, int, int]:
    r = L.REGIONS[region]
    return round(r.x * 2560), round(r.y * 1440), round(r.w * 2560), round(r.h * 1440)


def _rewrite(img: np.ndarray, region: str, text: str, font_file, align: str = "center") -> np.ndarray:
    """`img` with the number in `region` replaced by `text`, same size, colour and place."""
    out = img.copy()
    x, y, w, h = _box(img, region)
    crop = out[y : y + h, x : x + w]
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    bright = ((hsv[:, :, 2] > 140) & (hsv[:, :, 1] < 110)).astype(np.uint8)
    # Only the number's own blobs (digit height): not light bits of the art around it.
    digit_h = DIGIT_H[region] * 1440
    n, labels, stats, _ = cv2.connectedComponentsWithStats(bright)
    keep = [i for i in range(1, n) if 0.6 * digit_h <= stats[i][3] <= 1.4 * digit_h]
    light = np.isin(labels, keep)
    ys, xs = np.nonzero(light)
    top, bottom, left, right = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    ink = crop[light].mean(axis=0)
    # Paint the old number over with the plate around it (its glow included).
    grown = cv2.dilate(light.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    plate = np.median(crop[~grown], axis=0)
    crop[grown] = plate
    # The new text, its digits as tall as the old ones (a font's digit height is about its cap height).
    size = 10
    font = ImageFont.truetype(str(font_file), size)
    while font.getbbox("0")[3] - font.getbbox("0")[1] < bottom - top:
        size += 1
        font = ImageFont.truetype(str(font_file), size)
    l, t, r, b = font.getbbox(text)
    x0 = left - l if align == "left" else round((left + right) / 2 - (r - l) / 2) - l
    y0 = bottom - b
    pil = Image.fromarray(cv2.cvtColor(crop, cv2.COLOR_BGR2RGB))
    ImageDraw.Draw(pil).text((x0, y0), text, font=font, fill=tuple(int(c) for c in ink[::-1]))
    out[y : y + h, x : x + w] = cv2.cvtColor(np.array(pil), cv2.COLOR_RGB2BGR)
    return out


def _sized(img: np.ndarray, size: tuple[int, int]) -> Frame:
    w, h = size
    if (w, h) != (img.shape[1], img.shape[0]):
        img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA if w < img.shape[1] else cv2.INTER_CUBIC)
    return Frame.from_screenshot(img)


def _beaufort(paths):
    return paths.cache / "fonts" / "beaufortforlol-bold.otf"


def _gill(paths):
    return paths.cache / "fonts" / "gillsansmtpro-medium.otf"


@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_real_frame(reader, base, size):
    got = reader.read(_sized(base, size))
    assert got["level"]["value"] == 5 and got["level"]["certain"], got["level"]
    assert got["level"]["hud"]["value"] == 5 and got["level"]["badge"]["value"] == 5
    assert got["xp"]["value"] == {"current": 4, "needed": 20} and got["xp"]["certain"], got["xp"]
    assert got["health"]["value"] == 3 and got["health"]["certain"], got["health"]
    assert got["round"]["value"] == "1-7" and got["round"]["certain"], got["round"]


@pytest.mark.parametrize("health", [3, 47, 100, 9, 61, 88])
@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_health_digits(reader, paths, base, size, health):
    """1-, 2- and 3-digit health."""
    img = _rewrite(base, "health", str(health), _beaufort(paths))
    got = reader.read(_sized(img, size))["health"]
    assert got["value"] == health and got["certain"], got


@pytest.mark.parametrize("xp", ["0/2", "1/2", "12/36", "10/20", "71/84"])
@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_xp_values(reader, paths, base, size, xp):
    img = _rewrite(base, "xp", xp, _gill(paths), align="left")
    got = reader.read(_sized(img, size))["xp"]
    current, needed = map(int, xp.split("/"))
    assert got["value"] == {"current": current, "needed": needed} and got["certain"], got


@pytest.mark.parametrize("level", [1, 2, 6, 9])
@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_level_values(reader, paths, base, size, level):
    img = _rewrite(base, "level", str(level), _beaufort(paths), align="left")
    img = _rewrite(img, "badge", str(level), _beaufort(paths))
    got = reader.read(_sized(img, size))["level"]
    assert got["value"] == level and got["certain"], got


@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_levels_disagree(reader, paths, base, size):
    """The badge says 6, "Lvl." says 5: uncertain, both reads kept."""
    img = _rewrite(base, "badge", "6", _beaufort(paths))
    got = reader.read(_sized(img, size))["level"]
    assert not got["certain"], got
    assert got["hud"]["value"] == 5 and got["badge"]["value"] == 6, got
    assert "disagree" in got["reason"]


@pytest.mark.parametrize("round_", ["2-1", "3-5", "4-7"])
@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_round_values(reader, paths, base, size, round_):
    img = _rewrite(base, "round", round_, _beaufort(paths))
    got = reader.read(_sized(img, size))["round"]
    assert got["value"] == round_ and got["certain"], got


def test_no_hud_reads_no_numbers(reader):
    """Outside a match (no HUD) nothing is read, so a number on some menu is never shown."""
    img = cv2.imread(str(FIXTURES.parent.parent.parent / "assets" / "backgrounds" / "concert-stage.jpg"))
    got = reader.read(_sized(img[:1439, :2558], (2560, 1440)))
    for key in ("level", "xp", "health", "round"):
        assert got[key]["value"] is None, (key, got[key])
