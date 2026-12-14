"""The game tracker (tracker.py): phases from the round and timer, and steady boards."""

from __future__ import annotations

import cv2

from conftest import FIXTURES
from squire_engine.frame import Frame
from squire_engine.reader import Reader
from squire_engine.tracker import CONFIRM, EXPIRE, Tracker, round_type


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


def test_round_types():
    assert round_type("1-1", "ranked") == "carousel"
    assert round_type("1-4", "ranked") == "pve"  # stage 1 has no x-4 carousel
    assert round_type("2-4", "ranked") == "carousel"
    assert round_type("2-7", "ranked") == "pve"
    assert round_type("3-2", "ranked") == "augment"
    assert round_type("3-3", "ranked") == "pvp"
    assert round_type("1-7", "tockers") == "pve"


def test_planning_then_combat_by_timer():
    t = Tracker()
    for i, tm in enumerate((25, 20, 15, 2)):
        g = t.update(frame("3-3", tm), now=i)
        assert g["phase"] == "planning"
    g = t.update(frame("3-3", 4), now=10)  # the timer restarts: planning is over
    assert g["phase"] == "combat"
    g = t.update(frame("3-3", 28), now=14)
    assert g["phase"] == "combat"
    g = t.update(frame("3-5", 30), now=60)  # a new round: planning again
    assert g["phase"] == "planning"


def test_choice_and_carousel():
    t = Tracker()
    assert t.update(frame("2-4", 10), now=0)["phase"] == "carousel"
    assert t.update(frame("3-2", 40, choice=sure(True)), now=1)["phase"] == "choice"


def test_unit_confirmed_then_steady_then_expires():
    t = Tracker()
    n = 0
    for _ in range(CONFIRM - 1):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2])]), now=(n := n + 1))
    assert g["me"]["board"] == []  # not shown before it's been read CONFIRM times
    g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2])]), now=(n := n + 1))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # A few frames of another (or no) read don't replace it.
    for _ in range(CONFIRM - 1):
        g = t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])]), now=(n := n + 1))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # Combat never changes the board.
    t.update(frame(timer=25), now=(n := n + 1))
    for _ in range(EXPIRE + 2):
        g = t.update(frame(timer=20, units=[]), now=(n := n + 1))
    assert g["phase"] == "combat" and [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    # Planning, and the hex stays empty: it's cleared after EXPIRE frames.
    for _ in range(EXPIRE - 1):
        g = t.update(frame("2-2", 20, units=[unit("DA_Vi19", bench=0)]), now=(n := n + 1))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Jinx19"]
    g = t.update(frame("2-2", 19, units=[unit("DA_Vi19", bench=0)]), now=(n := n + 1))
    assert g["me"]["board"] == []
    assert [u["champion"] for u in g["me"]["bench"]] == ["DA_Vi19"]


def test_minions_in_pve():
    t = Tracker()
    enemies = [unit("DA_Jinx19", side="enemy") for _ in range(3)]
    g = t.update(frame("2-7", 20, units=enemies), now=0)
    assert g["minions"] == 3
    assert g["opponents"] == []


def test_scouted_board_goes_to_its_owner():
    """Ranked: no units of mine on screen and one known player missing from the small entries:
    the board is theirs (the big entry is the player on screen)."""
    names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf"]

    def plist(hidden=None):
        es = [{"name": sure(n), "health": sure(90), "level": sure(6), "me": False} for n in names if n != hidden]
        return {"entries": es, "big": {"y": 0.3, "health": sure(70 if hidden else 90)}}

    t = Tracker()
    t.update(frame("3-3", 25, players=plist()), now=0)
    theirs = [unit("DA_Jinx19", hex=[3, 1], side="enemy"), unit("DA_Vi19", bench=2, side="enemy")]
    for i in range(CONFIRM):
        g = t.update(frame("3-3", 20 - i, units=theirs, players=plist("Delta")), now=1 + i)
    assert g["viewing"] == "delta"
    delta = next(o for o in g["opponents"] if o["key"] == "delta")
    assert [u["champion"] for u in delta["board"]] == ["DA_Jinx19"]
    assert [u["champion"] for u in delta["bench"]] == ["DA_Vi19"]
    assert g["me"]["board"] == []
    # Back on my board: Delta's board is remembered.
    g = t.update(frame("3-3", 10, units=[unit("DA_Ahri19", hex=[0, 0])], players=plist()), now=9)
    assert g["viewing"] == "me"
    delta = next(o for o in g["opponents"] if o["key"] == "delta")
    assert [u["champion"] for u in delta["board"]] == ["DA_Jinx19"]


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
