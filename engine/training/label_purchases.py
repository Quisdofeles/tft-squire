"""Label unit crops from shop purchases, and count every champion seen.

Run from engine/ after process_video:
    python -m training.label_purchases <work folder> [<work folder> ...]

A purchase: exactly one shop slot that held a sure champion C goes empty
from one frame to the next (others unchanged, so not a reroll), and within
the next two frames a green unit appears in a bench slot that was empty.
That unit is C; it keeps the label while its bench slot stays occupied with
the same star level (a move or a combine ends it).

Writes <work>/labels.jsonl (crop -> champion) and a per-champion report to
C:\\TFTSquireData\\reports\\champions.md / .json over all work folders given.
"""

from __future__ import annotations

import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np

DATA = Path("C:/TFTSquireData")
GOAL = 30  # labelled crops per champion before it is "covered"
CHAMPS = Path(__file__).resolve().parents[2] / "data/sets/set-19/champions.json"


def load(work: Path) -> list[dict]:
    with open(work / "reads.jsonl", encoding="utf-8") as f:
        return [json.loads(line) for line in f]


def bench(frame: dict) -> dict[int, dict]:
    return {
        u["benchSlot"]: u
        for u in frame["units"]
        if u["side"] == "mine" and u["zone"] == "bench" and u["benchSlot"] is not None
    }


def mine(frame: dict) -> int:
    return sum(1 for u in frame["units"] if u["side"] == "mine")


def look(crop_dir: Path, crop: str):
    """The unit below its bar, small and grey, for a same-unit check."""
    im = cv2.imread(str(crop_dir / crop), cv2.IMREAD_GRAYSCALE)
    if im is None:
        return None
    im = cv2.resize(im[im.shape[0] // 4:], (32, 48)).astype(np.float32)
    return (im - im.mean()) / (im.std() + 1e-6)


def same_unit(a, b) -> bool:
    return a is not None and b is not None and float((a * b).mean()) > 0.6


def shop_ids(frame: dict) -> list:
    return [s["id"] if s["sure"] else None for s in frame["shop"]]


def label_game(frames: list[dict], crop_dir: Path) -> tuple[list[dict], Counter, Counter]:
    labels: list[dict] = []
    offered: Counter = Counter()  # distinct shop offers (a slot changing to C)
    bought: Counter = Counter()
    prev_ids = [None] * 5
    for i in range(1, len(frames)):
        a, b = frames[i - 1], frames[i]
        ids_a, ids_b = shop_ids(a), shop_ids(b)
        for k in range(5):
            if ids_b[k] and ids_b[k] != prev_ids[k]:
                offered[ids_b[k]] += 1
            if ids_b[k] or b["shop"][k]["empty"]:
                prev_ids[k] = ids_b[k]
        gone = [
            k for k in range(5)
            if ids_a[k] and b["shop"][k]["empty"] and not a["shop"][k]["empty"]
        ]
        same = all(
            ids_a[k] == ids_b[k] for k in range(5) if k not in gone and ids_a[k]
        )
        if len(gone) != 1 or not same:
            continue
        champ = ids_a[gone[0]]
        before = bench(a)
        for j in range(i, min(i + 3, len(frames))):
            new = [s for s in bench(frames[j]) if s not in before]
            if len(new) == 1 and mine(frames[j]) == mine(a) + 1:
                slot = new[0]
                bought[champ] += 1
                stars = bench(frames[j])[slot]["stars"]
                last = look(crop_dir, bench(frames[j])[slot]["crop"])
                for m in range(j, len(frames)):
                    u = bench(frames[m]).get(slot)
                    if not u or (u["stars"] and stars and u["stars"] != stars):
                        break
                    now = look(crop_dir, u["crop"])
                    if m > j and not same_unit(last, now):
                        break
                    last = now
                    labels.append({
                        "frame": frames[m]["frame"], "crop": u["crop"],
                        "champion": champ, "stars": u["stars"],
                    })
                break
    return labels, offered, bought


def main(works: list[str]) -> None:
    names = {c["id"]: c for c in json.loads(CHAMPS.read_text(encoding="utf-8"))}
    tot_off, tot_buy, tot_lab = Counter(), Counter(), Counter()
    unlabelled = {"mine": 0, "enemy": 0}
    for w in works:
        work = Path(w)
        frames = load(work)
        labels, offered, bought = label_game(frames, DATA / "crops/units" / work.name)
        if (work / "buys.jsonl").exists():
            # training.purchases (15 fps re-read) has run: its buys and labels replace the 1 fps ones
            bought = Counter(json.loads(l)["champion"] for l in open(work / "buys.jsonl", encoding="utf-8"))
            labels = [json.loads(l) for l in open(work / "labels.jsonl", encoding="utf-8")]
        else:
            with open(work / "labels.jsonl", "w", encoding="utf-8") as f:
                for l in labels:
                    f.write(json.dumps({**l, "game": work.name}) + "\n")
        # Corrections found on review (a shop card misread, so its buy was named wrong).
        relabel = DATA / "manual/relabel.jsonl"
        if relabel.exists():
            fix = {(r["dir"], r["crop"]): r["champion"] for r in map(json.loads, open(relabel, encoding="utf-8"))
                   if r["game"] == work.name}
            labels = [{**l, "champion": fix.get((l.get("dir", work.name), l["crop"]), l["champion"])} for l in labels]
        tot_off.update(offered)
        tot_buy.update(bought)
        tot_lab.update(l["champion"] for l in labels)
        labelled = {l["crop"] for l in labels}
        # Labels made by hand (units followed on their spot, checked on review sheets).
        manual = DATA / "manual/labels.jsonl"
        if manual.exists():
            mine = [l for l in map(json.loads, open(manual, encoding="utf-8"))
                    if l["game"] == work.name and l["crop"] not in labelled]
            tot_lab.update(l["champion"] for l in mine)
            labelled |= {l["crop"] for l in mine}
        for fr in frames:
            for u in fr["units"]:
                if u["crop"] not in labelled and u["side"] in unlabelled:
                    unlabelled[u["side"]] += 1
        print(f"{work.name}: {len(labels)} labelled crops, {sum(bought.values())} purchases")

    rows = []
    for cid, c in names.items():
        if c.get("cost", 0) < 1:
            continue
        rows.append({
            "id": cid, "cost": c["cost"], "unlockable": bool(c.get("unlockable")),
            "name": c["name"] + (f" ({cid[3:].replace('19', ' ').strip()})"
                                 if sum(x["name"] == c["name"] for x in names.values()) > 1 else ""),
            "offered": tot_off[cid], "bought": tot_buy[cid], "labelled": tot_lab[cid],
        })
    rows.sort(key=lambda r: (r["cost"], -r["labelled"], r["name"]))
    out = DATA / "reports"
    out.mkdir(parents=True, exist_ok=True)
    (out / "champions.json").write_text(json.dumps({
        "games": [Path(w).name for w in works], "unlabelledUnitCrops": unlabelled,
        "champions": rows,
    }, indent=1), encoding="utf-8")
    need = [r for r in rows if r["labelled"] < GOAL]
    md = [f"# Champions seen ({len(works)} game(s): {', '.join(Path(w).name for w in works)})", "",
          f"**Characters recognized: {sum(r['labelled'] > 0 for r in rows)} / {len(rows)}** (at least one labelled crop)",
          f"**Characters memorized: {sum(r['labelled'] >= GOAL for r in rows)} / {len(rows)}** ({GOAL}+ labelled crops)", "",
          f"Goal: {GOAL}+ labelled crops per champion (a purchase gives ~5-15).",
          f"Unit crops with no label yet: mine {unlabelled['mine']}, enemy {unlabelled['enemy']}", "",
          f"## Need more ({len(need)} of {len(rows)})", ""]
    for cost in sorted({r["cost"] for r in need}):
        md.append(f"- {cost}-cost: " + ", ".join(
            r["name"] + (" (unlockable)" if r["unlockable"] else "")
            + (f" {r['labelled']}" if r["labelled"] else "")
            for r in need if r["cost"] == cost))
    md += ["", "## All champions", "",
           "| Cost | Champion | In shop | Bought | Labelled crops |", "|---|---|---|---|---|"]
    md += [f"| {r['cost']} | {r['name']}{' (unlockable)' if r['unlockable'] else ''} | "
           f"{r['offered']} | {r['bought']} | {r['labelled']} |" for r in rows]
    (out / "champions.md").write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"report: {out / 'champions.md'}")


if __name__ == "__main__":
    main(sys.argv[1:])
