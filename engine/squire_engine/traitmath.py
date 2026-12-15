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
from pathlib import Path

#: A disagreement shows only after this many planning frames in a row (the game's panel takes a
#: moment to catch up when a unit is placed, and our board needs CONFIRM reads).
MISMATCH_FRAMES = 4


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


class TraitCheck:
    """Our board's traits against the game's panel, each planning frame on my own board."""

    def __init__(self, math: TraitMath):
        self.math = math
        self.streak = 0
        self.last: dict | None = None

    def reset(self) -> None:
        self.streak = 0
        self.last = None

    def update(self, board: list[dict], panel: dict | None) -> dict | None:
        rows = (panel or {}).get("traits") or []
        if not rows:
            return self.last
        ours = self.math.counts(board)
        read = [r for r in rows if r["trait"].get("certain") and r.get("count") is not None]
        ours = {t: n for t, n in ours.items() if t not in self.math.per_game}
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
        return self.last
