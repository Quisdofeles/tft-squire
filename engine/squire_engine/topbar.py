"""The top bar: the round ("3-2") and the planning / combat timer.

The bar is centred and its width depends on how many round icons it shows (a stage has 7 rounds
in ranked, 10+ in Tocker's Trials), so nothing in it has a fixed x. The whole bar is captured
("top" region) and cut into words of light text: the round is the first word that reads as
"N-N" (right of the person icon), the timer the last number (right of the clock icon; Tocker's
Trials shows none while it waits for Fight). Both in Beaufort (numbers.py's digit templates).
"""

from __future__ import annotations

import re

import cv2
import numpy as np

from . import layout as L
from .confidence import read
from .frame import Frame
from .numbers import Glyphs

DIGIT_H = L.ROUND_DIGIT_H * L.REF_H
#: Letters further apart than this (x digit height) are separate words.
WORD_GAP = 0.3
#: The bar's icons (clock, arrow, round icons) can pass for a digit, but never this well.
ICON_BELOW = 0.6
#: The widest gap a faded dash leaves between a round's two numbers.
ROUND_GAP = 0.6


def words(img: np.ndarray, digit_h: float) -> list[tuple[int, int]]:
    """(left, right) of each word of light text, left to right."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    mask = ((hsv[:, :, 2] > 140) & (hsv[:, :, 1] < 110)).astype(np.uint8)
    n, _, stats, _ = cv2.connectedComponentsWithStats(mask)
    parts = []
    for i in range(1, n):
        x, y, w, h, area = stats[i]
        tall = 0.65 * digit_h <= h <= 1.35 * digit_h and w <= 1.2 * digit_h
        dash = h <= 0.35 * digit_h and 0.2 * digit_h <= w <= 0.7 * digit_h
        if tall or dash:
            parts.append((x, x + w))
    parts.sort()
    out: list[list[int]] = []
    for a, b in parts:
        if out and a - out[-1][1] <= WORD_GAP * digit_h:
            out[-1][1] = max(out[-1][1], b)
        else:
            out.append([a, b])
    return [(a, b) for a, b in out]


class TopBarReader:
    def __init__(self, digits: Glyphs):
        self.digits = digits

    def read(self, frame: Frame) -> dict:
        region = frame.regions.get("top")
        if region is None:
            why = "no top bar region in the frame"
            return {"round": read(None, 0.0, reason=why), "timer": read(None, 0.0, reason=why)}
        img = region.image
        pad = 3
        found_round, timer = None, None
        ws = words(img, DIGIT_H)
        for i, (a, b) in enumerate(ws):
            text, conf, _ = self.digits.text(img[:, max(0, a - pad) : b + pad], DIGIT_H, dash=True, max_chars=5)
            if found_round is None:
                # In a small window the dash can fade and split "1-7" into two words: try the
                # word with the next one too.
                tries = [(text, conf)]
                if i + 1 < len(ws) and ws[i + 1][0] - b <= ROUND_GAP * DIGIT_H:
                    tries.append(self.digits.text(img[:, max(0, a - pad) : ws[i + 1][1] + pad], DIGIT_H, dash=True, max_chars=5)[:2])
                for t, c in tries:
                    if t and re.fullmatch(r"\d-\d{1,2}", t):
                        found_round = (t, c)
                        break
                continue
            if not text:
                continue
            if re.fullmatch(r"\d{1,2}", text) and conf >= ICON_BELOW and (timer is None or conf >= timer[1]):
                timer = (int(text), conf)
        cap = (lambda c: c) if frame.aspect_supported else (lambda c: min(c, 0.5))
        rnd = read(found_round[0], cap(found_round[1])) if found_round else read(None, 0.0, reason="no round in the top bar")
        tim = read(timer[0], cap(timer[1])) if timer else read(None, 0.0, reason="no timer in the top bar")
        return {"round": rnd, "timer": tim}
