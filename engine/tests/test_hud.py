"""Match or not: the HUD reader (squire_engine/hud.py).

A match: every fixture at 720p-4K. Not a match: a black frame, full-screen art that isn't the game's
HUD (the app's own backgrounds and champion splashes, cut to 16:9), and the fixture with its HUD
covered. A real lobby screenshot goes in tests/fixtures/ with "match": false once there is one.
"""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np
import pytest

from conftest import FIXTURES
from squire_engine.frame import Frame
from squire_engine.hud import HudReader
from squire_engine.reader import Reader

ROOT = Path(__file__).resolve().parents[2]
CASES = sorted(p.stem for p in FIXTURES.glob("*.png") if p.with_suffix(".json").is_file())
HEIGHTS = [720, 1080, 1440, 2160]


def _fit(img: np.ndarray, height: int) -> np.ndarray:
    """Cut to 16:9 around the middle and scale to this height."""
    h, w = img.shape[:2]
    if w / h > 16 / 9:
        cw = round(h * 16 / 9)
        img = img[:, (w - cw) // 2 : (w - cw) // 2 + cw]
    else:
        ch = round(w * 9 / 16)
        img = img[(h - ch) // 2 : (h - ch) // 2 + ch]
    return cv2.resize(img, (round(height * 16 / 9), height), interpolation=cv2.INTER_AREA)


def _imread(path: Path) -> np.ndarray:
    img = cv2.imdecode(np.fromfile(str(path), dtype=np.uint8), cv2.IMREAD_COLOR)
    assert img is not None, path
    return img


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_fixture_is_a_match(name, height):
    expected = json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8")).get("match", True)
    img = _fit(cv2.imread(str(FIXTURES / f"{name}.png")), height)
    got = HudReader().read(Frame.from_screenshot(img))
    assert got["value"] is expected and got["certain"], f"{img.shape}: {got}"


def _not_a_match_images():
    yield "black", np.zeros((1440, 2560, 3), np.uint8)
    yield "concert-stage", _imread(ROOT / "assets" / "backgrounds" / "concert-stage.jpg")
    splashes = sorted((ROOT / "assets" / "set-19" / "champions" / "splash-full").glob("*.webp"))
    for p in splashes[:: max(1, len(splashes) // 12)]:
        yield p.stem, _imread(p)
    # The fixture with the bottom fifth (the HUD) replaced by board from higher up.
    img = cv2.resize(cv2.imread(str(FIXTURES / f"{CASES[0]}.png")), (2560, 1440))
    img[1150:] = img[400 : 400 + 290]
    yield "hud-covered", img


@pytest.mark.parametrize("name,img", list(_not_a_match_images()), ids=lambda v: v if isinstance(v, str) else "")
def test_not_a_match(name, img):
    for height in (1080, 1440):
        got = HudReader().read(Frame.from_screenshot(_fit(img, height)))
        assert got["value"] is False and got["certain"], f"{name} at {height}p: {got}"


def test_no_hud_skips_the_readers(paths):
    got = Reader(paths).read(Frame.from_screenshot(np.zeros((1080, 1920, 3), np.uint8)))
    assert got["hud"]["value"] is False
    assert got["gold"]["value"] is None and got["bench"] == [] and got["units"] == []
