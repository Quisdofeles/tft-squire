"""A choice overlay: "Choose One" over three augment cards (the screen darkens, the shop goes).

Its title is big white text in the middle near the top. The brightest wide line there is read
with the text model (ocr.py; cached, and only while the bottom panel is hidden). Measured on the
owner's recordings (Game 3: 2-1, 3-2), 1440p. The title is read in the client's language:
English is what's checked for now.
"""

from __future__ import annotations

import cv2
import numpy as np

from .confidence import read
from .frame import Frame
from .ocr import TextReader

#: The title's letters (1440p): white, 25-50 px tall, the line at least 150 px wide.
TITLE_H = (25, 50)
TITLE_W = 150
WORDS = ("choose",)


class ChoiceReader:
    def __init__(self, text: TextReader):
        self.text = text

    def read(self, frame: Frame) -> dict:
        region = frame.regions.get("centre")
        if region is None:
            return read(None, 0.0, reason="no centre region")
        img = region.image
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        mask = (hsv[:, :, 2] > 190) & (hsv[:, :, 1] < 60)
        on = np.nonzero(mask.sum(axis=1) >= 6)[0]
        if on.size == 0:
            return read(False, 0.9)
        runs, start, prev = [], on[0], on[0]
        for y in on[1:]:
            if y > prev + 3:
                runs.append((start, prev))
                start = y
            prev = y
        runs.append((start, prev))
        top, bottom = max(runs, key=lambda r: r[1] - r[0])
        if not TITLE_H[0] <= bottom - top <= TITLE_H[1]:
            return read(False, 0.8)
        cols = np.nonzero(mask[top : bottom + 1].any(axis=0))[0]
        if cols[-1] - cols[0] < TITLE_W:
            return read(False, 0.8)
        crop = img[max(0, top - 8) : bottom + 8, max(0, cols[0] - 8) : cols[-1] + 8]
        text, conf = self.text.read(crop, key="choice")
        found = any(w in text.lower() for w in WORDS)
        return read(found, conf if found else 0.7, text=text)
