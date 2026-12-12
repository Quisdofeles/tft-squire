"""Gold: the number right of the coin at the bottom middle.

Method: digit template matching. The gold number is always the same font (the game's Beaufort for
LoL Bold), white on a dark plate, so each digit is cut out (bright, unsaturated pixels, one blob
per digit) and compared with the 10 digits drawn from that font. That's a few milliseconds, has no
OCR dependency, and can only ever answer with a digit, so a smudge can't turn into a letter. OCR
would be slower and more general than this needs.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from .confidence import match_confidence, read
from .frame import Frame
from .layout import GOLD_DIGIT_H, REF_H

NORM = (20, 28)  # every digit is compared at this size
MAX_DIGITS = 3


def _normalise(gray: np.ndarray) -> np.ndarray:
    return cv2.resize(gray.astype(np.float32), NORM, interpolation=cv2.INTER_AREA)


def _ncc(a: np.ndarray, b: np.ndarray) -> float:
    a = a - a.mean()
    b = b - b.mean()
    d = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum() / d) if d > 0 else 0.0


class GoldReader:
    def __init__(self, font_file: Path):
        font = ImageFont.truetype(str(font_file), 120)
        self.templates: dict[str, np.ndarray] = {}
        for d in "0123456789":
            im = Image.new("L", (220, 220))
            ImageDraw.Draw(im).text((40, 20), d, fill=255, font=font)
            a = np.array(im)
            ys, xs = np.nonzero(a > 128)
            self.templates[d] = _normalise(a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])

    def read(self, frame: Frame) -> dict:
        region = frame.regions.get("gold")
        if region is None:
            return read(None, 0.0, reason="no gold region in the frame")
        img = region.image
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        # The digits are near-white; the plate is dark teal and the coin is saturated tan.
        mask = ((hsv[:, :, 2] > 150) & (hsv[:, :, 1] < 70)).astype(np.uint8)
        n, _, stats, _ = cv2.connectedComponentsWithStats(mask)
        digit_h = GOLD_DIGIT_H * REF_H
        blobs = []
        for i in range(1, n):
            x, y, w, h, area = stats[i]
            if 0.65 * digit_h <= h <= 1.35 * digit_h and 2 <= w <= 1.2 * digit_h and area >= 0.08 * digit_h * digit_h:
                blobs.append((x, y, w, h))
        if not blobs:
            return read(None, 0.0, reason="no gold digits visible")
        blobs.sort()
        # Digits of one number share a baseline and sit close together; keep the first run.
        run = [blobs[0]]
        for b in blobs[1:]:
            prev = run[-1]
            if b[0] - (prev[0] + prev[2]) <= 0.6 * digit_h and abs(b[1] + b[3] - prev[1] - prev[3]) <= 0.2 * digit_h:
                run.append(b)
        if len(run) > MAX_DIGITS:
            return read(None, 0.0, reason="too many digit shapes")
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        text = ""
        confidences = []
        for x, y, w, h in run:
            glyph = _normalise(gray[y : y + h, x : x + w])
            scores = sorted(((_ncc(glyph, t), d) for d, t in self.templates.items()), reverse=True)
            (best, digit), (second, _) = scores[0], scores[1]
            text += digit
            confidences.append(match_confidence(best, second, floor=0.5, good=0.85, margin_full=0.3))
        confidence = min(confidences)
        if not frame.aspect_supported:
            confidence = min(confidence, 0.5)
        return read(int(text), confidence)
