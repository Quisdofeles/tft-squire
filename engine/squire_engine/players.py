"""The player list on the right edge: every player's name, health and level, and the mode.

Ranked / Normal / Hyper Roll: 8 entries stacked down the right edge, sorted by health. Each has a
name on a dark pill (right-aligned at x ~2415, 1440p), health in a small box right of it, the
portrait, and the level on a small badge under the portrait's bottom right. One entry is drawn
big, with no name: the player whose board is on screen (me, unless I'm scouting).

Double Up: 4 teams of 2. A coloured bracket (yellow, purple, cyan, pink) joins each pair, the
team's shared health sits between the two, and each level badge is on the outer side (above the
first player, below the second). My name is drawn gold.

Names are found as lines of text (white or gold letters on a dark pill) and read with the text
model (ocr.py, any language, cached while the line doesn't change). Numbers are read with the
game font's digit templates (numbers.py). Measured on the owner's recordings (Game 1-4, ranked)
and Double Up screenshot (tests/fixtures/doubleup-1-3-1440p), 1440p.
"""

from __future__ import annotations

import re

import cv2
import numpy as np

from .confidence import read
from .frame import Frame
from .numbers import Glyphs
from .ocr import TextReader

#: Where name lines end (their right edge), 1440p window x: names end at 2400-2420.
NAME_RIGHT = (2395, 2420)
#: The big entry's health digits end right next to its portrait, further right than any name.
BIG_RIGHT = 2421
#: The strip searched for name lines.
NAME_X = (2190, 2426)
#: Letters: white (low saturation) or gold (my name in Double Up), on a dark pill.
TEXT_V = 150
WHITE_S = 60
GOLD_H, GOLD_S = (17, 24), 140
PILL_DARK = 130
#: A row of a text line has at least this many letter pixels (keeps out ring and art speckle).
ROW_MIN = 8
LINE_H = (6, 34)
#: Ranked: health box right of the name, level badge under the portrait's bottom right
#: (searched over a few heights).
HEALTH_X = (2428, 2478)
HEALTH_DIGIT_H = 11
BADGE_X = (2520, 2554)
BADGE_DY = (30, 44)
BADGE_DIGIT_H = 10
#: Double Up: the shared health between the pair, the badges above / below, the bracket.
DU_HEALTH_X = (2416, 2474)
DU_HEALTH_DY = (34, 72)
DU_HEALTH_DIGIT_H = 15
DU_BADGE_X = (2484, 2518)
DU_BADGE_UP = (-40, -24)
DU_BADGE_DOWN = (26, 44)
DU_BADGE_DIGIT_H = 12
BRACKET_X = (2528, 2552)
#: A bracket is a long vertical run of one bright, saturated colour; ranked has none this long
#: (its portrait rings are under 60 px in any column).
BRACKET_RUN = 120
TEAM_HUES = {"yellow": (18, 35), "purple": (125, 150), "cyan": (85, 105), "pink": (150, 175)}


def _lines(img: np.ndarray, x0: int) -> list[tuple[int, int, int, int, bool]]:
    """Text lines in a strip: (top, bottom, left, right, gold), in the strip's pixels; x0 is the
    strip's left edge in window pixels (for NAME_RIGHT)."""
    if img.size == 0:
        return []
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    h, s, v = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
    # On the pill = dark pill within a few px on BOTH sides: pale sky right next to a short pill
    # (a 3-letter name) only has the pill on one side, and passed as letters on every row.
    k = np.ones((9, 7), np.uint8)
    dark = (cv2.erode(v, k, anchor=(6, 4)) < PILL_DARK) & (cv2.erode(v, k, anchor=(0, 4)) < PILL_DARK)
    white = (v > TEXT_V) & (s < WHITE_S)
    gold = (v > TEXT_V) & (s > GOLD_S) & (h >= GOLD_H[0]) & (h <= GOLD_H[1])
    text = (white | gold) & dark
    on = text.sum(axis=1) >= ROW_MIN
    out, y, n = [], 0, len(on)
    while y < n:
        if not on[y]:
            y += 1
            continue
        top, gap = y, 0
        while y < n and (on[y] or gap < 2):
            gap = 0 if on[y] else gap + 1
            y += 1
        bottom = y - gap
        if LINE_H[0] <= bottom - top <= LINE_H[1]:
            cols = np.nonzero(text[top:bottom].any(axis=0))[0]
            if cols.size and cols[-1] - cols[0] >= 8:
                g = gold[top:bottom].sum() > 0.5 * text[top:bottom].sum()
                out.append((top, bottom, int(cols[0]), int(cols[-1]) + 1, bool(g)))
    return out


def _longest_vertical_run(mask: np.ndarray) -> int:
    """The longest run of True down any column."""
    m = mask.astype(np.int32)
    run = np.zeros(m.shape[1], np.int32)
    best = 0
    for row in m:
        run = (run + 1) * row
        best = max(best, int(run.max()))
    return best


def clean_name(text: str) -> str:
    """The pill's rounded ends sometimes read as brackets or bars."""
    return text.strip(" ()[]{}|/\\<>'\"`.,:;-_")


def name_key(text: str) -> str:
    """For comparing reads of one name: case, spaces and look-alike letters don't count."""
    t = text.lower().translate(str.maketrans({"0": "o", "ø": "o", "1": "l", "i": "l", "|": "l", "5": "s"}))
    return re.sub(r"[\s\W_]+", "", t)


class PlayerListReader:
    def __init__(self, digits: Glyphs, text: TextReader | None = None):
        self.digits = digits
        self.text = text or TextReader()

    def _number(self, img: np.ndarray, digit_h: float, max_chars: int = 3) -> tuple[int | None, float]:
        if img.size == 0:
            return None, 0.0
        best: tuple[int | None, float] = (None, 0.0)
        # The top players' portrait rings are gold, and their pale highlight can touch a level
        # badge's digit (a "5" read as "7"): a whiter-only cut splits them. The surer read wins.
        for max_s in (110, 60):
            t, conf, _ = self.digits.text(img, digit_h, max_chars=max_chars, max_s=max_s)
            if t and t.isdigit() and conf > best[1]:
                best = (int(t), conf)
        return best

    def _best_number(self, img: np.ndarray, rows: range, half: int, x: tuple[int, int], digit_h: float) -> tuple[int | None, float]:
        best: tuple[int | None, float] = (None, 0.0)
        for cy in rows:
            got = self._number(img[max(0, cy - half) : cy + half, x[0] : x[1]], digit_h, 2)
            if got[0] is not None and got[1] > best[1]:
                best = got
        return best

    def mode(self, frame: Frame) -> tuple[str | None, dict[int, str]]:
        """'doubleup' when the team brackets are there, 'ranked' when the list is there without
        them, None when there's no list. Also each bracket's colour by window y (Double Up)."""
        region = frame.captured.get("players")
        if region is None:
            return None, {}
        img = region.image
        # Window x (1440p, 16:9 = 2560 wide) -> this region's pixels.
        to_px = lambda wx: int(round(wx / 2560 * region.window_w - region.rect.x * region.window_w))  # noqa: E731
        strip = img[:, max(0, to_px(BRACKET_X[0])) : to_px(BRACKET_X[1])]
        if strip.size == 0:
            return None, {}
        hsv = cv2.cvtColor(strip, cv2.COLOR_BGR2HSV)
        sat = (hsv[:, :, 1] > 140) & (hsv[:, :, 2] > 140)
        colours: dict[int, str] = {}
        if _longest_vertical_run(sat) >= BRACKET_RUN:
            hue = hsv[:, :, 0]
            for y in range(0, sat.shape[0], 8):
                on = sat[y]
                if on.sum() >= 2:
                    hval = float(np.median(hue[y][on]))
                    for name, (a, b) in TEAM_HUES.items():
                        if a <= hval <= b:
                            colours[int(round(region.rect.y * 1440 + y))] = name
            return "doubleup", colours
        return "ranked", {}

    def read(self, frame: Frame, mode: str) -> dict:
        region = frame.captured.get("players")
        if region is None:
            return {"status": "ok", "reason": "no player list region", "entries": [], "viewed": None}
        img = region.image
        ox, oy = region.rect.x * region.window_w, region.rect.y * 1440  # the region's window offset (1440p px)
        sx0, sx1 = int(round(NAME_X[0] - ox)), int(round(NAME_X[1] - ox))
        lines = _lines(img[:, max(0, sx0) : sx1], NAME_X[0])
        entries = []
        big = None
        for top, bottom, left, right, gold in lines:
            wl, wr = left + NAME_X[0], right + NAME_X[0]
            cy = (top + bottom) // 2  # region pixels
            if bottom - top >= 16 and wr >= BIG_RIGHT:
                # Big digits left of a portrait: the big entry's health ("96", "X 62", "< 86";
                # the icons left of the number are left out).
                crop = img[max(0, top - 6) : bottom + 6, max(0, sx0 + right - 56) : sx0 + right + 3]
                text, conf = self.text.read(crop, key=f"big:{(cy + int(oy)) // 12}")
                digits = re.sub(r"\D", "", text)[-3:]
                hv = int(digits) if digits and int(digits) <= 100 else None
                # Bright sky behind the list can make a tall "line" too: one with a number wins.
                if big is None or (hv is not None and big["health"]["value"] is None):
                    big = {"y": round((cy + oy) / 1440, 4), "health": read(hv, conf if hv is not None else 0.0)}
                continue
            if not NAME_RIGHT[0] <= wr <= NAME_RIGHT[1]:
                continue  # a kill notification card or art, not a name pill
            crop = img[max(0, cy - 15) : cy + 15, max(0, sx0 + left - 10) : min(img.shape[1], sx0 + right + 4)]
            text, conf = self.text.read(crop, key=f"{mode}:{(cy + int(oy)) // 12}")
            name = clean_name(text)
            if len(name_key(name)) < 2:
                continue
            entries.append({"y": round((cy + oy) / 1440, 4), "cy": cy, "name": read(name, conf), "gold": gold})
        to_px = lambda wx: int(round(wx - ox))  # noqa: E731
        if mode == "doubleup":
            _, colours = self.mode(frame)
            for i, e in enumerate(entries):
                upper = i % 2 == 0
                dy = DU_BADGE_UP if upper else DU_BADGE_DOWN
                e["level"] = read(*self._best_number(img, range(e["cy"] + dy[0], e["cy"] + dy[1] + 1, 3), 13, (to_px(DU_BADGE_X[0]), to_px(DU_BADGE_X[1])), DU_BADGE_DIGIT_H))
                if upper:
                    hv, hc = self._number(img[e["cy"] + DU_HEALTH_DY[0] : e["cy"] + DU_HEALTH_DY[1], to_px(DU_HEALTH_X[0]) : to_px(DU_HEALTH_X[1])], DU_HEALTH_DIGIT_H)
                    e["health"] = read(hv, hc)
                else:
                    e["health"] = entries[i - 1]["health"]
                wy = e["cy"] + oy
                near = [c for y, c in colours.items() if abs(y - (wy + (40 if upper else -40))) < 60]
                e["team"] = max(set(near), key=near.count) if near else None
                e["teamIndex"] = i // 2
        else:
            for e in entries:
                cy = e["cy"]
                e["health"] = read(*self._number(img[cy - 13 : cy + 13, to_px(HEALTH_X[0]) : to_px(HEALTH_X[1])], HEALTH_DIGIT_H))
                e["level"] = read(*self._best_number(img, range(cy + BADGE_DY[0], cy + BADGE_DY[1] + 1, 3), 13, (to_px(BADGE_X[0]), to_px(BADGE_X[1])), BADGE_DIGIT_H))
        for e in entries:
            e.pop("cy")
            e["me"] = e.pop("gold")
        return {"status": "ok", "entries": entries, "big": big}
