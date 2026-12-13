"""Label unit crops from shop purchases, re-reading each purchase at 15 frames a second.

Run from engine/ after process_video (needs the original video, named in <work>/source.txt
and found in C:\\TFTSquireData\\videos\\inbox or done):
    python -m training.purchases <work folder> [--mode ranked|tockers]

At one frame a second, several buys land in the same frame (two Elises in one second, five
units on the bench at once), so a buy can't be told from its neighbours. Here, every second in
which a shop card went empty is cut again from the video at 15 fps. In those frames each click
is its own step: a card turns into a flat empty slot, and within ~0.4 s the bought unit lands
on the bench in a bright yellow flash at its feet (process_video.glow). Each flash goes to the
most recent buy before it (0-1 frames in practice). Bench slots aren't used to find the unit:
the bought card's tooltip covers most of the bench while the mouse rests on it. A buy that
makes a 2-star has no new unit and no flash, and is skipped.

The unit is then followed in the 15 fps frames, and afterwards in the 1 fps frames, while it
stays in its bench slot and looks the same. Writes <work>/labels.jsonl (every labelled crop,
with its crop folder); training.label_purchases builds the report from it.
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
from pathlib import Path

import cv2

from training.label_purchases import DATA, look, same_unit
from training.process_video import REPO, SHOP_SHIFT, read_frame
from squire_engine.items import ItemReader
from squire_engine.shop import ShopReader

FPS = 15
STAY = 3  # a bought card stays a flat empty slot for at least this many frames
APPEAR = 6  # frames (0.4 s) after the card empties for the landing flash to start
GLOW_ON = 0.05  # landing-flash share under a unit (training.process_video.glow); idle units ~0-0.04
GLOW_GAP = 12  # one landing flash lasts ~0.5 s: no second onset in the same slot within this
AMBIGUOUS = 2  # frames: a skipped buy this close to a landing makes its owner a guess
GAP = 20  # frames (1.3 s) a followed unit may be hidden (tooltip, drag) before following ends


def bench(line: dict) -> dict[int, dict]:
    return {
        u["benchSlot"]: u
        for u in line["units"]
        if u["side"] == "mine" and u["zone"] == "bench" and u["benchSlot"] is not None
    }


def windows(reads: list[dict]) -> list[tuple[int, int]]:
    """(first, last) 1 fps frame index of each run of seconds in which a card went empty.

    Also every second in which the shop changed (reroll, new round) and a slot ends up empty:
    a card bought within a second of a reroll is never seen at 1 fps (Game 3: every Lulu)."""

    def rerolled(a: dict, b: dict) -> bool:
        # A new card in a slot (bought slots stay empty until a reroll or a new round).
        return any(b["shop"][k]["id"] and a["shop"][k]["id"] != b["shop"][k]["id"] for k in range(5))

    hits = [
        i for i in range(1, len(reads))
        if reads[i - 1]["shopOpen"] and reads[i]["shopOpen"]
        and (any(reads[i - 1]["shop"][k]["sure"] and reads[i - 1]["shop"][k]["id"]
                 and reads[i]["shop"][k]["empty"] for k in range(5))
             or (rerolled(reads[i - 1], reads[i]) and any(s["empty"] for s in reads[i]["shop"])))
    ]
    out: list[tuple[int, int]] = []
    for i in hits:
        if out and i - out[-1][1] <= 2:
            out[-1] = (out[-1][0], i)
        else:
            out.append((i - 1, i))
    return out


def find_video(work: Path) -> Path:
    name = (work / "source.txt").read_text(encoding="utf-8").strip()
    for folder in ("videos/inbox", "videos/done"):
        if (DATA / folder / name).exists():
            return DATA / folder / name
    raise SystemExit(f"video not found: {name}")


def cut(video: Path, start: float, dur: float, out: Path) -> list[Path]:
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    subprocess.run(
        ["ffmpeg", "-v", "error", "-ss", f"{start:.2f}", "-i", str(video), "-t", f"{dur:.2f}",
         "-vf", f"fps={FPS}", "-q:v", "2", str(out / "h%04d.jpg")],
        check=True,
    )
    return sorted(out.glob("h*.jpg"))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("work", type=Path)
    ap.add_argument("--mode", default="ranked", choices=sorted(SHOP_SHIFT))
    args = ap.parse_args()
    work, shift = args.work, SHOP_SHIFT[args.mode]
    reads = [json.loads(l) for l in open(work / "reads.jsonl", encoding="utf-8")]
    video = find_video(work)
    hf_name = work.name + "_hf"
    hf_dir = DATA / "crops/units" / hf_name
    hf_dir.mkdir(parents=True, exist_ok=True)
    shop = ShopReader(REPO / "assets", REPO / "data", "set-19")
    items = ItemReader(None, None)
    labels: list[dict] = []
    bought: list[dict] = []
    skipped: list[dict] = []
    buys = 0
    wins = windows(reads)
    for w, (a, b) in enumerate(wins):
        # 1 fps frame index i (f{i+1:05d}) sits at about i seconds into the video.
        start, end = a - 0.5, b + 1.5
        frames = cut(video, start, end - start, work / "hifps" / f"w{w:03d}")
        shop._last = [None] * len(shop._last)
        seq = [read_frame(cv2.imread(str(p)), shop, items, shift, hf_dir, f"w{w:03d}_{p.stem}") for p in frames]
        # Buys, in order: a card turns into a flat empty slot and stays one (a hovered card glows
        # and stops matching for a moment: that is not a buy).
        events = []
        for j in range(1, len(seq)):
            prev = seq[j - 1]
            if not (prev["shopOpen"] and seq[j]["shopOpen"]):
                continue
            for k in range(5):
                if prev["shop"][k]["sure"] and prev["shop"][k]["id"] and all(
                    seq[m]["shopOpen"] and seq[m]["shop"][k]["flat"] for m in range(j, min(j + STAY, len(seq)))
                ):
                    events.append((j, prev["shop"][k]["id"]))
        # Landings, in order: a bench unit starts to glow (the bought unit's landing flash).
        # The shop card's tooltip can hide most of the bench while the mouse rests on a card, so
        # bench slots can't be trusted to be free; the flash marks the new unit wherever it lands.
        onsets = []
        for m in range(len(seq)):
            for slot, u in bench(seq[m]).items():
                was = bench(seq[m - 1]).get(slot) if m else None
                if u["glow"] >= GLOW_ON and not (was and was["glow"] >= GLOW_ON):
                    if not any(s == slot and m - o <= GLOW_GAP for o, s in onsets):
                        onsets.append((m, slot))
        # Each landing goes to the most recent buy before it, not the oldest one still waiting:
        # a buy that merged into a 2-star never lands, and pairing in order would hand it the
        # NEXT buy's landing (game 1: 14 buys labelled as the champion bought just before).
        # Real landings come 0-1 frames after the buy at 15 fps.
        # Landings in the same frame go to the buys in order, leftmost slot first (the game fills
        # the leftmost free slot). When a buy that didn't get a landing sits within AMBIGUOUS
        # frames of one that did, either could own it: both are dropped rather than guessed
        # (game 1: Ahri then Aurora 2 frames apart, one landing, and it was Ahri).
        owner: dict[int, int] = {}  # event index -> onset index
        unsure: set[int] = set()
        frames_on = sorted({m for m, _ in onsets})
        for m in frames_on:
            group = sorted((n for n, (o, _) in enumerate(onsets) if o == m), key=lambda n: onsets[n][1])
            cands = sorted((e for e, (j, _) in enumerate(events)
                            if e not in owner and e not in unsure and j <= m <= j + APPEAR),
                           key=lambda e: events[e][0])
            take = cands[-len(group):] if cands else []
            rest = cands[: len(cands) - len(take)]
            if rest and take and m - events[rest[-1]][0] <= AMBIGUOUS:
                unsure.update(take + rest[-1:])
                continue
            for e, n in zip(take, group):
                owner[e] = n
        for e, (j, champ) in enumerate(events):
            match = owner.get(e)
            if match is None:
                why = "unsure which buy landed" if e in unsure else "no landing glow"
                skipped.append({"champion": champ, "window": w, "frame": j, "why": why})
                continue  # merged into a 2-star (no new unit), or the bench was covered
            land, slot = onsets[match]
            buys += 1
            bought.append({"champion": champ, "window": w, "frame": j, "slot": slot, "land": land, "buy": buys})
            # Follow the unit in its slot: frames where it's hidden (tooltip) are skipped, a
            # different-looking unit or a long absence ends it; flash frames aren't used as crops.
            stars, last, gap, done = None, None, 0, False
            for m in range(land, len(seq)):
                u = bench(seq[m]).get(slot)
                if not u or not u["crop"]:
                    gap += 1
                    if gap > GAP:
                        done = True
                        break
                    continue
                gap = 0
                stars = stars or u["stars"]
                if u["stars"] and stars and u["stars"] != stars:
                    done = True
                    break
                now_look = look(hf_dir, u["crop"])
                if last is not None and not same_unit(last, now_look):
                    done = True
                    break
                last = now_look
                if u["glow"] < GLOW_ON:
                    labels.append({"buy": buys, "dir": hf_name, "crop": u["crop"], "champion": champ, "stars": u["stars"]})
            if not done:
                # still there at the end of the clip: keep following at 1 fps
                for i in range(b + 1, len(reads)):
                    u = bench(reads[i]).get(slot)
                    if not u or not u["crop"] or (u["stars"] and stars and u["stars"] != stars):
                        break
                    now_look = look(DATA / "crops/units" / work.name, u["crop"])
                    if last is not None and not same_unit(last, now_look):
                        break
                    last = now_look
                    labels.append({"buy": buys, "dir": work.name, "crop": u["crop"], "champion": champ, "stars": u["stars"]})
        shutil.rmtree(work / "hifps" / f"w{w:03d}")
        print(f"window {w + 1}/{len(wins)}: {buys} buys, {len(labels)} crops", flush=True)
    with open(work / "labels.jsonl", "w", encoding="utf-8") as f:
        for l in labels:
            f.write(json.dumps({**l, "game": work.name}) + "\n")
    with open(work / "buys_skipped.jsonl", "w", encoding="utf-8") as f:
        for x in skipped:
            f.write(json.dumps(x) + "\n")
    with open(work / "buys.jsonl", "w", encoding="utf-8") as f:
        for x in bought:
            f.write(json.dumps(x) + "\n")
    print(f"{buys} buys, {len(labels)} labelled crops")


if __name__ == "__main__":
    main()
