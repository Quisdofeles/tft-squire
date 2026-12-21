"""The champion recognizer (squire_engine/champions.py + models/set-19): every unit gets a champion
read, and the owner's own Tocker's screenshot (never used in training) reads right.

tockers-b-1-2: my seven units, each checked by eye against its card art (2026-12-13; Zoe, on the
first bench square under the cursor, found since 2026-12-16: her cyan hover outline hid her bar). The enemies
there are Tocker's monsters, not champions: the model must not be sure about them."""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import pytest

from squire_engine.champions import MODELS, ChampionReader
from squire_engine.frame import Frame
from squire_engine.reader import Reader

FIXTURES = Path(__file__).parent / "fixtures"
REPO = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def champions():
    r = ChampionReader("set-19", REPO / "data")
    if r.session is None:
        pytest.skip(r.why)
    return r


def test_model_classes_are_the_sets_champions():
    meta = json.loads((MODELS / "set-19" / "champions.json").read_text(encoding="utf-8"))
    champs = json.loads((REPO / "data/sets/set-19/champions.json").read_text(encoding="utf-8"))
    assert meta["classes"] == sorted(c["id"] for c in champs if c.get("cost", 0) >= 1)


def test_tockers_b_1_2(paths, champions):
    reader = Reader(paths)
    frame = Frame.from_screenshot(cv2.imread(str(FIXTURES / "tockers-b-1-2-1440p.png")))
    units = reader.read(frame)["units"]
    mine = sorted(u["champion"]["value"] for u in units if u["side"] == "mine" and u["champion"]["certain"])
    assert mine == sorted(["DA_Olaf19", "DA_Gnar19", "DA_Kayn19", "DA_Katarina19", "DA_Viego19", "DA_Neeko19", "DA_Zoe19"])
    for u in units:
        c = u["champion"]
        assert set(c) >= {"value", "confidence", "certain", "name", "alternative"}
        if u["side"] == "enemy":
            assert not c["certain"], f"a Tocker's monster read as a sure {c['name']}"
    assert next(u for u in units if u["champion"]["value"] == "DA_Olaf19")["champion"]["name"] == "Olaf"


def test_crop_at_the_board_edge(champions):
    import numpy as np

    board = np.zeros((300, 400, 3), np.uint8)
    # A bar so close to the top that its crop starts above the region: padded, not dropped.
    c = champions.crop(board, right=200, top=10)
    assert c is not None and c.shape[:2] == (200, 200)
    assert champions.crop(board, right=-100, top=10) is None


def test_without_a_model(tmp_path):
    r = ChampionReader("set-19", REPO / "data", models=tmp_path)
    got = r.read(None, [{"right": 1, "top": 1}])
    assert got[0]["value"] is None and not got[0]["certain"]
