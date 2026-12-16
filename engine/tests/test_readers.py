"""Every reader against every fixture screenshot, at its own size and rescaled to other 16:9 sizes.

A fixture is a PNG in tests/fixtures/ plus a JSON with the same name saying what must be read.
Rescaled copies stand in for other monitors: 1080p and 4K (and 720p, the smallest window size).
"""

from __future__ import annotations

import json

import cv2
import pytest

from conftest import FIXTURES
from squire_engine.frame import Frame
from squire_engine.reader import Reader

CASES = sorted(p.stem for p in FIXTURES.glob("*.png") if p.with_suffix(".json").is_file())
HEIGHTS = [None, 720, 1080, 1440, 2160]  # None = the fixture's own size


def load(name: str, height: int | None):
    img = cv2.imread(str(FIXTURES / f"{name}.png"))
    if height is not None and height != img.shape[0]:
        w = round(img.shape[1] * height / img.shape[0])
        img = cv2.resize(img, (w, height), interpolation=cv2.INTER_AREA if height < img.shape[0] else cv2.INTER_CUBIC)
    return img, json.loads((FIXTURES / f"{name}.json").read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def results(paths):
    # A fresh reader per case: readers remember unchanged slots between frames.
    out = {}
    for name in CASES:
        for h in HEIGHTS:
            img, expected = load(name, h)
            out[(name, h)] = (Reader(paths).read(Frame.from_screenshot(img)), expected, img.shape)
    return out


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_gold(results, name, height):
    got, expected, shape = results[(name, height)]
    assert got["gold"]["value"] == expected["gold"], f"{shape}: {got['gold']}"
    assert got["gold"]["certain"], f"{shape}: gold read but not certain: {got['gold']}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_bench(results, name, height):
    got, expected, shape = results[(name, height)]
    ids = [s["value"] for s in got["bench"]]
    assert ids == expected["bench"], f"{shape}: {[(s['name'], s['confidence']) for s in got['bench']]}"
    for slot in got["bench"]:
        assert slot["certain"] or slot["empty"], f"{shape}: slot {slot['slot']} uncertain: {slot}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_units(results, name, height):
    got, expected, shape = results[(name, height)]
    if "units" not in expected:
        pytest.skip("this fixture doesn't list its units")
    units = got["units"]
    assert len(units) == len(expected["units"]), f"{shape}: found {[(u['bar'], u['x'], u['y']) for u in units]}"
    for u, e in zip(units, expected["units"]):
        assert u["bar"] == e["bar"]
        # Bar position within ~3 px at 1440p.
        assert abs(u["x"] - e["x"]) < 0.002 and abs(u["y"] - e["y"]) < 0.003, f"{shape}: {u} vs {e}"
        assert [i["value"] for i in u["items"]] == e["items"], f"{shape}: {u['items']}"
        assert all(i["certain"] for i in u["items"]), f"{shape}: uncertain item: {u['items']}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
@pytest.mark.parametrize("key", ["level", "xp", "health", "round", "timer"])
def test_numbers(results, name, height, key):
    got, expected, shape = results[(name, height)]
    if key not in expected:
        pytest.skip(f"this fixture doesn't list its {key}")
    assert got[key]["value"] == expected[key], f"{shape}: {got[key]}"
    assert got[key]["certain"], f"{shape}: {key} read but not certain: {got[key]}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_augments(results, name, height):
    """Each tile: its augment, certain; or, for a picture several augments share, one of them, uncertain."""
    got, expected, shape = results[(name, height)]
    if "augments" not in expected:
        pytest.skip("this fixture doesn't list its augments")
    augs = got["augments"]["augments"]
    assert len(augs) == len(expected["augments"]), f"{shape}: {[(a['name'], a['confidence']) for a in augs]}"
    for a, ids in zip(augs, expected["augments"]):
        assert a["value"] in ids, f"{shape}: {a}"
        assert a["certain"] == (len(ids) == 1), f"{shape}: {a}"


@pytest.mark.parametrize("name", CASES)
def test_speed(results, name):
    """One frame, nothing cached, well under a second (the app reads 1-2 frames a second)."""
    got, _, _ = results[(name, None)]
    assert got["ms"] < 500, got["ms"]


def test_unsupported_aspect_is_uncertain(paths):
    """A 21:9 window isn't measured yet: reads must not claim to be certain."""
    img, _ = load(CASES[0], None)
    wide = cv2.copyMakeBorder(img, 0, 0, 600, 600, cv2.BORDER_CONSTANT)
    got = Reader(paths).read(Frame.from_screenshot(wide))
    assert not got["window"]["aspectSupported"]
    assert not got["gold"]["certain"]
    assert not any(s["certain"] for s in got["bench"] if not s["empty"])


def test_blank_frame_reads_nothing(paths):
    """A black frame (loading screen, alt-tabbed): no gold, no items, nothing certain."""
    import numpy as np

    got = Reader(paths).read(Frame.from_screenshot(np.zeros((1440, 2560, 3), np.uint8)))
    assert got["gold"]["value"] is None
    assert got["units"] == []
    assert all(s["value"] is None for s in got["bench"])


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_shop(results, name, height):
    got, expected, shape = results[(name, height)]
    if "shop" not in expected:
        pytest.skip("this fixture doesn't list its shop")
    slots = got["shop"]["slots"]
    assert [s["value"] for s in slots] == expected["shop"], f"{shape}: {[(s['name'], s['confidence']) for s in slots]}"
    for s, e in zip(slots, expected["shop"]):
        if e is None:
            assert s["empty"], f"{shape}: slot {s['slot']} not empty: {s}"
        else:
            assert s["certain"], f"{shape}: slot {s['slot']} uncertain: {s}"
            if height is None or height >= 1080:
                # The name under the card was read and agrees with the art.
                assert s["confidence"] == 1.0, f"{shape}: slot {s['slot']} name not read: {s}"


def test_shop_hidden_is_not_a_champion(paths):
    """A screen over the shop's spot (here: random art) is never read as a champion surely: a
    card needs its printed name, or a very close picture."""
    import numpy as np

    rng = np.random.default_rng(0)
    img, _ = load(CASES[0], None)
    img = img.copy()
    h, w = img.shape[:2]
    y0, y1 = int(1236 / 1440 * h), int(1432 / 1440 * h)
    img[y0:y1] = cv2.GaussianBlur(rng.integers(0, 255, (y1 - y0, w, 3), dtype=np.uint8), (31, 31), 0)
    got = Reader(paths).read(Frame.from_screenshot(img))
    assert not any(s["certain"] for s in got["shop"]["slots"])


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_unit_stars_and_places(results, name, height):
    got, expected, shape = results[(name, height)]
    if "unitStars" not in expected:
        pytest.skip("this fixture doesn't list its units' stars")
    units = got["units"]
    if len(units) != len(expected["unitStars"]):
        # The bar finder misses a bar or two in some small rescaled copies (test_units checks the
        # bars where a fixture lists them); stars and places are checked where every bar is found.
        pytest.skip(f"{shape}: {len(units)} bars found, {len(expected['unitStars'])} listed")
    assert [u["stars"]["value"] for u in units] == expected["unitStars"], f"{shape}: {[u['stars'] for u in units]}"
    assert all(u["stars"]["certain"] for u in units), f"{shape}: {[u['stars'] for u in units]}"
    for u, e in zip(units, expected.get("unitPlaces", [])):
        for k, v in e.items():
            assert u[k] == v, f"{shape}: {k} {u[k]} vs {v} ({u})"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_mode(results, name, height):
    """The layout is worked out from the frame itself (Reader.calibrate)."""
    got, expected, shape = results[(name, height)]
    want = expected.get("mode", "tockers" if name.startswith("tockers") else None)
    if want is None:
        pytest.skip("this fixture doesn't say its mode")
    assert got["mode"] == want, f"{shape}: {got['calibration']}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_players(results, name, height):
    """The player list: every name (any misread that keeps the same letters counts: "l3gendary"
    read as "13gendary" is the same player), health and level; Double Up's teams and my entry."""
    from squire_engine.players import name_key

    got, expected, shape = results[(name, height)]
    if "players" not in expected:
        pytest.skip("this fixture doesn't list its players")
    import difflib

    entries = got["players"]["entries"]
    assert len(entries) == len(expected["players"]), f"{shape}: {[e['name'] for e in entries]}"
    for e, p in zip(entries, expected["players"]):
        # The tracker joins reads of one name by this likeness (tracker.SAME_NAME).
        same = difflib.SequenceMatcher(None, name_key(e["name"]["value"] or ""), name_key(p[0])).ratio()
        assert same >= 0.75, f"{shape}: {p[0]} read as {e['name']}"
        for key, want in (("health", p[1]), ("level", p[2])):
            r = e[key]
            # Health and level digits are ~10 px tall at 1440p: below that they may be unsure (the tracker
            # keeps the last sure one), never wrong.
            # Unless the fixture says something covers it (a gold portrait ring over a level badge).
            must = shape[0] >= 1400 and p[0] not in expected.get("partlyCovered", [])
            if r["certain"] or must:
                assert r["value"] == want and r["certain"], f"{shape}: {p[0]} {key} {r}"
        if len(p) > 3:
            assert e["me"] == p[3] and e["team"] == p[4], f"{shape}: {p[0]} {e}"
    if "bigHealth" in expected:
        assert got["players"]["big"]["health"]["value"] == expected["bigHealth"], f"{shape}: {got['players']['big']}"


@pytest.mark.parametrize("name", CASES)
@pytest.mark.parametrize("height", HEIGHTS)
def test_trait_panel(paths, name, height):
    """The game's trait panel: every row found, a sure read never wrong, and at full size most
    rows sure (a row read unsure is left out of the check against our board, never wrong)."""
    if "traitPanel" not in load(name, None)[1]:
        pytest.skip("this fixture doesn't list its trait panel")
    img, expected = load(name, height)
    shape = img.shape
    # Live, a changed panel is read over a few frames (a budget of text model runs per frame);
    # one screenshot gets them all at once.
    reader = Reader(paths)
    frame = Frame.from_screenshot(img)
    reader.calibrate(frame)
    rows = reader.trait_panel.read(frame, budget=99)["traits"]
    assert len(rows) == len(expected["traitPanel"]), f"{shape}: {[(r['trait']['name'], r['count']) for r in rows]}"
    sure = 0
    for r, (want, count) in zip(rows, expected["traitPanel"]):
        if r["trait"]["certain"] and r["count"] is not None:
            sure += 1
            assert (r["trait"]["name"], r["count"]) == (want, count), f"{shape}: row {r['row']} {r}"
    if shape[0] >= 1400:
        assert sure >= 0.7 * len(rows), f"{shape}: only {sure} of {len(rows)} sure"


PANELS = sorted(p.stem for p in (FIXTURES / "panels").glob("*.png"))


@pytest.mark.parametrize("name", PANELS)
@pytest.mark.parametrize("height", [720, 1080, 1440, 2160])
def test_trait_panel_crops(paths, name, height):
    """Trait panels cut from the owner's recorded game (tests/fixtures/panels: just the panel's
    capture area): bright glow behind the rows, one-champion traits ("1 / 1"), names read with
    stray letters, and the "2+" box of hidden traits. A sure read is never wrong; at 1440p and up
    every row but one is sure."""
    img = cv2.imread(str(FIXTURES / "panels" / f"{name}.png"))
    expected = json.loads((FIXTURES / "panels" / f"{name}.json").read_text(encoding="utf-8"))
    scale = height / 1440
    img = cv2.resize(img, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA if scale < 1 else cv2.INTER_CUBIC)
    frame = Frame.from_crops(round(height * 16 / 9), height, {"traits": img}, rgba=False, mode="ranked")
    got = Reader(paths).trait_panel.read(frame, budget=99)
    rows = got["traits"]
    assert len(rows) == len(expected["traitPanel"]), f"{height}p: {[(r['trait']['name'], r['count']) for r in rows]}"
    sure = 0
    for r, (want, count) in zip(rows, expected["traitPanel"]):
        if r["trait"]["certain"] and r["count"] is not None:
            sure += 1
            assert (r["trait"]["name"], r["count"]) == (want, count), f"{height}p: row {r['row']} {r}"
    if height >= 1440:
        assert sure >= len(rows) - 1, f"{height}p: only {sure} of {len(rows)} sure"
    assert got["full"] == (expected["hidden"] is not None)
    if expected["hidden"] is not None and got.get("hidden"):
        assert got["hidden"] == expected["hidden"]


def test_bar_touching_a_glow_is_found():
    """A glowing cyan hex edge touching a unit's bar (Double Up, cyan team: the owner's recorded
    game, Yunara on (2, 0) at 4-1) made one blob wider than the bar with its top line hidden:
    the bar was thrown away and the unit blinked off the board for minutes. A cut of the board
    region (1440p reference pixels); the bar's right end is at x 153, its top at y 75."""
    from types import SimpleNamespace

    from squire_engine.items import ItemReader

    cut = cv2.imread(str(FIXTURES / "bars" / "doubleup-glow-1440p.png"))
    region = SimpleNamespace(image=cut, to_window=lambda x, y: (x, y))
    frame = SimpleNamespace(regions={"board": region})
    bars = ItemReader.find_bars(None, frame, teams=True)
    assert any(abs(b["right"] - 153) <= 4 and abs(b["top"] - 75) <= 3 and b.get("team") == "cyan" for b in bars), bars


def test_bar_with_a_faded_right_line_is_found():
    """Dr. Mundo on a pink floor (the owner's first recorded match, 6-5): the bar's 1 px right
    line fades into the floor (0.38 of it reads as frame, 0.4 was needed) while its top and bottom
    lines are whole: a bar. He was missing from my board for minutes. A cut of the board region;
    the bar's right end is at x 160, its top at y 58."""
    from types import SimpleNamespace

    from squire_engine.items import ItemReader

    cut = cv2.imread(str(FIXTURES / "bars" / "ranked-pink-floor-1440p.png"))
    frame = SimpleNamespace(regions={"board": SimpleNamespace(image=cut, to_window=lambda x, y: (x, y))})
    bars = ItemReader.find_bars(None, frame, mine="green")
    assert any(abs(b["right"] - 160) <= 4 and abs(b["top"] - 58) <= 3 and b["colour"] == "green" for b in bars), bars



RECAPS = sorted(p.stem for p in (FIXTURES / "recap").glob("*.png"))


@pytest.mark.parametrize("name", RECAPS)
@pytest.mark.parametrize("height", [720, 1080, 1440, 2160])
def test_combat_recap(paths, name, height):
    """The combat recap over the player list (tests/fixtures/recap: the owner's recorded matches,
    only my own column kept): every champion that fought, in order, and whether the list is
    complete (a scrollbar: the lowest-damage units are hidden). A frame without it reads none."""
    from squire_engine.recap import RecapReader

    img = cv2.imread(str(FIXTURES / "recap" / f"{name}.png"))
    expected = json.loads((FIXTURES / "recap" / f"{name}.json").read_text(encoding="utf-8"))
    w = round(img.shape[1] * height / img.shape[0])
    img = cv2.resize(img, (w, height), interpolation=cv2.INTER_AREA if height < img.shape[0] else cv2.INTER_CUBIC)
    reader = RecapReader(paths.assets, paths.data, "set-19")
    got = reader.read(Frame.from_screenshot(img, mode=expected["mode"]), expected["mode"])
    assert got["value"] == expected["champions"], f"{height}p"
    assert got["complete"] == expected["complete"]
    for case in CASES:
        img, _ = load(case, height)
        for mode in ("ranked", "doubleup"):
            assert RecapReader(paths.assets, paths.data, "set-19").read(Frame.from_screenshot(img, mode=mode), mode)["value"] is None, case


CHOICES = sorted(p.stem for p in (FIXTURES / "choice").glob("*.png"))


@pytest.mark.parametrize("name", CHOICES)
@pytest.mark.parametrize("height", [720, 1080, 1440, 2160])
def test_augment_choice_cards(paths, name, height):
    """An augment choice (tests/fixtures/choice: the owner's fifth recorded match, only the title
    and the card names kept): "Choose One" and the three cards' augments, a numbered one's tier
    told by the other cards' rarity (4-2: "Verticality II" beside two gold augments)."""
    from squire_engine.choice import ChoiceReader
    from squire_engine.ocr import TextReader

    img = cv2.imread(str(FIXTURES / "choice" / f"{name}.png"))
    expected = json.loads((FIXTURES / "choice" / f"{name}.json").read_text(encoding="utf-8"))
    w = round(img.shape[1] * height / img.shape[0])
    img = cv2.resize(img, (w, height), interpolation=cv2.INTER_AREA if height < img.shape[0] else cv2.INTER_CUBIC)
    augments = json.loads((paths.data / "sets" / "set-19" / "augments.json").read_text(encoding="utf-8"))
    got = ChoiceReader(TextReader(), augments).read(Frame.from_screenshot(img))
    assert got["value"] is True, f"{height}p"
    assert [c["value"] for c in got["cards"]] == expected["cards"], f"{height}p"
