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
#: The panel shows at most this many rows, then a "2+" box (more traits, hidden) in the icon
#: column under them.
VISIBLE_ROWS = 9
OVERFLOW_X = (88, 135)
OVERFLOW_Y = (995, 1028)
OVERFLOW_PIXELS = 60
#: Searched inside each row: its text from x 140 (an inactive trait's name starts there; an
#: active one's at ~185, right of its count box).
ROW_H = 58
TEXT_X = (140, 470)
BOX_X = (143, 180)
#: An active row's line starts with its count ("I" or "l" is a 1), then the name's capital.
LEADING_COUNT = re.compile(r"^(?:([0-9]{1,2})\s*(?=[A-Za-z])|([Il|])\s*(?=[A-Z]))")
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
#: The game dims the whole screen at times (the owner's 0.1.22 match: white text at ~118 instead
#: of 255); an inactive row's grey text then fell under TEXT_V, the rows under it were taken for
#: the panel's end, and a panel cut short was read as complete. A panel whose brightest text is
#: under DIM_REF is brightened back to TEXT_REF first.
DIM_REF = 170
TEXT_REF = 240
#: A name line is ~12-22 px tall (1440p), its "n / m" ~14: a run taller than MAX_LINE_H is two.
MAX_LINE_H = 30
MIN_LINE_H = 10
LINE_PIXELS = 60
#: Text model runs per frame at most (~10 ms each): a changed panel is read over a few frames
#: instead of one slow one; unchanged rows come from the cache. 8, not 3: the arena's effects
#: show through the panel and change a row's pixels often, and at 3 the panel was complete in
#: about 1 planning frame in 100 in the owner's recorded matches.
MAX_NEW_LINES = 8
#: A row's name line starts at most this far into its band (real rows: 3-11 px at 1440p; the
#: arena's glow under the panel's last row made a "row" whose only line started at 38).
NAME_TOP_MAX = 20
#: Digits the text model reads for letters inside a trait's name.
DIGIT_LETTERS = str.maketrans({"7": "z", "0": "o", "5": "s", "1": "l"})
#: Stray letters allowed after a whole trait name.
MAX_TRAILING = 3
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


def _undim(img: np.ndarray, x0: int, x1: int) -> np.ndarray:
    """The panel brightened back to normal when the game has dimmed the screen (see DIM_REF)."""
    cols = img[:, max(0, x0) : max(x0 + 1, x1)]
    if cols.size == 0:
        return img
    ref = float(np.percentile(cv2.cvtColor(cols, cv2.COLOR_BGR2HSV)[:, :, 2], 99.5))
    if ref >= DIM_REF or ref < 40:
        return img
    return cv2.convertScaleAbs(img, alpha=TEXT_REF / ref)


def _pad(img: np.ndarray) -> np.ndarray:
    """Room around a line: the text model drops a thin "1" right at a crop's edge."""
    return cv2.copyMakeBorder(img, 4, 4, 14, 14, cv2.BORDER_REPLICATE)


def _split(mask: np.ndarray, t: int, y: int) -> list[tuple[int, int]]:
    """A run taller than one line is a name and its "n / m" joined by stray bright background
    beside the pill (the owner's recorded game: "2onic spark" was Ionic Spark over 2 / 3): cut it
    at its emptiest row."""
    if y - t <= MAX_LINE_H:
        return [(t, y)]
    rows = mask[t:y].sum(axis=1)
    lo, hi = MIN_LINE_H, (y - t) - MIN_LINE_H
    cut = t + lo + int(np.argmin(rows[lo:hi]))
    return [(t, cut), (cut + 1, y)]


def _lines(mask: np.ndarray) -> list[tuple[int, int]]:
    """Text lines in a row band: (top, bottom) runs of rows with letter pixels."""
    rows = mask.sum(axis=1)
    # Over 3 rows: a dim "1 / 2" over a bright glow has single rows of 2-3 pixels inside it.
    on = np.maximum(rows, np.maximum(np.r_[0, rows[:-1]], np.r_[rows[1:], 0])) >= LINE_MIN
    out, y = [], 0
    while y < len(on):
        if not on[y]:
            y += 1
            continue
        t = y
        while y < len(on) and on[y]:
            y += 1
        # A line of text, not a few stray pixels of bright background at the band's edge.
        for a, b in _split(mask, t, y):
            if b - a >= 5 and int(mask[a:b].sum()) >= LINE_PIXELS:
                out.append((a, b))
    return out


class TraitPanelReader:
    def __init__(self, data: Path, set_id: str, text: TextReader):
        traits = json.loads((data / "sets" / set_id / "traits.json").read_text(encoding="utf-8"))
        self.names = {_key(t["name"]): t["id"] for t in traits}
        # How the text model writes some names: K/DA's slash as an I or l, R&B's & as an 8.
        for t in traits:
            for alias in (t["name"].replace("/", "i"), t["name"].replace("/", "l"), t["name"].replace("&", "8")):
                self.names.setdefault(_key(alias), t["id"])
        self.display = {t["id"]: t["name"] for t in traits}
        self.first = {t["id"]: (t["breakpoints"][0]["count"] if t["breakpoints"] else None) for t in traits}
        self.text = text

    def _match(self, text: str) -> tuple[str | None, float]:
        k = _key(text)
        if not k:
            return None, 0.0
        if k in self.names:
            return self.names[k], 1.0
        # "lonic Spark" (an I read as l), and a name with 1-3 stray letters after it ("DiscoDo",
        # "K/DAAC": the glow beside the pill read as text) is still that name.
        # Letters the text model mistakes for digits inside a name ("Ja77": Jazz); 8-Bit's 8 stays.
        letters = k[:1] + k[1:].translate(DIGIT_LETTERS) if not k[:1].isdigit() else k
        for cand in dict.fromkeys((k, "i" + k[1:] if k.startswith("l") else None, letters)):
            if not cand:
                continue
            if cand in self.names:
                return self.names[cand], 1.0
            pre = [n for n in self.names if len(n) >= 2 and cand.startswith(n)
                   and len(cand) - len(n) <= (MAX_TRAILING if len(n) >= 3 else 1)]
            if pre:
                return self.names[max(pre, key=len)], 1.0
            # The first letters lost at the pill's left edge ("lbeats", "beats": Illbeats).
            suf = {self.names[n] for n in self.names if len(cand) >= 5 and n.endswith(cand) and len(n) - len(cand) <= 3}
            if len(suf) == 1:
                return suf.pop(), 1.0
        best = difflib.get_close_matches(k, self.names.keys(), n=1, cutoff=NAME_MATCH)
        if not best:
            return None, 0.0
        return self.names[best[0]], difflib.SequenceMatcher(None, k, best[0]).ratio()

    def _inactive_count(self, sub: str, tid: str | None, unique_ok: bool = False) -> int | None:
        """'n / m' under an inactive trait's name: n. The text model often reads the slash as a
        digit ("1 / 2" -> "172"); m is the trait's first breakpoint, so it's taken off the end.
        unique_ok: an active one-champion trait (Goth, Disco...) says "1 / 1" there."""
        t = unicodedata.normalize("NFKC", sub)
        m = self.first.get(tid) if tid else None
        ok = lambda n: 0 < n < m or (unique_ok and m == 1 and n == 1)  # noqa: E731
        sl = re.match(r"\s*(\d+)\s*/\s*(\d)", t)
        if sl:
            n = int(sl.group(1))
            if m is None:
                return None if unique_ok else n
            return n if ok(n) else None
        if m == 2 and ">" not in t and not unique_ok:
            # Inactive means fewer than the first breakpoint: with a first breakpoint of 2 that's
            # 1, whatever the "1 / 2" was read as over a busy background ("2", "H").
            return 1
        d = _digits(t)
        if not d or m is None:
            return None
        # n, the slash read as "1" or "7" (or lost), then m; anything after it is noise.
        hit = re.match(rf"^(\d)[17]?{m}", d)
        if hit:
            n = int(hit.group(1))
            return n if ok(n) else None
        return None

    def _lead(self, sub: str, tid: str | None) -> tuple[int | None, float]:
        """An active row's count from its breakpoint line's read, which often starts with the
        box's number (it sits between the two lines): "22>4" = 2, then the breakpoints "2 > 4"."""
        first = self.first.get(tid) if tid else None
        if not first or ">" not in sub:
            return None, 0.0
        lead = re.match(rf"^\s*(\d{{1,2}})\s*{first}\s*>", unicodedata.normalize("NFKC", sub))
        if lead and int(lead.group(1)) >= first:
            return int(lead.group(1)), STRUCTURE_CONF
        return None, 0.0

    def _box(self, img: np.ndarray, top: int, a: int, b: int, ox: float, i: int) -> tuple[int | None, float]:
        """An active row's count from its box alone, through the text model (the name read
        dropped it: "Encore" for "2 Encore" in the owner's recorded match)."""
        bx0, bx1 = int(BOX_X[0] - ox), int(GAP_X[0] - ox)
        got = self._ocr(_pad(img[top + max(0, a - 3) : top + b + 3, max(0, bx0 - 2) : bx1 + 2]), f"trait-box:{i}")
        d = _digits(got[0].translate(ONE)) if got else ""
        if d and 1 <= int(d) <= 20 and got[1] >= 0.6:
            return int(d), STRUCTURE_CONF
        return None, 0.0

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
        img = _undim(img, int(TEXT_X[0] - ox), int(TEXT_X[1] - ox))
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
            if a > NAME_TOP_MAX:
                break  # no name at the row's top: the arena behind an empty row, not a trait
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
            if len(lines) > 1 and (not active or m is None):
                # An inactive row's count is its second line ("n / m"); an active one's is on the
                # first, unless the text model dropped the box's number: a one-champion trait
                # then still says "1 / 1" there.
                c, d = lines[1]
                got = self._ocr(_pad(img[top + max(0, c - 3) : top + d + 3, max(0, left - 4) : tx1]), f"trait-sub:{i}")
                if got is None:
                    rows.append(self._pending(i, top + oy))
                    continue
                sub, sconf = got
            elif len(lines) == 1 and not active and top + b + 2 * (b - a) + 6 <= img.shape[0]:
                # No second line found: over bright arena effects the "n / m" can fade out of the
                # text mask (the owner's recorded match: Encore's "1 / 2" over fire). Read where
                # it would be: right under the name, as tall.
                h = b - a
                got = self._ocr(_pad(img[top + b + 1 : top + b + h + 7, max(0, left - 4) : left + 120]), f"trait-sub:{i}")
                if got is None:
                    rows.append(self._pending(i, top + oy))
                    continue
                sub, sconf = got
            if m is not None:
                count, cconf = int((m.group(1) or m.group(2)).translate(ONE)), nconf
            elif boxed:
                # The text model dropped the box's number: a glyph this narrow is a "1".
                g = band[a:b, int(BOX_X[0] - ox) - tx0 : int(GAP_X[0] - ox) - tx0]
                ys, xs = np.nonzero(g)
                # Measured against the line, not the glyph: the text mask often keeps only the
                # top of a thin "1" (the owner's recorded game: 3 x 7 px of a 16 px line).
                if xs.size and ys.max() - ys.min() + 1 >= 5 and (xs.max() - xs.min() + 1) <= 0.4 * (b - a):
                    count, cconf = 1, ONE_FROM_SHAPE  # the shape, not the name read, tells it
                else:
                    count, cconf = self._lead(sub, tid)
                    if count is None:
                        count, cconf = self._box(img, top, a, b, ox, i)
            elif ">" in sub:
                # "2 > 4 > 6" under the name: the breakpoints of an ACTIVE trait whose box the
                # text model and the shape test both missed ("Encore" over a bright effect).
                active = True
                count, cconf = self._lead(sub, tid)
                if count is None:
                    count, cconf = self._box(img, top, a, b, ox, i)
            elif sub:
                count = self._inactive_count(sub, tid, unique_ok=active)
                # "n / m" with m the trait's own first breakpoint: the structure checks the read.
                cconf = max(sconf, STRUCTURE_CONF) if count is not None else 0.0
            raw = name
            # A name read exactly as one of the set's traits is sure, whatever the model's own score.
            if tid is not None and sim == 1.0 and len(_key(name)) >= 2:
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
        hidden = self._overflow(img, ox, oy) if len(rows) >= VISIBLE_ROWS else None
        out = {"status": "ok", "traits": rows, "full": len(rows) >= MAX_ROWS or hidden is not None}
        if hidden is not None:
            out["hidden"] = hidden or None
        return out

    def _overflow(self, img: np.ndarray, ox: float, oy: float) -> int | None:
        """The "2+" box under the 9th row: that many more traits the panel doesn't show (None: no
        box; 0: a box whose number wasn't read). Without it a trait of ours below the 9th looked
        missing from the game's panel (the owner's recorded game)."""
        x0, x1 = int(OVERFLOW_X[0] - ox), int(OVERFLOW_X[1] - ox)
        y0, y1 = int(OVERFLOW_Y[0] - oy), int(OVERFLOW_Y[1] - oy)
        box = img[max(0, y0) : y1, max(0, x0) : x1]
        if box.size == 0 or int(text_mask(box).sum()) < OVERFLOW_PIXELS:
            return None
        # Outside the frame's budget (one short line, cached): without the number the whole
        # panel is incomplete, and it was read last, after the budget had gone to the rows.
        got = self.text.read(_pad(box), key="trait-overflow")
        d = _digits(got[0]) if got else ""
        return int(d) if d else 0
