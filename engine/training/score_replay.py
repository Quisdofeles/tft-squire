"""Scores a full replay (training.replay_full) as the page would have shown it.

    python -m training.score_replay <replay .jsonl> [labels.jsonl from training.trait_labels]

1. Traits: planning frames with my board on screen and the game's trait panel read completely and
   surely: does the board the tracker shows (its named units; unknown ones add nothing) make
   exactly the panel's traits? (Collab skipped; a panel with hidden rows: the visible counts and
   the number of extra traits must match.)
2. Labels (optional): units named by the trait solver (training.trait_labels) at a time and hex:
   what did the tracker show there at that moment: right, wrong (sure / unverified), unknown,
   nothing.
"""
import json
import sys
from collections import Counter
from pathlib import Path

ENG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENG))
from squire_engine.traitmath import TraitMath  # noqa: E402

tm = TraitMath(ENG.parent / "data", "set-19")
frames = [json.loads(line) for line in open(sys.argv[1], encoding="utf-8")]

stat = Counter()
dist = []
# "Settled": my units' spots and the panel unchanged for SETTLE s (a unit being dragged, or just
# bought, is in neither the board nor the panel the same moment; those frames say little).
SETTLE = 2.0
_prev_key, _since = None, -1e9
for f in frames:
    key = (tuple(sorted(tuple(u["hex"]) for u in f["units"] if u["side"] == "mine" and u["hex"])),
           tuple((r["trait"].get("value"), r.get("count")) for r in (f["panel"] or {}).get("traits") or []) if f["phase"] == "planning" else None)
    if key != _prev_key:
        _prev_key, _since = key, f["sec"]
    settled = f["sec"] - _since >= SETTLE
    if f["phase"] != "planning":
        continue
    mine = [u for u in f["units"] if u["side"] == "mine" and u["hex"]]
    rows = (f["panel"] or {}).get("traits") or []
    if not mine or not rows:
        continue
    panel = f["panel"]
    if panel.get("full") and not panel.get("hidden"):
        continue
    if not all(r["trait"].get("certain") and r.get("count") is not None for r in rows):
        continue
    hidden = panel.get("hidden") if panel.get("full") else None
    target = {r["trait"]["value"]: r["count"] for r in rows if r["trait"]["value"] not in tm.per_game}
    board = [u for u in f["board"] or [] if u.get("champion")]
    c = {t: n for t, n in tm.counts(board).items() if t not in tm.per_game}
    for b in (f.get("check") or {}).get("bonus") or []:  # a bonus the tracker learned (traitmath.BONUS_FRAMES)
        c[b["id"]] = c.get(b["id"], 0) + b["count"]
    if hidden is None:
        ok = c == target
        d = sum(abs(c.get(t, 0) - n) for t, n in target.items()) + sum(n for t, n in c.items() if t not in target)
    else:
        ok = all(c.get(t, 0) == n for t, n in target.items()) and len([t for t in c if t not in target]) == hidden
        d = sum(abs(c.get(t, 0) - n) for t, n in target.items())
    stat["frames"] += 1
    stat["exact"] += ok
    stat["settled"] += settled
    stat["settled exact"] += ok and settled
    stat["with unknown"] += any(not u.get("champion") for u in f["board"] or [])
    dist.append(d)
n = stat["frames"] or 1
print(f"traits: {stat['exact']}/{stat['frames']} frames exact ({stat['exact'] / n:.1%}), off by {sum(dist) / n:.2f} on average, "
      f"{stat['with unknown'] / n:.1%} with a '?' unit; settled frames {stat['settled exact']}/{stat['settled']} exact "
      f"({stat['settled exact'] / (stat['settled'] or 1):.1%})")

if len(sys.argv) > 2:
    labels = [json.loads(line) for line in open(sys.argv[2], encoding="utf-8")]
    secs = [f["sec"] for f in frames]
    import bisect

    res = Counter()
    wrong = Counter()
    for lab in labels:
        i = bisect.bisect_left(secs, lab["sec"])
        best = min((j for j in (i - 1, i) if 0 <= j < len(frames)), key=lambda j: abs(secs[j] - lab["sec"]))
        if abs(secs[best] - lab["sec"]) > 0.6:
            res["no frame"] += 1
            continue
        f = frames[best]
        if not any(u["side"] == "mine" and u["hex"] == lab["hex"] for u in f["units"]):
            res["not at that hex then"] += 1  # the two replays' clocks differ a little: skip
            continue
        shown = next((u for u in f["board"] or [] if u["hex"] == lab["hex"]), None)
        if shown is None:
            res["nothing shown"] += 1
        elif not shown.get("champion"):
            res["unknown"] += 1
        elif shown["champion"] == lab["champion"]:
            res["right" if shown.get("certain") else "right (unverified)"] += 1
        else:
            res["WRONG" if shown.get("certain") else "wrong (unverified)"] += 1
            wrong[(lab["champion"], shown["champion"])] += 1
    m = sum(res.values()) or 1
    print("labels:", ", ".join(f"{k} {v} ({v / m:.1%})" for k, v in res.most_common()))
    print("wrong:", wrong.most_common(12))
