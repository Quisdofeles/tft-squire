"""Follow every one of my units through the game, bench and board, and carry purchase labels.

    python -m training.board <work folder>

Runs after training.purchases. Only STILL frames are used: the buy phase with every unit
standing idle (still_frames: from the blank that follows a fight to a few seconds before the
next damage, nobody moving but the unit being dragged). Combat frames are never used: units move, cast and take damage there.

A TRACK is one unit standing on one spot (a bench slot or a hex). The camera doesn't move and
units go back to their spot after every combat, so a track carries on across combats, carousels
and tooltips that hide it. It closes only when ODD still frames in a row show a different-
looking unit there, or a sure different star level.

A new track that isn't a purchase is a unit that moved. Its predecessor is a track last seen
within MOVE_S still seconds before it starts (and never again; time counts only still frames,
so a unit moved just before a combat is found after it). A track on the same spot as one that
ended just before, with more stars, is that unit starring up. When this is the only track starting in that
time and exactly one track left, it's the same unit (bench to board, board to board, or back).
When several left and all carry the same champion and the new one is a 2-star or better (copies
merging), that champion is used. Anything else stays unlabelled: a swap of two units, two moves
at once, a sale and a buy together.

Purchase labels (training.purchases) name the bench track the bought unit landed in; names
then flow along the moves. A track named two different ways is dropped (that means a wrong
move or a wrong purchase label). Writes <work>/track_labels.jsonl (labels.jsonl's format plus
"track" and "zone": every crop of a named track, bench and board) and tracks.jsonl.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import cv2
import numpy as np

from training.label_purchases import DATA, look
from training.purchases import windows

STILL_PX = 4  # a bar this close to its place one second before / after hasn't moved
# Where the bars of units standing on my half of the board are (1440p; game 1, ranked: tops
# 417-505 on the far rows (tall champions have higher bars), 641-795 nearer, rights 788-1867).
MY_HALF_TOP = (390, 850)
MY_HALF_RIGHT = (680, 1900)
FIGHT_LEAD = 6  # seconds before a fight's first damage that are dropped too
SPOT_PX = 8  # a unit within this of a track's spot is that track's unit
MOVE_S = 3  # seconds: a unit picked up lands on its new spot within this
LOOKS = 5  # recent looks a new sighting is compared with
SAME = 0.55  # grey look correlation (label_purchases.look) with one of them, and
HUE = 0.3  # colour difference (Bhattacharyya) at most this: the same unit. Measured on game 1's
# labelled crops: a different unit passes 0.7% of the time (grey alone: 5%), the same unit
# fails 6% (one odd frame; ODD in a row are needed to close a track).
ODD = 3  # still frames in a row unlike every recent look: another unit took the spot


def near(a: dict, b: dict, px: int) -> bool:
    return abs(a["right"] - b["right"]) <= px and abs(a["top"] - b["top"]) <= px


def mine_on_board(line: dict) -> list[dict]:
    return [u for u in line["units"] if u["side"] == "mine" and u["zone"] == "board"]


def still_frames(reads: list[dict]) -> list[set[int] | None]:
    """Per frame: None if not the buy phase with units standing still, else the indices of the
    units that may be used.

    The shop shows in combat too, so it can't tell the phase, and red bars can't either: PvE
    monsters stand on the board through the buy phase. What does:
    - damage: every unit has full health in the buy phase. A damaged bar reads as neither green
      nor red (items.find_bars samples the fill near its right end), so such a bar means a fight.
      Fights start a little before the first damage: the FIGHT_LEAD seconds before it are dropped.
    - a fight ends with my units standing wherever it left them, some on the other player's
      board, until the round timer runs out (0-29 s in game 1); then the screen blanks for a
      moment (none of my units on the board) and everyone is back on their spots. Nothing from
      the first damage to that blank is used. Every fight in game 1 ends so.
    - every unit of mine on the board stands on my half (MY_HALF_*: never a carousel, never
      units left scattered);
    - at most one board bar moved (the unit being dragged); it isn't used. A bar missing from
      one neighbouring frame is detection flicker, not a move."""
    hurt = [any(u["bar"] not in ("green", "red") for u in line["units"]) for line in reads]
    out: list[set[int] | None] = [None] * len(reads)
    fighting = False
    for i in range(1, len(reads) - 1):
        units = reads[i]["units"]
        if hurt[i]:
            fighting = True
        if fighting:
            if not mine_on_board(reads[i]) and not hurt[i]:
                fighting = False  # the blank before the buy phase
            continue
        if not units or any(hurt[i: i + FIGHT_LEAD + 1]):
            continue
        moved = {
            k for k, u in enumerate(units)
            if u["zone"] == "board"
            and not any(near(u, p, STILL_PX) for p in reads[i - 1]["units"])
            and not any(near(u, n, STILL_PX) for n in reads[i + 1]["units"])
        }
        outside = [u for u in mine_on_board(reads[i])
                   if not (MY_HALF_TOP[0] <= u["top"] <= MY_HALF_TOP[1] and MY_HALF_RIGHT[0] <= u["right"] <= MY_HALF_RIGHT[1])]
        if len(moved) <= 1 and not outside:
            out[i] = set(range(len(units))) - moved
    return out


def colour(crop_dir: Path, crop: str):
    """Hue / saturation histogram of the unit's body (the middle of the crop, below the bar)."""
    im = cv2.imread(str(crop_dir / crop))
    if im is None:
        return None
    h, w = im.shape[:2]
    hsv = cv2.cvtColor(im[h // 4:, w * 3 // 10: w * 8 // 10], cv2.COLOR_BGR2HSV)
    mask = (hsv[:, :, 1] > 60).astype(np.uint8)
    hist = cv2.calcHist([hsv], [0, 1], mask, [18, 4], [0, 180, 60, 256])
    return cv2.normalize(hist, hist, 1, 0, cv2.NORM_L1)


def same(a: tuple, b: tuple) -> bool:
    return (float((a[0] * b[0]).mean()) >= SAME
            and cv2.compareHist(a[1], b[1], cv2.HISTCMP_BHATTACHARYYA) <= HUE)


def crop_time(crop: str, wins: list[tuple[int, int]]) -> float:
    """Seconds into the video of a crop: f00123_k (1 fps) or wNNN_hMMMM_k (15 fps windows)."""
    stem = crop.split("_")
    if stem[0].startswith("f"):
        return int(stem[0][1:]) - 1
    a = wins[int(stem[0][1:])][0]
    return a - 0.5 + (int(stem[1][1:]) - 1) / 15


def build_tracks(reads: list[dict], still: list[set[int] | None], crops: Path) -> list[dict]:
    tracks: list[dict] = []
    live: list[dict] = []  # tracks whose spot nobody else has taken
    for i, line in enumerate(reads):
        stay = still[i]
        if stay is None:
            continue
        mine = [u for k, u in enumerate(line["units"])
                if k in stay and u["side"] == "mine" and u["crop"]
                and (u["zone"] == "board" or u["benchSlot"] is not None)]
        sights = []
        for u in mine:
            grey, hue = look(crops, u["crop"]), colour(crops, u["crop"])
            if grey is not None and hue is not None:
                sights.append((u, (grey, hue), next((t for t in live if near(u, t["spot"], SPOT_PX)), None)))
        # An overlay (augment choice, a panel) changes how most units look at once: skip the frame
        # rather than take everyone for a new unit.
        known = [(now, t) for _, now, t in sights if t is not None]
        unlike = sum(1 for now, t in known if not any(same(old, now) for old in t["looks"]))
        if len(known) >= 2 and unlike >= len(known) / 2:
            continue
        for u, now, t in sights:
            if t is not None:
                starred = u["starsSure"] and t["stars"] and u["stars"] != t["stars"]
                if not starred and any(same(old, now) for old in t["looks"]):
                    t["obs"].append((i, u["crop"]))
                    t["odd"] = 0
                    t["looks"] = (t["looks"] + [now])[-LOOKS:]
                    if u["starsSure"] and not t["stars"]:
                        t["stars"] = u["stars"]
                    continue
                t["odd"] += 1
                if not starred and t["odd"] < ODD:
                    continue  # an odd frame (animation, tooltip): not used, not a new unit
                live.remove(t)  # another unit took the spot
            t = {"id": len(tracks), "spot": {"right": u["right"], "top": u["top"]}, "zone": u["zone"],
                 "slot": u["benchSlot"], "stars": u["stars"] if u["starsSure"] else None,
                 "obs": [(i, u["crop"])], "odd": 0, "looks": [now]}
            tracks.append(t)
            live.append(t)
    for t in tracks:
        t["first"], t["last"] = t["obs"][0][0], t["obs"][-1][0]
        del t["looks"]
    return tracks


def main() -> None:
    work = Path(sys.argv[1])
    game = work.name
    reads = [json.loads(l) for l in (work / "reads.jsonl").read_text(encoding="utf-8").splitlines()]
    labels = [json.loads(l) for l in (work / "labels.jsonl").read_text(encoding="utf-8").splitlines()]
    bought = [json.loads(l) for l in (work / "buys.jsonl").read_text(encoding="utf-8").splitlines()]
    wins = windows(reads)
    still = still_frames(reads)
    tracks = build_tracks(reads, still, DATA / "crops/units" / game)

    # Purchase labels: the bench track the bought unit landed in. A 1 fps crop it labelled is
    # in the track; else the track in its landing slot that starts within a few seconds.
    crop_track = {c: t["id"] for t in tracks for _, c in t["obs"]}
    by_buy: dict[int, list[dict]] = {}
    for l in labels:
        by_buy.setdefault(l["buy"], []).append(l)
    names: dict[int, set[str]] = {}
    from_buy: dict[int, int] = {}
    for b in bought:
        ls = by_buy.get(b["buy"], [])
        tid = next((crop_track[l["crop"]] for l in ls if l["crop"] in crop_track), None)
        if tid is None and ls:
            land = min(crop_time(l["crop"], wins) for l in ls)
            tid = next((t["id"] for t in tracks if t["zone"] == "bench" and t["slot"] == b["slot"]
                        and land - 1 <= t["first"] <= land + 5), None)
        if tid is not None:
            names.setdefault(tid, set()).add(b["champion"])
            from_buy[tid] = b["buy"]

    # Moves: which track each new one came from, when that isn't a guess. Time here counts only
    # still frames (a unit moved in the last second before a combat shows up after it).
    sidx, n = [], 0
    for st in still:
        n += st is not None
        sidx.append(n)
    # A bought unit placed on the board before any still frame shows it on the bench has no
    # bench track: the buy itself stands in for one, ending where its labels end.
    virtual: dict[int, dict] = {}
    named_buys = set(from_buy.values())
    for b in bought:
        ls = by_buy.get(b["buy"], [])
        if ls and b["buy"] not in named_buys:
            end = int(max(crop_time(l["crop"], wins) for l in ls))
            vid = -b["buy"]
            virtual[vid] = {"id": vid, "last": end, "first": end}
            names[vid] = {b["champion"]}
    prev: dict[int, list[int]] = {}
    for t in tracks:
        if t["id"] in from_buy:
            continue
        s = sidx[t["first"]]
        # The same unit starring up on its spot: two copies bought or moved in merge into it.
        up = [p for p in tracks if p["last"] < t["first"] and s - 2 * MOVE_S <= sidx[p["last"]]
              and near(p["spot"], t["spot"], SPOT_PX) and p["stars"] and t["stars"] and t["stars"] > p["stars"]]
        if len(up) == 1:
            prev[t["id"]] = [up[0]["id"]]
            continue
        # Other units appearing meanwhile (not new purchases) would make it a guess.
        crowd = sum(1 for o in tracks if o["id"] not in from_buy and s - MOVE_S <= sidx[o["first"]] <= s)
        gone = [p["id"] for p in list(tracks) + list(virtual.values())
                if p["last"] < t["first"] and s - MOVE_S <= sidx[min(p["last"], len(sidx) - 1)]]
        if gone and crowd == 1:
            prev[t["id"]] = gone

    # Names flow forward through the moves, in time order.
    for t in sorted(tracks, key=lambda t: t["first"]):
        ps = prev.get(t["id"])
        if not ps:
            continue
        got = [names.get(p) for p in ps]
        if all(g and len(g) == 1 for g in got) and len(set().union(*got)) == 1:
            if len(ps) == 1 or (t["stars"] or 0) >= 2:
                names.setdefault(t["id"], set()).update(got[0])

    out, kept, clash = [], 0, 0
    for t in tracks:
        n = names.get(t["id"])
        if not n:
            continue
        if len(n) > 1:
            clash += 1
            continue
        kept += 1
        champ = next(iter(n))
        for _, crop in t["obs"]:
            out.append({"buy": from_buy.get(t["id"]), "track": t["id"], "zone": t["zone"], "dir": game,
                        "crop": crop, "champion": champ, "stars": t["stars"], "game": game})
    with open(work / "track_labels.jsonl", "w", encoding="utf-8") as f:
        for l in out:
            f.write(json.dumps(l) + "\n")
    with open(work / "tracks.jsonl", "w", encoding="utf-8") as f:
        for t in tracks:
            f.write(json.dumps({"track": t["id"], "zone": t["zone"], "slot": t["slot"], "spot": t["spot"],
                                "stars": t["stars"], "first": t["first"], "last": t["last"],
                                "frames": len(t["obs"]), "from": prev.get(t["id"]),
                                "champion": sorted(names.get(t["id"], set()))}) + "\n")
    # Every track's crops, named or not (for labelling by hand: one name covers the whole track).
    with open(work / "track_crops.jsonl", "w", encoding="utf-8") as f:
        for t in tracks:
            for i, crop in t["obs"]:
                f.write(json.dumps({"track": t["id"], "frame": i, "crop": crop}) + "\n")
    board = sum(1 for l in out if l["zone"] == "board")
    print(f"{sum(s is not None for s in still)} of {len(reads)} frames still; {len(tracks)} tracks, "
          f"{kept} named ({len(out)} crops: {board} board, {len(out) - board} bench); "
          f"{clash} named two ways (dropped)")


if __name__ == "__main__":
    main()
