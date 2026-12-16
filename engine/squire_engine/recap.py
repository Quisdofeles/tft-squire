"""The combat recap: after a fight the game shows, over the player list, "<my name> / Damage
Dealt" and one row per unit of mine that fought: its champion's portrait (a 45 px square with a
frame in its cost's colour, its stars over the bottom edge: not read, too small to count
reliably), the damage it did and a bar. Rows
are sorted by damage, so they tell which champions fought, not where they stood.

Measured on the owner's five recorded matches (ranked and Double Up), 1440p: the first portrait's
art at x 2342, y 448 (Double Up: 459, its header is taller), a row every ~65.2 px, at most 11
rows. While the rows slide in, and on the last rows, they sit a few px off: each row is searched
±SEARCH_Y px. A long list scrolls: then a gold scrollbar runs down its right side (x ~2528) and
the lowest-damage units are hidden (the owner's 11-unit board showed 9), so the list is only
complete without it.

Each portrait's top part (the stars cover its bottom) is matched against the champions' icons
(assets/<set>/champions/icons, the same pictures) by normalised correlation, all at once: one
matrix product per row. Summoned units (a white mask on dark: no champion icon) and empty rows
fall under PRESENT.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import cv2
import numpy as np

from .confidence import match_confidence, read
from .frame import Frame

#: The first row's portrait art (inside its frame), 1440p window px, per mode: my column, and
#: the opponent's column left of it (shown when the owner leaves it open: the arrow beside it).
ART_X = 2342
OPP_ART_X = 2091
ART_Y = {"ranked": 448, "doubleup": 459}
PITCH = 65.2
ART = 39
#: Rows of the art matched (the stars cover the rest).
TOP = 28
MAX_ROWS = 11
SEARCH_Y, SEARCH_X = 3, 1
#: A row holds a portrait when its art has this much contrast (an empty row is flat dark teal)...
CONTRAST = 18.0
#: ...and a champion when its best match scores this (an empty row scored 0.56 with Zac, the
#: dark icon; real portraits 0.61-0.93)...
PRESENT = 0.6
#: ...this far ahead of the runner-up.
MARGIN = 0.12
#: Left of a column's first portrait, the recap's own plain dark teal panel (BGR ~33, 32, 19; std
#: 6-8 in all 40 recaps of the owner's matches, 17+ everywhere else at that spot).
PANEL_DX, PANEL_W = -24, 16
PANEL_BGR = (33, 32, 19)
PANEL_STD, PANEL_DIFF = 12.0, 15.0
#: The scrollbar: its column (from the portraits' left) and the share of it that must be gold.
SCROLL_DX = (182, 192)
SCROLL_SHARE = 0.25
#: The column's heading: the player's name, over "Damage Dealt" ("Opponent" in PvE rounds).
NAME_DX, NAME_W = -20, 250
NAME_DY = (-110, -80)
PVE_NAME = "opponent"


class RecapReader:
    def __init__(self, assets: Path, data: Path, set_id: str, text=None):
        champs = json.loads((data / "sets" / set_id / "champions.json").read_text(encoding="utf-8"))
        ids, refs = [], []
        for c in champs:
            im = cv2.imread(str(assets / c["iconPath"]), cv2.IMREAD_COLOR)
            if im is None:
                continue
            ids.append(c["id"])
            refs.append(cv2.resize(im, (ART, ART), interpolation=cv2.INTER_AREA)[:TOP].astype(np.float32).ravel())
        r = np.array(refs)
        r -= r.mean(axis=1, keepdims=True)
        self.refs = r / (np.linalg.norm(r, axis=1, keepdims=True) + 1e-6)
        self.ids = ids
        #: The text model (ocr.TextReader, shared with the player list) for the opponent's name.
        self.text = text
        self._last: dict[str, tuple[np.ndarray, dict]] = {}

    def _row(self, img: np.ndarray, x0: int, y0: int):
        """Best (score, runner-up, id, x, y, contrast) for a row around (x0, y0) in region px."""
        patches, where = [], []
        for dy in range(-SEARCH_Y, SEARCH_Y + 1):
            for dx in range(-SEARCH_X, SEARCH_X + 1):
                x, y = x0 + dx, y0 + dy
                if x < 0 or y < 0:
                    continue
                p = img[y : y + TOP, x : x + ART]
                if p.shape[:2] != (TOP, ART):
                    continue
                patches.append(p.astype(np.float32).ravel())
                where.append((x, y))
        if not patches:
            return None
        p = np.array(patches)
        contrast = p.std(axis=1)
        p -= p.mean(axis=1, keepdims=True)
        p /= np.linalg.norm(p, axis=1, keepdims=True) + 1e-6
        s = p @ self.refs.T  # patches x champions
        k = int(np.argmax(s.max(axis=1)))
        row = s[k]
        order = np.argsort(-row)[:2]
        return float(row[order[0]]), float(row[order[1]]), self.ids[order[0]], where[k][0], where[k][1], float(contrast[k])

    def _column(self, frame: Frame, region_name: str, art_x: int, mode: str, name: bool) -> dict:
        region = frame.regions.get(region_name)
        empty = {"status": "ok", "value": None, "units": [], "complete": False}
        if region is None or mode not in ART_Y:
            return empty
        img = region.image
        ax, ay = region.local(art_x / 2560, ART_Y[mode] / 1440)
        x0, y0 = round(ax), round(ay)
        bg = img[y0 : y0 + ART + 6, max(x0 + PANEL_DX, 0) : max(x0 + PANEL_DX + PANEL_W, 0)].astype(np.float32)
        if bg.size == 0 or float(bg.std()) > PANEL_STD or float(np.abs(bg.reshape(-1, 3).mean(0) - PANEL_BGR).max()) > PANEL_DIFF:
            return empty  # no recap: the common case, ~0.1 ms
        # The recap stays up a few seconds: an unchanged column keeps its read.
        col = img[:, max(x0 - 10, 0) : x0 + ART + 10]
        last = self._last.get(region_name)
        if last is not None and last[0].shape == col.shape and float(np.abs(last[0] - col).mean()) < 1.0:
            return last[1]
        units = []
        top_y = y0
        for i in range(MAX_ROWS):
            got = self._row(img, x0, round(y0 + i * PITCH))
            if got is None:
                break
            best, second, cid, x, y, contrast = got
            if contrast < CONTRAST:
                break  # an empty row: the list ends
            if i == 0 and (best < PRESENT or best - second < MARGIN):
                break  # no recap on screen (the player list, or something over it)
            conf = match_confidence(best, second, floor=0.5, good=0.8, margin_full=0.3)
            sure = best >= PRESENT and best - second >= MARGIN
            units.append({**read(cid if sure else None, conf if sure else 0.0), "best": round(best, 3)})
            x0, y0 = x, y - round(i * PITCH)  # follow the rows' drift
        out = empty
        if units:
            sc = img[round(top_y) : round(top_y + 8 * PITCH), max(x0 + SCROLL_DX[0], 0) : x0 + SCROLL_DX[1]].astype(np.int16)
            # The bar is dull gold (BGR ~47, 94, 98) on dark teal (~32, 31, 19).
            bar = (sc[:, :, 2] - sc[:, :, 0] > 35) & (sc[:, :, 1] - sc[:, :, 0] > 30) if sc.size else None
            gold = float(bar.any(axis=1).mean()) if bar is not None else 0.0
            out = {"status": "ok", "value": [u["value"] for u in units], "units": units, "complete": gold < SCROLL_SHARE}
            if name and self.text is not None:
                strip = img[max(round(top_y) + NAME_DY[0], 0) : max(round(top_y) + NAME_DY[1], 0), max(x0 + NAME_DX, 0) : x0 + NAME_DX + NAME_W]
                text, conf = self.text.read(strip, key=f"recap:{region_name}")
                out["name"] = read(text or None, conf if text else 0.0)
        self._last[region_name] = (col.astype(np.float32), out)
        return out

    def read(self, frame: Frame, mode: str) -> dict:
        """My column (which champions of mine fought) and, as "opponent", the other side's (their
        name and champions): {value, units, complete[, opponent]}."""
        mine = self._column(frame, "players", ART_X, mode, name=False)
        if mine["units"]:
            opp = self._column(frame, "recap_opp", OPP_ART_X, mode, name=True)
            if opp["units"]:
                mine = {**mine, "opponent": opp}
        return mine


#: A unit is named from the recap when its best champion beats any other it could be, by every
#: unit's reads, this many times over.
ASSIGN_MARGIN = math.log(20)
#: A champion a unit's read doesn't list at all (the model can miss: Dr. Mundo read as Kennen).
ASSIGN_FLOOR = 1e-4


def assign(cands: list[list[tuple[str, float]]], champions: list[str]) -> dict[int, str]:
    """My board's units (each its (champion, p) guesses) against the recap's champions (one per
    unit, as many as there are units): the likeliest way to give each unit one of them, and for
    each unit the champion it gets when that beats its every other possible champion by
    ASSIGN_MARGIN. Exact (bitmask DP: forward and backward), at most ~11 units."""
    n = len(cands)
    if n == 0 or n != len(champions) or n > 12:
        return {}
    w = [[math.log(max(dict(c).get(ch, 0.0), ASSIGN_FLOOR)) for ch in champions] for c in cands]
    full = (1 << n) - 1
    neg = float("-inf")
    # f[mask]: units 0..|mask|-1 given the entries in mask; g[mask]: units |mask|.. given the rest.
    f = [neg] * (1 << n)
    f[0] = 0.0
    for mask in range(1 << n):
        if f[mask] == neg:
            continue
        i = bin(mask).count("1")
        if i == n:
            continue
        for e in range(n):
            if not mask >> e & 1:
                m2 = mask | 1 << e
                v = f[mask] + w[i][e]
                if v > f[m2]:
                    f[m2] = v
    g = [neg] * (1 << n)
    g[full] = 0.0
    for mask in range(full, -1, -1):
        if mask == full:
            continue
        i = bin(mask).count("1")
        best = neg
        for e in range(n):
            if not mask >> e & 1:
                v = w[i][e] + g[mask | 1 << e]
                if v > best:
                    best = v
        if best > g[mask]:
            g[mask] = best
    out: dict[int, str] = {}
    for i in range(n):
        per: dict[str, float] = {}
        for mask in range(1 << n):
            if bin(mask).count("1") != i or f[mask] == neg:
                continue
            for e in range(n):
                if not mask >> e & 1:
                    v = f[mask] + w[i][e] + g[mask | 1 << e]
                    if v > per.get(champions[e], neg):
                        per[champions[e]] = v
        ranked = sorted(per.items(), key=lambda kv: -kv[1])
        if ranked and (len(ranked) == 1 or ranked[0][1] - ranked[1][1] >= ASSIGN_MARGIN):
            out[i] = ranked[0][0]
    return out
