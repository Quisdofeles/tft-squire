"""Units on the board and bench: star level (from the health bar) and where each one stands.

Star level: the marker at the left end of every health bar has a different shape per level,
outlined in dark navy: a bronze chevron (1 star), a silver diamond (2), a gold double chevron
(3). Matching on brightness (max of the colour channels) keeps the shape and ignores the floor's
colour behind it. The three reference markers (squire_engine/stars/1-3.png, 1440p) are cut from the
owner's frames (tests/fixtures/tockers-1-7, stage-1-5). On every bar of the fixtures, 720p-4K,
the right shape leads the next by 0.15+ (a partly covered marker can score as low as 0.38).

Where a unit stands: green bar = mine, red = an enemy's (the bar finder tells them apart). My
units are placed by the spot under their bar (layout.UNIT_FROM_BAR_RIGHT / UNIT_BELOW_BAR_TOP):
below the middle of the gap between the board's near row and the bench = the bench (nearest of
the 9 squares), else my half of the board (nearest of the 4 x 7 hexes). Bars are higher for
taller champions, so the hex is a best guess; bench vs board is clear (the gap is ~150 px).
In combat units move and can stand anywhere: a spot outside my half gets no hex.

Which champion each unit is: champions.py (a trained classifier).
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

from . import layout as L
from .confidence import match_confidence, read

REF = L.REF_H
STARS_DIR = Path(__file__).resolve().parent / "stars"
#: The marker box, relative to the bar's right end (x) and top (y), 1440p: the templates' size.
BOX_X = (-122, -84)
BOX_Y = (-8, 26)
#: Room either way for a bar measured a few pixels off.
SLACK = 4


class StarReader:
    def __init__(self) -> None:
        self.templates = {n: cv2.imread(str(STARS_DIR / f"{n}.png"), cv2.IMREAD_GRAYSCALE).astype(np.float32) for n in (1, 2, 3)}

    def read(self, img: np.ndarray, right: float, top: float) -> dict:
        h, w = img.shape[:2]
        x0, x1 = int(round(right + BOX_X[0] - SLACK)), int(round(right + BOX_X[1] + SLACK))
        y0, y1 = int(round(top + BOX_Y[0] - SLACK)), int(round(top + BOX_Y[1] + SLACK))
        if x0 < 0 or y0 < 0 or x1 > w or y1 > h:
            return read(None, 0.0, reason="marker outside the frame")
        bright = img[y0:y1, x0:x1].max(axis=2).astype(np.float32)
        scores = {n: float(cv2.matchTemplate(bright, t, cv2.TM_CCOEFF_NORMED).max()) for n, t in self.templates.items()}
        ranked = sorted(scores, key=scores.get, reverse=True)
        best, second = scores[ranked[0]], scores[ranked[1]]
        return read(ranked[0], match_confidence(best, second, floor=0.2, good=0.5, margin_full=0.15))


def place(x: float, y: float, colour: str) -> dict:
    """Where a unit whose spot is (x, y) (window fractions) stands. The near half and the bench
    are the board's owner's: mine on my board, a scouted player's on theirs (their units have red
    bars there), so the hex / bench square is worked out for every bar; `side` says whose bar."""
    side = "mine" if colour == "green" else "enemy" if colour == "red" else "unknown"
    near_row_y = L.BOARD_ROWS[-1][0]
    if y > (near_row_y + L.UNIT_BENCH_Y) / 2:
        slot = int(round((x - L.UNIT_BENCH_X0) / L.UNIT_BENCH_PITCH))
        return {"side": side, "zone": "bench", "hex": None, "benchSlot": min(max(slot, 0), L.UNIT_BENCH_SLOTS - 1)}
    gaps = [L.BOARD_ROWS[i + 1][0] - L.BOARD_ROWS[i][0] for i in range(len(L.BOARD_ROWS) - 1)]
    if y < L.BOARD_ROWS[0][0] - gaps[0] * 0.6:
        return {"side": side, "zone": "board", "hex": None, "benchSlot": None}
    r = min(range(len(L.BOARD_ROWS)), key=lambda i: abs(L.BOARD_ROWS[i][0] - y))
    row = L.BOARD_ROWS[r]
    col = int(round((x - row[1]) / row[2]))
    if not 0 <= col < L.BOARD_COLS:
        return {"side": side, "zone": "board", "hex": None, "benchSlot": None}
    return {"side": side, "zone": "board", "hex": [r, col], "benchSlot": None}


#: Combat hides the bench's health bars. Each square is then read by the champion model with the
#: crop it would get from a bar at the usual spot: the bar's right end and top, 1440p reference
#: pixels from the square's centre (the median of the bench bars in the owner's 4-6 frame; a
#: taller or shorter champion's real bar is within ~30 px and still reads the same).
PROBE_BAR = (45, -109)
#: A square whose best read is below this is empty (empty squares read 0.07-0.11 there; units
#: 0.79+).
PROBE_EMPTY_BELOW = 0.2


def probe_bench(region, champions, units: list[dict], only=None) -> list[dict]:
    """My bench squares (all, or the ones in `only`) without a bar of mine on them, read without
    bars. Each is a unit {probe: True, side: "mine", benchSlot, champion, empty}: no stars or items
    (they hang off the bar)."""
    if region is None or champions is None or getattr(champions, "session", None) is None:
        return []
    taken = {u["benchSlot"] for u in units if u["side"] == "mine" and u.get("benchSlot") is not None}
    spots, slots = [], []
    for s in range(L.UNIT_BENCH_SLOTS):
        if s in taken or (only is not None and s not in only):
            continue
        cx, cy = region.local(L.UNIT_BENCH_X0 + s * L.UNIT_BENCH_PITCH, L.UNIT_BENCH_Y)
        spots.append({"right": cx + PROBE_BAR[0], "top": cy + PROBE_BAR[1]})
        slots.append(s)
    out = []
    for s, r in zip(slots, champions.read(region.image, spots) if spots else []):
        out.append({"probe": True, "side": "mine", "zone": "bench", "hex": None, "benchSlot": s,
                    "champion": r, "empty": r["confidence"] < PROBE_EMPTY_BELOW})
    return out
