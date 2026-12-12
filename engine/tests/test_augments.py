"""Augments (augments.py): rows of 0-5 at every window size and display scaling.

The owner's frames show 0, 1 and 2 augments. Rows of up to 5 are built into the frame without any
(tockers-b-1-2-1440p.png) the way the game draws them, measured on the real Deadlier Blades tile
(tockers-b-1-7): a near-black 50 px tile, the icon about 58 px big behind it, clipped; tiles 52 px
apart, the row centred above the sword standard.
"""

from __future__ import annotations

import cv2
import numpy as np
import pytest

from conftest import FIXTURES, REPO
from squire_engine import layout as L
from squire_engine.frame import Frame
from squire_engine.reader import Reader

SIZES = [(1280, 720), (1920, 1080), (2560, 1440), (3840, 2160), (2048, 1152), (1707, 960), (1463, 823)]
IDS = [f"{w}x{h}" for w, h in SIZES]
# Augments with a picture of their own (no "+" twin), from all three rarities.
PICKS = ["DA_DeadlierBlades", "DA_ThreeFourTime", "DA_CursedCrown", "DA_PortableForge", "DA_SoloLeveling"]
TILE, ART = 50, 58


@pytest.fixture(scope="module")
def reader(paths) -> Reader:
    return Reader(paths)


@pytest.fixture(scope="module")
def frames():
    empty = cv2.imread(str(FIXTURES / "tockers-b-1-2-1440p.png"))
    real = cv2.imread(str(FIXTURES / "tockers-b-1-7-1440p.png"))
    # The tile's own colour, from the real tile's bottom-left corner.
    bg = real[347:352, 658:663].reshape(-1, 3).mean(axis=0)
    return empty, bg


def _tile(aug_id: str, bg: np.ndarray) -> np.ndarray:
    icon = cv2.imread(str(REPO / "assets" / "set-19" / "augments" / f"{aug_id}.png"), cv2.IMREAD_UNCHANGED).astype(np.float32)
    icon = cv2.resize(icon, (ART, ART), interpolation=cv2.INTER_AREA)
    alpha = icon[:, :, 3:4] / 255.0
    art = icon[:, :, :3] * alpha + bg * (1 - alpha)
    m = (ART - TILE) // 2
    return art[m : m + TILE, m : m + TILE].round().astype(np.uint8)


def _with_row(img: np.ndarray, bg: np.ndarray, ids: list[str]) -> np.ndarray:
    out = img.copy()
    n = len(ids)
    for i, aug in enumerate(ids):
        cx = L.AUGMENT_ROW_X * 2560 + (i - (n - 1) / 2) * L.AUGMENT_PITCH * 1440
        x0, y0 = round(cx - TILE / 2), round(L.AUGMENT_ROW_Y * 1440)
        out[y0 : y0 + TILE, x0 : x0 + TILE] = _tile(aug, bg)
    return out


def _sized(img: np.ndarray, size: tuple[int, int]) -> Frame:
    w, h = size
    if (w, h) != (img.shape[1], img.shape[0]):
        img = cv2.resize(img, (w, h), interpolation=cv2.INTER_AREA if w < img.shape[1] else cv2.INTER_CUBIC)
    return Frame.from_screenshot(img)


@pytest.mark.parametrize("count", [0, 1, 2, 3, 4, 5])
@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_rows(reader, frames, size, count):
    empty, bg = frames
    ids = PICKS[:count]
    got = reader.read(_sized(_with_row(empty, bg, ids), size))["augments"]["augments"]
    assert [a["value"] for a in got] == ids, [(a["name"], a["confidence"]) for a in got]
    assert all(a["certain"] for a in got), got
    assert [a["slot"] for a in got] == list(range(count))


@pytest.mark.parametrize("size", SIZES, ids=IDS)
def test_lookalike_is_uncertain(reader, frames, size):
    """Gold Destiny and Gold Destiny+ share one picture: "A or B", never certain."""
    empty, bg = frames
    got = reader.read(_sized(_with_row(empty, bg, ["DA_GoldDestiny", "DA_DeadlierBlades"]), size))["augments"]["augments"]
    assert len(got) == 2
    assert got[0]["value"] in ("DA_GoldDestiny", "DA_GoldDestinyPlus") and not got[0]["certain"], got[0]
    assert "Gold Destiny or Gold Destiny+" == got[0]["name"]
    assert got[1]["value"] == "DA_DeadlierBlades" and got[1]["certain"]


def test_unchanged_tiles_are_cached(reader, frames):
    """The second read of the same frame reuses every tile: well under a millisecond a tile."""
    empty, bg = frames
    frame = _sized(_with_row(empty, bg, PICKS), (2560, 1440))
    reader.augments.read(frame)
    import time

    t = time.perf_counter()
    got = reader.augments.read(frame)
    assert (time.perf_counter() - t) * 1000 < 5
    assert [a["value"] for a in got["augments"]] == PICKS


def test_no_match_no_augments(reader):
    """Outside a match nothing is read."""
    img = cv2.imread(str(REPO / "assets" / "backgrounds" / "concert-stage.jpg"))
    got = reader.read(_sized(img[:1439, :2558], (2560, 1440)))
    assert got["augments"]["augments"] == []
