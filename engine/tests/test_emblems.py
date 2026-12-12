"""Emblems the readers must tell apart from each other (they share one frame; only the glyph differs).

No fixture screenshot has a Hyperpop Emblem yet, so its icon is drawn into the stage 1-5 screenshot
over a real item (inside the real item frame) on the bench and under a unit's health bar, then the
whole screenshot is rescaled like the other fixtures. Replace with a real screenshot once there is one.
"""

from __future__ import annotations

import cv2
import numpy as np
import pytest

from conftest import FIXTURES
from squire_engine import layout as L
from squire_engine.frame import Frame
from squire_engine.icons import load_bgr
from squire_engine.reader import Reader

HYPERPOP = "DA_Hyperpop19_Emblem"
HEIGHTS = [720, 1080, 1440, 2160]


def _paste(img: np.ndarray, icon: np.ndarray, x0: float, y0: float, size: int) -> None:
    art = cv2.resize(icon, (size, size), interpolation=cv2.INTER_AREA)
    x, y = round(x0), round(y0)
    img[y : y + size, x : x + size] = art


@pytest.fixture(scope="module")
def doctored(paths):
    """The 1-5 screenshot at 2560x1440 with the Hyperpop Emblem on bench slot 2 and as the third
    item of the unit carrying Negatron Cloak, Red Buff and Thief's Gloves."""
    img = cv2.imread(str(FIXTURES / "stage-1-5-1440p.png"))
    img = cv2.resize(img, (2560, 1440), interpolation=cv2.INTER_CUBIC)
    icon = load_bgr(paths.assets / "set-19" / "items" / f"{HYPERPOP}.png")
    assert icon is not None, "Hyperpop Emblem icon missing from assets/set-19/items"

    # Bench slot 2 (index 1): the 48 px art in the middle of its frame.
    cx = L.BENCH_SLOT_X * 2560
    cy = (L.BENCH_SLOT_Y0 + L.BENCH_SLOT_PITCH) * 1440
    art = round(L.BENCH_ICON_SIZE * 1440)
    _paste(img, icon, cx - art / 2, cy - art / 2, art)

    # Third item of the green unit with three items: inside the item's 1 px black frame.
    reader = Reader(paths)
    frame = Frame.from_screenshot(img)
    region = frame.regions["board"]
    bars = reader.items.find_bars(frame)
    units = reader.read(frame)["units"]
    target = next(i for i, u in enumerate(units) if len(u["items"]) == 3)
    bar = bars[target]
    x0 = bar["right"] - L.UNIT_ITEM_LEFT_FROM_BAR_RIGHT * 1440 + 2 * L.UNIT_ITEM_PITCH * 1440 + 2  # inside the 2 px left frame
    y0 = bar["top"] + L.UNIT_ITEM_TOP_FROM_BAR_TOP * 1440 + 1
    wx, wy = region.rect.x * 2560 + x0, region.rect.y * 1440 + y0
    _paste(img, icon, wx, wy, round(L.UNIT_ICON_SIZE * 1440))
    return img, target


@pytest.mark.parametrize("height", HEIGHTS)
def test_hyperpop_emblem(paths, doctored, height):
    img, target = doctored
    if height != 1440:
        w = round(2560 * height / 1440)
        img = cv2.resize(img, (w, height), interpolation=cv2.INTER_AREA if height < 1440 else cv2.INTER_CUBIC)
    got = Reader(paths).read(Frame.from_screenshot(img))

    slot = got["bench"][1]
    assert slot["value"] == HYPERPOP and slot["certain"], f"{img.shape}: bench {slot}"
    item = got["units"][target]["items"][2]
    assert item["value"] == HYPERPOP and item["certain"], f"{img.shape}: unit {item}"
    # The other items are untouched.
    assert [i["value"] for i in got["units"][target]["items"][:2]] == ["DA_Component_NegatronCloak", "DA_RedBuff"]
