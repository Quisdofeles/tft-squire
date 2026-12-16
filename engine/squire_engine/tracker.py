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
- The game's trait panel as referee: in planning, when the panel is read completely and surely
  and every unit on my board was seen, the names that make exactly the panel's traits are worked
  out from each unit's top guesses (traitmath.solve). A name that clearly wins there, PANEL_CONFIRM
  frames in a row, is shown as sure and locked: the model's reads no longer change it, unless the
  model alone keeps seeing another champion there surely (UNLOCK_P, CONFIRM frames: units swapped).
- Buys name bench units: a unit that turns up on my bench within BUY_FRAMES frames of a buy is
  that champion (sure, locked like a panel name; a buy that made a 2-star brings no new unit).
- Roster (what I own, for naming my units; champions.py weighs my units' reads by it): champions
  I bought (a shop card goes empty while the other cards stay and my gold drops by its cost),
  champions the model alone named at NAMED_P+ NAMED_AFTER times (carousel, orbs, augments), and,
  weighed less, champions seen in my shop. Cleared with the match.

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
#: Planning: frames in a row a bench square may be read without a bar (the model alone) before
#: it counts as empty. In planning every bench unit has a bar; it only goes a moment before combat
#: is told. An empty square read as Katarina 0.24-0.45 on one arena (the owner's third match) and
#: kept a locked Garen there for two minutes.
PROBE_PLANNING = 6
#: Names whose keys are at least this alike are one player (OCR slips: "l3gendary" / "13gendary").
SAME_NAME = 0.75
#: Players in a game.
PLAYERS = 8
#: Ranked: frames a name must be seen away from my board (and never on it) to be mine.
MY_NAME_AWAY = 3
#: The roster's weights on my units' reads (champions.py): owned (bought or named), seen in my
#: shop, any other. Picked on the owner's recorded matches: the right champion went from 82% to
#: 89% (game 3) and 87% to 94% (game 1) of trait-checked units, model unchanged.
OWNED_WEIGHT, SEEN_WEIGHT, OTHER_WEIGHT = 1.0, 0.3, 0.1
#: Frames in a row the trait panel must give a unit the same name before it's locked.
PANEL_CONFIRM = 2
#: A locked unit is unlocked when the model reads another champion there at least UNLOCK_P surely
#: while giving the locked one under KEEP_P, CONFIRM frames in a row (two units swapped by a drag;
#: a unit the model merely confuses still gets some chance of being itself).
UNLOCK_P = 0.5
KEEP_P = 0.05
#: Frames in a row two locked units must read as each other before their names swap.
SWAP_FRAMES = 2
#: ... or when the two names swapped are this much likelier than as they are, by every guess the
#: model gives for both units (a champion missing from a unit's guesses counts as SWAP_FLOOR): the
#: owner's third match kept Thresh named Nasus after they swapped hexes, the model reading Thresh
#: as Leona (0.3) and Thresh (0.17), never Nasus.
SWAP_RATIO = 20.0
SWAP_FLOOR = 1e-3
#: Frames apart a buy and a unit turning up on my bench may be to name it.
BUY_FRAMES = 3
#: Grabbing a unit (inputs.py): the press lands on its body, from GRAB_BELOW px under its spot's
#: centre to GRAB_ABOVE px over it (1440p), at most half a pitch sideways.
GRAB_ABOVE = 160
GRAB_BELOW = 40
#: Dropping: the spot under the dragged unit (the cursor plus the grab's offset), within this
#: share of a pitch / of a row's height.
DROP_REACH = 0.6
#: A release at least this far down the window is on the shop: a sell (1440p: the shop's top).
SHOP_TOP = 1180 / 1440
#: A surely named champion gone from my board and bench is "unclaimed" this many frames (~10 s):
#: a unit newly named by the model, or unknown, in that time may be it, moved (see _moves).
MOVE_FRAMES = 25
#: ...if the model gives the unclaimed name at least this there (else someone else came: a buy,
#: a carousel pick)...
CARRY_P = 0.02
#: ...and isn't this sure of its own answer, nor this many times surer of it than of the
#: unclaimed name (a sure Briar at 0.76 gave a gone Neeko 0.02: 38x; the moved Sona, 0.025 under a
#: Ziggs at 0.29: 12x).
CARRY_OVER = 0.8
CARRY_RATIO = 20.0
#: Reads of the model alone (before the roster) at NAMED_P or more that make a champion owned
#: (bench probes never count: they read whatever is in an empty square). At 3 reads of 0.4 a whole
#: match's stray reads made 29 champions "owned" in the owner's third recorded match.
NAMED_AFTER = 4
NAMED_P = 0.7
#: A gold rise in a round and a unit gone within this many frames of each other, the rise equal to
#: that unit's sell value: it was sold (its name isn't unclaimed for _moves).
#: A champion's own trait on the panel and nobody read as it (_unique_names): the unit whose read
#: gives it at least UNIQUE_P, UNIQUE_MARGIN times more than any other unlocked unit's, is it.
UNIQUE_P = 0.02
UNIQUE_MARGIN = 20
SELL_FRAMES = 6
#: The combat recap (recap.py) names my board's units in the planning after it for this many
#: frames, while my units stand on the hexes they stood on when planning began.
RECAP_FRAMES = 60
#: A recap row the reader couldn't name but that looks like a portrait (not a summon's mask): the
#: list's champions may be incomplete.
RECAP_UNSURE = 0.55
#: Recap champions join every board unit's guesses in the trait panel solver at this.
RECAP_GUESS = 0.005
#: The recap's heading over a PvE round's other column.
PVE_NAME = "opponent"


def sell_value(cost: int, stars: int) -> int:
    """What a unit sells for: 1-star its cost; 2- and 3-star their copies' worth, one gold less
    from 2-cost up."""
    worth = cost * 3 ** (stars - 1)
    return worth - 1 if stars > 1 and cost > 1 else worth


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
    #: Named by the game's trait panel: the model's reads don't change it (see PANEL_CONFIRM).
    locked: bool = False
    unlock: int = 0
    panel_candidate: str | None = None
    panel_count: int = 0
    #: Frames in a row this locked name was seen surely elsewhere and hardly here (_swaps).
    dup: int = 0
    #: This name came with a moved unit (_moves): if the reads take it away, it's not moved on.
    carried: bool = False
    #: Moved by a drag the mouse showed (inputs.py): its name is known, not inferred.
    moved: bool = False

    def lock(self, cid: str) -> None:
        """The trait panel named this unit (once): PANEL_CONFIRM times in a row locks it."""
        self.panel_count = self.panel_count + 1 if cid == self.panel_candidate else 1
        self.panel_candidate = cid
        if self.panel_count >= PANEL_CONFIRM:
            self.champion, self.present, self.sure, self.locked = cid, True, True, True
            self.candidate, self.count, self.doubt, self.unlock = None, 0, 0, 0
            self.weak, self.weak_count = None, 0

    def release(self) -> None:
        """The locked name was wrong: back to unknown, for the panel or the model to name."""
        self.locked, self.unlock, self.panel_candidate, self.panel_count, self.dup = False, 0, None, 0, 0
        self.champion, self.sure, self.candidate, self.count, self.doubt = None, False, None, 0, 0
        self.carried = self.moved = False
        self.weak, self.weak_count = None, 0

    def name_now(self, cid: str) -> None:
        """Named for sure from outside the model (a buy): shown and locked at once."""
        self.panel_candidate, self.panel_count = cid, PANEL_CONFIRM - 1
        self.lock(cid)

    def observe(self, unit: dict) -> None:
        self.missing = 0
        champ = unit.get("champion") or {}
        cid, sure = champ.get("value"), bool(champ.get("certain") and champ.get("value"))
        if self.locked:
            model = champ.get("model") or {}
            if cid == self.champion:
                keep = champ.get("confidence") or 0.0
            else:
                keep = next((a["p"] for a in champ.get("alternatives") or [] if a["id"] == self.champion), 0.0)
            # A name that came with a moved unit is only overruled by a very sure read: the model
            # was weak there (that's why the name was carried).
            if model.get("id") and model["id"] != self.champion and (model.get("p") or 0) >= (CARRY_OVER if self.carried else UNLOCK_P) and keep < KEEP_P:
                self.unlock += 1
            else:
                self.unlock = 0
            if self.unlock >= CONFIRM:
                # Someone else stands here now: back to the model's reads.
                self.locked, self.unlock, self.panel_candidate, self.panel_count = False, 0, None, 0
                self.champion, self.sure, self.stars, self.items = model["id"], True, None, []
            cid, sure = self.champion, True  # the model's read doesn't move a locked name
        elif self.moved and cid != self.champion and (champ.get("confidence") or 0) < CARRY_OVER:
            cid, sure = self.champion, True  # moved by the mouse: only a very sure read replaces it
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
        if self.champion is not None and not self.locked:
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
            self.locked, self.unlock, self.panel_candidate, self.panel_count = False, 0, None, 0
            self.carried = self.moved = False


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
    #: Their units' champions from the last combat recap that showed them (recap.py: the opponent's
    #: column): {"round", "champions", "complete"}; kept until the next one.
    seen: dict | None = None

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
        else:
            out["seen"] = self.seen
        return out


class Tracker:
    def __init__(self, traits: "TraitCheck | None" = None, costs: dict[str, int] | None = None) -> None:
        #: Our board's traits against the game's trait panel (traitmath.py); None without data.
        self.traits = traits
        #: Champion id -> shop cost (champions.json), for telling a buy; None = no buys told.
        self.costs = costs or {}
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
        #: Every augment offered on a choice screen this match (choice.py's card names).
        self.offered: set[str] = set()
        self.minions = 0
        self.frames = 0
        #: The roster: champion id -> how it's known.
        self.bought: dict[str, int] = {}
        self.named: dict[str, int] = {}
        self.seen: set[str] = set()
        self._shop_prev: list | None = None
        self._gold_prev: int | None = None
        #: Gold rises within a round not yet matched to a sold unit: (frame, gold).
        self._rises: list[tuple[int, int]] = []
        self._gold_round: str | None = None
        self._round_at = 0
        #: Sells told by gold: (frame, champion), for checks and tests.
        self.sells: list[tuple[int, str]] = []
        #: Buys and bench arrivals not yet paired: (frame, champion) / (frame, bench square).
        self._buys: list[tuple[int, str]] = []
        self._arrivals: list[tuple[int, int]] = []
        self._bench_prev: set[int] = set()
        #: Bench square -> planning frames in a row it was read without a bar (PROBE_PLANNING).
        self._probe_only: dict[int, int] = {}
        self._solved: dict = {}
        #: The last completely read trait panel and where my units stood then (_panel_memory).
        self._panel_last: tuple | None = None
        #: A press on a unit not yet released (inputs.py): (spot, grab offset in px).
        self._grab: tuple | None = None
        #: Moves and sells told by the mouse, for checks and tests.
        self.input_log: list[tuple] = []
        self._swap_count: dict = {}
        #: Surely named units just gone / spots just (re)named by the model (_moves).
        self._left: list[dict] = []
        self._fresh: dict[tuple, int] = {}
        #: The last combat recap: {"frame", "champions", "complete", "hexes"} (_recap).
        self.recap: dict | None = None
        #: Champions a recap showed fighting for me: owned for sure.
        self.fought: set[str] = set()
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
            self.offered |= {c["value"] for c in reads["choice"].get("cards") or [] if c.get("value")}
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

    def _names(self) -> dict[tuple, "Slot"]:
        return {("hex", k): s for k, s in self.me.board.items()} | {("bench", k): s for k, s in self.me.bench.items()}

    def _observe(self, units: list[dict], board: bool) -> None:
        was = {k: (s.champion if s.present else None, (s.sure or s.locked) and not s.carried, s.locked, s.stars) for k, s in self._names().items()}
        board_seen: set[tuple[int, int]] = set()
        bench_seen: set[int] = set()
        unsure: set[int] = set()
        if self.phase != "planning":
            self._probe_only.clear()  # combat hides every bench bar: the model is all there is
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
                        self._probe_only.pop(k2, None)
                        continue  # nothing there: counts as empty below
                    if self.phase == "planning":
                        self._probe_only[k2] = self._probe_only.get(k2, 0) + 1
                        if self._probe_only[k2] > PROBE_PLANNING:
                            continue  # no bar for this long in planning: empty, whatever the model says
                    if not (u.get("champion") or {}).get("certain"):
                        unsure.add(k2)  # can't tell: leave the square as it is
                        continue
                else:
                    self._probe_only.pop(k2, None)
                bench_seen.add(k2)
                self.me.bench.setdefault(k2, Slot()).observe(u)
        if board:
            for k, s in self.me.board.items():
                if k not in board_seen:
                    s.empty()
        for k2, s in self.me.bench.items():
            if k2 not in bench_seen and k2 not in unsure:
                s.empty()
        self._swaps(units, board)
        self._moves(units, board, was)
        # A unit turning up on a bench square that was empty (for naming it from a buy).
        for k2 in bench_seen - self._bench_prev - unsure:
            if not self.me.bench[k2].locked:
                self._arrivals.append((self.frames, k2))
        self._bench_prev = bench_seen | (unsure & self._bench_prev)

    def _moves(self, units: list[dict], board: bool, was: dict) -> None:
        """Names follow units that move. A surely named champion gone from my board and bench is
        unclaimed for MOVE_FRAMES frames (only when no copy of it is left: else it's a star-up, a
        sell, or a copy the model names itself); a spot the model named anew (or that shows an unknown
        unit) in that time, whose read gives the unclaimed name CARRY_P+ and its own answer
        under CARRY_OVER, gets it (locked if it was). Dragged units float over other hexes and
        dropping one on another swaps them: the owner's Sona, named surely, was swapped onto
        Zeri's corner hex, where the model read her as Ziggs for 10 minutes. A name shown again
        anywhere is claimed."""
        now = self.frames
        names = self._names()
        shown: dict[str, int] = {}
        for sl in names.values():
            if sl.present and sl.champion:
                shown[sl.champion] = shown.get(sl.champion, 0) + 1
        before: dict[str, int] = {}
        lost: dict[str, list] = {}
        for k, (cid, named, locked, stars) in was.items():
            sl = names.get(k)
            if sl is not None and sl.present and sl.champion != cid and not sl.locked:
                self._fresh[k] = now  # newly here, or renamed by the model
            if not cid:
                continue
            before[cid] = before.get(cid, 0) + 1
            if named and (sl is None or not sl.present or sl.champion != cid):
                lost.setdefault(cid, []).append({"frame": now, "champion": cid, "locked": locked, "stars": stars, "key": k})
            if sl is not None and sl.carried and (not sl.present or sl.champion != cid):
                sl.carried = False
        for k, sl in names.items():
            if k not in was and sl.present and not sl.locked:
                self._fresh[k] = now  # newly here
        for cid, ds in lost.items():
            if shown.get(cid, 0) == 0 and before.get(cid, 0) == 1:
                self._left.append({**ds[0], "had": 1})
            elif shown.get(cid, 0) == 0 and len(ds) == 2 and before.get(cid, 0) == 2 and ds[0]["stars"] == ds[1]["stars"] and (ds[0]["stars"] or 1) < 3:
                # Two copies gone at once and none left: merged with a third the model couldn't
                # name, now a star higher (only a spot read surely at that level takes it).
                self._left.append({**ds[0], "had": 1, "stars": (ds[0]["stars"] or 1) + 1, "starup": True})
        self._match_sells()
            # Copies left (or two gone at once): merged into a star-up, sold, or the model names
            # the moved copy itself; a guess between copies would be worse.
        # Shown again as often as before it went (named anew somewhere, maybe before its old spot
        # counted as empty): claimed. Of one name, only as many as are still missing stay.
        keep = []
        for d in reversed(self._left):
            missing = d["had"] - shown.get(d["champion"], 0) - sum(1 for e in keep if e["champion"] == d["champion"])
            if now - d["frame"] <= MOVE_FRAMES and missing > 0:
                keep.append(d)
        self._left = keep[::-1]
        self._fresh = {k: f for k, f in self._fresh.items() if now - f <= MOVE_FRAMES}
        if not self._left:
            return
        reads: dict[tuple, dict] = {}
        for u in units:
            if u.get("side") != "mine" or u.get("probe"):
                continue  # a bench square read without its bar is too weak to take a name
            if u.get("hex") and board:
                reads[("hex", tuple(u["hex"]))] = u
            elif u.get("benchSlot") is not None:
                reads[("bench", u["benchSlot"])] = u

        def p(ch: dict, cid: str) -> float:
            if ch.get("value") == cid:
                return ch.get("confidence") or 0.0
            return next((a["p"] for a in ch.get("alternatives") or [] if a.get("id") == cid), 0.0)

        cands = []
        for k, u in reads.items():
            sl = names.get(k)
            if sl is None or not sl.present or sl.locked:
                continue
            open_ = sl.champion is None or k in self._fresh
            if not open_ and sl.sure:
                continue
            ch = u.get("champion") or {}
            if ch.get("certain") and (ch.get("confidence") or 0) >= CARRY_OVER:
                continue
            st = u.get("stars") or {}
            for n, d in enumerate(self._left):
                if d["champion"] == sl.champion or d["key"] == k:
                    continue
                if d["stars"] and st.get("certain") and st.get("value") and st["value"] != d["stars"]:
                    continue
                if d.get("starup") and not (st.get("certain") and st.get("value") == d["stars"]):
                    continue
                if not open_ and not d.get("starup"):
                    continue  # an unverified unit only takes a star-up's name
                q = p(ch, d["champion"])
                if q >= CARRY_P and (ch.get("confidence") or 0) <= CARRY_RATIO * q:
                    cands.append((q, k, n))
        used_k, used_d = set(), set()
        for q, k, n in sorted(cands, key=lambda c: -c[0]):
            if k in used_k or n in used_d:
                continue
            used_k.add(k)
            used_d.add(n)
            d, sl = self._left[n], names[k]
            sl.name_now(d["champion"])
            if not d["locked"]:
                sl.locked, sl.panel_candidate, sl.panel_count = False, None, 0
            sl.stars = sl.stars or d["stars"]
            sl.carried = True
            self._fresh.pop(k, None)
        self._left = [d for n, d in enumerate(self._left) if n not in used_d]

    def _match_sells(self) -> None:
        """A gone unit whose sell value my gold just rose by was sold: not unclaimed."""
        now = self.frames
        self._rises = [r for r in self._rises if now - r[0] <= SELL_FRAMES]
        keep = []
        for d in self._left:
            cost = self.costs.get(d["champion"], 0)
            values = [sell_value(cost, d["stars"])] if d["stars"] else [sell_value(cost, s) for s in (1, 2, 3)]
            hit = next((r for r in self._rises if cost and r[1] in values and abs(d["frame"] - r[0]) <= SELL_FRAMES), None)
            if hit is not None:
                self._rises.remove(hit)
                self.sells.append((now, d["champion"]))
                continue
            keep.append(d)
        self._left = keep

    def _swaps(self, units: list[dict], board: bool) -> None:
        """Two locked units dragged onto each other's spots: each now reads as the other (the
        model's top answer, or by SWAP_RATIO), SWAP_FRAMES frames in a row: their names swap. (The panel can't tell:
        it counts champions, not places; the owner's Double Up game showed Ashe and Syndra
        swapped for minutes.)"""
        seen: dict[tuple, dict] = {}
        for u in units:
            if u["side"] != "mine" or u.get("probe"):
                continue
            ch = u.get("champion") or {}
            if u.get("hex") and board:
                seen[("hex", tuple(u["hex"]))] = ch
            elif u.get("benchSlot") is not None:
                seen[("bench", u["benchSlot"])] = ch
        slots = {k: (self.me.board if k[0] == "hex" else self.me.bench).get(k[1]) for k in seen}
        locked = {k: s for k, s in slots.items() if s is not None and s.locked and s.champion}

        def p(ch: dict, cid: str) -> float:
            if ch.get("value") == cid:
                return max(ch.get("confidence") or 0.0, SWAP_FLOOR)
            return max(next((a["p"] for a in ch.get("alternatives") or [] if a.get("id") == cid), 0.0), SWAP_FLOOR)

        pairs = set()
        for a, sa in locked.items():
            for b, sb in locked.items():
                if not (a < b and sa.champion != sb.champion):
                    continue
                ra, rb = seen[a], seen[b]
                tops = (ra.get("model") or {}).get("id") == sb.champion and (rb.get("model") or {}).get("id") == sa.champion
                ratio = p(ra, sb.champion) * p(rb, sa.champion) / (p(ra, sa.champion) * p(rb, sb.champion))
                if tops or ratio >= SWAP_RATIO:
                    pairs.add((a, b))
        # A locked name on my board the model gives under KEEP_P here while that champion is
        # surely read on another hex, CONFIRM frames in a row: released (Nasus and Thresh swapped
        # hexes in the owner's third match; the model read Thresh as Leona, so the swap above
        # never showed, and Nasus was shown twice). The board only: a spare copy on the bench is
        # normal (one there released a rightly locked Jhin the model reads as Renata).
        sure_at = {k: ch.get("value") for k, ch in seen.items() if k[0] == "hex" and ch.get("certain") and ch.get("value")}
        for k, sl in locked.items():
            if k[0] == "hex" and any(c == sl.champion and k2 != k for k2, c in sure_at.items()) and p(seen[k], sl.champion) < KEEP_P:
                sl.dup += 1
            else:
                sl.dup = 0
        self._swap_count = {p: self._swap_count.get(p, 0) + 1 for p in pairs}
        for (a, b), n in list(self._swap_count.items()):
            if n >= SWAP_FRAMES:
                sa, sb = locked[a], locked[b]
                sa.champion, sb.champion = sb.champion, sa.champion
                sa.stars, sb.stars = sb.stars, sa.stars
                sa.items, sb.items = sb.items, sa.items
                sa.dup = sb.dup = 0
                del self._swap_count[(a, b)]
        for sl in locked.values():
            if sl.locked and sl.dup >= CONFIRM:
                sl.release()

    def _augments(self, reads: dict) -> None:
        tiles = (reads.get("augments") or {}).get("augments") or []
        tiles = [self._offered_one(t) for t in tiles]
        old = self.me.augments
        new = [_mark(t, old[i] if i < len(old) else None) for i, t in enumerate(tiles)]
        # Augments never leave: one covered this frame keeps its old read.
        self.me.augments = new + old[len(new):]

    def _offered_one(self, tile: dict) -> dict:
        """A look-alike augment icon ("Gold Destiny or Gold Destiny+": one picture) of which only
        one was offered on a choice screen this match is that one, sure."""
        twins = tile.get("twins") or []
        if not twins or not tile.get("value"):
            return tile
        hit = [a for a in [tile["value"], *twins] if a in self.offered]
        if len(hit) != 1:
            return tile
        return {**tile, "value": hit[0], "certain": True, "alternative": None, "name": None, "twins": []}

    # ---- the mouse and hotkeys (inputs.py) --------------------------------------------------
    @staticmethod
    def _spots():
        """Every spot of mine: (key, centre x, y in 1440p px, pitch px, row gap px)."""
        from .layout import BOARD_COLS, BOARD_ROWS, UNIT_BENCH_PITCH, UNIT_BENCH_SLOTS, UNIT_BENCH_X0, UNIT_BENCH_Y

        out = []
        for r, (y, x0, pitch) in enumerate(BOARD_ROWS):
            gap = (BOARD_ROWS[min(r + 1, 3)][0] - BOARD_ROWS[max(r - 1, 0)][0]) / (2 if 0 < r < 3 else 1) * 1440
            for c in range(BOARD_COLS):
                out.append((("hex", (r, c)), (x0 + c * pitch) * 2560, y * 1440, pitch * 2560, gap))
        for b in range(UNIT_BENCH_SLOTS):
            out.append((("bench", b), (UNIT_BENCH_X0 + b * UNIT_BENCH_PITCH) * 2560, UNIT_BENCH_Y * 1440, UNIT_BENCH_PITCH * 2560, 100.0))
        return out

    def _grabbed(self, x: float, y: float):
        """The unit of mine a press at (x, y) (window fractions) lands on, and the offset."""
        px_, py = x * 2560, y * 1440
        names = self._names()
        best = None
        for key, cx, cy, pitch, _ in self._spots():
            sl = names.get(key)
            if sl is None or not sl.present:
                continue
            dx, above = abs(px_ - cx), cy - py
            if dx > pitch / 2 or not -GRAB_BELOW <= above <= GRAB_ABOVE:
                continue
            score = dx + abs(above - 60) / 2
            if best is None or score < best[0]:
                best = (score, key, above)
        return (best[1], best[2]) if best else None

    def _dropped(self, x: float, y: float, above: float):
        px_, py = x * 2560, y * 1440 + above
        best = None
        for key, cx, cy, pitch, gap in self._spots():
            dx, dy = abs(px_ - cx), abs(py - cy)
            if dx > DROP_REACH * pitch or dy > DROP_REACH * gap:
                continue
            score = dx / pitch + dy / gap
            if best is None or score < best[0]:
                best = (score, key)
        return best[1] if best else None

    def _inputs(self, events: list[dict]) -> None:
        """Moves and sells told by the mouse and E: the unit's slot (its name, stars and items)
        goes with it, swapping with whoever stood there; a sold unit is gone, its name not
        unclaimed (_moves). Board units only move in planning."""
        for e in sorted(events, key=lambda e: e.get("t", 0)):
            kind = e.get("kind")
            if kind == "down" and e.get("button") == "left":
                self._grab = self._grabbed(e["x"], e["y"])
            elif kind == "up" and e.get("button") == "left":
                grab, self._grab = self._grab, None
                if grab is None:
                    continue
                src, above = grab
                if e["y"] >= SHOP_TOP:
                    self._sell(src)
                    continue
                dst = self._dropped(e["x"], e["y"], above)
                if dst is None or dst == src:
                    continue
                if self.phase != "planning" and "hex" in (src[0], dst[0]):
                    continue  # the board is fixed in combat
                self._move(src, dst)
            elif kind == "key" and e.get("key") == "E":
                g = self._grabbed(e["x"], e["y"])
                if g is not None:
                    self._sell(g[0])

    def _slots_of(self, key: tuple) -> dict:
        return self.me.board if key[0] == "hex" else self.me.bench

    def _move(self, src: tuple, dst: tuple) -> None:
        a, b = self._slots_of(src), self._slots_of(dst)
        sa, sb = a.pop(src[1], None), b.pop(dst[1], None)
        # The model was weak where a unit landed often enough (that's why its name moves with
        # it): only a very sure read overrules a moved name (Slot.carried).
        if sa is not None:
            b[dst[1]] = sa
            sa.missing, sa.carried, sa.moved = 0, bool(sa.champion), bool(sa.champion)
        if sb is not None and sb.present:
            a[src[1]] = sb  # dropped on a unit: they swap
            sb.missing, sb.carried, sb.moved = 0, bool(sb.champion), bool(sb.champion)
        self.input_log.append((self.frames, "move", src, dst))

    def _sell(self, key: tuple) -> None:
        sl = self._slots_of(key).pop(key[1], None)
        if sl is not None:
            self.input_log.append((self.frames, "sell", key, sl.champion))

    def _panel_memory(self, units: list[dict], panel: dict) -> dict:
        """Rows not read this frame (the text model's budget ran out: the arena's effects showing
        through the panel change its pixels, so rows are read again and again; 42% of planning
        frames had one in the owner's 0.1.22 matches) are taken from the last complete read while
        my units stand where they stood then and every row read now agrees with it: the panel
        only changes when the board does."""
        rows = panel.get("traits") or []
        hexes = frozenset(tuple(u["hex"]) for u in units if u["side"] == "mine" and u.get("hex") and not u.get("probe"))
        pending = [i for i, r in enumerate(rows) if r["trait"].get("reason") == "read next frame"]
        if not pending:
            if rows and all(r["trait"].get("certain") and r.get("count") is not None for r in rows):
                self._panel_last = (hexes, panel)
            return panel
        last = self._panel_last
        if last is None or last[0] != hexes:
            return panel
        old = last[1].get("traits") or []
        if len(old) != len(rows) or bool(last[1].get("full")) != bool(panel.get("full")):
            return panel
        for i, r in enumerate(rows):
            if i not in pending and (r["trait"].get("value") != old[i]["trait"].get("value") or r.get("count") != old[i].get("count")):
                return panel  # the panel changed
        if panel.get("full") and panel.get("hidden") is not None and panel.get("hidden") != last[1].get("hidden"):
            return panel
        return {**panel, "traits": [old[i] if i in pending else r for i, r in enumerate(rows)], "hidden": panel.get("hidden", last[1].get("hidden"))}

    def _unique_names(self, units: list[dict], panel: dict) -> None:
        """A champion's own trait on the panel (one champion has it: Dr. Mundo's, Nunu's...) means
        that champion stands on my board. Not shown there, and exactly one unit of my board read as
        it (the model's top answer): that unit is it, locked like a panel name (2 frames), whatever
        name it had. The rest of the panel needn't be read: one sure row is enough (the owner's
        first match kept a locked Kennen 26 s on a hex the model read as Dr. Mundo, Dr. Mundo's
        trait on a panel with 5 hidden rows that the solver couldn't settle)."""
        math_ = self.traits.math
        if not hasattr(self, "_owners"):
            have: dict[str, list[str]] = {}
            for c, ts in math_.champ_traits.items():
                for t in ts:
                    have.setdefault(t, []).append(c)
            self._owners = {t: cs[0] for t, cs in have.items() if len(cs) == 1 and t not in math_.per_game}
        shown = {s.champion for s in self.me.board.values() if s.present and s.champion}
        mine = [u for u in units if u["side"] == "mine" and u.get("hex") and not u.get("probe")]
        taken: set[tuple] = set()  # one unit can't be two champions' (each lock needs 2 frames)
        for r in panel.get("traits") or []:
            t = r["trait"]
            champ = self._owners.get(t.get("value")) if t.get("certain") and (r.get("count") or 0) >= 1 else None
            if champ is None or champ in shown:
                continue
            reads_it = [u for u in mine if ((u.get("champion") or {}).get("model") or {}).get("id") == champ or (u.get("champion") or {}).get("value") == champ]
            pick = reads_it[0] if len(reads_it) == 1 else None
            if not reads_it:
                # Nobody's top answer: the unlocked unit whose read gives it clearly the most (the
                # owner's first match: Twisted Fate's Tango on the panel for minutes, Twisted Fate
                # never the model's answer), or the one unknown unit when every other is locked.
                def p_of(u):
                    ch = u.get("champion") or {}
                    if ch.get("value") == champ:
                        return ch.get("confidence") or 0.0
                    return next((a["p"] for a in ch.get("alternatives") or [] if a["id"] == champ), 0.0)

                slots = {tuple(u["hex"]): self.me.board.get(tuple(u["hex"])) for u in mine}
                free = sorted(((p_of(u), i) for i, u in enumerate(mine) if not (slots[tuple(u["hex"])] and slots[tuple(u["hex"])].locked)), reverse=True)
                unknown = [u for u in mine if not (slots[tuple(u["hex"])] and slots[tuple(u["hex"])].champion)]
                if free and free[0][0] >= UNIQUE_P and (len(free) == 1 or free[0][0] >= UNIQUE_MARGIN * max(free[1][0], 1e-3)):
                    pick = mine[free[0][1]]
                elif len(unknown) == 1 and all(sl is not None and sl.locked for k, sl in slots.items() if k != tuple(unknown[0]["hex"])):
                    pick = unknown[0]
            if pick is not None and tuple(pick["hex"]) not in taken:
                taken.add(tuple(pick["hex"]))
                self.me.board.setdefault(tuple(pick["hex"]), Slot()).lock(champ)
                self.named[champ] = max(self.named.get(champ, 0), NAMED_AFTER)

    def _panel_names(self, units: list[dict], panel: dict) -> None:
        """The game's trait panel names my board's units (see the top of this file)."""
        import time

        from .traitmath import SOLVE_BUDGET, _OutOfTime, panel_target, solve, solve_any

        math_ = self.traits.math
        got = panel_target(panel, math_.per_game)
        if got is None:
            return
        target, hidden = got
        target = self.traits.target(target)  # a bonus from outside the board isn't my units'
        mine = [u for u in units if u["side"] == "mine" and u.get("hex") and not u.get("probe")]
        # Every unit my board has must be in this frame (a missed bar would make it unsolvable,
        # or worse, solved wrong).
        shown = {k for k, s in self.me.board.items() if s.present}
        if not mine or {tuple(u["hex"]) for u in mine} != shown | {tuple(u["hex"]) for u in mine}:
            return
        if len({tuple(u["hex"]) for u in mine}) != len(mine):
            return
        cands, loose = [], []
        for u in mine:
            ch = u.get("champion") or {}
            if not ch.get("value"):
                return
            cs = [(ch["value"], ch.get("confidence") or 0.0)] + [(a["id"], a["p"]) for a in ch.get("alternatives") or []]
            cs = cs[:8] + [(c, RECAP_GUESS) for c in self._recap_champions() if c not in {x for x, _ in cs[:8]}]
            slot = self.me.board.get(tuple(u["hex"]))
            items = [i["value"] for i in u.get("items") or [] if i.get("certain") and i.get("value")]
            stars = (u.get("stars") or {}).get("value") or 1
            if slot is not None and slot.locked and slot.champion:
                # Already named: fixed, unless nothing fits then (below).
                loose.append({"cands": [(slot.champion, 1.0)] + [c for c in cs if c[0] != slot.champion], "stars": stars, "items": items})
                cs = [(slot.champion, 1.0)]
            else:
                loose.append({"cands": cs, "stars": stars, "items": items})
            cands.append({"cands": cs, "stars": stars, "items": items})
        # The same board and panel as a recent frame: the same answer (the fallback costs ~50 ms).
        key = (tuple(sorted(target.items())), hidden,
               tuple((tuple(u["hex"]), tuple(c for c, _ in x["cands"][:8]), x["stars"], tuple(x["items"])) for u, x in zip(mine, cands)))
        named, weak = self._solved.get(key) or (None, {})
        if named is None:
            weak = {}
            named = solve_any(math_, cands, target, hidden, list(math_.champ_traits), weak)
            if not named and loose != cands:
                # The locked names can't make the panel: one of them is stale (Kennen swapped for
                # a bought Dr. Mundo that the model reads at 0.4: Kennen stayed 26 s in the owner's
                # first match, Dr. Mundo's own trait on the panel all along). Solved again with
                # locked units free, each keeping its name at full weight: changed only when the
                # panel leaves one answer.
                try:
                    named = solve(math_, loose, target, hidden, deadline=time.perf_counter() + SOLVE_BUDGET)
                except _OutOfTime:
                    named = {}
            if len(self._solved) > 64:
                self._solved.clear()
            self._solved[key] = (named, weak)
        for i, cid in named.items():
            k = tuple(mine[i]["hex"])
            self.me.board.setdefault(k, Slot()).lock(cid)
            self.named[cid] = max(self.named.get(cid, 0), NAMED_AFTER)
        if named:
            # The panel fits, but leaves a unit between a few names (an extra copy of a champion
            # on my board fits as any of them; the owner's fifth match, 5-1: a second Swain read
            # at 0.17): its clear favourite is shown, unverified, instead of "?".
            for i, cid in weak.items():
                slot = self.me.board.get(tuple(mine[i]["hex"]))
                if slot is not None and slot.present and (slot.champion is None or (slot.champion == cid and not slot.sure)):
                    slot.champion, slot.sure, slot.doubt = cid, False, 0  # kept while the panel says so

    # ---- the combat recap (recap.py) ---------------------------------------------------------
    def _see_recap(self, reads: dict) -> None:
        rc = reads.get("recap") or {}
        rows = rc.get("units") or []
        if not rows:
            return
        champs = [u["value"] for u in rows if u.get("value")]
        complete = bool(rc.get("complete")) and all((u.get("best") or 0) < RECAP_UNSURE for u in rows if not u.get("value"))
        self.fought.update(champs)
        self._see_opponent(rc.get("opponent"))
        last = self.recap
        # The rows slide in one by one: the fullest read of one showing counts.
        if last is not None and self.frames - last["frame"] <= 3 and len(champs) < len(last["champions"]):
            last["frame"] = self.frames
            return
        self.recap = {"frame": self.frames, "champions": champs, "complete": complete, "hexes": None}

    def _see_opponent(self, opp: dict | None) -> None:
        """The recap's other column: the player I fought and their champions that fought."""
        if not opp or not opp.get("units"):
            return
        n = opp.get("name") or {}
        if not n.get("certain") or not plausible_name(n["value"]) or name_key(n["value"]) == PVE_NAME:
            return
        p = self._player(n["value"], n["confidence"])
        if p is None or p is self.me:
            return
        champs = [u["value"] for u in opp["units"] if u.get("value")]
        complete = bool(opp.get("complete")) and all((u.get("best") or 0) < RECAP_UNSURE for u in opp["units"] if not u.get("value"))
        old = p.seen
        if old is not None and old["round"] == self.round and len(champs) < len(old["champions"]):
            return  # the rows slide in: the fullest read of one showing counts
        p.seen = {"round": self.round, "champions": champs, "complete": complete}

    def _recap_champions(self) -> list[str]:
        rc = self.recap
        return rc["champions"] if rc is not None and self.frames - rc["frame"] <= RECAP_FRAMES else []

    def _recap_names(self, units: list[dict]) -> None:
        """The recap listed the champions that fought (one per unit of my board, when complete):
        in the planning after it, while my units stand where they stood when it began, my board's
        units are named from it by the likeliest assignment (recap.assign). A locked name stays
        unless the recap leaves no room for it."""
        from .recap import assign

        rc = self.recap
        if rc is None or not rc["complete"] or self.frames - rc["frame"] > RECAP_FRAMES:
            return
        mine = [u for u in units if u["side"] == "mine" and u.get("hex") and not u.get("probe")]
        hexes = frozenset(tuple(u["hex"]) for u in mine)
        if rc["hexes"] is None:
            rc["hexes"] = hexes
        if hexes != rc["hexes"] or len(mine) != len(hexes) or len(mine) != len(rc["champions"]):
            return
        shown = {k for k, s in self.me.board.items() if s.present}
        if not shown <= hexes:
            return  # a unit of mine not seen this frame
        cands = []
        for u in mine:
            ch = u.get("champion") or {}
            cs = [(ch["value"], ch.get("confidence") or 0.0)] if ch.get("value") else []
            cs += [(a["id"], a["p"]) for a in ch.get("alternatives") or []]
            slot = self.me.board.get(tuple(u["hex"]))
            if slot is not None and slot.locked and slot.champion:
                cs = [(slot.champion, 1.0)] + [c for c in cs if c[0] != slot.champion]
            cands.append(cs)
        key = (tuple(rc["champions"]), tuple((tuple(u["hex"]), tuple((c, round(p, 2)) for c, p in cs[:8])) for u, cs in zip(mine, cands)))
        named = self._solved.get(key)
        if named is None:
            named = assign(cands, rc["champions"])
            self._solved[key] = named
        for i, cid in named.items():
            self.me.board.setdefault(tuple(mine[i]["hex"]), Slot()).lock(cid)
            self.named[cid] = max(self.named.get(cid, 0), NAMED_AFTER)

    # ---- roster ----------------------------------------------------------------------------
    def champion_prior(self) -> dict[str, float] | None:
        """Weights for my units' reads (champions.py), or None before anything is known."""
        owned = set(self.bought) | self.fought | {c for c, n in self.named.items() if n >= NAMED_AFTER}
        if not owned and not self.seen:
            return None
        prior = {c: SEEN_WEIGHT for c in self.seen}
        prior.update({c: OWNED_WEIGHT for c in owned})
        return prior

    def _roster(self, reads: dict) -> None:
        slots = (reads.get("shop") or {}).get("slots") or []
        gold = reads.get("gold") or {}
        g = gold.get("value") if gold.get("certain") else None
        if (reads.get("calibration") or {}).get("panel") and len(slots) == 5:
            cur = []
            for s in slots:
                if s.get("certain") and s.get("value"):
                    cur.append(s["value"])
                    self.seen.add(s["value"])
                elif s.get("empty") and s.get("value") is None and (s.get("confidence") or 0) >= 0.9:
                    cur.append("")
                else:
                    cur.append(None)  # unread: can't tell
            prev = self._shop_prev
            if prev is not None:
                gone = [i for i in range(5) if prev[i] and cur[i] == ""]
                steady = all(cur[i] == prev[i] or cur[i] is None or prev[i] is None for i in range(5) if i not in gone)
                if gone and len(gone) <= 2 and steady and g is not None and self._gold_prev is not None:
                    # Buying costs exactly the card's cost (the "Sell for" panel empties every
                    # card at once, and selling earns gold: neither looks like this).
                    cost = sum(self.costs.get(prev[i], 0) for i in gone)
                    if cost > 0 and self._gold_prev - g == cost:
                        for i in gone:
                            self.bought[prev[i]] = self.bought.get(prev[i], 0) + 1
                            # With two 1-star copies already mine, the buy makes a 2-star at once
                            # and lands nowhere: nothing to name (a unit dropped on the bench just
                            # then would take the name).
                            copies = sum(1 for sl in self._names().values() if sl.present and sl.champion == prev[i] and (sl.stars or 1) == 1)
                            if copies < 2:
                                self._buys.append((self.frames, prev[i]))
            self._shop_prev = cur
        if g is not None:
            # Gold rising within a round (not the income at its start): a sell, a loot orb, an
            # augment's payout. _match_sells pairs it with a unit gone.
            if self.round != self._gold_round:
                self._gold_round, self._round_at = self.round, self.frames
            elif self._gold_prev is not None and g > self._gold_prev and self.frames - self._round_at > SELL_FRAMES:
                self._rises.append((self.frames, g - self._gold_prev))
            self._gold_prev = g
        self._match_sells()
        self._pair_buys()
        for u in reads.get("units") or []:
            if u.get("side") != "mine" or u.get("probe"):
                continue
            m = (u.get("champion") or {}).get("model") or {}
            if m.get("id") and (m.get("p") or 0) >= NAMED_P:
                self.named[m["id"]] = self.named.get(m["id"], 0) + 1

    def _pair_buys(self) -> None:
        """Each buy names the unit that turned up on my bench closest to it (one each, in order)."""
        now = self.frames
        self._buys = [b for b in self._buys if now - b[0] <= BUY_FRAMES]
        self._arrivals = [a for a in self._arrivals if now - a[0] <= BUY_FRAMES]
        while self._buys and self._arrivals:
            (fb, cid), (fa, slot) = self._buys[0], self._arrivals[0]
            if fa < fb - 1:
                self._arrivals.pop(0)  # turned up before the buy: someone moved there
                continue
            if fa - fb > BUY_FRAMES:
                break
            self._buys.pop(0)
            self._arrivals.pop(0)
            self.me.bench.setdefault(slot, Slot()).name_now(cid)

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
        self._see_recap(reads)
        if reads.get("input") and self.phase in ("planning", "combat"):
            self._inputs(reads["input"])
        if on_screen:
            # The board only in planning (units move in combat; a frame that already shows a sign
            # of combat is left out too); the bench in both.
            self._observe(units, board=self.phase == "planning" and self.combat_seen == 0)
        if on_screen and self.phase == "planning":
            self._augments(reads)
            if self.combat_seen == 0:
                self._recap_names(units)
            # The trait panel is mine while my board is on screen (a scouted player's otherwise).
            if self.traits is not None and reads.get("traitPanel"):
                panel = self._panel_memory(units, reads["traitPanel"])
                if self.combat_seen == 0:
                    self._unique_names(units, panel)
                    self._panel_names(units, panel)
                board = self.me.to_json().get("board") or []
                seen = {tuple(u["hex"]) for u in units if u["side"] == "mine" and u.get("hex") and not u.get("probe")}
                shown = {k: s for k, s in self.me.board.items() if s.present}
                settled = self.combat_seen == 0 and set(shown) == seen and all(s.champion and s.sure for s in shown.values())
                self.trait_check = self.traits.update(board, panel, settled, self.round)
        slots = (reads.get("shop") or {}).get("slots") or []
        if self.phase in ("planning", "combat") and (reads.get("calibration") or {}).get("panel") and slots:
            # A sure card or a sure empty slot replaces; an unread one (a tooltip over it) keeps
            # what was there.
            prev = self.shop if len(self.shop) == len(slots) else [None] * len(slots)
            self.shop = [s.get("value") if s.get("certain") else None if s.get("empty") else prev[i] for i, s in enumerate(slots)]
        if self.phase in ("planning", "combat"):
            self._roster(reads)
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
