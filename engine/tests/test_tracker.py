"""The game tracker (tracker.py): phases from the round and the units, and my steady board."""

from __future__ import annotations

import cv2

from conftest import FIXTURES
from squire_engine.frame import Frame
from squire_engine.reader import Reader
from squire_engine.tracker import COMBAT_SEEN, CONFIRM, DOUBT, EXPIRE, UNKNOWN_AFTER, WEAK_CONFIRM, Tracker, round_type


def sure(v, **kw):
    return {"value": v, "confidence": 0.95, "certain": True, **kw}


def unit(champ, hex=None, bench=None, side="mine", stars=1):
    return {
        "side": side,
        "zone": "bench" if bench is not None else "board",
        "hex": hex,
        "benchSlot": bench,
        "champion": sure(champ),
        "stars": sure(stars),
        "items": [],
    }


def frame(round_="2-1", timer=20, units=(), mode="ranked", **extra):
    return {
        "hud": sure(True),
        "frame": {"black": False},
        "mode": mode,
        "calibration": {"panel": True},
        "round": sure(round_),
        "timer": sure(timer) if timer is not None else {"value": None, "certain": False},
        "units": list(units),
        "players": {"entries": [], "big": None},
        "choice": sure(False),
        "level": sure(4),
        "health": sure(90),
        **extra,
    }


#: An enemy bar next to my units: a fight.
FIGHT = [unit("DA_Garen19", side="enemy")]


def test_round_types():
    assert round_type("1-1", "ranked") == "carousel"
    assert round_type("1-4", "ranked") == "pve"  # stage 1 has no x-4 carousel
    assert round_type("2-4", "ranked") == "carousel"
    assert round_type("2-7", "ranked") == "pve"
    assert round_type("3-2", "ranked") == "augment"
    assert round_type("3-3", "ranked") == "pvp"
    assert round_type("1-7", "tockers") == "pve"


def test_combat_from_units_never_the_timer():
    t = Tracker()
    mine = [unit("DA_Jinx19", hex=[3, 2])]
    # The timer jumps up and down: it means nothing.
    for i, tm in enumerate((25, 20, 30, 2, 28)):
        assert t.update(frame("3-3", tm, units=mine), now=i)["phase"] == "planning"
    fight = mine + [unit("DA_Vi19", side="enemy")]
    assert t.update(frame("3-3", 20, units=fight))["phase"] == "planning"  # one frame isn't enough
    assert t.update(frame("3-3", 20, units=fight))["phase"] == "combat"
    assert t.update(frame("3-3", 20, units=mine))["phase"] == "combat"  # until the round changes
    assert t.update(frame("3-5", 30, units=mine))["phase"] == "planning"
    # PvE: minions stand on the far half in planning; on my half they're fighting.
    t = Tracker()
    far = mine + [unit("DA_Jinx19", side="enemy")]
    for _ in range(4):
        assert t.update(frame("2-7", 20, units=far))["phase"] == "planning"
    near = mine + [unit("DA_Jinx19", hex=[1, 1], side="enemy")]
    t.update(frame("2-7", 20, units=near))
    assert t.update(frame("2-7", 20, units=near))["phase"] == "combat"
    # PvE: one unit dragged over the board (no hex) while another stands on its hex: still planning.
    t = Tracker()
    drag = mine + [unit("DA_Vi19")] + [unit("DA_Garen19", side="enemy")]
    for _ in range(5):
        assert t.update(frame("1-3", 20, units=drag))["phase"] == "planning"
    # Both walk over to the minions: a fight.
    walk = [unit("DA_Jinx19"), unit("DA_Vi19"), unit("DA_Garen19", side="enemy")]
    t.update(frame("1-3", 20, units=walk))
    assert t.update(frame("1-3", 20, units=walk))["phase"] == "combat"


def test_choice_and_carousel():
    t = Tracker()
    assert t.update(frame("2-4", 10), now=0)["phase"] == "carousel"
    assert t.update(frame("3-2", 40, choice=sure(True)), now=1)["phase"] == "choice"


def test_unit_confirmed_then_steady_then_expires():
    t = Tracker()
    for _ in range(CONFIRM - 1):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2])]))
    assert g["me"]["board"] == []  # not shown before it's been read CONFIRM times
    g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2])]))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # A frame of another read doesn't replace it.
    g = t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])]))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # Combat never changes the board.
    for _ in range(EXPIRE + 2):
        g = t.update(frame(units=[unit("DA_Ahri19", bench=0)] + FIGHT))
    assert g["phase"] == "combat" and [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # Planning, and the hex stays empty: it's cleared after EXPIRE frames.
    for _ in range(EXPIRE - 1):
        g = t.update(frame("2-2", units=[unit("DA_Vi19", bench=0)]))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    g = t.update(frame("2-2", units=[unit("DA_Vi19", bench=0)]))
    assert g["me"]["board"] == []
    assert [u["champion"] for u in g["me"]["bench"]] == ["DA_Vi19"]


def probe(slot, champ=None, conf=0.9):
    r = {"value": champ, "confidence": conf, "certain": conf >= 0.4}
    return {"probe": True, "side": "mine", "zone": "bench", "hex": None, "benchSlot": slot, "champion": r, "empty": conf < 0.2}


def test_bench_follows_moves_in_combat():
    """Combat hides the bench's bars: its squares are read without them (probe units), and the
    bench keeps up while the board stays as it was."""
    t = Tracker()
    board = [unit("DA_Jinx19", hex=[3, 2])]
    for _ in range(CONFIRM):
        g = t.update(frame(units=board + [unit("DA_Vi19", bench=0)]))
    for _ in range(COMBAT_SEEN):
        g = t.update(frame(units=board + [unit("DA_Vi19", bench=0)] + FIGHT))
    assert g["phase"] == "combat"
    # Vi moved from square 0 to 4 mid-fight; the board's units are off their hexes.
    moved = [unit("DA_Jinx19", hex=None)] + FIGHT + [probe(0, "DA_Kobuko19", 0.08), probe(4, "DA_Vi19")]
    for _ in range(max(CONFIRM, EXPIRE)):
        g = t.update(frame(units=moved))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(4, "DA_Vi19")]
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # A square that can't be told (an unsure read) keeps what it had.
    for _ in range(EXPIRE + 1):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=None)] + FIGHT + [probe(4, "DA_Ahri19", 0.3)]))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(4, "DA_Vi19")]


def test_wrong_unit_becomes_unknown():
    """A shown champion the reads keep calling someone else (unsure) isn't kept as it was."""
    t = Tracker()
    for _ in range(CONFIRM):
        t.update(frame(units=[unit("DA_Pyke19", hex=[0, 5])]))
    shaky = unit("DA_Kobuko19", hex=[0, 5])
    shaky["champion"] = {"value": "DA_Kobuko19", "confidence": 0.17, "certain": False}
    for _ in range(DOUBT):
        g = t.update(frame(units=[shaky]))
    assert [(u["hex"], u["champion"]) for u in g["me"]["board"]] == [([0, 5], None)]
    # A unit that's there but never read surely shows as unknown too.
    t = Tracker()
    for _ in range(UNKNOWN_AFTER):
        g = t.update(frame(units=[shaky]))
    assert [u["champion"] for u in g["me"]["board"]] == [None]
    # Always the same answer, never sure: shown as that champion, unverified.
    weak = unit("DA_Illaoi19", hex=[0, 3])
    weak["champion"] = {"value": "DA_Illaoi19", "confidence": 0.22, "certain": False}
    t = Tracker()
    for _ in range(WEAK_CONFIRM):
        g = t.update(frame(units=[weak]))
    assert [(u["champion"], u["certain"]) for u in g["me"]["board"]] == [("DA_Illaoi19", False)]
    g = t.update(frame(units=[unit("DA_Illaoi19", hex=[0, 3])]))  # one sure read verifies it
    assert [(u["champion"], u["certain"]) for u in g["me"]["board"]] == [("DA_Illaoi19", True)]


def test_items_and_augments_one_by_one():
    t = Tracker()
    u = unit("DA_Viego19", hex=[2, 4])
    u["items"] = [sure("DA_EdgeOfNight"), sure("DA_InfinityEdge"), {"value": "DA_HandOfJusticeRadiant", "confidence": 0.05, "certain": False, "alternative": None}]
    augs = {"augments": [sure("DA_InfinityProtection"), {"value": "DA_TradeSector", "confidence": 0.6, "certain": False, "name": "Trade Sector or Trade Sector+", "alternative": "Trade Sector+"}]}
    for _ in range(CONFIRM):
        g = t.update(frame(units=[u], augments=augs))
    items = g["me"]["board"][0]["items"]
    assert [(i["id"], i["certain"]) for i in items] == [("DA_EdgeOfNight", True), ("DA_InfinityEdge", True), ("DA_HandOfJusticeRadiant", False)]
    assert [(a["id"], a["certain"], a["label"]) for a in g["me"]["augments"]] == [
        ("DA_InfinityProtection", True, None), ("DA_TradeSector", False, "Trade Sector or Trade Sector+")]
    # A sure item stays sure through an unsure frame.
    u2 = dict(u, items=[{"value": "DA_Bloodthirster", "confidence": 0.3, "certain": False}] + u["items"][1:])
    g = t.update(frame(units=[u2], augments=augs))
    assert g["me"]["board"][0]["items"][0] == {"id": "DA_EdgeOfNight", "certain": True, "label": None}


def test_my_name_in_ranked():
    """Ranked never lists me while my board is on screen; a gold-looking name isn't me there."""
    names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf"]

    def plist(extra=None, gold=None):
        es = [{"name": sure(n), "health": sure(90), "level": sure(6), "me": n == gold} for n in names]
        if extra:
            es.insert(3, {"name": sure(extra), "health": sure(45), "level": sure(7), "me": False})
        return {"entries": es, "big": {"y": 0.3, "health": sure(45)}}

    t = Tracker()
    mine = [unit("DA_Ahri19", hex=[0, 0])]
    for _ in range(3):
        g = t.update(frame("3-3", units=mine, players=plist(gold="Bravo"), health=sure(45)))
    # Stray text in the list's strip is never a name (the owner's 2-2: "50 0% 0%").
    for _ in range(4):
        g = t.update(frame("3-3", units=[], players=plist(extra="50 0% 0%")))
    assert g["me"]["name"] is None
    assert g["me"]["name"] is None and len(g["opponents"]) == 7
    # Scouting (none of my units on screen): my name is in the list.
    for _ in range(3):
        g = t.update(frame("3-3", units=[], players=plist(extra="Hotel")))
    assert g["me"]["name"] == "Hotel"
    assert sorted(o["name"] for o in g["opponents"]) == sorted(names)
    assert g["me"]["health"] == 45


def test_fixture_frames_build_a_board(paths):
    """The real reader on the owner's Tocker's Trials frame, read like the app reads a still
    picture: the confirmed board is the six units the champion test checks."""
    reader, t = Reader(paths), Tracker()
    img = cv2.imread(str(FIXTURES / "tockers-b-1-2-1440p.png"))
    for i in range(CONFIRM + 1):
        g = t.update(reader.read(Frame.from_screenshot(img)), now=i)
    assert g["mode"] == "tockers" and g["phase"] == "planning"
    names = sorted(u["champion"] for u in g["me"]["board"] + g["me"]["bench"])
    assert names == sorted(["DA_Olaf19", "DA_Gnar19", "DA_Kayn19", "DA_Katarina19", "DA_Viego19", "DA_Neeko19"])
    assert g["minions"] == 4


def test_trait_check_against_the_game_panel(paths):
    """Our board's traits against the game's own trait panel: a match, then a wrong champion
    shows as a mismatch only after MISMATCH_FRAMES planning frames."""
    from squire_engine.reader import SET_ID
    from squire_engine.traitmath import MISMATCH_FRAMES, TraitCheck, TraitMath

    math = TraitMath(paths.data, SET_ID)
    t = Tracker(TraitCheck(math))

    def panel(*rows):
        return {"status": "ok", "full": False, "traits": [
            {"row": i, "trait": {"value": tid, "certain": True, "name": tid}, "count": n} for i, (tid, n) in enumerate(rows)]}

    # Elise: Ionic Spark + Frontman; Illaoi: Frontman + Illbeats.
    board = [unit("DA_Elise19", hex=[3, 2]), unit("DA_Illaoi19", hex=[3, 3])]
    want = math.counts([{"champion": "DA_Elise19", "stars": 1}, {"champion": "DA_Illaoi19", "stars": 1}])
    good = panel(*want.items())
    for _ in range(CONFIRM + 1):
        g = t.update(frame(units=board, traitPanel=good))
    assert g["traitCheck"]["state"] == "match" and g["traitCheck"]["complete"]
    # The game counts something our board doesn't have: settling, then a mismatch.
    bad = panel(*want.items(), ("DA_Amumu19_UniqueTrait", 1))
    states = [t.update(frame(units=board, traitPanel=bad))["traitCheck"]["state"] for _ in range(MISMATCH_FRAMES)]
    assert states[:-1] == ["settling"] * (MISMATCH_FRAMES - 1) and states[-1] == "mismatch"
    diff = g = t.update(frame(units=board, traitPanel=bad))["traitCheck"]["diffs"]
    assert diff == [{"id": "DA_Amumu19_UniqueTrait", "name": math.names["DA_Amumu19_UniqueTrait"], "game": 1, "ours": 0}]
