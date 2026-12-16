"""The game tracker (tracker.py): phases from the round and the units, and my steady board."""

from __future__ import annotations

import cv2

from conftest import FIXTURES
from squire_engine.frame import Frame
from squire_engine.reader import Reader
from squire_engine.tracker import BUY_FRAMES as BUY_FRAMES_, COMBAT_SEEN, CONFIRM, DOUBT, EXPIRE, PROBE_PLANNING, UNKNOWN_AFTER, WEAK_CONFIRM, Tracker, round_type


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


def test_bench_square_without_a_bar_in_planning_empties():
    """In planning every bench unit has a bar. A square read only by the model (no bar) for
    PROBE_PLANNING frames is empty, whatever the model says: an empty square on one arena read as
    Katarina 0.24-0.45 and kept a locked Garen there for two minutes (the owner's third match)."""
    t = Tracker()
    for _ in range(CONFIRM):
        g = t.update(frame(units=[unit("DA_Garen19", bench=6), unit("DA_Jinx19", hex=[3, 2])]))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(6, "DA_Garen19")]
    t.me.bench[6].name_now("DA_Garen19")  # locked: the model alone can't move it
    # Garen's bar goes for a moment (combat about to start): kept.
    for _ in range(PROBE_PLANNING):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2]), probe(6, "DA_Katarina19", 0.45)]))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(6, "DA_Garen19")]
    # Still no bar: the square is empty.
    for _ in range(EXPIRE + 1):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2]), probe(6, "DA_Katarina19", 0.45)]))
    assert g["me"]["bench"] == []
    # In combat the model is all there is: bar-less reads keep a unit however long.
    t = Tracker()
    for _ in range(CONFIRM):
        t.update(frame(units=[unit("DA_Garen19", bench=6), unit("DA_Jinx19", hex=[3, 2])]))
    for _ in range(COMBAT_SEEN):
        g = t.update(frame(units=[unit("DA_Garen19", bench=6), unit("DA_Jinx19", hex=[3, 2])] + FIGHT))
    assert g["phase"] == "combat"
    for _ in range(PROBE_PLANNING + EXPIRE + 2):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=None), probe(6, "DA_Garen19")] + FIGHT))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(6, "DA_Garen19")]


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


def _guess(champ, p, *alts, model=None):
    """A champion read with its runner-ups (id, p), and the model's own answer before the roster."""
    m = model or (champ, p)
    return {"value": champ, "confidence": p, "certain": p >= 0.4,
            "alternatives": [{"id": a, "p": q} for a, q in alts], "model": {"id": m[0], "p": m[1]}}


def _shop(*ids):
    return {"status": "ok", "slots": [
        {"slot": i, "value": c, "confidence": 1.0 if c else 0.95, "certain": bool(c), "empty": not c} for i, c in enumerate(ids)]}


def test_roster_from_buys_and_sure_reads():
    """A shop card gone while the others stay and the gold drops by its cost = bought; the "Sell
    for" panel (every card gone at once) or a card gone without the gold isn't. Owned champions
    weigh fully in my units' reads, ones only seen in the shop less, any other a little."""
    from squire_engine.tracker import NAMED_AFTER, OWNED_WEIGHT, SEEN_WEIGHT

    t = Tracker(costs={"DA_Jhin19": 4, "DA_Nasus19": 2, "DA_Thresh19": 4, "DA_Leona19": 4})
    assert t.champion_prior() is None
    t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])], shop=_shop("DA_Jhin19", "DA_Nasus19", "DA_Thresh19", None, None), gold=sure(20)))
    t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])], shop=_shop("DA_Jhin19", None, "DA_Thresh19", None, None), gold=sure(18)))
    prior = t.champion_prior()
    assert prior["DA_Nasus19"] == OWNED_WEIGHT and prior["DA_Jhin19"] == SEEN_WEIGHT
    # The sell panel: every card gone at once, and selling earns gold.
    t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])], shop=_shop(None, None, None, None, None), gold=sure(22)))
    t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])], shop=_shop("DA_Leona19", None, "DA_Thresh19", None, None), gold=sure(22)))
    # A card gone without the gold dropping (misread): not a buy.
    t.update(frame(units=[unit("DA_Vi19", hex=[3, 2])], shop=_shop(None, None, "DA_Thresh19", None, None), gold=sure(22)))
    assert set(t.bought) == {"DA_Nasus19"}
    # The model alone naming a champion surely NAMED_AFTER times (a carousel unit) owns it too.
    vi = {**unit("DA_Vi19", hex=[3, 2]), "champion": _guess("DA_Vi19", 0.9)}
    for _ in range(NAMED_AFTER):
        t.update(frame(units=[vi], gold=sure(22)))
    assert t.champion_prior()["DA_Vi19"] == OWNED_WEIGHT


def test_champion_reader_weighs_my_units_by_the_roster():
    """The prior moves my units' answers, never enemies'; the model's own answer is kept."""
    import numpy as np
    from squire_engine.champions import ChampionReader

    r = ChampionReader.__new__(ChampionReader)
    r.classes = ["A", "B", "C"]
    r.names = {}
    r.certain_at = 0.4
    r.prior, r.prior_other = {"B": 1.0}, 0.1
    row = np.array([0.5, 0.3, 0.2])
    mine = r._answer(row, True)
    assert mine["value"] == "B" and mine["model"] == {"id": "A", "p": 0.5}
    assert r._answer(row, False)["value"] == "A"
    r.prior = None
    assert r._answer(row, True)["value"] == "A"


def test_trait_panel_names_and_locks_my_units(paths):
    """The game's trait panel names a unit the model got wrong (its runner-up fits the panel):
    after PANEL_CONFIRM frames it's shown, sure, and the model's reads no longer move it, unless
    the model alone keeps seeing someone else there surely (units swapped)."""
    from squire_engine.reader import SET_ID
    from squire_engine.tracker import PANEL_CONFIRM
    from squire_engine.traitmath import TraitCheck, TraitMath

    math = TraitMath(paths.data, SET_ID)
    t = Tracker(TraitCheck(math))

    def panel(champs):
        c = math.counts([{"champion": x, "stars": 1} for x in champs])
        return {"status": "ok", "full": False, "traits": [
            {"row": i, "trait": {"value": tid, "certain": True, "name": tid}, "count": n} for i, (tid, n) in enumerate(c.items())]}

    # Jhin read as Renata (as in the owner's third recorded match), Nasus read right.
    jhin = {**unit("DA_Jhin19", hex=[3, 2]), "champion": _guess("DA_RenataGlasc19", 0.5, ("DA_Jhin19", 0.3), ("DA_Thresh19", 0.1))}
    nasus = {**unit("DA_Nasus19", hex=[3, 3]), "champion": _guess("DA_Nasus19", 0.9, ("DA_Leona19", 0.05))}
    real = panel(["DA_Jhin19", "DA_Nasus19"])
    for _ in range(CONFIRM):
        g = t.update(frame(units=[jhin, nasus]))
    assert {u["champion"] for u in g["me"]["board"]} == {"DA_RenataGlasc19", "DA_Nasus19"}
    for _ in range(PANEL_CONFIRM):
        g = t.update(frame(units=[jhin, nasus], traitPanel=real))
    shown = {tuple(u["hex"]): (u["champion"], u["certain"]) for u in g["me"]["board"]}
    assert shown[(3, 2)] == ("DA_Jhin19", True)
    assert g["traitCheck"]["state"] == "match"
    # The model keeps saying Renata (unsurely, before the roster): Jhin stays.
    for _ in range(DOUBT + 1):
        g = t.update(frame(units=[jhin, nasus]))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]}[(3, 2)] == "DA_Jhin19"
    # Swapped for a Thresh the model sees surely: unlocked, Thresh.
    thresh = {**unit("DA_Thresh19", hex=[3, 2]), "champion": _guess("DA_Thresh19", 0.9)}
    for _ in range(CONFIRM):
        g = t.update(frame(units=[thresh, nasus]))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]}[(3, 2)] == "DA_Thresh19"


def test_trait_panel_never_guesses():
    """Two names that fit the panel equally well: the solver names neither."""
    from pathlib import Path
    from squire_engine.traitmath import TraitMath, solve

    math = TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")
    # Jhin and Thresh share Virtuosos (Classical); with only Virtuosos 1 on the panel... nothing
    # fits but a Virtuosos-only champion, so a panel of their own traits is used instead:
    a = math.counts([{"champion": "DA_Jhin19", "stars": 1}])
    units = [{"cands": [("DA_Jhin19", 0.5), ("DA_Thresh19", 0.5)], "stars": 1, "items": []}]
    assert solve(math, units, a, None) == {0: "DA_Jhin19"}  # only Jhin makes Encore
    # Two units, two champions that each fit either spot: a coin flip, so no names.
    two = math.counts([{"champion": "DA_Jhin19", "stars": 1}, {"champion": "DA_Thresh19", "stars": 1}])
    units = [{"cands": [("DA_Jhin19", 0.5), ("DA_Thresh19", 0.5)], "stars": 1, "items": []}] * 2
    assert solve(math, units, two, None) == {}


def test_an_extra_copy_is_named_unverified():
    """A second copy of a champion fits the panel as a copy of anyone on the board: its clear
    favourite (4x, under the 20x a sure name needs) comes back as weak, not as a name."""
    from pathlib import Path
    from squire_engine.traitmath import TraitMath, solve

    math = TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")
    board = [{"champion": "DA_Swain19", "stars": 1}, {"champion": "DA_Galio19", "stars": 1}]
    target = math.counts(board)
    units = [{"cands": [("DA_Swain19", 0.95)], "stars": 1, "items": []},
             {"cands": [("DA_Galio19", 0.95)], "stars": 1, "items": []},
             {"cands": [("DA_Swain19", 0.17), ("DA_Pyke19", 0.08), ("DA_Galio19", 0.03)], "stars": 1, "items": []}]
    weak: dict = {}
    assert solve(math, units, target, None, weak=weak) == {0: "DA_Swain19", 1: "DA_Galio19"}
    assert weak == {2: "DA_Swain19"}

def test_a_buy_names_the_unit_on_my_bench():
    """Bought from the shop, a unit turns up on my bench: it's that champion, whatever the model
    reads (sure and locked), and a unit moved onto the bench long before isn't renamed."""
    t = Tracker(costs={"DA_Jhin19": 4})
    old = {**unit("DA_Vi19", bench=0), "champion": _guess("DA_Vi19", 0.9)}
    for _ in range(BUY_FRAMES_ + 2):
        t.update(frame(units=[old], shop=_shop("DA_Jhin19", None, None, None, None), gold=sure(10)))
    # The buy: the card goes, 4 gold spent, a unit the model calls Renata turns up in square 1.
    new = {**unit("DA_Jhin19", bench=1), "champion": _guess("DA_RenataGlasc19", 0.6, ("DA_Jhin19", 0.2))}
    g = t.update(frame(units=[old, new], shop=_shop(None, None, None, None, None), gold=sure(6)))
    for _ in range(DOUBT + 1):
        g = t.update(frame(units=[old, new], shop=_shop(None, None, None, None, None), gold=sure(6)))
    bench = {u["slot"]: (u["champion"], u["certain"]) for u in g["me"]["bench"]}
    assert bench == {0: ("DA_Vi19", True), 1: ("DA_Jhin19", True)}


def test_trait_panel_finds_a_champion_outside_the_top_guesses():
    """The model sure of the wrong champion (Jhin read as Garen, 0.96, as in the owner's third
    recorded match) and the right one nowhere in its guesses: the panel still names it, when
    only one unit can be the wrong one."""
    from pathlib import Path
    from squire_engine.traitmath import TraitMath, solve_any

    math = TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")
    team = ["DA_Swain19", "DA_Nasus19", "DA_Renekton19", "DA_Jhin19", "DA_Katarina19", "DA_RenataGlasc19", "DA_Samira19"]
    target = {t: n for t, n in math.counts([{"champion": c, "stars": 1} for c in team]).items() if t not in math.per_game}
    units = [{"cands": [("DA_Garen19" if c == "DA_Jhin19" else c, 0.95), ("DA_Zac19", 0.01)], "stars": 1, "items": []} for c in team]
    assert solve_any(math, units, target, None, list(math.champ_traits))[3] == "DA_Jhin19"


def test_locked_units_swapped_by_a_drag_swap_names():
    """Two units the panel named, dragged onto each other's hexes: each now reads as the other
    (unsurely: the locks would hold), and after SWAP_FRAMES frames their names follow them."""
    from squire_engine.tracker import SWAP_FRAMES

    t = Tracker()
    a = {**unit("DA_Ashe19", hex=[3, 1]), "champion": _guess("DA_Ashe19", 0.9)}
    b = {**unit("DA_Syndra19", hex=[3, 2]), "champion": _guess("DA_Syndra19", 0.9)}
    for _ in range(CONFIRM):
        t.update(frame(units=[a, b]))
    t.me.board[(3, 1)].name_now("DA_Ashe19")
    t.me.board[(3, 2)].name_now("DA_Syndra19")
    # Swapped: Syndra at (3, 1), Ashe at (3, 2), read so-so (the locks alone would hold).
    a2 = {**unit("DA_Syndra19", hex=[3, 1]), "champion": _guess("DA_Syndra19", 0.4, ("DA_Ashe19", 0.2))}
    b2 = {**unit("DA_Ashe19", hex=[3, 2]), "champion": _guess("DA_Ashe19", 0.4, ("DA_Syndra19", 0.2))}
    for _ in range(SWAP_FRAMES):
        g = t.update(frame(units=[a2, b2]))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(3, 1): "DA_Syndra19", (3, 2): "DA_Ashe19"}


def test_locked_swap_told_by_every_guess():
    """Swapped units whose top reads are neither name (Thresh read as Leona, the owner's third
    match): the swapped names are SWAP_RATIO times likelier by both units' guesses, so they swap.
    Two look-alikes the model mixes up one way only (Jhin read as Renata) stay as they are."""
    from squire_engine.tracker import SWAP_FRAMES

    def locked(t, names):
        units = [{**unit(c, hex=h), "champion": _guess(c, 0.9)} for h, c in names]
        for _ in range(CONFIRM):
            t.update(frame(units=units))
        for h, c in names:
            t.me.board[tuple(h)].name_now(c)

    t = Tracker()
    locked(t, [([0, 4], "DA_Nasus19"), ([1, 2], "DA_Thresh19")])
    a = {**unit("DA_Leona19", hex=[0, 4]), "champion": _guess("DA_Leona19", 0.3, ("DA_Thresh19", 0.17))}
    b = {**unit("DA_Nasus19", hex=[1, 2]), "champion": _guess("DA_Nasus19", 0.45, ("DA_Leona19", 0.1))}
    for _ in range(SWAP_FRAMES):
        g = t.update(frame(units=[a, b]))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(0, 4): "DA_Thresh19", (1, 2): "DA_Nasus19"}

    t = Tracker()
    locked(t, [([3, 0], "DA_Jhin19"), ([3, 1], "DA_RenataGlasc19")])
    a = {**unit("DA_RenataGlasc19", hex=[3, 0]), "champion": _guess("DA_RenataGlasc19", 0.3, ("DA_Jhin19", 0.1))}
    b = {**unit("DA_RenataGlasc19", hex=[3, 1]), "champion": _guess("DA_RenataGlasc19", 0.6, ("DA_Jhin19", 0.05))}
    for _ in range(SWAP_FRAMES + 3):
        g = t.update(frame(units=[a, b]))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(3, 0): "DA_Jhin19", (3, 1): "DA_RenataGlasc19"}


def test_locked_name_seen_surely_elsewhere_is_released():
    """Nasus and Thresh swapped hexes, the model reading Thresh as Leona (the owner's third match):
    no swap shows, and Nasus would be shown twice. The locked name the model gives under 5% here,
    surely read on another hex, is released; Thresh, gone from his hex, is unclaimed, and the
    released hex (its read gives him 17%) takes his name (_moves). A real second copy, read as
    itself, stays."""
    t = Tracker()
    units = [{**unit(c, hex=h), "champion": _guess(c, 0.9)} for h, c in (([0, 2], "DA_Thresh19"), ([0, 4], "DA_Nasus19"))]
    for _ in range(CONFIRM):
        t.update(frame(units=units))
    t.me.board[(0, 4)].name_now("DA_Nasus19")
    moved = [{**unit("DA_Nasus19", hex=[0, 2]), "champion": _guess("DA_Nasus19", 0.8)},
             {**unit("DA_Leona19", hex=[0, 4]), "champion": _guess("DA_Leona19", 0.3, ("DA_Thresh19", 0.17))}]
    for _ in range(CONFIRM):
        g = t.update(frame(units=moved))
    board = {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]}
    assert board[(0, 2)] == "DA_Nasus19" and board[(0, 4)] in (None, "DA_Thresh19")
    for _ in range(2):
        g = t.update(frame(units=moved))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(0, 2): "DA_Nasus19", (0, 4): "DA_Thresh19"}
    # Two real copies: each reads as itself, nothing is released.
    t = Tracker()
    two = [{**unit("DA_Nasus19", hex=h), "champion": _guess("DA_Nasus19", 0.8)} for h in ([0, 2], [0, 4])]
    for _ in range(CONFIRM):
        t.update(frame(units=two))
    t.me.board[(0, 4)].name_now("DA_Nasus19")
    for _ in range(CONFIRM + 2):
        g = t.update(frame(units=two))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(0, 2): "DA_Nasus19", (0, 4): "DA_Nasus19"}
    # A spare copy on the bench never releases a board unit's name (Jhin read as Renata on the
    # board, a second Jhin on the bench: the owner's third match).
    t = Tracker()
    for _ in range(CONFIRM):
        t.update(frame(units=[{**unit("DA_Jhin19", hex=[3, 0]), "champion": _guess("DA_Jhin19", 0.9)}]))
    t.me.board[(3, 0)].name_now("DA_Jhin19")
    both = [{**unit("DA_RenataGlasc19", hex=[3, 0]), "champion": _guess("DA_RenataGlasc19", 0.45)},
            {**unit("DA_Jhin19", bench=1), "champion": _guess("DA_Jhin19", 0.8)}]
    for _ in range(CONFIRM + 2):
        g = t.update(frame(units=both))
    assert {tuple(u["hex"]): u["champion"] for u in g["me"]["board"]} == {(3, 0): "DA_Jhin19"}


def test_panel_solving_never_stalls():
    """A full board that fits the panel nowhere: the fallback (any unit may be anyone) took 10-33 s
    on 6-10 units (the owner's third match, 6-2), freezing the reads. It gives up after
    SOLVE_BUDGET and names nobody."""
    import random
    import time
    from pathlib import Path

    from squire_engine.traitmath import TraitMath, solve_any

    math = TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")
    champs = list(math.champ_traits)
    rnd = random.Random(1)
    units = [{"cands": [(c, rnd.random() * 0.5) for c in rnd.sample(champs, 8)], "stars": 1, "items": []} for _ in range(10)]
    t = time.perf_counter()
    assert solve_any(math, units, {"DA_Virtuosos19": 5, "DA_Frontman19": 2, "DA_Jazz19": 3}, 5, champs) == {}
    assert time.perf_counter() - t < 2.0


def test_bench_unit_with_a_bar_read_unsurely_shows_as_unknown():
    """A bench unit with a bar the model can't name is still there: shown as unknown ("?"), never
    dropped (only bar-less reads that can't be told leave a square as it was)."""
    t = Tracker()
    shaky = unit("DA_Kobuko19", bench=2)
    shaky["champion"] = {"value": "DA_Kobuko19", "confidence": 0.17, "certain": False}
    for _ in range(UNKNOWN_AFTER):
        g = t.update(frame(units=[unit("DA_Jinx19", hex=[3, 2]), shaky]))
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(2, None)]


def test_name_follows_a_moved_unit():
    """Sona, named surely on the bench, dragged to the board where the model reads her as Ziggs
    (the owner's 0.1.22 match: 10 minutes as Ziggs): her name goes with her. A copy left
    elsewhere (a star-up, or the model names the moved copy itself) carries nothing, and a new
    unit the model gives the gone name nothing at keeps its own read."""
    t = Tracker()
    sona = [{**unit("DA_Sona19", bench=1), "champion": _guess("DA_Sona19", 0.95)}]
    for _ in range(CONFIRM):
        t.update(frame(units=sona))
    t.me.bench[1].name_now("DA_Sona19")
    moved = [{**unit("DA_Ziggs19", hex=[3, 6]), "champion": _guess("DA_Ziggs19", 0.53, ("DA_Jinx19", 0.1), ("DA_Sona19", 0.03))}]
    for _ in range(EXPIRE + CONFIRM + 1):
        g = t.update(frame(units=moved))
    assert [(u["hex"], u["champion"], u["certain"]) for u in g["me"]["board"]] == [([3, 6], "DA_Sona19", True)]
    assert g["me"]["bench"] == []
    # Someone else came: the gone name gets nothing there.
    t = Tracker()
    for _ in range(CONFIRM):
        t.update(frame(units=sona))
    t.me.bench[1].name_now("DA_Sona19")
    other = [{**unit("DA_Ziggs19", hex=[3, 6]), "champion": _guess("DA_Ziggs19", 0.53, ("DA_Jinx19", 0.1))}]
    for _ in range(EXPIRE + CONFIRM + 1):
        g = t.update(frame(units=other))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Ziggs19"]
    # A copy left on the bench: the moved one is named by its own reads only.
    t = Tracker()
    two = [{**unit("DA_Sona19", bench=b), "champion": _guess("DA_Sona19", 0.95)} for b in (1, 2)]
    for _ in range(CONFIRM):
        t.update(frame(units=two))
    one = [two[1], {**unit("DA_Ziggs19", hex=[3, 6]), "champion": _guess("DA_Ziggs19", 0.53, ("DA_Sona19", 0.03))}]
    for _ in range(EXPIRE + CONFIRM + 1):
        g = t.update(frame(units=one))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Ziggs19"]


def _at(key, up=60):
    """A point on the unit standing at key (window fractions), `up` px over its spot (1440p)."""
    from squire_engine.layout import BOARD_ROWS, UNIT_BENCH_PITCH, UNIT_BENCH_X0, UNIT_BENCH_Y

    if key[0] == "bench":
        return UNIT_BENCH_X0 + key[1] * UNIT_BENCH_PITCH, UNIT_BENCH_Y - up / 1440
    y, x0, pitch = BOARD_ROWS[key[1][0]]
    return x0 + key[1][1] * pitch, y - up / 1440


def _drag(a, b, t=0):
    (xa, ya), (xb, yb) = _at(a), _at(b)
    return [{"t": t, "kind": "down", "button": "left", "x": xa, "y": ya}, {"t": t + 300, "kind": "up", "button": "left", "x": xb, "y": yb}]


def test_mouse_moves_carry_names_exactly():
    """A drag from a bench square to a hex (inputs.py): the unit's name goes with it whatever the
    model reads there (the owner's Sona, read as Ziggs on the board); dropped on another unit,
    the two swap; E over a unit sells it (its name isn't left to be claimed)."""
    t = Tracker()
    sona = {**unit("DA_Sona19", bench=1), "champion": _guess("DA_Sona19", 0.95)}
    zeri = {**unit("DA_Zeri19", hex=[3, 6]), "champion": _guess("DA_Zeri19", 0.9)}
    for _ in range(CONFIRM):
        t.update(frame(units=[sona, zeri]))
    t.me.bench[1].name_now("DA_Sona19")
    t.me.board[(3, 6)].name_now("DA_Zeri19")
    # Sona dropped on Zeri's hex: they swap. The model reads Sona as Ziggs and Zeri unsurely.
    after = [{**unit("DA_Ziggs19", hex=[3, 6]), "champion": _guess("DA_Ziggs19", 0.6)},
             {**unit("DA_Zeri19", bench=1), "champion": _guess("DA_Zeri19", 0.3)}]
    g = t.update(frame(units=after, input=_drag(("bench", 1), ("hex", (3, 6)))))
    for _ in range(EXPIRE + 2):
        g = t.update(frame(units=after))
    assert [(u["hex"], u["champion"]) for u in g["me"]["board"]] == [([3, 6], "DA_Sona19")]
    assert [(u["slot"], u["champion"]) for u in g["me"]["bench"]] == [(1, "DA_Zeri19")]
    assert [e[1:] for e in t.input_log] == [("move", ("bench", 1), ("hex", (3, 6)))]
    # E over Zeri on the bench: sold.
    x, y = _at(("bench", 1))
    g = t.update(frame(units=[after[0]], input=[{"t": 1000, "kind": "key", "key": "E", "x": x, "y": y}]))
    assert g["me"]["bench"] == [] and t.input_log[-1][1:] == ("sell", ("bench", 1), "DA_Zeri19")
    assert not t._left
    # A press and release on the same unit (opening its panel) moves nothing.
    g = t.update(frame(units=[after[0]], input=_drag(("hex", (3, 6)), ("hex", (3, 6)))))
    assert len(t.input_log) == 2


def test_input_events_to_client_fractions():
    from squire_engine.inputs import to_client

    win = {"hwnd": 7, "client": {"x": 100, "y": 50, "width": 2560, "height": 1440}}
    ev = [{"t": 1, "kind": "down", "button": "left", "x": 100 + 1280, "y": 50 + 720, "fg": 7},
          {"t": 2, "kind": "key", "key": "E", "x": 5000, "y": 10, "fg": 7},  # outside the window
          {"t": 3, "kind": "key", "key": "D", "x": 200, "y": 200, "fg": 8}]  # another window
    assert to_client(ev, win) == [{"t": 1, "kind": "down", "button": "left", "x": 0.5, "y": 0.5}]


def test_gold_tells_sells_and_star_up_buys():
    """A unit gone while my gold rises by its sell value mid-round was sold: its name isn't
    carried to the next unit the model names. A buy with two 1-star copies already mine makes a
    2-star and lands nowhere: a unit dropped on the bench then isn't named by it."""
    from squire_engine.tracker import sell_value

    assert (sell_value(1, 1), sell_value(1, 2), sell_value(4, 2), sell_value(2, 3)) == (1, 3, 11, 17)
    t = Tracker(costs={"DA_Sona19": 4})
    sona = {**unit("DA_Sona19", bench=1), "champion": _guess("DA_Sona19", 0.95), "stars": sure(1)}
    for _ in range(CONFIRM + 8):
        t.update(frame(units=[sona], gold=sure(10)))
    t.me.bench[1].name_now("DA_Sona19")
    # Sold: gone, 4 gold back. A new unit the model weakly reads (Sona among its guesses).
    new = {**unit("DA_Ziggs19", hex=[3, 6]), "champion": _guess("DA_Ziggs19", 0.53, ("DA_Sona19", 0.05))}
    t.update(frame(units=[], gold=sure(14)))
    for _ in range(EXPIRE + CONFIRM + 1):
        g = t.update(frame(units=[new], gold=sure(14)))
    assert [u["champion"] for u in g["me"]["board"]] == ["DA_Ziggs19"]
    assert [c for _, c in t.sells] == ["DA_Sona19"]
    # Star-up buy: two Sonas on the bench, the third bought; a unit moved to square 5 meanwhile.
    t = Tracker(costs={"DA_Sona19": 4})
    two = [{**unit("DA_Sona19", bench=b), "champion": _guess("DA_Sona19", 0.95), "stars": sure(1)} for b in (0, 1)]
    for _ in range(BUY_FRAMES_ + 2):
        t.update(frame(units=two, shop=_shop("DA_Sona19", None, None, None, None), gold=sure(10)))
    vi = {**unit("DA_Vi19", bench=5), "champion": _guess("DA_Vi19", 0.6)}
    t.update(frame(units=two + [vi], shop=_shop(None, None, None, None, None), gold=sure(6)))
    assert not t.me.bench[5].locked


def test_star_up_names_the_merged_unit():
    """Two named 1-star Sonas gone at once, none left, and a unit the model couldn't name now a
    2-star: the three merged, it's Sona."""
    t = Tracker()
    two = [{**unit("DA_Sona19", bench=b), "champion": _guess("DA_Sona19", 0.95), "stars": sure(1)} for b in (0, 1)]
    odd = {**unit("DA_Ziggs19", hex=[3, 2]), "champion": _guess("DA_Ziggs19", 0.3, ("DA_Sona19", 0.1)), "stars": sure(1)}
    for _ in range(UNKNOWN_AFTER + 2):
        t.update(frame(units=two + [odd]))
    assert not t.me.board[(3, 2)].sure  # shown as an unverified Ziggs
    merged = {**odd, "stars": sure(2)}
    for _ in range(EXPIRE + CONFIRM + 1):
        g = t.update(frame(units=[merged]))
    assert [(u["champion"], u["stars"]) for u in g["me"]["board"]] == [("DA_Sona19", 2)]


def _recap(*champs, complete=True):
    return {"status": "ok", "value": list(champs), "complete": complete,
            "units": [{"value": c, "confidence": 0.95, "certain": True, "best": 0.85} for c in champs]}


def test_combat_recap_names_my_board():
    """The recap after a fight listed Sona and Zeri: in the next planning, my two units the model
    reads as Ziggs (Sona a little) and unsurely as Zeri are Sona and Zeri, locked. Their names
    count as owned. An incomplete list (a scrollbar) or a board that changed names nobody."""
    t = Tracker()
    a = {**unit("DA_Ziggs19", hex=[3, 2]), "champion": _guess("DA_Ziggs19", 0.5, ("DA_Sona19", 0.05))}
    b = {**unit("DA_Zeri19", hex=[3, 4]), "champion": _guess("DA_Zeri19", 0.3, ("DA_Sona19", 0.1))}
    t.update(frame(round_="3-1", units=[a, b]))
    for _ in range(COMBAT_SEEN):
        t.update(frame(round_="3-1", units=[a, b] + FIGHT))
    t.update(frame(round_="3-1", units=FIGHT, recap=_recap("DA_Sona19", "DA_Zeri19")))
    for _ in range(3):
        g = t.update(frame(round_="3-2", units=[a, b]))
    assert {tuple(u["hex"]): (u["champion"], u["certain"]) for u in g["me"]["board"]} == {(3, 2): ("DA_Sona19", True), (3, 4): ("DA_Zeri19", True)}
    assert t.me.board[(3, 2)].locked and "DA_Sona19" in t.champion_prior()
    # A scrollbar: the list may leave units out; nobody is named from it.
    t = Tracker()
    t.update(frame(round_="3-1", units=[a, b]))
    t.update(frame(round_="3-1", units=FIGHT, recap=_recap("DA_Sona19", "DA_Zeri19", complete=False)))
    for _ in range(3):
        g = t.update(frame(round_="3-2", units=[a, b]))
    assert not t.me.board[(3, 2)].locked


def test_combat_recap_remembers_the_opponents_board():
    """The recap's other column names the player I fought and their champions: kept under that
    player (matched to the player list's names, OCR slips and all) until their next recap. A PvE
    round's column ("Opponent") is nobody."""
    t = Tracker()
    t.update(frame(round_="3-2", players={"entries": [
        {"name": sure("Hokage Zach"), "health": sure(70), "level": sure(7)},
        {"name": sure("theVex"), "health": sure(60), "level": sure(6)}], "big": None}))
    opp = {**_recap("DA_Vayne19", "DA_Draven19"), "name": {"value": "Hokage Zach", "confidence": 0.9, "certain": True}}
    t.update(frame(round_="3-2", units=FIGHT, recap={**_recap("DA_Sona19"), "opponent": opp}))
    pve = {**_recap("DA_Kayn19"), "name": {"value": "Opponent", "confidence": 0.95, "certain": True}}
    g = t.update(frame(round_="3-3", units=FIGHT, recap={**_recap("DA_Sona19"), "opponent": pve}))
    seen = {p["name"]: p["seen"] for p in g["opponents"]}
    assert seen["Hokage Zach"] == {"round": "3-2", "champions": ["DA_Vayne19", "DA_Draven19"], "complete": True}
    assert seen["theVex"] is None


def test_a_champions_own_trait_names_the_unit_read_as_it():
    """Dr. Mundo's own trait on the panel, Dr. Mundo shown nowhere on my board, and one unit (a
    locked Kennen, swapped for a bought Dr. Mundo) read as him: that unit is Dr. Mundo, even with
    the rest of the panel unread."""
    from pathlib import Path
    from squire_engine.traitmath import TraitCheck, TraitMath

    t = Tracker(TraitCheck(TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")))
    k = {**unit("DA_Kennen19", hex=[0, 2]), "champion": _guess("DA_Kennen19", 0.9)}
    for _ in range(CONFIRM):
        t.update(frame(units=[k]))
    t.me.board[(0, 2)].name_now("DA_Kennen19")
    m = {**unit("DA_DrMundo19", hex=[0, 2]), "champion": _guess("DA_DrMundo19", 0.4, ("DA_Kennen19", 0.2))}
    panel = {"status": "ok", "full": False, "traits": [
        {"row": 0, "trait": {"value": "DA_DrMundo19_UniqueTrait", "certain": True, "confidence": 0.9}, "count": 1},
        {"row": 1, "trait": {"value": None, "certain": False, "confidence": 0.0, "reason": "read next frame"}, "count": None}]}
    for _ in range(3):
        g = t.update(frame(units=[m], traitPanel=panel))
    assert [(u["champion"], u["certain"]) for u in g["me"]["board"]] == [("DA_DrMundo19", True)]


def test_a_champions_own_trait_names_the_unit_likeliest_to_be_it():
    """Twisted Fate's own trait (Tango) on the panel, and nobody read as him: the unlocked unit
    whose read gives him 20x more than any other's is him."""
    from pathlib import Path
    from squire_engine.traitmath import TraitCheck, TraitMath

    t = Tracker(TraitCheck(TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19")))
    a = {**unit("DA_Jax19", hex=[0, 2]), "champion": _guess("DA_Jax19", 0.2, ("DA_TwistedFate19", 0.12))}
    b = {**unit("DA_Garen19", hex=[0, 4]), "champion": _guess("DA_Garen19", 0.3, ("DA_Jhin19", 0.1))}
    panel = {"status": "ok", "full": False, "traits": [
        {"row": 0, "trait": {"value": "DA_TwistedFate19_UniqueTrait", "certain": True, "confidence": 0.9}, "count": 1}]}
    for _ in range(3):
        g = t.update(frame(units=[a, b], traitPanel=panel))
    assert ("DA_TwistedFate19", True) in [(u["champion"], u["certain"]) for u in g["me"]["board"]]


def test_a_trait_bonus_from_outside_the_board_is_learned():
    """One trait one higher on the panel than my units make, every other trait right, frame
    after frame on a settled board over two rounds: a bonus (an augment, an unseen emblem) for the
    rest of the match; then it's no difference, and the panel solver takes it off what my units
    must make. Within one round it's not learned (a unit's bar unseen for a while looks the same)."""
    from pathlib import Path
    from squire_engine.traitmath import BONUS_FRAMES, TraitCheck, TraitMath

    check = TraitCheck(TraitMath(Path(__file__).resolve().parents[2] / "data", "set-19"))
    board = [{"champion": "DA_Elise19", "stars": 1, "items": []}, {"champion": "DA_Shyvana19", "stars": 1, "items": []}]

    def panel(spark):
        rows = [("DA_IonicSpark19", spark), ("DA_Frontman19", 2)]
        return {"traits": [{"trait": {"value": t, "certain": True, "name": t}, "count": n} for t, n in rows]}

    for _ in range(2 * BONUS_FRAMES):
        assert check.update(board, panel(3), settled=True, round_="2-1")["diffs"]
    assert not check.bonus  # one round only
    check.update(board, panel(2), settled=True, round_="2-2")  # agrees once: starts over
    for _ in range(BONUS_FRAMES - 1):
        check.update(board, panel(3), settled=True, round_="5-5")
    for _ in range(3):
        check.update(board, panel(3), settled=False, round_="5-6")  # an unsettled board teaches nothing
    assert not check.bonus
    check.update(board, panel(3), settled=True, round_="5-6")
    assert check.bonus == {"DA_IonicSpark19": 1}
    assert check.update(board, panel(3), round_="5-6")["diffs"] == []
    assert check.target({"DA_IonicSpark19": 3, "DA_Frontman19": 2}) == {"DA_IonicSpark19": 2, "DA_Frontman19": 2}
    # The panel back at what my units make, as long: the bonus was wrong, and goes.
    for _ in range(BONUS_FRAMES):
        check.update(board, panel(2), round_="6-1")
    assert not check.bonus
    check.reset()
    assert not check.bonus


def test_an_offered_augment_tells_look_alikes_apart():
    """Gold Destiny and Gold Destiny+ share one picture: the tile is read "A or B", unsure. If
    only one of them was on a choice screen this match, the tile is that one, sure."""
    t = Tracker()
    tile = {"value": "DA_GoldDestiny", "confidence": 0.6, "certain": False, "name": "Gold Destiny or Gold Destiny+",
            "alternative": "Gold Destiny+", "twins": ["DA_GoldDestinyPlus"]}
    cards = [{"value": "DA_GoldDestinyPlus"}, {"value": "DA_Kingslayer"}, {"value": None}]
    t.update(frame("2-1", 20, choice=sure(True, cards=cards)), now=0)
    mine = [unit("DA_Jhin19", bench=0)]
    g = t.update(frame("2-2", 20, units=mine, augments={"augments": [tile]}), now=1)
    assert [(a["id"], a["certain"]) for a in g["me"]["augments"]] == [("DA_GoldDestinyPlus", True)]
    # Not offered (or both offered): still unsure.
    t.reset()
    g = t.update(frame("2-1", 20, units=mine, augments={"augments": [tile]}), now=0)
    assert [(a["id"], a["certain"]) for a in g["me"]["augments"]] == [("DA_GoldDestiny", False)]
