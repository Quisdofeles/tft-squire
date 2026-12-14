"""The game as it's been seen so far: phase, players, and my board, bench, augments and shop.

The readers answer for one frame; this keeps what they saw across frames and decides when a
frame may change it, so the page shows a steady picture that still follows every move:

- Phase: planning starts when the round number changes. Combat starts when units show it, never
  from the timer (the game speeds it up, slows it down and restarts it: it's only shown): in a
  PvP round any enemy bar on screen next to my units (nobody else's units are on my screen in
  planning); in a PvE round a minion on my half, or two of my units off it (or my only one: a
  single unit off it beside others on their hexes is being dragged).
  COMBAT_SEEN frames in a row are needed (one odd bar colour isn't combat). Carousel rounds (1-1
  and every x-4 from stage 2) are "carousel"; a "Choose One" overlay is "choice".
- My board: only in planning, while my units are on screen. My bench: in planning AND combat;
  combat hides the bench's health bars, so there each square is read by the champion model at its
  usual bar spot (units.probe_bench). Every hex and bench square has a slot: a champion shows after
  CONFIRM sure reads in a row, is replaced by another confirmed the same way, and leaves after
  EXPIRE accepted frames in a row with nothing there. A unit whose reads keep naming someone else
  (DOUBT frames in a row) shows as unknown rather than staying wrong, and a unit that's there but
  never read surely shows as unknown too, until the model names it the same way WEAK_CONFIRM
  frames in a row (then it shows, unverified). Items on a unit and augments update one by one: a sure
  read replaces, an unsure one is kept as unverified.
- Players: names, health and level from the player list. Ranked never shows my own name while my
  board is on screen: a name seen only while I scout someone in planning is mine (stray text
  like "50 0% 0%" is never a name).
  Other players' boards aren't tracked (for now).
- Minions: enemies in a PvE round (stage 1, every x-7, all of Tocker's Trials), counted.

Never fed with anything but pixels read from the game; user data never comes here.
"""

from __future__ import annotations

from typing import TYPE_CHECKING

import difflib
from dataclasses import dataclass, field

from .players import name_key

#: Sure reads of the same champion in a row before it's shown.
CONFIRM = 2
#: Accepted frames in a row with a slot empty before its unit leaves.
EXPIRE = 3
#: Frames in a row a shown unit is read as someone else before it shows as unknown.
DOUBT = 8
#: Frames in a row a unit is there without a sure read before it shows as unknown.
UNKNOWN_AFTER = 4
#: A unit the model names the same way this many frames in a row, never surely but at WEAK_FLOOR
#: or more, shows as that champion, unverified (Illaoi with items read 0.22 in the owner's 2-2).
WEAK_CONFIRM = 6
WEAK_FLOOR = 0.15
#: Star level changes after this many sure reads in a row agree.
STAR_CONFIRM = 2
#: Frames in a row with combat signs before combat starts.
COMBAT_SEEN = 2
#: Names whose keys are at least this alike are one player (OCR slips: "l3gendary" / "13gendary").
SAME_NAME = 0.75
#: Players in a game.
PLAYERS = 8
#: Ranked: frames a name must be seen away from my board (and never on it) to be mine.
MY_NAME_AWAY = 3


def plausible_name(name: str) -> bool:
    """A player's name, not stray text read off something else in the list's strip ("50 0% 0%"):
    two letters or more (any script), no percent signs."""
    return "%" not in name and sum(c.isalpha() for c in name) >= 2


def round_type(r: str | None, mode: str) -> str | None:
    if not r:
        return None
    stage, _, n = r.partition("-")
    if mode == "tockers":
        return "pve"
    if r == "1-1" or (n == "4" and stage != "1"):
        return "carousel"
    if stage == "1" or n == "7":
        return "pve"
    if r in ("2-1", "3-2", "4-2"):
        return "augment"
    return "pvp"


def _mark(read: dict, keep: dict | None) -> dict:
    """One item / augment spot: a sure read replaces; an unsure one keeps a sure value that was
    there, else it's shown as unverified (with the look-alikes it could be, if any)."""
    if read.get("certain") and read.get("value"):
        return {"id": read["value"], "certain": True, "label": None}
    if keep is not None and keep["certain"]:
        return keep
    # label: the reader's own words for an unsure look-alike ("Trade Sector or Trade Sector+").
    label = read.get("name") if read.get("alternative") else None
    return {"id": read.get("value"), "certain": False, "label": label}


if TYPE_CHECKING:
    from .traitmath import TraitCheck


@dataclass
class Slot:
    champion: str | None = None
    #: A unit stands here (confirmed or not): shown as unknown while `champion` is None.
    present: bool = False
    #: The champion was confirmed by sure reads (else by WEAK_CONFIRM unsure ones: unverified).
    sure: bool = False
    weak: str | None = None
    weak_count: int = 0
    stars: int | None = None
    items: list[dict] = field(default_factory=list)
    candidate: str | None = None
    count: int = 0
    doubt: int = 0
    unsure: int = 0
    star_candidate: int | None = None
    star_count: int = 0
    missing: int = 0
    fewer: int = 0

    def observe(self, unit: dict) -> None:
        self.missing = 0
        champ = unit.get("champion") or {}
        cid, sure = champ.get("value"), bool(champ.get("certain") and champ.get("value"))
        if sure:
            self.unsure = 0
            self.weak, self.weak_count = None, 0
            if cid == self.champion:
                self.candidate, self.count, self.sure = None, 0, True
            else:
                self.count = self.count + 1 if cid == self.candidate else 1
                self.candidate = cid
                if self.count >= CONFIRM:
                    changed = self.champion is not None
                    self.champion, self.present, self.sure = cid, True, True
                    self.candidate, self.count, self.doubt = None, 0, 0
                    self.star_candidate, self.star_count = None, 0
                    if changed:
                        self.stars, self.items = None, []
        else:
            self.candidate, self.count = None, 0
            self.unsure += 1
            if cid and (champ.get("confidence") or 0) >= WEAK_FLOOR:
                self.weak_count = self.weak_count + 1 if cid == self.weak else 1
                self.weak = cid
            else:
                self.weak, self.weak_count = None, 0
            if not self.present and self.unsure >= UNKNOWN_AFTER:
                self.present = True  # something stands here that the model can't name
            if self.champion is None and self.weak is not None and self.weak_count >= WEAK_CONFIRM:
                # Never sure, but always the same answer: show it, unverified.
                self.champion, self.present, self.sure = self.weak, True, False
                self.doubt = 0
        if self.champion is not None:
            # A shown unit the reads keep calling someone else: it's probably wrong.
            self.doubt = 0 if cid == self.champion else self.doubt + 1
            if self.doubt >= DOUBT:
                self.champion, self.stars, self.items, self.doubt, self.sure = None, None, [], 0, False
        if not self.present:
            return
        stars = unit.get("stars") or {}
        if stars.get("certain") and stars.get("value"):
            if stars["value"] == self.star_candidate:
                self.star_count += 1
            else:
                self.star_candidate, self.star_count = stars["value"], 1
            if self.star_count >= STAR_CONFIRM or self.stars is None:
                self.stars = stars["value"]
        if "items" in unit:  # the bench read without bars has no items
            reads = unit["items"] or []
            if len(reads) < len(self.items) and self.fewer < 1:
                self.fewer += 1  # one frame with fewer items (a unit landing, an icon covered)
                return
            self.fewer = 0
            self.items = [_mark(r, self.items[i] if i < len(self.items) else None) for i, r in enumerate(reads)]

    def empty(self) -> None:
        """An accepted frame with nothing here."""
        self.candidate, self.count, self.unsure = None, 0, 0
        self.weak, self.weak_count = None, 0
        if not self.present:
            return
        self.missing += 1
        if self.missing >= EXPIRE:
            self.champion, self.present, self.stars, self.items, self.sure = None, False, None, [], False
            self.missing = self.doubt = 0


@dataclass
class Player:
    key: str
    names: dict[str, float] = field(default_factory=dict)  # raw read -> summed confidence
    me: bool = False
    team: str | None = None
    health: int | None = None
    level: int | None = None
    order: int = 99
    #: Frames this name was listed while my board was on screen in planning (so it isn't me) /
    #: anywhere else.
    home: int = 0
    away: int = 0
    board: dict[tuple[int, int], Slot] = field(default_factory=dict)
    bench: dict[int, Slot] = field(default_factory=dict)
    augments: list[dict] = field(default_factory=list)

    @property
    def name(self) -> str | None:
        return max(self.names, key=self.names.get) if self.names else None

    def to_json(self) -> dict:
        def units(slots, where):
            out = []
            for k, s in sorted(slots.items()):
                if s.present:
                    out.append({where: list(k) if isinstance(k, tuple) else k, "champion": s.champion, "certain": s.sure, "stars": s.stars or 1, "items": s.items})
            return out

        out = {
            "key": self.key,
            "name": self.name,
            "me": self.me,
            "team": self.team,
            "health": self.health,
            "level": self.level,
            "alive": self.health is None or self.health > 0,
            "order": self.order,
        }
        if self.me:
            out.update(board=units(self.board, "hex"), bench=units(self.bench, "slot"), augments=self.augments)
        return out


class Tracker:
    def __init__(self, traits: "TraitCheck | None" = None) -> None:
        #: Our board's traits against the game's trait panel (traitmath.py); None without data.
        self.traits = traits
        self.reset()

    def reset(self) -> None:
        self.mode: str | None = None
        self.round: str | None = None
        self.planning = True
        self.combat_seen = 0
        self.phase = "unknown"
        self.players: dict[str, Player] = {}
        self.me = Player("me", me=True)
        self.on_screen = False
        self.shop: list = []
        self.minions = 0
        self.frames = 0
        self.trait_check: dict | None = None
        if self.traits is not None:
            self.traits.reset()

    # ---- players ---------------------------------------------------------------------------
    def _player(self, name: str, conf: float, me: bool = False) -> Player | None:
        key = name_key(name)
        if len(key) < 2:
            return None
        if self.me.names and not me:
            mine = name_key(self.me.name or "")
            if mine and difflib.SequenceMatcher(None, key, mine).ratio() >= SAME_NAME:
                self.me.names[name] = self.me.names.get(name, 0.0) + conf
                return self.me
        best, score = None, 0.0
        for p in self.players.values():
            s = difflib.SequenceMatcher(None, key, p.key).ratio()
            if s > score:
                best, score = p, s
        if best is None or score < SAME_NAME:
            # Ranked lists 7 others plus, away from my board, me (until my name is known).
            room = PLAYERS - (1 if self.me.names else 0)
            if not me and len(self.players) >= room:
                return None  # a misread
            best = self.players.setdefault(key, Player(key))
        best.names[name] = best.names.get(name, 0.0) + conf
        return best

    def _read_list(self, reads: dict, home: bool, away: bool) -> dict | None:
        """Updates players from the list; returns the big entry. home: my board is on screen in
        planning (every name listed is someone else's); away: someone else's board is (scouting
        in planning: my own name is listed)."""
        players = reads.get("players") or {}
        for i, e in enumerate(players.get("entries") or []):
            n = e.get("name") or {}
            if not n.get("value") or not n.get("certain") or not plausible_name(n["value"]):
                continue
            if e.get("me") and self.mode == "doubleup":
                # Double Up draws my own name in gold: it joins me.
                p = self._player(n["value"], n["confidence"], me=True)
                if p is not None and p is not self.me:
                    self._merge_me(p)
                    p = self.me
            else:
                p = self._player(n["value"], n["confidence"])
            if p is None:
                continue
            if p is not self.me:
                if home:
                    p.home += 1
                elif away:
                    p.away += 1
            p.order = i
            h, lv = e.get("health") or {}, e.get("level") or {}
            if h.get("certain"):
                p.health = h["value"]
            if lv.get("certain"):
                p.level = lv["value"]
            if e.get("team"):
                p.team = e["team"]
        if not self.me.names:
            self._find_my_name()
        return players.get("big")

    def _find_my_name(self) -> None:
        """Ranked: my name is the one never listed while my board is on screen (there I'm the big
        entry, with no name), only while I scout someone in planning."""
        if sum(1 for p in self.players.values() if p.home > 0) < 5:
            return  # my board hasn't been seen with the list yet
        cands = [p for p in self.players.values() if p.home == 0 and p.away >= MY_NAME_AWAY]
        if len(cands) == 1:
            self._merge_me(cands[0])

    def _merge_me(self, p: Player) -> None:
        for raw, c in p.names.items():
            self.me.names[raw] = self.me.names.get(raw, 0.0) + c
        self.me.team = p.team or self.me.team
        self.players.pop(p.key, None)

    # ---- phase -----------------------------------------------------------------------------
    def _update_phase(self, reads: dict, units: list[dict]) -> None:
        rnd = reads.get("round") or {}
        r = rnd.get("value") if rnd.get("certain") else None
        if r and r != self.round:
            if self.round and r < self.round and r.startswith("1-"):
                self.reset_board_memory()
            self.round, self.planning, self.combat_seen = r, True, 0
            self.minions = 0
        kind = round_type(self.round, self.mode or "ranked")
        bars = [u for u in units if not u.get("probe")]
        mine = [u for u in bars if u["side"] == "mine"]
        enemies = [u for u in bars if u["side"] == "enemy"]
        if self.planning and mine:
            if kind == "pve":
                # A minion on my half, or my units off it. One unit off it alone isn't a fight
                # while others stand on their hexes: that's a unit being dragged (it hangs above
                # the board), and a false combat would freeze the board for the rest of planning.
                away = sum(1 for u in mine if u.get("zone") == "board" and not u.get("hex"))
                home = sum(1 for u in mine if u.get("hex"))
                sign = any(u.get("hex") for u in enemies) or away >= 2 or (away == 1 and home == 0)
            else:
                sign = bool(enemies)
            self.combat_seen = self.combat_seen + 1 if sign else 0
            if self.combat_seen >= COMBAT_SEEN:
                self.planning = False
        if kind == "carousel":
            self.phase = "carousel"
        elif (reads.get("choice") or {}).get("value"):
            self.phase = "choice"
        elif self.round is None:
            self.phase = "unknown"
        else:
            self.phase = "planning" if self.planning else "combat"

    def reset_board_memory(self) -> None:
        """A new game started (the round went back to stage 1)."""
        mode = self.mode
        self.reset()
        self.mode = mode

    # ---- my board --------------------------------------------------------------------------
    def probe_slots(self) -> set[int]:
        """Bench squares the reader should also read without bars: all in combat (it hides the
        bench's bars), else the ones with a unit (its bar goes a moment before combat is told)."""
        if self.phase == "combat":
            return set(range(9))
        if self.phase == "planning":
            return {k for k, s in self.me.bench.items() if s.present}
        return set()

    def _observe(self, units: list[dict], board: bool) -> None:
        board_seen: set[tuple[int, int]] = set()
        bench_seen: set[int] = set()
        unsure: set[int] = set()
        for u in units:
            if u["side"] != "mine":
                continue
            if u.get("hex"):
                if not board:
                    continue
                k = (u["hex"][0], u["hex"][1])
                board_seen.add(k)
                self.me.board.setdefault(k, Slot()).observe(u)
            elif u.get("benchSlot") is not None:
                k2 = u["benchSlot"]
                if u.get("probe"):
                    if u.get("empty"):
                        continue  # nothing there: counts as empty below
                    if not (u.get("champion") or {}).get("certain"):
                        unsure.add(k2)  # can't tell: leave the square as it is
                        continue
                bench_seen.add(k2)
                self.me.bench.setdefault(k2, Slot()).observe(u)
        if board:
            for k, s in self.me.board.items():
                if k not in board_seen:
                    s.empty()
        for k2, s in self.me.bench.items():
            if k2 not in bench_seen and k2 not in unsure:
                s.empty()

    def _augments(self, reads: dict) -> None:
        tiles = (reads.get("augments") or {}).get("augments") or []
        old = self.me.augments
        new = [_mark(t, old[i] if i < len(old) else None) for i, t in enumerate(tiles)]
        # Augments never leave: one covered this frame keeps its old read.
        self.me.augments = new + old[len(new):]

    def update(self, reads: dict, now: float | None = None) -> dict:
        """`now` is accepted for callers' symmetry; nothing here depends on the clock."""
        self.frames += 1
        if reads.get("hud", {}).get("value") is False or (reads.get("frame") or {}).get("black"):
            return self.to_json()
        self.mode = reads.get("mode") or self.mode
        units = reads.get("units") or []
        self._update_phase(reads, units)
        kind = round_type(self.round, self.mode or "ranked")
        # My units on screen (bars in my colour, anywhere: in a fight they leave my half): my board
        # is the one shown, or my fight is.
        mine = [u for u in units if u["side"] == "mine" and not u.get("probe")]
        on_screen = self.phase in ("planning", "combat") and (self.mode == "tockers" or bool(mine))
        self.on_screen = on_screen
        planning = self.phase == "planning"
        big = self._read_list(reads, home=on_screen and planning, away=planning and not on_screen)
        # My health and level only in planning on my own board: in an away combat the big entry
        # is the host.
        if on_screen and self.phase == "planning":
            h = (big or {}).get("health") or {}
            if h.get("certain"):
                self.me.health = h["value"]
            lv, rh = reads.get("level") or {}, reads.get("health") or {}
            if lv.get("certain"):
                self.me.level = lv["value"]
            if rh.get("certain"):
                self.me.health = rh["value"]
        if kind == "pve" and self.phase == "planning":
            n = sum(1 for u in units if u["side"] == "enemy")
            if n:
                self.minions = n
        if on_screen:
            # The board only in planning (units move in combat; a frame that already shows a sign
            # of combat is left out too); the bench in both.
            self._observe(units, board=self.phase == "planning" and self.combat_seen == 0)
        if on_screen and self.phase == "planning":
            self._augments(reads)
            # The trait panel is mine while my board is on screen (a scouted player's otherwise).
            if self.traits is not None and reads.get("traitPanel"):
                board = self.me.to_json().get("board") or []
                self.trait_check = self.traits.update(board, reads["traitPanel"])
        slots = (reads.get("shop") or {}).get("slots") or []
        if self.phase in ("planning", "combat") and (reads.get("calibration") or {}).get("panel") and slots:
            if all(s.get("certain") or s.get("value") is None for s in slots):
                self.shop = [s.get("value") for s in slots]
        return self.to_json()

    def to_json(self) -> dict:
        others = sorted(self.players.values(), key=lambda p: p.order)
        if any(p.home for p in others):
            others = [p for p in others if p.home]  # never listed on my board's view: me, or a misread
        return {
            "mode": self.mode,
            "round": self.round,
            "roundType": round_type(self.round, self.mode or "ranked"),
            "phase": self.phase,
            "onScreen": self.on_screen,
            "me": self.me.to_json(),
            "opponents": [p.to_json() for p in others],
            "shop": self.shop,
            "minions": self.minions,
            "traitCheck": self.trait_check,
        }
