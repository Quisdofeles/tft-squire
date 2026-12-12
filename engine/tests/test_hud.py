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


def _fixture() -> np.ndarray:
    return cv2.resize(cv2.imread(str(FIXTURES / f"{CASES[0]}.png")), (2560, 1440), interpolation=cv2.INTER_CUBIC)


def _flat(img: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> None:
    """Paint a box with its own average colour (a button that's gone or blank)."""
    img[y0:y1, x0:x1] = img[y0:y1, x0:x1].reshape(-1, 3).mean(axis=0)


def _dim(img: np.ndarray, x0: int, y0: int, x1: int, y1: int) -> None:
    """Greyed out: half as bright, most of the colour gone (a button you can't afford)."""
    box = img[y0:y1, x0:x1].astype(np.float32)
    grey = box.mean(axis=2, keepdims=True)
    img[y0:y1, x0:x1] = np.clip((0.3 * box + 0.7 * grey) * 0.45, 0, 255).astype(np.uint8)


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
    # The fixture with all of the HUD covered: the bottom fifth by board from higher up, the menu
    # buttons and the player list by the arena around them.
    img = _fixture()
    img[1150:] = img[400 : 400 + 290]
    img[:250, 2060:] = img[300:550, 2060:]
    yield "hud-covered", img


@pytest.mark.parametrize("name,img", list(_not_a_match_images()), ids=lambda v: v if isinstance(v, str) else "")
def test_not_a_match(name, img):
    for height in (1080, 1440):
        got = HudReader().read(Frame.from_screenshot(_fit(img, height)))
        assert got["value"] is False and got["certain"], f"{name} at {height}p: {got}"


def test_no_hud_skips_the_readers(paths):
    img = _fit(_imread(ROOT / "assets" / "backgrounds" / "concert-stage.jpg"), 1080)
    got = Reader(paths).read(Frame.from_screenshot(img))
    assert got["hud"]["value"] is False and got["frame"]["black"] is False
    assert got["gold"]["value"] is None and got["bench"] == [] and got["units"] == []


def test_black_frame_is_unsure_not_the_lobby(paths):
    """A black capture (Windows couldn't capture the window) must not end a match."""
    got = Reader(paths).read(Frame.from_screenshot(np.zeros((1080, 1920, 3), np.uint8)))
    assert got["frame"]["black"] is True
    assert got["hud"]["value"] is None and not got["hud"]["certain"]
    assert got["gold"]["value"] is None and got["bench"] == [] and got["units"] == []


# How the HUD may change, imitated on the 1-5 screenshot (no real screenshots of these yet):
# 2560x1440 boxes of the Buy XP and Reroll buttons.
BUY_XP, REROLL = (322, 1238, 580, 1330), (322, 1336, 580, 1430)


def _level_10(img):  # can't buy XP: the button's label and chevrons gone (or replaced)
    _flat(img, *BUY_XP)


def _under_4_gold(img):  # Buy XP greyed out (and Reroll too, as at 0-1 gold)
    _dim(img, *BUY_XP)
    _dim(img, *REROLL)


def _shop_gone(img):  # both buttons gone, the coin stays
    _flat(img, *BUY_XP)
    _flat(img, *REROLL)


def _knocked_out(img):  # spectating after being knocked out: the whole bottom HUD gone
    img[1150:] = img[400 : 400 + 290]


@pytest.mark.parametrize("change", [_level_10, _under_4_gold, _shop_gone, _knocked_out], ids=lambda f: f.__name__.strip("_"))
@pytest.mark.parametrize("height", HEIGHTS)
def test_still_a_match(change, height):
    img = _fixture()
    change(img)
    got = HudReader().read(Frame.from_screenshot(_fit(img, height)))
    assert got["value"] is True and got["certain"], f"{height}p: {got}"
