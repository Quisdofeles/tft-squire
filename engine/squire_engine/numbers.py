"""Level, XP, health and round: small numbers in the HUD, read like gold (gold.py).

Each number is light text on a dark plate in one of the game's own fonts, so it's read by digit
template matching: light, unsaturated pixels are cut into one blob per character and each blob is
compared with the characters drawn from that font. It can only ever answer with those characters.

- Level: "Lvl. 5" bottom left AND the badge on my portrait (top right). Both are read; when they
  agree the level is sure, when they don't it's uncertain and both reads are returned.
- XP: "4/20" right of the level (Gill Sans, not Beaufort).
- Health: the number on the plate left of my portrait (Tocker's Trials; in a normal game the
  player list moves my entry, not measured yet).
- Round: "1-7" in the top bar (stage-round; Tocker's Trials counts 1-1, 1-2, ...).
"""

from __future__ import annotations

import re
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from . import layout as L
from .confidence import clamp01, match_confidence, read
from .frame import Frame

NORM = (20, 28)
#: Glyphs narrower than this (width / height) are padded before matching; every digit but Gill
#: Sans's "1" is wider (Beaufort's "1" is 0.49), the slash is 0.38.
MIN_ASPECT = 0.43
#: The fainter brightness cut for thin strokes (the normal one is 140).
FAINT_V = 95
#: A thin stroke whose top sits this far right of its bottom (x height) is a "/", less is a "1";
#: SLANT_FULL further from the split counts as sure.
SLANT_SPLIT = 0.08
SLANT_FULL = 0.06
#: Widths / heights within this ratio of the template's count as the same shape.
ASPECT_TOLERANCE = 0.7
#: Only one level read (the other missing or unreadable): sure enough, but not "high".
SINGLE_LEVEL_CONF = 0.75
#: Both level reads, different numbers: never certain.
DISAGREE_CONF = 0.4


def _normalise(gray: np.ndarray) -> np.ndarray:
    """A glyph stretched onto the matching grid. A very narrow one (Gill Sans "1" and "/") is first
    padded out to MIN_ASPECT, glyphs and templates alike: stretched as it is, a plain "1" bar would
    fill the grid as a flat block with no pattern to match."""
    g = gray.astype(np.float32)
    h, w = g.shape
    want = int(np.ceil(h * MIN_ASPECT))
    if w < want:
        pad = want - w
        g = cv2.copyMakeBorder(g, 0, 0, pad // 2, pad - pad // 2, cv2.BORDER_CONSTANT, value=float(g.min()))
    return cv2.resize(g, NORM, interpolation=cv2.INTER_AREA)


def _shape_factor(aspect: float, template_aspect: float) -> float:
    """1 when a glyph's width / height is close to the template's, less when it's clearly off.
    Stretched to the grid, a plain bar (Gill Sans "1") is a solid block that matches nothing, so its
    narrowness is what tells it apart; digits of ordinary width are barely affected."""
    ratio = min(aspect, template_aspect) / max(aspect, template_aspect)
    return min(1.0, ratio / ASPECT_TOLERANCE)


def _one_or_slash(gray: np.ndarray, blob: tuple) -> tuple[str, float]:
    """A thin stroke in a font where "1" is a plain bar: "/" if it leans, "1" if it stands up.
    Told apart by slant, not by template: in a small window the stroke is a pixel or two wide and
    a template has nothing to grip, but where its top and bottom sit still shows."""
    x, y, w, h, _ = blob
    x0 = max(0, x - 1)
    sub = gray[y : y + h, x0 : x + w + 1].astype(np.float32)
    sub = sub - sub.min()
    third = max(1, h // 3)
    cols = np.arange(sub.shape[1], dtype=np.float32)

    def centre(rows: np.ndarray) -> float:
        weight = rows.sum(axis=0)
        return float((weight * cols).sum() / weight.sum()) if weight.sum() > 0 else 0.0

    slant = (centre(sub[:third]) - centre(sub[-third:])) / h
    ch = "/" if slant > SLANT_SPLIT else "1"
    return ch, round(clamp01(abs(slant - SLANT_SPLIT) / SLANT_FULL), 3)


def _ncc(a: np.ndarray, b: np.ndarray) -> float:
    a = a - a.mean()
    b = b - b.mean()
    d = float(np.sqrt((a * a).sum() * (b * b).sum()))
    return float((a * b).sum() / d) if d > 0 else 0.0


class Glyphs:
    """Characters drawn from one font, normalised for matching."""

    def __init__(self, font_file: Path, chars: str):
        font = ImageFont.truetype(str(font_file), 120)
        self.templates: dict[str, np.ndarray] = {}
        self.aspects: dict[str, float] = {}
        for ch in chars:
            im = Image.new("L", (240, 240))
            ImageDraw.Draw(im).text((40, 20), ch, fill=255, font=font)
            a = np.array(im)
            ys, xs = np.nonzero(a > 128)
            self.templates[ch] = _normalise(a[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1])
            self.aspects[ch] = (xs.max() + 1 - xs.min()) / (ys.max() + 1 - ys.min())

    def run(self, img: np.ndarray, digit_h: float, dash: bool = False, max_gap: float = 0.6, thin: bool = False, max_s: int = 110) -> list[tuple]:
        """The first run of character blobs in `img` (reference scale), left to right:
        (x, y, w, h, kind), kind "glyph" or "-". Blobs further apart than `max_gap` x the digit
        height end the run. `thin`: also look at a fainter brightness for characters the normal cut
        missed: in a small window a stroke 1 px wide ("1", "/", a "4"'s diagonal) comes out too dim
        and the character vanishes or falls apart."""
        hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
        # Light and unsaturated: the white, cream and beige numbers; not gold rims, teal plates.
        # `max_s` lower: whiter only, to split a digit from a pale gold rim touching it.
        mask = ((hsv[:, :, 2] > 140) & (hsv[:, :, 1] < max_s)).astype(np.uint8)
        n, labels, stats, _ = cv2.connectedComponentsWithStats(mask)
        blobs = []
        kept = []
        for i in range(1, n):
            x, y, w, h, area = stats[i]
            if 0.65 * digit_h <= h <= 1.35 * digit_h and 2 <= w <= 1.2 * digit_h and area >= 0.06 * digit_h * digit_h:
                blobs.append((x, y, w, h, "glyph"))
                kept.append(i)
            elif dash and h <= 0.35 * digit_h and 0.2 * digit_h <= w <= 0.7 * digit_h:
                blobs.append((x, y, w, h, "-"))
        if thin:
            found = np.isin(labels, kept)
            faint = ((hsv[:, :, 2] > FAINT_V) & (hsv[:, :, 1] < 110)).astype(np.uint8)
            n, faint_labels, stats, _ = cv2.connectedComponentsWithStats(faint)
            for i in range(1, n):
                x, y, w, h, _ = stats[i]
                if not (0.65 * digit_h <= h <= 1.35 * digit_h and w <= 1.2 * digit_h):
                    continue
                if found[faint_labels == i].any():
                    continue  # part of a digit already found
                blobs.append((x, y, w, h, "glyph"))
        if not any(b[4] == "glyph" for b in blobs):
            return []
        blobs.sort()
        start = next(i for i, b in enumerate(blobs) if b[4] == "glyph")
        run = [blobs[start]]
        for b in blobs[start + 1 :]:
            prev = run[-1]
            close = b[0] - (prev[0] + prev[2]) <= max_gap * digit_h
            if b[4] == "-":
                # A dash sits around the middle of the digits' height.
                ok = abs((b[1] + b[3] / 2) - (run[0][1] + run[0][3] / 2)) <= 0.3 * digit_h
            else:
                ok = abs(b[1] + b[3] - run[0][1] - run[0][3]) <= 0.2 * digit_h  # same baseline
            if close and ok:
                run.append(b)
        return run

    def match(self, gray: np.ndarray, blob: tuple) -> tuple[str, float]:
        """The character a glyph blob is, and how sure."""
        x, y, w, h, _ = blob
        if w < MIN_ASPECT * h and "/" in self.templates:
            return _one_or_slash(gray, blob)
        glyph = _normalise(gray[y : y + h, x : x + w])
        aspect = w / h
        scores = sorted(
            ((_ncc(glyph, t) * _shape_factor(aspect, self.aspects[ch]), ch) for ch, t in self.templates.items()),
            reverse=True,
        )
        (best, ch), (second, _) = scores[0], scores[1]
        return ch, match_confidence(best, second, floor=0.5, good=0.85, margin_full=0.3)

    def text(self, img: np.ndarray, digit_h: float, dash: bool = False, max_chars: int = 3, max_s: int = 110) -> tuple[str | None, float, str]:
        """The run of characters in `img` (reference scale): (text, confidence, reason)."""
        run = self.run(img, digit_h, dash, max_s=max_s)
        if not run:
            return None, 0.0, "no digits visible"
        if len(run) > max_chars:
            return None, 0.0, "too many characters"
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        text, confs = "", []
        for b in run:
            if b[4] == "-":
                text += "-"
                continue
            ch, conf = self.match(gray, b)
            text += ch
            confs.append(conf)
        return text, min(confs), ""


class NumberReader:
    def __init__(self, cache: Path):
        fonts = cache / "fonts"
        self.beaufort = Glyphs(fonts / "beaufortforlol-bold.otf", "0123456789")
        self.gill = Glyphs(fonts / "gillsansmtpro-medium.otf", "0123456789/")
        self.gill_digits = Glyphs(fonts / "gillsansmtpro-medium.otf", "0123456789")

    def _region(self, frame: Frame, name: str) -> np.ndarray | None:
        r = frame.regions.get(name)
        return None if r is None else r.image

    def _int(self, frame: Frame, name: str, glyphs: Glyphs, digit_h: float, max_digits: int) -> dict:
        img = self._region(frame, name)
        if img is None:
            return read(None, 0.0, reason=f"no {name} region in the frame")
        text, conf, why = glyphs.text(img, digit_h * L.REF_H, max_chars=max_digits)
        if text is None or not text.isdigit():
            return read(None, 0.0, reason=why or "not a number")
        return read(int(text), conf if frame.aspect_supported else min(conf, 0.5))

    def level(self, frame: Frame) -> dict:
        """The level from "Lvl. N" and from my portrait's badge, compared."""
        hud = self._int(frame, "level", self.beaufort, L.LEVEL_DIGIT_H, 2)
        badge = self._int(frame, "badge", self.beaufort, L.BADGE_DIGIT_H, 2)
        both = {"hud": _brief(hud), "badge": _brief(badge)}
        for r in (hud, badge):
            if r["value"] is not None and not 1 <= r["value"] <= 10:
                r.update(value=None, confidence=0.0, certain=False)
        a, b = hud["value"], badge["value"]
        if a is not None and b is not None:
            if a == b:
                conf = min(0.99, max(hud["confidence"], badge["confidence"]))
                return read(a, conf, **both)
            # They disagree: say so and keep both; the bottom-left one (bigger digits) first.
            return read(a, min(DISAGREE_CONF, hud["confidence"]), reason=f"the two level reads disagree ({a} and {b})", **both)
        one = hud if a is not None else badge if b is not None else None
        if one is None:
            return read(None, 0.0, reason="no level visible", **both)
        return read(one["value"], min(SINGLE_LEVEL_CONF, one["confidence"]), reason="only one of the two level reads", **both)

    def xp(self, frame: Frame) -> dict:
        """XP progress, "4/20". Only the digits are template matched: the slash is a thin slanted
        stroke that blurs away in small windows (at 720p it's under 2 px wide), so it's found by
        where it is, the one wide gap with a stroke in it, and it never lowers the confidence."""
        img = self._region(frame, "xp")
        if img is None:
            return read(None, 0.0, reason="no xp region in the frame")
        digit_h = L.XP_DIGIT_H * L.REF_H
        run = self.gill.run(img, digit_h, max_gap=1.2, thin=True)
        if not run:
            return read(None, 0.0, reason="no digits visible")
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
        parts: list[list[tuple[str, float]]] = [[]]
        for b in run:
            ch, conf = self.gill.match(gray, b)
            if ch == "/":
                parts.append([])  # the slash
            elif b[2] < MIN_ASPECT * b[3]:
                parts[-1].append((ch, conf))  # a "1", told by its slant
            else:
                parts[-1].append(self.gill_digits.match(gray, b))  # a digit is never a slash
        if len(parts) == 1:
            # No slash blob: split at the gap with a faint stroke in it.
            hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)
            faint = (hsv[:, :, 2] > 90) & (hsv[:, :, 1] < 110)
            top, bottom = min(b[1] for b in run), max(b[1] + b[3] for b in run)
            ink = []
            for i in range(len(run) - 1):
                # The middle of the gap only: the digits' own soft edges spill a pixel into it.
                x0, x1 = run[i][0] + run[i][2] + 1, run[i + 1][0] - 1
                ink.append(int(faint[top:bottom, x0:x1].sum()) if x1 - x0 >= 0.15 * digit_h else 0)
            ranked = sorted(ink, reverse=True) + [0, 0]
            if ranked[0] < 0.4 * digit_h or ranked[1] * 2 > ranked[0]:  # none, or no clear one
                return read(None, 0.0, reason="no slash between the XP numbers")
            cut = ink.index(max(ink)) + 1
            parts = [parts[0][:cut], parts[0][cut:]]
        if len(parts) != 2 or not all(1 <= len(p) <= 2 for p in parts):
            return read(None, 0.0, reason="not XP progress")
        current, needed = (int("".join(ch for ch, _ in p)) for p in parts)
        if needed == 0 or current >= needed:
            return read(None, 0.0, reason=f"impossible XP ({current}/{needed})")
        conf = min(c for p in parts for _, c in p)
        return read({"current": current, "needed": needed}, conf if frame.aspect_supported else min(conf, 0.5))

    def health(self, frame: Frame) -> dict:
        r = self._int(frame, "health", self.beaufort, L.HEALTH_DIGIT_H, 3)
        if r["value"] is not None and r["value"] > 100:
            return read(None, 0.0, reason=f"impossible health ({r['value']})")
        return r

    def round(self, frame: Frame) -> dict:
        img = self._region(frame, "round")
        if img is None:
            return read(None, 0.0, reason="no round region in the frame")
        text, conf, why = self.beaufort.text(img, L.ROUND_DIGIT_H * L.REF_H, dash=True, max_chars=5)
        if not re.fullmatch(r"\d-\d{1,2}", text or ""):
            return read(None, 0.0, reason=why or f"not a round ({text})")
        return read(text, conf if frame.aspect_supported else min(conf, 0.5))


def _brief(r: dict) -> dict:
    return {"value": r["value"], "confidence": r["confidence"]}
