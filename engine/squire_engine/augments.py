"""Augments: the icons floating above the sword standard, left of the board (Tocker's Trials).

The chosen augments sit in one row of small dark tiles, centred above the standard: 0 at the start,
up to 5 by the end of a game, the row growing both ways from its centre (1 tile at the centre; 2
tiles either side of it; ...). Measured on the owner's frames (tests/fixtures/tockers-b-*: one
augment, Deadlier Blades) and a screenshot with two.

Each tile is a 50 px square (1440p) whose art is the augment's icon drawn about 58 px big and
clipped by the tile, so the inside of the tile is matched against every augment icon (the app's
assets/set-19/augments) at that size, with a few pixels of room either way. Two passes keep it
fast: small thumbnails narrow ~345 icons to a few, then full matching. A tile that hasn't
changed since the last frame keeps its result.

Look-alikes: many augments share one picture with their "+" version (Gold Destiny and Gold
Destiny+, All That Shimmers and All That Shimmers+, ...). Those are read as "A or B", uncertain
(at most LOOKALIKE_CONF), like the item reader's look-alike icons: sure it's one of the group,
never which one.

Which layout (how many tiles) is on screen: the most tiles whose every slot holds a dark tile with
an augment in it. Spots between two tiles never qualify (half of each tile, no dark corners on
both sides).
"""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from . import layout as L
from .confidence import match_confidence, read
from .frame import Frame

REF = L.REF_H
TILE = 50  # the tile, 1440p pixels
INNER = 40  # the part of the tile that's matched (the edges carry the tile's own border)
ART_SIZES = (56, 58, 60)  # the art behind the tile
THUMB = 16
SHORTLIST = 8
#: A slot holds an augment when its best match scores at least this (empty board: under 0.45).
PRESENT = 0.6
#: ...and at least this share of its pixels is the tile's near-black background.
DARK_SHARE = 0.15
DARK_MAX = 40  # grey level of the tile background (~28)
#: Unchanged tile (mean abs difference, 0-255) = keep the last result.
SAME_TILE = 3.0
#: Icons whose 16 px thumbnails differ by less than this (mean, 0-255) are the same picture.
LOOKALIKE = 6.0
LOOKALIKE_CONF = 0.6


def _ncc(a: np.ndarray, b: np.ndarray) -> float:
    a = a - a.mean()
    b = b - b.mean()
    d = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum() / d) if d > 0 else 0.0


class AugmentReader:
    def __init__(self, assets: Path, data: Path, set_id: str):
        entries = json.loads((data / "sets" / set_id / "augments.json").read_text(encoding="utf-8"))
        self.names: dict[str, str] = {}
        self.full: dict[str, list[np.ndarray]] = {}
        thumbs = []
        small: dict[str, np.ndarray] = {}
        for a in entries:
            path = assets / a["iconPath"]
            img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
            if img is None:
                continue
            img = img.astype(np.float32)
            # Icons are transparent: on black, like the tile.
            rgb = img[:, :, :3] * (img[:, :, 3:4] / 255.0) if img.shape[2] == 4 else img[:, :, :3]
            self.names[a["id"]] = a["name"]
            small[a["id"]] = cv2.resize(rgb, (16, 16), interpolation=cv2.INTER_AREA)
            self.full[a["id"]] = [cv2.resize(rgb, (s, s), interpolation=cv2.INTER_AREA) for s in ART_SIZES]
            # What the tile shows of it: the middle TILE px of the art at its usual size.
            mid = cv2.resize(rgb, (ART_SIZES[1], ART_SIZES[1]), interpolation=cv2.INTER_AREA)
            m = (ART_SIZES[1] - INNER) // 2
            thumbs.append(cv2.resize(mid[m : m + INNER, m : m + INNER], (THUMB, THUMB), interpolation=cv2.INTER_AREA).ravel())
        self.ids = list(self.full)
        t = np.array(thumbs, np.float32)
        t -= t.mean(axis=1, keepdims=True)
        self.thumbs = t / (np.linalg.norm(t, axis=1, keepdims=True) + 1e-6)
        self._last: dict[int, tuple[np.ndarray, dict]] = {}
        self.lookalikes: dict[str, list[str]] = {}
        for i, a in enumerate(self.ids):
            for b in self.ids[i + 1 :]:
                if float(np.abs(small[a] - small[b]).mean()) < LOOKALIKE:
                    self.lookalikes.setdefault(a, []).append(b)
                    self.lookalikes.setdefault(b, []).append(a)

    def __len__(self) -> int:
        return len(self.ids)

    def _match(self, inner: np.ndarray) -> tuple[str | None, float, float]:
        """(best id, best score, runner-up score) for the inside of one tile."""
        th = cv2.resize(inner, (THUMB, THUMB), interpolation=cv2.INTER_AREA).ravel().astype(np.float32)
        th -= th.mean()
        th /= np.linalg.norm(th) + 1e-6
        order = np.argsort(-(self.thumbs @ th))[:SHORTLIST]
        scores = []
        for i in order:
            aid = self.ids[i]
            s = max(float(cv2.matchTemplate(t, inner, cv2.TM_CCOEFF_NORMED).max()) for t in self.full[aid])
            scores.append((s, aid))
        scores.sort(reverse=True)
        best, aid = scores[0]
        # The runner-up that isn't the same picture.
        twins = set(self.lookalikes.get(aid, []))
        second = next((sc for sc, other in scores[1:] if other not in twins), 0.0)
        return aid, best, second

    def _slot(self, img: np.ndarray, x0: int, y0: int, key: int) -> dict | None:
        tile = img[y0 : y0 + TILE, x0 : x0 + TILE]
        if tile.shape[:2] != (TILE, TILE):
            return None
        last = self._last.get(key)
        if last is not None and float(np.abs(last[0] - tile).mean()) < SAME_TILE:
            return last[1]
        gray = cv2.cvtColor(tile, cv2.COLOR_BGR2GRAY)
        result: dict
        if float((gray < DARK_MAX).mean()) < DARK_SHARE:
            result = {"present": False}
        else:
            m = (TILE - INNER) // 2
            aid, best, second = self._match(tile[m : m + INNER, m : m + INNER].astype(np.float32))
            result = {"present": best >= PRESENT, "id": aid, "best": best, "second": second}
        self._last[key] = (tile.astype(np.float32), result)
        return result

    def read(self, frame: Frame) -> dict:
        region = frame.regions.get("augments")
        if region is None:
            return {"status": "ok", "reason": "no augments region in the frame", "augments": []}
        img = region.image
        x_c, y_top = region.local(L.AUGMENT_ROW_X, L.AUGMENT_ROW_Y)
        pitch = L.AUGMENT_PITCH * REF
        y0 = round(y_top)
        # Half-pitch steps from the centre: odd counts use the even steps, even counts the odd ones.
        slots: dict[int, dict | None] = {}

        def slot(k: int) -> dict | None:
            if k not in slots:
                x0 = round(x_c + k * pitch / 2 - TILE / 2)
                slots[k] = self._slot(img, x0, y0, k)
            return slots[k]

        chosen: list[dict] = []
        for n in range(L.AUGMENT_MAX, 0, -1):
            ks = [2 * i - (n - 1) for i in range(n)]
            got = [slot(k) for k in ks]
            if all(g is not None and g["present"] for g in got):
                chosen = [g for g in got if g is not None]
                break
        augments = []
        for i, g in enumerate(chosen):
            conf = match_confidence(g["best"], g["second"], floor=0.5, good=0.85, margin_full=0.3)
            name, alternative = self.names.get(g["id"]), None
            twins = self.lookalikes.get(g["id"])
            if twins:
                group = sorted({self.names[g["id"]], *(self.names[t] for t in twins)}, key=lambda n: (len(n), n))
                name, alternative = " or ".join(group), group[1] if len(group) > 1 else None
                conf = min(conf, LOOKALIKE_CONF)
            if not frame.aspect_supported:
                conf = min(conf, 0.5)
            augments.append({**read(g["id"], conf), "name": name, "alternative": alternative, "slot": i,
                             "twins": sorted(twins) if twins else []})
        return {"status": "ok", "augments": augments}
