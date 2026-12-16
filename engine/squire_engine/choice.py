"""A choice overlay: "Choose One" over three augment cards (the screen darkens, the shop goes).

Its title is big white text in the middle near the top. The brightest wide line there is read
with the text model (ocr.py; cached, and only while the bottom panel is hidden). Measured on the
owner's recordings (Game 3: 2-1, 3-2), 1440p. The title is read in the client's language:
English is what's checked for now.

The cards' names (an augment choice: each card's title, white, under its picture) are read too,
and matched to the set's augments: the tracker uses them to tell look-alike augment icons apart
(Gold Destiny / Gold Destiny+ share one picture; only the offered one can be the one taken).
"""

from __future__ import annotations

import difflib
import re
import unicodedata
from collections import Counter

import cv2
import numpy as np

from .confidence import read
from .frame import Frame
from .ocr import TextReader

#: The title's letters (1440p): white, 25-50 px tall, the line at least 150 px wide.
TITLE_H = (25, 50)
TITLE_W = 150
WORDS = ("choose",)
#: The three cards' centres in the "cards" region (1440p px: 710, 1282, 1856 in the window) and
#: how wide a name may be.
CARD_X = (270, 842, 1416)
CARD_W = 380
#: How close a read name must be to an augment's (difflib ratio, after lower-casing).
NAME_MATCH = 0.8


class ChoiceReader:
    def __init__(self, text: TextReader, augments: list[dict] | None = None):
        self.text = text
        #: The set's augments.json entries (id, name, tier = silver / gold / prismatic).
        self.augments = {a["id"]: a for a in augments or []}
        self._by_name = {_norm(a["name"]): a["id"] for a in self.augments.values()}
        #: A numbered family ("Verticality", "Verticality II", ...): the text model often drops
        #: or misreads the numeral, and the tiers share one picture. Base name -> member ids.
        self._family: dict[str, list[str]] = {}
        for a in self.augments.values():
            self._family.setdefault(_base(a["name"]), []).append(a["id"])

    def cards(self, frame: Frame) -> list[dict]:
        """The offered cards' names, each matched to an augment ({value: id or None, text})."""
        region = frame.regions.get("cards")
        if region is None:
            return []
        img = region.image
        sx = img.shape[1] / 1680
        out = []
        for i, cx in enumerate(CARD_X):
            box = img[:, max(0, int((cx - CARD_W / 2) * sx)) : int((cx + CARD_W / 2) * sx)]
            hsv = cv2.cvtColor(box, cv2.COLOR_BGR2HSV)
            mask = (hsv[:, :, 2] > 170) & (hsv[:, :, 1] < 70)
            cols = np.nonzero(mask.sum(axis=0) >= 2)[0]
            rows = np.nonzero(mask.sum(axis=1) >= 3)[0]
            if cols.size < 10 or rows.size < 6:
                out.append({"value": None, "text": ""})
                continue
            crop = box[max(0, rows[0] - 6) : rows[-1] + 7, max(0, cols[0] - 8) : cols[-1] + 9]
            text, conf = self.text.read(crop, key=f"card{i}")
            out.append({"value": self._match(text), "text": text, "confidence": round(conf, 3)})
        # One offer's cards share a rarity: a card of a numbered family takes the member of the
        # other cards' rarity (4-2 in the owner's fifth match: "Verticality II" read without its
        # "II", beside two gold augments).
        tiers = Counter(self.augments[c["value"]]["tier"] for c in out
                        if c["value"] and len(self._family.get(_base(self.augments[c["value"]]["name"]), [])) == 1)
        if tiers:
            tier = tiers.most_common(1)[0][0]
            for c in out:
                if c["value"]:
                    fam = self._family.get(_base(self.augments[c["value"]]["name"]), [])
                    pick = [a for a in fam if self.augments[a]["tier"] == tier]
                    if len(fam) > 1 and len(pick) == 1:
                        c["value"] = pick[0]
        return out

    def _match(self, text: str) -> str | None:
        t = _norm(text)
        if not t:
            return None
        if t in self._by_name:
            return self._by_name[t]
        best = difflib.get_close_matches(t, list(self._by_name), n=1, cutoff=NAME_MATCH)
        if best:
            return self._by_name[best[0]]
        fam = self._family.get(_base(t))
        return fam[0] if fam else None  # a family's name with its numeral misread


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
        if not found:
            return read(False, 0.7, text=text)
        return read(True, conf, text=text, cards=self.cards(frame))


def _norm(text: str) -> str:
    """Lower case, no accents, letters, digits and "+" only ("Piñata" = "Pinata ..", "The Drop"
    = "TheDrop": the text model drops spaces)."""
    t = unicodedata.normalize("NFKD", text.lower())
    return re.sub(r"[^a-z0-9+]", "", "".join(c for c in t if not unicodedata.combining(c)))


def _base(name: str) -> str:
    """An augment's name without a trailing numeral ("Verticality II" -> "verticality")."""
    return _norm(re.sub(r"(\s*\b[il1|]{1,3})+\W*$", "", name.strip(), flags=re.I))
