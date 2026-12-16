"""Traits from a board, and the check against the game's own trait panel (traitpanel.py).

The same rules as the app's Traits card (src/renderer/src/lib/game/traits.ts): each champion
counts once per trait however many copies stand on the board; an emblem adds its trait to the
unit holding it (once per champion); K/DA (countBy "stars") adds the champion's highest star
level instead of 1.

Traits the game hands to a different set of champions each match (Set 19's Collab: "Each game a
different set of champions gain the Collab trait!") can't be counted from champions.json: the
check skips them (`per_game`).
"""

from __future__ import annotations

import json
import math
import time
from pathlib import Path

#: A disagreement shows only after this many planning frames in a row (the game's panel takes a
#: moment to catch up when a unit is placed, and our board needs CONFIRM reads).
MISMATCH_FRAMES = 4
#: Planning frames of a settled board (every unit named surely, all seen) where one trait, and
#: only it, is exactly one more on the panel than our units make, before that +1 is taken as a
#: bonus from outside the board for the rest of the match (an augment, an emblem or consumable
#: the readers don't see: the owner's fourth match had Ionic Spark one higher than its three
#: members from 5-5 to the end, every other trait right). A frame where it matches resets it.
#: Seen over BONUS_ROUNDS rounds at least: a unit whose bar goes unseen for a while does the same
#: within one round (the owner's first match learned a false Swiftstriker +1 at 2-1 that way).
BONUS_FRAMES = 12
BONUS_ROUNDS = 2


class TraitMath:
    def __init__(self, data: Path, set_id: str):
        base = data / "sets" / set_id
        champs = json.loads((base / "champions.json").read_text(encoding="utf-8"))
        traits = json.loads((base / "traits.json").read_text(encoding="utf-8"))
        items = json.loads((base / "items.json").read_text(encoding="utf-8"))
        self.champ_traits = {c["id"]: list(c.get("traits") or []) for c in champs}
        self.by_stars = {t["id"] for t in traits if t.get("countBy") == "stars"}
        self.names = {t["id"]: t["name"] for t in traits}
        self.emblem = {i["id"]: i["trait"] for i in items if i.get("trait")}
        #: Given to different champions each match: never compared (see the top of this file).
        self.per_game = {t["id"] for t in traits if "each game a different" in (t.get("description") or "").lower()}

    def counts(self, units: list[dict]) -> dict[str, int]:
        """units: {champion, stars, items: [{id, certain}]} (the tracker's board)."""
        per: dict[str, tuple[int, set[str]]] = {}
        for u in units:
            cid = u.get("champion")
            if cid not in self.champ_traits:
                continue
            star, ts = per.get(cid, (0, set()))
            ts = ts | set(self.champ_traits[cid]) | {self.emblem[i["id"]] for i in u.get("items") or [] if i.get("certain") and i.get("id") in self.emblem}
            per[cid] = (max(star, int(u.get("stars") or 1)), ts)
        out: dict[str, int] = {}
        for star, ts in per.values():
            for t in ts:
                out[t] = out.get(t, 0) + (star if t in self.by_stars else 1)
        return out


#: Panel solving (solve): each unit's top guesses tried, the beam kept, and how much likelier
#: (log) the winning name for a unit must be than any other name that also fits the panel.
SOLVE_TOP = 8
SOLVE_BEAM = 2000
SOLVE_MARGIN = math.log(20)
#: A unit the panel leaves between a few names (an extra copy of a champion on my board fits as
#: any of them) whose winner beats the others by this much is shown, unverified, not as "?".
SOLVE_WEAK = math.log(4)
#: Seconds one frame's panel solving may take (solve_any, fallback included): past it, nobody is
#: named this frame. A 6-10 unit board that fits nothing took 10-33 s in the fallback, freezing
#: the reads (the owner's third match, 6-2). A third of real solves need 50-500 ms: 0.05 s named
#: 41% of that match's boards right by the panel, 0.5 s 60%. Each board is solved once (cached).
SOLVE_BUDGET = 0.5


class _OutOfTime(Exception):
    pass


def panel_target(panel: dict | None, per_game: set[str]) -> tuple[dict[str, int], int | None] | None:
    """The panel's trait counts and its number of hidden rows (None: none hidden), or None when
    it wasn't read completely and surely (then it can't referee anything)."""
    rows = (panel or {}).get("traits") or []
    if not rows or not all(r["trait"].get("certain") and r.get("count") is not None for r in rows):
        return None
    hidden = None
    if panel.get("full"):
        if not panel.get("hidden"):
            return None
        hidden = int(panel["hidden"])
    return {r["trait"]["value"]: r["count"] for r in rows if r["trait"]["value"] not in per_game}, hidden


def solve_any(math_: "TraitMath", units: list[dict], target: dict[str, int], hidden: int | None,
              champions: list[str], weak: dict[int, str] | None = None) -> dict[int, str]:
    """solve(), and when nothing fits the units' top guesses: one unit may be any champion (the
    model's right answer can be outside its top guesses: Jhin read as Garen, 0.96, in the owner's
    third recorded match). Only a clear, single answer names anyone."""
    deadline = time.perf_counter() + SOLVE_BUDGET
    try:
        return _solve_any(math_, units, target, hidden, champions, deadline, weak)
    except _OutOfTime:
        return {}


def _solve_any(math_: "TraitMath", units: list[dict], target: dict[str, int], hidden: int | None,
               champions: list[str], deadline: float, weak: dict[int, str] | None = None) -> dict[int, str]:
    named = solve(math_, units, target, hidden, deadline=deadline, weak=weak)
    if named or not units or len(units) > 10:
        return named
    floor = 1e-4  # a champion outside the top guesses: rare, but possible
    found: list[tuple[int, dict[int, str]]] = []
    for i in range(len(units)):
        top = {c for c, _ in units[i]["cands"][:SOLVE_TOP]}
        free = [(c, dict(units[i]["cands"]).get(c, floor)) for c in champions if c not in top]
        trial = units[:i] + [{**units[i], "cands": units[i]["cands"][:SOLVE_TOP] + free}] + units[i + 1 :]
        got = solve(math_, trial, target, hidden, top=None, deadline=deadline, last=i)
        if got.get(i) is not None and got[i] not in top:
            found.append((i, got))
            if len(found) > 1:
                return {}  # two different units could be the wrong one: can't tell which
    return found[0][1] if found else {}


def solve(math_: "TraitMath", units: list[dict], target: dict[str, int], hidden: int | None, top: int | None = SOLVE_TOP,
          deadline: float | None = None, last: int | None = None, weak: dict[int, str] | None = None) -> dict[int, str]:
    """Names my board's units so their traits are exactly the panel's. units: {cands: [(id, p)],
    stars, items: [emblem-capable item ids]}. Returns unit index -> champion for every unit whose
    winning name beats every other consistent name for it by SOLVE_MARGIN; {} if nothing fits.
    weak, if given, gets the units whose winner only beats the others by SOLVE_WEAK."""

    def counts(assign, us):
        per: dict[str, tuple[int, set[str]]] = {}
        for cid, u in zip(assign, us):
            st, ts = per.get(cid, (0, set()))
            ts = ts | set(math_.champ_traits.get(cid, [])) | {math_.emblem[i] for i in u["items"] if i in math_.emblem}
            per[cid] = (max(st, int(u.get("stars") or 1)), ts)
        c: dict[str, int] = {}
        for st, ts in per.values():
            for t in ts:
                if t in math_.per_game:
                    continue
                c[t] = c.get(t, 0) + (st if t in math_.by_stars else 1)
        return c

    def fits(c, full):
        extra = [t for t in c if t not in target]
        if hidden is None:
            if extra or any(n > target.get(t, 0) for t, n in c.items()):
                return False
            return c == target if full else True
        if len(extra) > hidden or any(c[t] > target[t] for t in c if t in target):
            return False
        return (len(extra) == hidden and all(c.get(t, 0) == n for t, n in target.items())) if full else True

    if not units or len(units) > 12:
        return {}
    order = sorted(range(len(units)), key=lambda i: -max((p for _, p in units[i]["cands"]), default=0))
    if last is not None:
        # The unit that may be anyone goes last: the others narrow the beam down first.
        order = [i for i in order if i != last] + [last]
    states: list[tuple[tuple, float]] = [((), 0.0)]
    for depth, i in enumerate(order):
        us = [units[j] for j in order[: depth + 1]]
        nxt = []
        for assign, sc in states:
            if deadline is not None and time.perf_counter() > deadline:
                raise _OutOfTime
            for cid, p in units[i]["cands"][:top]:
                a = assign + (cid,)
                if fits(counts(a, us), False):
                    nxt.append((a, sc + math.log(max(p, 1e-6))))
        nxt.sort(key=lambda x: -x[1])
        states = nxt[:SOLVE_BEAM]
        if not states:
            return {}
    us = [units[j] for j in order]
    full = [(a, sc) for a, sc in states if fits(counts(a, us), True)]
    if not full:
        return {}
    best, bsc = full[0]
    out = {}
    for pos, j in enumerate(order):
        alt = [sc for a, sc in full[1:] if a[pos] != best[pos]]
        if not alt or bsc - max(alt) >= SOLVE_MARGIN:
            out[j] = best[pos]
        elif weak is not None and bsc - max(alt) >= SOLVE_WEAK:
            weak[j] = best[pos]
    return out


class TraitCheck:
    """Our board's traits against the game's panel, each planning frame on my own board."""

    def __init__(self, math: TraitMath):
        self.math = math
        self.streak = 0
        self.last: dict | None = None
        #: Trait -> extra count the game gives this match beyond my units (BONUS_FRAMES).
        self.bonus: dict[str, int] = {}
        self._bonus_seen: dict[tuple[str, int], int] = {}
        self._bonus_rounds: set = set()

    def reset(self) -> None:
        self.streak = 0
        self.last = None
        self.bonus, self._bonus_seen, self._bonus_rounds = {}, {}, set()

    def target(self, target: dict[str, int]) -> dict[str, int]:
        """The panel's counts as my units alone must make them (the learned bonus taken off)."""
        out = {t: n - self.bonus.get(t, 0) for t, n in target.items()}
        return {t: n for t, n in out.items() if n > 0}

    def update(self, board: list[dict], panel: dict | None, settled: bool = False, round_: str | None = None) -> dict | None:
        """settled: every unit of my board is named surely and seen this frame (a bonus is
        learned only then; round_: the stage-round, see BONUS_ROUNDS)."""
        rows = (panel or {}).get("traits") or []
        if not rows:
            return self.last
        ours = self.math.counts(board)
        read = [r for r in rows if r["trait"].get("certain") and r.get("count") is not None]
        ours = {t: n for t, n in ours.items() if t not in self.math.per_game}
        for t, n in self.bonus.items():
            ours[t] = ours.get(t, 0) + n
        compared = [r for r in read if r["trait"]["value"] not in self.math.per_game]
        complete = len(read) == len(rows) and not panel.get("full")
        diffs = []
        for r in compared:
            tid = r["trait"]["value"]
            if ours.get(tid, 0) != r["count"]:
                diffs.append({"id": tid, "name": self.math.names.get(tid, tid), "game": r["count"], "ours": ours.get(tid, 0)})
        if complete:
            # The panel lists every trait the game counts: one of ours missing from it is wrong.
            listed = {r["trait"]["value"] for r in read}
            for tid, n in ours.items():
                if tid not in listed:
                    diffs.append({"id": tid, "name": self.math.names.get(tid, tid), "game": 0, "ours": n})
        unknown = sum(1 for u in board if not u.get("champion"))
        if board and not unknown:
            self._learn_bonus(diffs, settled, round_)
        self.streak = self.streak + 1 if diffs else 0
        state = "mismatch" if self.streak >= MISMATCH_FRAMES else ("match" if not diffs else "settling")
        self.last = {
            "state": state,
            "diffs": diffs,
            "unknownUnits": unknown,
            "panelRows": len(rows),
            "panelRead": len(read),
            "complete": complete,
            "game": [{"id": r["trait"]["value"], "name": r["trait"].get("name"), "count": r["count"]} for r in read],
        }
        if self.bonus:
            self.last["bonus"] = [{"id": t, "name": self.math.names.get(t, t), "count": n} for t, n in self.bonus.items()]
        return self.last

    def _learn_bonus(self, diffs: list[dict], settled: bool, round_: str | None) -> None:
        # One more on the panel (a settled board only): a bonus building up. One less on a trait
        # with a bonus (no unknown unit is enough): the bonus was wrong, so it goes the same way.
        d = diffs[0] if len(diffs) == 1 and diffs[0]["id"] not in self.math.by_stars else None
        step = 0 if d is None else 1 if d["game"] == d["ours"] + 1 and settled else -1 if d["game"] == d["ours"] - 1 and self.bonus.get(d["id"]) else 0
        if step:
            key = (d["id"], step)
            if key not in self._bonus_seen:
                self._bonus_seen, self._bonus_rounds = {key: 0}, set()
            self._bonus_seen[key] += 1
            self._bonus_rounds.add(round_)
            if self._bonus_seen[key] >= BONUS_FRAMES and (step < 0 or len(self._bonus_rounds) >= BONUS_ROUNDS):
                self.bonus[d["id"]] = self.bonus.get(d["id"], 0) + step
                if not self.bonus[d["id"]]:
                    del self.bonus[d["id"]]
                self._bonus_seen, self._bonus_rounds = {}, set()
        elif not diffs and settled:
            self._bonus_seen, self._bonus_rounds = {}, set()  # the panel and my units agree
