"""Training data from a recorded game: read every sampled frame, cut out every unit.

    python -m training.process_video <work folder>      (run from engine/)

The work folder (C:\\TFTSquireData\\work\\<game>) holds frames/fNNNNN.jpg, one a second, made by
ffmpeg from the owner's recording. For each frame this writes one line to reads.jsonl:
the shop (5 cards), and every health bar found (colour, star level, place, crop file), and
saves a crop of each unit to C:\\TFTSquireData\\crops\\units\\<game>\\. Nothing here goes into
the repo or the app: it is offline tooling for building training data.

Layout: the shop panel's position depends on the game mode (Ranked / Hyper Roll: 137 px further
right at 1440p than Tocker's Trials, measured on the owner's first ranked recording). Pass
--mode tockers for Tocker's Trials recordings.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from squire_engine import layout as L  # noqa: E402
from squire_engine.frame import Frame  # noqa: E402
from squire_engine.items import ItemReader  # noqa: E402
from squire_engine.shop import ART_H, ART_W, ShopReader  # noqa: E402
from squire_engine.units import place  # noqa: E402

REPO = HERE.parent.parent
DATA = Path("C:/TFTSquireData")
#: The shop's sideways shift from the Tocker's Trials layout, 1440p pixels, per mode.
SHOP_SHIFT = {"ranked": 137, "tockers": 0}
#: A unit's crop, relative to its bar's right end (x) and top (y), 1440p: the bar's own width
#: and the body under it (tall champions reach above the bar's left part; small ones end ~110 px
#: below its top).
#: The shop is open only while its Reroll button shows: dragging a unit turns the shop into
#: "Sell for Ng" and scouting / combat can close it, and Braum's card art matched those flat
#: panels (~0.7) in game01. Template: the Reroll arrow (owner's ranked recording, 1440p),
#: searched at x 473..593 (+ the mode's shift), y 1330..1440. Open frames score 0.6+, closed 0.5-.
REROLL = cv2.imread(str(HERE / "reroll.png"), cv2.IMREAD_GRAYSCALE)
REROLL_X = (473, 593)
REROLL_Y = (1330, 1440)
REROLL_OPEN = 0.58
CROP_X = (-170, 30)
CROP_Y = (-40, 160)


def shop_open(gray: np.ndarray, shift: int) -> bool:
    win = gray[REROLL_Y[0] : REROLL_Y[1], REROLL_X[0] + shift : REROLL_X[1] + shift]
    return float(cv2.matchTemplate(win, REROLL, cv2.TM_CCOEFF_NORMED).max()) >= REROLL_OPEN


def read_shop(shop: ShopReader, gray: np.ndarray, shift: int) -> list[dict] | None:
    """The 5 shop cards of a full 1440p grey frame; None while the shop isn't open."""
    if not shop_open(gray, shift):
        return None
    out = []
    W = gray.shape[1]
    for i in range(L.SHOP_SLOTS):
        x0 = int(round(L.SHOP_X0 * W + i * L.SHOP_PITCH * W)) + shift
        y0 = int(round(L.SHOP_Y * 1440))
        art = gray[y0 : y0 + round(L.SHOP_ART_H * 1440), x0 : x0 + round(L.SHOP_ART_W * 1440)]
        small = cv2.resize(art, (ART_W, ART_H), interpolation=cv2.INTER_AREA)
        out.append(shop._slot(i, small, True))
    return out


#: The landing glow: a bought unit lands on the bench in a bright yellow-white flash at its feet
#: (~0.5 s). Measured in a box under the bar, 1440p px from the bar's right end / top.
GLOW_X = (-150, -10)
GLOW_Y = (70, 175)


def glow(img: np.ndarray, right: int, top: int) -> float:
    """Share of the box under a unit that is landing-glow yellow."""
    box = img[max(0, top + GLOW_Y[0]) : top + GLOW_Y[1], max(0, right + GLOW_X[0]) : right + GLOW_X[1]]
    if box.size == 0:
        return 0.0
    b, g, r = (box[..., c].astype(np.int16) for c in range(3))
    return float(((r > 215) & (g > 195) & (r - b > 35)).mean())


def read_frame(img, shop: ShopReader, items: ItemReader, shift: int, crops_dir: Path, stem: str,
               compressed: bool = False, purple: bool = False) -> dict:
    """One frame's shop and units; unit crops are written to crops_dir as <stem>_<k>.png."""
    if img.shape[0] != 1440:
        img = cv2.resize(img, (round(img.shape[1] * 1440 / img.shape[0]), 1440), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    cards = read_shop(shop, gray, shift)
    frame = Frame.from_screenshot(img)
    region = frame.regions["board"]
    units = []
    for k, bar in enumerate(items.find_bars(frame, compressed, purple)):
        stars = items.stars.read(region.image, bar["right"], bar["top"])
        wx, wy = bar["window"]
        R, T = round(wx * img.shape[1]), round(wy * 1440)
        x0, x1, y0, y1 = R + CROP_X[0], R + CROP_X[1], T + CROP_Y[0], T + CROP_Y[1]
        crop_file = None
        if x0 >= 0 and y0 >= 0 and x1 <= img.shape[1] and y1 <= img.shape[0]:
            crop_file = f"{stem}_{k}.png"
            cv2.imwrite(str(crops_dir / crop_file), img[y0:y1, x0:x1])
        sx = (R - L.UNIT_FROM_BAR_RIGHT * 1440) / img.shape[1]
        sy = (T + L.UNIT_BELOW_BAR_TOP * 1440) / 1440
        units.append(
            {
                "bar": bar["colour"],
                "right": R,
                "top": T,
                "stars": stars["value"],
                "starsSure": stars["certain"],
                "crop": crop_file,
                "glow": round(glow(img, R, T), 3),
                **place(sx, sy, bar["colour"]),
            }
        )
    return {
        "shopOpen": cards is not None,
        # flat = a really empty slot (bought); empty but not flat = no card matched (hover glow...)
        "shop": [{"id": c["value"], "sure": c["certain"], "empty": c["empty"],
                  "flat": c["empty"] and c["confidence"] >= 0.9} for c in cards]
        if cards is not None
        else [{"id": None, "sure": False, "empty": False, "flat": False}] * L.SHOP_SLOTS,
        "units": units,
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("work", type=Path)
    ap.add_argument("--mode", default="ranked", choices=sorted(SHOP_SHIFT))
    # Public videos (YouTube) are lossy: bars' thin frame lines lose their navy colour.
    ap.add_argument("--compressed", action="store_true")
    ap.add_argument("--purple", action="store_true", help="the player's own bars are purple (a game setting)")
    args = ap.parse_args()
    game = args.work.name
    crops_dir = DATA / "crops" / "units" / game
    crops_dir.mkdir(parents=True, exist_ok=True)
    shop = ShopReader(REPO / "assets", REPO / "data", "set-19")
    items = ItemReader(None, None)  # only its bar finder and star reader are used
    frames = sorted((args.work / "frames").glob("f*.jpg"))
    out = (args.work / "reads.jsonl").open("w", encoding="utf-8")
    for n, path in enumerate(frames):
        img = cv2.imread(str(path))
        if img is None:
            continue
        line = read_frame(img, shop, items, SHOP_SHIFT[args.mode], crops_dir, path.stem, args.compressed, args.purple)
        line = {"frame": path.stem, "t": n, **line}
        out.write(json.dumps(line) + "\n")
        if n % 100 == 0:
            print(f"{n}/{len(frames)}", flush=True)
    out.close()
    print("done", len(frames))


if __name__ == "__main__":
    main()
