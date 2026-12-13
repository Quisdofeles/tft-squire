"""The champion recognizer's training set: every checked label, split into train / val by game.

    python -m training.dataset            (run from engine/; writes C:\\TFTSquireData\\train\\manifest.json)

Labels come from three files in C:\\TFTSquireData (never from the repo, never from user data):
  work/<game>/labels.jsonl   shop purchases (training.purchases / label_purchases)
  manual/relabel.jsonl       corrections of purchase labels (a misread shop card)
  manual/labels.jsonl        hand labels (units followed on their spot, checked by eye)

Split (never by frame, so one unit seen in neighbouring frames can't be on both sides):
  - a champion seen in 2+ games: one whole game of it goes to val (the one whose share is
    closest to 25% of the champion's crops), the rest to train;
  - a champion seen in one game only: its batches (one purchase / one followed unit) are
    split, the latest ~20% to val; one batch only: its last 20% of crops (time order).
A game's 15 fps re-read folder (game01_hf) is the same game as game01.
"""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

DATA = Path("C:/TFTSquireData")
REPO = Path(__file__).resolve().parents[2]
SET = "set-19"


def group_of(d: str) -> str:
    return d[:-3] if d.endswith("_hf") else d


def order_key(crop: str) -> tuple:
    """Time order inside one folder: f00123_4.png (1 fps) or w012_h0034_5.png (15 fps windows)."""
    nums = [int(n) for n in re.findall(r"\d+", crop)]
    return tuple(nums)


def load_labels() -> dict[tuple[str, str], dict]:
    fix = {}
    rel = DATA / "manual/relabel.jsonl"
    if rel.exists():
        fix = {(r["dir"], r["crop"]): r["champion"] for r in map(json.loads, open(rel, encoding="utf-8"))}
    out: dict[tuple[str, str], dict] = {}
    for f in sorted((DATA / "work").glob("*/labels.jsonl")):
        for l in map(json.loads, open(f, encoding="utf-8")):
            d = l.get("dir", f.parent.name)
            k = (d, l["crop"])
            batch = f"buy{l.get('buy')}" if l.get("buy") is not None else f"auto:{f.parent.name}"
            out[k] = {"dir": d, "crop": l["crop"], "champion": fix.get(k, l["champion"]),
                      "batch": f"{group_of(d)}:{batch}"}
    for l in map(json.loads, open(DATA / "manual/labels.jsonl", encoding="utf-8")):
        k = (l["dir"], l["crop"])
        if k in out:
            continue
        out[k] = {"dir": l["dir"], "crop": l["crop"], "champion": l["champion"],
                  "batch": f"{group_of(l['dir'])}:{l.get('follow') or 'hand'}"}
    return out


def split(labels: dict) -> list[dict]:
    by = defaultdict(list)
    for v in labels.values():
        if (DATA / "crops/units" / v["dir"] / v["crop"]).exists():
            by[v["champion"]].append(v)
    rows = []
    for champ, items in by.items():
        games = defaultdict(list)
        for v in items:
            games[group_of(v["dir"])].append(v)
        val_keys: set = set()
        if len(games) >= 2:
            n = len(items)
            g = min(games, key=lambda g: abs(len(games[g]) / n - 0.25))
            val_keys = {(v["dir"], v["crop"]) for v in games[g]}
        else:
            batches = defaultdict(list)
            for v in items:
                batches[v["batch"]].append(v)
            if len(batches) >= 2:
                # latest batches first until ~20% of the crops
                order = sorted(batches, key=lambda b: max(order_key(v["crop"]) for v in batches[b]), reverse=True)
                for b in order:
                    if len(val_keys) >= 0.2 * len(items) or len(val_keys) + len(batches[b]) > 0.5 * len(items):
                        continue
                    val_keys |= {(v["dir"], v["crop"]) for v in batches[b]}
            if not val_keys:
                seq = sorted(items, key=lambda v: (v["dir"].endswith("_hf"), order_key(v["crop"])))
                val_keys = {(v["dir"], v["crop"]) for v in seq[int(len(seq) * 0.8):]}
        for v in items:
            rows.append({**v, "game": group_of(v["dir"]),
                         "split": "val" if (v["dir"], v["crop"]) in val_keys else "train",
                         "valBy": "game" if len(games) >= 2 else "time"})
    return rows


def main() -> None:
    champs = json.loads((REPO / "data/sets" / SET / "champions.json").read_text(encoding="utf-8"))
    classes = sorted(c["id"] for c in champs if c.get("cost", 0) >= 1)
    rows = split(load_labels())
    unknown = {r["champion"] for r in rows} - set(classes)
    if unknown:
        raise SystemExit(f"labels with unknown champion ids: {sorted(unknown)}")
    out = DATA / "train"
    out.mkdir(exist_ok=True)
    (out / "manifest.json").write_text(json.dumps({"set": SET, "classes": classes, "rows": rows}), encoding="utf-8")
    tr = sum(r["split"] == "train" for r in rows)
    print(f"{len(rows)} crops ({tr} train, {len(rows) - tr} val), {len(classes)} classes, "
          f"{len({r['champion'] for r in rows})} with labels; "
          f"val by game: {len({r['champion'] for r in rows if r['valBy'] == 'game'})}, "
          f"by time: {len({r['champion'] for r in rows if r['valBy'] == 'time'})}")


if __name__ == "__main__":
    main()
