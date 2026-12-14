"""The game as it's been seen so far: phase, players, and every board that's been looked at.

The readers answer for one frame; this keeps what they saw across frames and decides when a
frame may change it, so the page shows a steady picture instead of every frame's guesses:

- Phase (from the top bar, the bottom panel and the units): planning starts when the round
  number changes; the timer counts down to 0, and the first time it jumps UP within a round,
  planning is over (a ~4 s move-in, then combat). Carousel rounds (1-1 and every x-4) are
  "carousel"; the bottom panel hidden outside them = an overlay ("choice": an augment or item
  choice). If the timer is missed, enemy bars where they never stand in planning mean combat.
- Whose board is on screen: my units (green bars, my team's colour in Double Up) on the near
  half or bench = mine. Otherwise (ranked) the big entry in the player list is the board's owner:
  the one known player whose small entry is missing.
- Units: only in planning, only for the board on screen. Every board hex and bench square has a
  slot. A champion is confirmed after CONFIRM matching sure reads (then it stays), replaced only
  by another champion confirmed the same way, and cleared after EXPIRE accepted frames in a row
  with nothing there. Unsure reads never change a confirmed unit.
- Minions: enemies in a PvE round (stage 1, every x-7, all of Tocker's Trials) aren't champions:
  they're counted as "minion" and never attributed to a player.

Never fed with anything but pixels read from the game; user data never comes here.
"""

from __future__ import annotations

import difflib
import time
from dataclasses import dataclass, field

from .players import name_key

#: Sure reads of the same champion in a slot before it's shown.
CONFIRM = 3
#: Accepted frames in a row with an empty slot before its unit is cleared (2 frames a second: 3 s).
EXPIRE = 6
#: Star level changes after this many sure reads in a row agree.
STAR_CONFIRM = 2
#: Names whose keys are at least this alike are one player (OCR slips: "l3gendary" / "13gendary").
SAME_NAME = 0.75
#: Players in a game.
PLAYERS = 8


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


@dataclass
class Slot:
    champion: str | None = None
    stars: int | None = None
    items: list[str] = field(default_factory=list)
    candidate: str | None = None
    count: int = 0
    star_candidate: int | None = None
    star_count: int = 0
    missing: int = 0
    seen_at: float = 0.0

    def observe(self, unit: dict, now: float) -> None:
        self.missing = 0
        champ = unit.get("champion") or {}
        if champ.get("certain") and champ.get("value"):
            cid = champ["value"]
            if cid == self.champion:
                self.candidate, self.count = None, 0
            elif cid == self.candidate:
                self.count += 1
            else:
                self.candidate, self.count = cid, 1
            if self.candidate is not None and self.count >= CONFIRM:
                self.champion, self.stars, self.items = self.candidate, None, []
                self.candidate, self.count = None, 0
                self.star_candidate, self.star_count = None, 0
        if self.champion is None:
            return
        self.seen_at = now
        stars = unit.get("stars") or {}
        if stars.get("certain") and stars.get("value"):
            if stars["value"] == self.star_candidate:
                self.star_count += 1
            else:
                self.star_candidate, self.star_count = stars["value"], 1
            if self.star_count >= STAR_CONFIRM or self.stars is None:
                self.stars = stars["value"]
        items = unit.get("items") or []
        if all(i.get("certain") for i in items):
            self.items = [i["value"] for i in items if i.get("value")]

    def empty(self) -> bool:
        """An accepted frame with nothing here. True when the slot was cleared."""
        self.candidate, self.count = None, 0
        if self.champion is None:
            return False
        self.missing += 1
        if self.missing >= EXPIRE:
            self.champion, self.stars, self.items, self.missing = None, None, [], 0
            return True
        return False


@dataclass
class Player:
    key: str
    names: dict[str, float] = field(default_factory=dict)  # raw read -> summed confidence
    me: bool = False
    team: str | None = None
    health: int | None = None
    level: int | None = None
    order: int = 99
    board: dict[tuple[int, int], Slot] = field(default_factory=dict)
    bench: dict[int, Slot] = field(default_factory=dict)
    items: list[str] = field(default_factory=list)
    augments: list = field(default_factory=list)
    seen_round: str | None = None
    seen_at: float | None = None

    @property
    def name(self) -> str | None:
        return max(self.names, key=self.names.get) if self.names else None

    def to_json(self, now: float) -> dict:
        def units(slots, where):
            out = []
            for k, s in sorted(slots.items()):
                if s.champion:
                    out.append({where: list(k) if isinstance(k, tuple) else k, "champion": s.champion, "stars": s.stars or 1, "items": s.items})
            return out

        return {
            "key": self.key,
            "name": self.name,
            "me": self.me,
            "team": self.team,
            "health": self.health,
            "level": self.level,
            "alive": self.health is None or self.health > 0,
            "order": self.order,
            "board": units(self.board, "hex"),
            "bench": units(self.bench, "slot"),
            "items": self.items,
            "augments": self.augments,
            "seenRound": self.seen_round,
            "seenAgo": None if self.seen_at is None else round(now - self.seen_at, 1),
        }


class Tracker:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        self.mode: str | None = None
        self.round: str | None = None
        self.round_since: float | None = None
        self.planning = True
        self.last_timer: int | None = None
        self.phase = "unknown"
        self.players: dict[str, Player] = {}
        self.me = Player("me", me=True)
        self.viewing: str | None = None
        self.shop: list = []
        self.shops: dict[str, list] = {}
        self.minions = 0
        self.frames = 0

    # ---- players ---------------------------------------------------------------------------
    def _player(self, name: str, conf: float, me: bool = False) -> Player | None:
        key = name_key(name)
        if len(key) < 2:
            return None
        best, score = None, 0.0
        for p in self.players.values():
            s = difflib.SequenceMatcher(None, key, p.key).ratio()
            if s > score:
                best, score = p, s
        if best is None or score < SAME_NAME:
            if not me and len(self.players) >= PLAYERS - 1:
                return None  # a misread: there are only 7 others
            best = self.players.setdefault(key, Player(key))
        best.names[name] = best.names.get(name, 0.0) + conf
        return best

    def _read_list(self, reads: dict) -> tuple[set[str], dict | None]:
        """Updates players from the list; returns the keys shown small, and the big entry."""
        players = reads.get("players") or {}
        shown: set[str] = set()
        for i, e in enumerate(players.get("entries") or []):
            n = e.get("name") or {}
            if not n.get("value") or not n.get("certain"):
                continue
            if e.get("me"):
                # My own name (drawn gold): it joins me.
                p = self._player(n["value"], n["confidence"], me=True)
                if p is not None:
                    self._merge_me(p)
                    p = self.me
            else:
                p = self._player(n["value"], n["confidence"])
            if p is None:
                continue
            shown.add(p.key)
            p.order = i
            h, lv = e.get("health") or {}, e.get("level") or {}
            if h.get("certain"):
                p.health = h["value"]
            if lv.get("certain"):
                p.level = lv["value"]
            if e.get("team"):
                p.team = e["team"]
        return shown, players.get("big")

    def _merge_me(self, p: Player) -> None:
        """Double Up names me (gold): my name joins my own player."""
        for raw, c in p.names.items():
            self.me.names[raw] = self.me.names.get(raw, 0.0) + c
        self.me.team = p.team or self.me.team
        self.players.pop(p.key, None)
        self.me.key = "me"

    # ---- phase -----------------------------------------------------------------------------
    def _update_phase(self, reads: dict, now: float, units: list[dict]) -> None:
        rnd, tim = reads.get("round") or {}, reads.get("timer") or {}
        r = rnd.get("value") if rnd.get("certain") else None
        t = tim.get("value") if tim.get("certain") else None
        if r and r != self.round:
            if self.round and r < self.round and r.startswith("1-"):
                self.reset_board_memory()
            self.round, self.round_since, self.planning, self.last_timer = r, now, True, t
            self.minions = 0
        kind = round_type(self.round, self.mode or "ranked")
        if t is not None:
            if self.last_timer is not None and t > self.last_timer + 1:
                self.planning = False  # the timer restarted: planning is over
            self.last_timer = t
        mine = [u for u in units if u["side"] == "mine" and (u.get("hex") or u.get("benchSlot") is not None)]
        enemies = [u for u in units if u["side"] == "enemy"]
        if self.planning and mine:
            # Missed the timer's jump: enemies on my half of my own board = combat; in a PvP
            # round, enemies anywhere on my board (nobody stands there in planning).
            if any(u.get("hex") for u in enemies) or (kind in ("pvp", "augment") and len(enemies) >= 2):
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

    # ---- boards ----------------------------------------------------------------------------
    def _observe(self, player: Player, units: list[dict], side: str, now: float) -> None:
        board_seen: set[tuple[int, int]] = set()
        bench_seen: set[int] = set()
        for u in units:
            if u["side"] != side:
                continue
            if u.get("hex"):
                k = (u["hex"][0], u["hex"][1])
                board_seen.add(k)
                player.board.setdefault(k, Slot()).observe(u, now)
            elif u.get("benchSlot") is not None:
                k2 = u["benchSlot"]
                bench_seen.add(k2)
                player.bench.setdefault(k2, Slot()).observe(u, now)
        for k, s in player.board.items():
            if k not in board_seen:
                s.empty()
        for k2, s in player.bench.items():
            if k2 not in bench_seen:
                s.empty()
        # One champion can't stand in two places: a confirmed unit that also shows up confirmed
        # in another slot (it was moved) leaves its old slot once that one empties (EXPIRE).
        player.seen_round, player.seen_at = self.round, now

    def update(self, reads: dict, now: float | None = None) -> dict:
        now = time.monotonic() if now is None else now
        self.frames += 1
        if reads.get("hud", {}).get("value") is False or (reads.get("frame") or {}).get("black"):
            return self.to_json(now)
        self.mode = reads.get("mode") or self.mode
        units = reads.get("units") or []
        shown, big = self._read_list(reads)
        self._update_phase(reads, now, units)
        kind = round_type(self.round, self.mode or "ranked")
        # Whose board is on screen.
        mine = [u for u in units if u["side"] == "mine" and (u.get("hex") or u.get("benchSlot") is not None)]
        viewing: Player | None = None
        if self.mode == "tockers" or mine:
            viewing = self.me
        elif self.mode == "ranked" and big is not None:
            others = [p for p in self.players.values() if not p.me]
            missing = [p for p in others if p.key not in shown]
            if len(missing) == 1 and len(others) >= PLAYERS - 1:
                viewing = missing[0]
            elif not missing and len(others) >= PLAYERS - 1:
                viewing = self.me
        if self.phase not in ("planning", "combat"):
            viewing = None  # carousel, choices: nobody's board
        self.viewing = None if viewing is None else viewing.key
        # My health and level only in planning on my own board: in an away combat my units are
        # on the host's board and the big entry is the host.
        if viewing is self.me and self.phase == "planning" and big is not None:
            h = big.get("health") or {}
            if h.get("certain"):
                self.me.health = h["value"]
        if viewing is self.me and self.phase == "planning":
            lv, rh = reads.get("level") or {}, reads.get("health") or {}
            if lv.get("certain"):
                self.me.level = lv["value"]
            if rh.get("certain"):
                self.me.health = rh["value"]
        # Minions: enemies in a PvE round.
        if kind == "pve":
            n = sum(1 for u in units if u["side"] == "enemy")
            if self.phase == "planning" and n:
                self.minions = n
        if self.phase == "planning" and viewing is not None:
            if viewing is self.me:
                self._observe(self.me, units, "mine", now)
                aug = reads.get("augments") or {}
                tiles = aug.get("augments") or []
                if tiles and all(a.get("certain") for a in tiles):
                    self.me.augments = [a.get("value") for a in tiles]
                shop = reads.get("shop") or {}
                slots = shop.get("slots") or []
                if (reads.get("calibration") or {}).get("panel") and slots and all(s.get("certain") or s.get("value") is None for s in slots):
                    self.shop = [s.get("value") for s in slots]
                    if self.round:
                        self.shops[self.round] = self.shop
            elif kind not in ("pve",):
                self._observe(viewing, units, "enemy", now)
                bench = reads.get("bench") or []
                if bench and all(b.get("certain") or b.get("empty") for b in bench):
                    viewing.items = [b["value"] for b in bench if b.get("value")]
        return self.to_json(now)

    def to_json(self, now: float) -> dict:
        others = sorted((p for p in self.players.values() if not p.me), key=lambda p: p.order)
        return {
            "mode": self.mode,
            "round": self.round,
            "roundType": round_type(self.round, self.mode or "ranked"),
            "phase": self.phase,
            "phaseSeconds": None if self.round_since is None else round(now - self.round_since, 1),
            "viewing": self.viewing,
            "me": self.me.to_json(now),
            "opponents": [p.to_json(now) for p in others],
            "shop": self.shop,
            "minions": self.minions,
        }
