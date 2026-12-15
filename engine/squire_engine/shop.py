"""The shop: which champion is on each of the 5 cards at the bottom of the screen.

A shop card's art is a wide crop of the champion's splash, with the champion's traits written on
its left. Its right 150 x 145 px (1440p) is the same picture as the champion's Team Planner card
(the app's assets/<set>/champions/planner-cards, 256 px squares) drawn at 150 px, give or take
~10 px sideways. So the text-free right part of each card is matched against every champion's
planner card at that size, in grey (cards the player can't afford are drawn grey), at half
resolution (~3 ms a card). Measured on the owner's frames: the right champion scores 0.71-0.93,
the runner-up at most 0.65; two different champions' cards never look alike (at most 0.69).

Each card's name is also printed under its art: it's read with the text model (ocr.py, ~11 ms,
only when the card changed) and matched to the set's champion names. A clearly read name decides
(the art match can't tell some splashes apart well, e.g. Samira, Swain); when the name and the
art agree the read is sure; with no legible name (a tooltip over it) the art match alone decides.

Empty slots (bought, or the "Sell for" panel while a unit is dragged) are flat and dark. A card
that hasn't changed since the last frame keeps its result: the shop changes only on a buy, a
reroll or a new round.

Everything comes from the set's own data (champions.json, the planner cards), so a new set only
needs its data and assets.
"""

from __future__ import annotations

import difflib
import json
import re
from pathlib import Path

import cv2
import numpy as np

from . import layout as L
from .confidence import match_confidence, read
from .frame import Frame

REF = L.REF_H
#: Work at half the 1440p scale: the planner card at 75 px, the card art 128 x 73.
CARD = 75
ART_W, ART_H = 128, 73
#: The template: the middle of the planner card, clear of its edges (the game crops a little
#: differently per champion)...
TPL_Y, TPL_X = (11, 68), (31, 73)
#: ...searched for in this part of the card's art (clear of the trait names on the left and the
#: gems over the top middle).
WIN_Y, WIN_X = (6, 73), (73, 126)
#: A card's art varies (grey level std 44+); an empty slot is flat (~6).
EMPTY_STD = 20
#: A best match under this = no card (empty slots and the "Sell for" panel score 0.45-0.48,
#: real cards 0.71+).
NO_CARD = 0.6
#: Unchanged card (mean abs difference, 0-255) = keep the last result.
SAME_CARD = 3.0
#: A read name matches a champion's when their letters are this similar (difflib ratio, 0-1)
#: and clearly closer than to any other champion's.
NAME_MATCH = 0.8
NAME_LEAD = 0.1
#: With no legible name, the art alone must score this much. Real cards score 0.71-0.93, but other
#: screens over the shop's spot (the carousel, an augment or item choice) reached 0.76 in the
#: owner's recorded matches, and were read as champions, some of them surely.
ART_ALONE = 0.8


def _letters(s: str) -> str:
    return re.sub(r"[^a-z]", "", s.lower())


def _confidence(best: float, second: float) -> float:
    # Right champion 0.71-0.93, runner-up at most 0.65 on the owner's frames.
    return match_confidence(best, second, floor=0.5, good=0.8, margin_full=0.15)


class ShopReader:
    def __init__(self, assets: Path, data: Path, set_id: str, text=None):
        #: The text model (ocr.TextReader) for the names under the cards; None = art only.
        self.text = text
        champions = json.loads((data / "sets" / set_id / "champions.json").read_text(encoding="utf-8"))
        self.champions: list[dict] = []
        templates = []
        for c in champions:
            path = c.get("plannerSplashPath")
            img = cv2.imread(str(assets / path), cv2.IMREAD_GRAYSCALE) if path else None
            if img is None:
                continue
            card = cv2.resize(img, (CARD, CARD), interpolation=cv2.INTER_AREA)
            templates.append(card[TPL_Y[0] : TPL_Y[1], TPL_X[0] : TPL_X[1]])
            self.champions.append({"id": c["id"], "name": c["name"], "cost": c.get("cost")})
        self.templates = templates
        self._names = [_letters(c["name"]) for c in self.champions]
        self._last: list[tuple[np.ndarray, dict] | None] = [None] * L.SHOP_SLOTS

    def __len__(self) -> int:
        return len(self.champions)

    def read(self, frame: Frame) -> dict:
        region = frame.regions.get("shop")
        if region is None:
            return {"status": "missing", "slots": []}
        w, h = L.SHOP_ART_W * REF, L.SHOP_ART_H * REF
        slots = []
        for i in range(L.SHOP_SLOTS):
            x0, y0 = region.local(L.SHOP_X0 + i * L.SHOP_PITCH, L.SHOP_Y)
            x0, y0 = int(round(x0)), int(round(y0))
            art = region.image[max(0, y0) : y0 + round(h), max(0, x0) : x0 + round(w)]
            if art.shape[0] < 0.9 * h or art.shape[1] < 0.9 * w:
                slots.append(read(None, 0.0, slot=i, empty=False, name=None, cost=None, reason="slot outside the frame"))
                continue
            gray = cv2.resize(cv2.cvtColor(art, cv2.COLOR_BGR2GRAY), (ART_W, ART_H), interpolation=cv2.INTER_AREA)
            ny = int(round(region.local(0, L.SHOP_NAME_Y)[1]))
            name = region.image[max(0, ny) : ny + round(L.SHOP_NAME_H * REF), max(0, x0) : x0 + round(L.SHOP_NAME_W * REF)]
            if name.shape[0] < 0.9 * L.SHOP_NAME_H * REF or name.shape[1] < 0.9 * L.SHOP_NAME_W * REF:
                name = None
            slots.append(self._slot(i, gray, frame.aspect_supported, name))
        return {"status": "ok", "slots": slots}

    def name_of(self, strip: np.ndarray | None, key: str) -> tuple[int | None, str]:
        """The champion (index) whose name is printed on a card's name strip, and the text read."""
        if strip is None or self.text is None:
            return None, ""
        text, conf = self.text.read(strip, key=key)
        got = _letters(text)
        if len(got) < 2 or conf < 0.5:
            return None, text
        ratios = [difflib.SequenceMatcher(None, got, n).ratio() for n in self._names]
        order = np.argsort(ratios)[::-1]
        best = ratios[order[0]]
        second = ratios[order[1]] if len(order) > 1 else 0.0
        if best >= NAME_MATCH and best - second >= NAME_LEAD:
            return int(order[0]), text
        return None, text

    def _slot(self, i: int, gray: np.ndarray, aspect_ok: bool, strip: np.ndarray | None = None) -> dict:
        last = self._last[i]
        if last is not None and float(np.abs(gray.astype(np.int16) - last[0]).mean()) < SAME_CARD:
            return last[1]
        if float(gray.std()) < EMPTY_STD:
            out = read(None, 0.95, slot=i, empty=True, name=None, cost=None)
        else:
            win = gray[WIN_Y[0] : WIN_Y[1], WIN_X[0] : WIN_X[1]]
            scores = np.array([cv2.matchTemplate(win, t, cv2.TM_CCOEFF_NORMED).max() for t in self.templates])
            order = np.argsort(scores)[::-1]
            best, second = float(scores[order[0]]), float(scores[order[1]]) if len(order) > 1 else -1.0
            c = self.champions[order[0]]
            named, text = self.name_of(strip, f"shop{i}")
            if best < NO_CARD and named is None:
                out = read(None, 0.8, slot=i, empty=True, name=None, cost=None)
                self._last[i] = (gray.astype(np.int16), out)
                return out
            conf = _confidence(best, second)
            alternative = self.champions[order[1]]["name"] if len(order) > 1 else None
            if named is None and best < ART_ALONE:
                # No name and a middling picture: maybe not a card at all. Unread (the app keeps
                # showing the last sure card), with the picture's guess for the raw reads.
                out = read(None, 0.0, slot=i, empty=False, name=None, cost=None, alternative=c["name"],
                           text=text or None, art=round(best, 3), reason="no legible name")
                self._last[i] = (gray.astype(np.int16), out)
                return out
            if named is not None:
                if named == int(order[0]):
                    conf = 1.0  # the name and the art agree
                else:
                    # The printed name wins over the picture (the art's pick is kept as the
                    # alternative). Sure, but not as sure as when both agree.
                    alternative = c["name"]
                    c = self.champions[named]
                    conf = 0.9
            if not aspect_ok:
                conf = min(conf, 0.5)
            out = read(
                c["id"],
                conf,
                slot=i,
                empty=False,
                name=c["name"],
                cost=c["cost"],
                alternative=alternative,
                text=text or None,
                art=round(best, 3),
            )
        self._last[i] = (gray.astype(np.int16), out)
        return out
