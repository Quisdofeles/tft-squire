"""The game's own trait panel, left of the board: which traits it counts, and how many.

Our traits are worked out from the board we read (champions + emblems); the game's panel says
what the game itself counts. Comparing the two (tracker.py) tells when our board is wrong.

Each row (1440p, from the panel's top at y ~352, one every ~71 px): a hex badge, then for an
active trait the count in a small box (x 145-177), the trait's name (from x ~185) and under it
the breakpoints ("2 > 3 > 4 > 5", "1 / 1", "3 star / 5 star"); an inactive trait has no box, a
greyed name and "n / m" under it (n = its count). Names are read with the text model (ocr.py,
cached while a row doesn't change) and matched to the set's trait names; counts are read from
the box with the game font's digits, else the first number under the name. The panel lists
active traits first; rows past the panel's height aren't shown by the game (it scrolls).
While I scout someone, the panel is theirs.
"""

from __future__ import annotations

import difflib
import json
import re
import unicodedata
from pathlib import Path

import cv2
import numpy as np

from .confidence import read
from .frame import Frame
from .ocr import TextReader

#: Rows, in 1440p window pixels.
ROW_TOP = 350
ROW_PITCH = 71.2
MAX_ROWS = 10
#: Searched inside each row: its text from x 140 (an inactive trait's name starts there; an
#: active one's at ~185, right of its count box).
ROW_H = 58
TEXT_X = (140, 470)
BOX_X = (143, 180)
#: An active row's line starts with its count ("I" or "l" is a 1), then the name's capital.
LEADING_COUNT = re.compile(r"^([0-9Il|]{1,2})\s*(?=[A-Z])")
ONE = str.maketrans({"I": "1", "l": "1", "|": "1"})
#: Between an active row's count box and its name: no text.
GAP_X = (176, 183)
#: How sure a read is whose structure checks it (an exact trait name; "n / m" with the trait's m).
STRUCTURE_CONF = 0.85
#: The most a "1" told only by its narrow shape is trusted.
ONE_FROM_SHAPE = 0.75
#: How much brighter than its surroundings (0-255) a letter stroke is.
HAT_MIN = 28
#: Text: light and unsaturated (white for active, grey for inactive), on the row's dark pill.
TEXT_V = 105
TEXT_S = 70
LINE_MIN = 4
LINE_PIXELS = 60
#: Text model runs per frame at most (~10 ms each): a changed panel is read over a few frames
#: instead of one slow one; unchanged rows come from the cache.
MAX_NEW_LINES = 3
#: A read name must be at least this alike to a trait's name.
NAME_MATCH = 0.72


def _key(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKC", s).lower())


def _digits(s: str) -> str:
    return re.sub(r"\D", "", unicodedata.normalize("NFKC", s))


def text_mask(img: np.ndarray) -> np.ndarray:
    """Letter pixels: thin, unsaturated strokes brighter than what's right around them (a
    white top-hat). Plain brightness fails over pale sky: the row's pill turns light grey there."""
    hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
    v = hsv[:, :, 2]
    hat = cv2.morphologyEx(v, cv2.MORPH_TOPHAT, cv2.getStructuringElement(cv2.MORPH_RECT, (9, 9)))
    return (hat > HAT_MIN) & (v > TEXT_V) & (hsv[:, :, 1] < TEXT_S)


def _pad(img: np.ndarray) -> np.ndarray:
    """Room around a line: the text model drops a thin "1" right at a crop's edge."""
    return cv2.copyMakeBorder(img, 4, 4, 14, 14, cv2.BORDER_REPLICATE)


def _lines(mask: np.ndarray) -> list[tuple[int, int]]:
    """Text lines in a row band: (top, bottom) runs of rows with letter pixels."""
    on = mask.sum(axis=1) >= LINE_MIN
    out, y = [], 0
    while y < len(on):
        if not on[y]:
            y += 1
            continue
        t = y
        while y < len(on) and on[y]:
            y += 1
        # A line of text, not a few stray pixels of bright background at the band's edge.
        if y - t >= 5 and int(mask[t:y].sum()) >= LINE_PIXELS:
            out.append((t, y))
    return out


class TraitPanelReader:
    def __init__(self, data: Path, set_id: str, text: TextReader):
        traits = json.loads((data / "sets" / set_id / "traits.json").read_text(encoding="utf-8"))
        self.names = {_key(t["name"]): t["id"] for t in traits}
        self.display = {t["id"]: t["name"] for t in traits}
        self.first = {t["id"]: (t["breakpoints"][0]["count"] if t["breakpoints"] else None) for t in traits}
        self.text = text

    def _match(self, text: str) -> tuple[str | None, float]:
        k = _key(text)
        if not k:
            return None, 0.0
        if k in self.names:
            return self.names[k], 1.0
        best = difflib.get_close_matches(k, self.names.keys(), n=1, cutoff=NAME_MATCH)
        if not best:
            return None, 0.0
        return self.names[best[0]], difflib.SequenceMatcher(None, k, best[0]).ratio()

    def _inactive_count(self, sub: str, tid: str | None) -> int | None:
        """'n / m' under an inactive trait's name: n. The text model often reads the slash as a
        digit ("1 / 2" -> "172"); m is the trait's first breakpoint, so it's taken off the end."""
        t = unicodedata.normalize("NFKC", sub)
        m = self.first.get(tid) if tid else None
        sl = re.match(r"\s*(\d+)\s*/\s*(\d)", t)
        if sl:
            n = int(sl.group(1))
            return n if m is None or 0 < n < m else None
        d = _digits(t)
        if not d or m is None:
            return None
        # n, the slash read as "1" or "7" (or lost), then m; anything after it is noise.
        hit = re.match(rf"^(\d)[17]?{m}", d)
        if hit:
            n = int(hit.group(1))
            return n if 0 < n < m else None
        return None

    def _ocr(self, img: np.ndarray, key: str) -> tuple[str, float] | None:
        """A cached read, else a model run while this frame's budget lasts (None after it)."""
        hit = self.text.cached(img, key)
        if hit is not None:
            return hit
        if self._budget <= 0:
            return None
        self._budget -= 1
        return self.text.read(img, key=key)

    @staticmethod
    def _pending(i: int, y: float) -> dict:
        """A row whose text wasn't read this frame (the budget ran out): next frame."""
        return {"row": i, "trait": read(None, 0.0, name=None, text="", reason="read next frame"), "count": None,
                "active": False, "sub": "", "y": round(y / 1440, 4)}

    def read(self, frame: Frame, budget: int = MAX_NEW_LINES) -> dict:
        """budget: text model runs allowed this frame (more for a single screenshot)."""
        self._budget = budget
        region = frame.regions.get("traits")
        if region is None:
            return {"status": "ok", "reason": "no traits region", "traits": [], "full": False}
        img = region.image
        ox = region.rect.x * region.window_w
        oy = region.rect.y * 1440
        text = text_mask(img)
        tx0, tx1 = int(TEXT_X[0] - ox), int(min(img.shape[1], TEXT_X[1] - ox))
        rows = []
        for i in range(MAX_ROWS):
            top = int(round(ROW_TOP + i * ROW_PITCH - oy))
            if top + ROW_H > img.shape[0]:
                break
            band = text[top : top + ROW_H, tx0:tx1]
            lines = _lines(band)
            if not lines:
                break
            # The name: the first line; a second line under it is the breakpoints.
            (a, b) = lines[0]
            cols = np.nonzero(band[a:b].any(axis=0))[0]
            if cols.size == 0:
                break
            left = tx0 + int(cols[0])
            # An active row starts with its count box: read from there, the box's number and the
            # name come out as one line ("3 Prodigy", "IComposer": an "I" is the box's 1).
            name_img = img[top + max(0, a - 3) : top + b + 3, max(0, left - 3) : tx0 + int(cols[-1]) + 5]
            got = self._ocr(_pad(name_img), f"trait-name:{i}")
            if got is None:
                rows.append(self._pending(i, top + oy))
                continue
            raw, nconf = got
            norm = unicodedata.normalize("NFKC", raw).strip()
            m = LEADING_COUNT.match(norm)
            name = norm[m.end():] if m else norm.lstrip(".,'`i ")
            # The box, told by its shape too: text in it, then a gap before the name.
            box_cols = cols[(cols >= int(BOX_X[0] - ox) - tx0) & (cols < int(GAP_X[0] - ox) - tx0)]
            gap_cols = cols[(cols >= int(GAP_X[0] - ox) - tx0) & (cols < int(GAP_X[1] - ox) - tx0)]
            boxed = box_cols.size > 0 and gap_cols.size == 0
            active = m is not None or boxed
            tid, sim = self._match(name)
            count, cconf = None, 0.0
            sub, sconf = "", 0.0
            if len(lines) > 1 and not active:
                # Only an inactive row needs its second line ("n / m"): an active one's count was
                # on the first.
                c, d = lines[1]
                got = self._ocr(_pad(img[top + max(0, c - 3) : top + d + 3, max(0, left - 4) : tx1]), f"trait-sub:{i}")
                if got is None:
                    rows.append(self._pending(i, top + oy))
                    continue
                sub, sconf = got
            if m is not None:
                count, cconf = int(m.group(1).translate(ONE)), nconf
            elif boxed:
                # The text model dropped the box's number: a glyph this narrow is a "1".
                g = band[a:b, int(BOX_X[0] - ox) - tx0 : int(GAP_X[0] - ox) - tx0]
                ys, xs = np.nonzero(g)
                if xs.size and (xs.max() - xs.min() + 1) <= 0.4 * (ys.max() - ys.min() + 1):
                    count, cconf = 1, min(nconf, ONE_FROM_SHAPE)
            elif sub:
                count = self._inactive_count(sub, tid)
                # "n / m" with m the trait's own first breakpoint: the structure checks the read.
                cconf = max(sconf, STRUCTURE_CONF) if count is not None else 0.0
            raw = name
            # A name read exactly as one of the set's traits is sure, whatever the model's own score.
            if tid is not None and sim == 1.0 and len(_key(name)) >= 3:
                nconf = max(nconf, STRUCTURE_CONF)
            conf = min(nconf * sim, cconf) if tid and count is not None else 0.0
            rows.append(
                {
                    "row": i,
                    "trait": read(tid, conf, name=self.display.get(tid) if tid else None, text=raw),
                    "count": count,
                    "active": active,
                    "sub": sub,
                    "y": round((top + oy) / 1440, 4),
                }
            )
        return {"status": "ok", "traits": rows, "full": len(rows) >= MAX_ROWS}
