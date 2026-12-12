"""Every consumable recognised on the item bench, at 720p-4K and the sizes 100-175% scaling gives.

No fixture screenshot has most consumables yet, so each icon is drawn into the stage 1-5
screenshot's bench slots (ten at a time, in the middle of the slot like the game draws it), then
the screenshot is rescaled. Replace with real screenshots as they come.

Look-alikes (the same picture in the game data: each small Ionic Spark charm and its large snack,
Fearless Charm and Lucky Charm) can't be told apart by any match: for those the read must name the
whole group ("A or B") and stay uncertain, never claim one.
"""

from __future__ import annotations

import json

import cv2
import numpy as np
import pytest

from conftest import FIXTURES, REPO
from squire_engine import layout as L
from squire_engine.frame import Frame
from squire_engine.icons import load_bgr
from squire_engine.reader import Reader

ITEMS = json.loads((REPO / "data" / "sets" / "set-19" / "items.json").read_text(encoding="utf-8"))
CONSUMABLES = [i for i in ITEMS if i["kind"] == "consumable"]
BATCHES = [CONSUMABLES[k : k + L.BENCH_SLOTS] for k in range(0, len(CONSUMABLES), L.BENCH_SLOTS)]
# Right every time but below the threshold: its icon is the Lucky Item Chest's picture plus a gold
# frame, which is all that tells them apart (needs a real screenshot to tune, never a guess).
NEAR_LOOKALIKES = {"DA_RadiantLuckyItemChest"}
# 720p, 1080p, 1440p, 4K, and a 2560 x 1440 game as a DPI-unaware view reports it at 125/150/175%.
SIZES = [(1280, 720), (1920, 1080), (2560, 1440), (3840, 2160), (2048, 1152), (1707, 960), (1463, 823)]


@pytest.fixture(scope="module")
def reader(paths) -> Reader:
    return Reader(paths)


def _bench_with(paths, batch: list[dict]) -> np.ndarray:
    img = cv2.resize(cv2.imread(str(FIXTURES / "stage-1-5-1440p.png")), (2560, 1440), interpolation=cv2.INTER_CUBIC)
    art = round(L.BENCH_ICON_SIZE * 1440)
    cx = L.BENCH_SLOT_X * 2560
    for slot, item in enumerate(batch):
        icon = load_bgr(paths.assets / item["iconPath"])
        assert icon is not None, f"{item['name']}: icon missing ({item['iconPath']})"
        cy = (L.BENCH_SLOT_Y0 + slot * L.BENCH_SLOT_PITCH) * 1440
        x, y = round(cx - art / 2), round(cy - art / 2)
        img[y : y + art, x : x + art] = cv2.resize(icon, (art, art), interpolation=cv2.INTER_AREA)
    return img


def test_every_consumable_has_an_icon(paths):
    assert len(CONSUMABLES) >= 19
    for item in CONSUMABLES:
        assert (paths.assets / item["iconPath"]).is_file(), item


@pytest.mark.parametrize("batch", range(len(BATCHES)))
@pytest.mark.parametrize("size", SIZES, ids=lambda s: f"{s[0]}x{s[1]}")
def test_consumables_on_the_bench(paths, reader, batch, size):
    items = BATCHES[batch]
    img = _bench_with(paths, items)
    w, h = size
    if (w, h) != (2560, 1440):
        img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA if h < 1440 else cv2.INTER_CUBIC)
    bench = reader.read(Frame.from_screenshot(img))["bench"]
    lookalikes = reader.items.bench_icons.lookalikes
    for slot, item in enumerate(items):
        got = bench[slot]
        twins = {i.id for i in lookalikes.get(item["id"], [])}
        if twins:
            assert got["value"] in twins | {item["id"]}, f"{w}x{h} {item['name']}: {got}"
            assert not got["certain"] and " or " in got["name"] and item["name"] in got["name"], f"{w}x{h} {item['name']}: {got}"
        elif item["id"] in NEAR_LOOKALIKES:
            assert got["value"] == item["id"] and got["confidence"] >= 0.55, f"{w}x{h} {item['name']}: {got}"
        else:
            assert got["value"] == item["id"] and got["certain"], f"{w}x{h} {item['name']}: {got}"


def test_known_lookalikes(reader):
    """The groups the game data has today (a change here means new art: check the icons)."""
    names = {k: sorted(i.name for i in v) for k, v in reader.items.bench_icons.lookalikes.items()}
    by_name = {i["id"]: i["name"] for i in ITEMS}
    groups = {by_name.get(k, k): v for k, v in names.items()}
    assert groups["Energetic Charm"] == ["Large Shark Chips"]
    assert groups["Passion Charm"] == ["Large Hex Mix"]
    assert groups["Joyous Charm"] == ["Large SHREDDED Celery"]
    assert groups["Fearless Charm"] == ["Large Purritos Bag", "Lucky Charm"]
    assert len(groups) == 9
