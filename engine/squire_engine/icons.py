"""Icon templates (items, later augments) and matching them against small screen crops.

Icons come from two places:
- the app's own Set 19 icons (assets/set-19/items/*.png, already in the repo), named by the ids in
  data/sets/set-19/items.json: every kind, consumables included (scripts/data/consumables.mjs);
- extra items the app doesn't have, downloaded from CommunityDragon by scripts/fetch_assets.py
  into engine/cache/ (never committed), listed in extra_items.json (empty since the consumables
  joined the app's items).

Look-alikes: some icons are the same picture in the game data (Set 19: each small Ionic Spark
charm and its large snack; Fearless Charm and Lucky Charm). No match can tell them apart, so
`lookalikes` groups them and the item reader reports "A or B" as uncertain instead of guessing.

The game draws icons smaller or larger inside their frame depending on the art, so each icon is
tried at a few sizes. Matching uses colour (radiant items and duplicator tiers differ mostly by
colour) and normalised cross-correlation, which ignores overall brightness.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

# Share of the icon texture trimmed off each edge before matching: the textures' outer edge is
# hidden under the in-game frame.
INSET = 0.08
# Two icons whose art differs less than this (mean absolute difference of a 16 px thumbnail,
# 0-255) are the same picture.
LOOKALIKE = 6.0


@dataclass(frozen=True)
class Icon:
    id: str
    name: str
    kind: str
    path: Path


def load_bgr(path: Path) -> np.ndarray | None:
    """An icon as BGR, transparent parts on black (how they sit in the game's dark frames)."""
    data = np.fromfile(str(path), dtype=np.uint8)  # works with non-ASCII paths, unlike imread
    img = cv2.imdecode(data, cv2.IMREAD_UNCHANGED)
    if img is None:
        return None
    if img.ndim == 2:
        img = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if img.shape[2] == 4:
        alpha = img[:, :, 3:4].astype(np.float32) / 255.0
        img = (img[:, :, :3].astype(np.float32) * alpha).astype(np.uint8)
    return img


def item_icons(assets_dir: Path, data_dir: Path, set_id: str, cache_dir: Path | None) -> list[Icon]:
    """Every item icon the engine can recognise: the app's set items plus the extra items."""
    icons: list[Icon] = []
    items_file = data_dir / "sets" / set_id / "items.json"
    raw = json.loads(items_file.read_text(encoding="utf-8"))
    items = raw if isinstance(raw, list) else raw.get("items", list(raw.values()))
    for it in items:
        icon_path = it.get("iconPath")
        if not icon_path:
            continue
        p = assets_dir / icon_path
        if p.is_file():
            icons.append(Icon(it["id"], it.get("name", it["id"]), it.get("kind", ""), p))
    if cache_dir is not None:
        extras = json.loads((Path(__file__).parent / "extra_items.json").read_text(encoding="utf-8"))
        for ex in extras["items"]:
            p = cache_dir / "icons" / ex["file"]
            if p.is_file():
                icons.append(Icon(ex["id"], ex["name"], ex.get("kind", "consumable"), p))
    return icons


@dataclass
class Match:
    icon: Icon
    score: float
    x: int  # top-left of the match inside the searched crop
    y: int
    size: int


# The quick first pass compares tiny colour thumbnails and keeps this many candidates for the
# full (slow) match. Generous on purpose: the full match decides.
PREFILTER_KEEP = 16
THUMB = 8
# A crop this close to the previous one (mean absolute difference of its thumbnail, 0-255) is
# treated as unchanged and keeps its previous result. Most frames change nothing.
UNCHANGED = 2.5


def _thumb(img: np.ndarray) -> np.ndarray:
    return cv2.resize(img, (THUMB, THUMB), interpolation=cv2.INTER_AREA).astype(np.float32)


class IconLibrary:
    """Icons prepared at a few template sizes, matched against crops at the 1440p reference."""

    def __init__(self, icons: list[Icon], sizes: list[int]):
        self.icons = []
        self.templates: list[list[np.ndarray]] = []
        thumbs = []
        for icon in icons:
            img = load_bgr(icon.path)
            if img is None:
                continue
            n = min(img.shape[:2])
            c = int(round(n * INSET))
            art = img[c : img.shape[0] - c, c : img.shape[1] - c]
            self.icons.append(icon)
            self.templates.append([cv2.resize(art, (s, s), interpolation=cv2.INTER_AREA) for s in sizes])
            # A tiny thumbnail of the art, for the quick first pass (_candidates).
            thumbs.append(_thumb(art))
        self.thumbs = np.stack(thumbs) if thumbs else np.zeros((0, THUMB, THUMB, 3), np.float32)
        self.sizes = sizes
        self._cache: dict[str, tuple[np.ndarray, list[Match]]] = {}
        # icon id -> the other icons with the same picture.
        self.lookalikes: dict[str, list[Icon]] = {}
        small = [cv2.resize(t[-1], (16, 16), interpolation=cv2.INTER_AREA).astype(np.float32) for t in self.templates]
        for a in range(len(self.icons)):
            for b in range(a + 1, len(self.icons)):
                if float(np.abs(small[a] - small[b]).mean()) < LOOKALIKE:
                    self.lookalikes.setdefault(self.icons[a].id, []).append(self.icons[b])
                    self.lookalikes.setdefault(self.icons[b].id, []).append(self.icons[a])

    def __len__(self) -> int:
        return len(self.icons)

    def _candidates(self, crop: np.ndarray) -> list[int]:
        """Indexes of the icons most like the crop's centre, by colour thumbnail."""
        if len(self.icons) <= PREFILTER_KEEP:
            return list(range(len(self.icons)))
        h, w = crop.shape[:2]
        s = self.sizes[len(self.sizes) // 2]
        y0, x0 = max(0, (h - s) // 2), max(0, (w - s) // 2)
        t = _thumb(crop[y0 : y0 + s, x0 : x0 + s])
        d = np.abs(self.thumbs - t).mean(axis=(1, 2, 3))
        return list(np.argsort(d)[:PREFILTER_KEEP])

    def rank(self, crop: np.ndarray, top: int = 2, key: str | None = None) -> list[Match]:
        """Best match per icon (over sizes and positions inside `crop`), best first. With a `key`
        (a slot name), an unchanged crop returns its previous result straight away."""
        if key is not None:
            prev = self._cache.get(key)
            t = _thumb(crop)
            if prev is not None and prev[0].shape == t.shape and float(np.abs(prev[0] - t).mean()) < UNCHANGED:
                return prev[1]
        results: list[Match] = []
        for i in self._candidates(crop):
            icon, temps = self.icons[i], self.templates[i]
            best: Match | None = None
            for t in temps:
                if t.shape[0] > crop.shape[0] or t.shape[1] > crop.shape[1]:
                    continue
                r = cv2.matchTemplate(crop, t, cv2.TM_CCOEFF_NORMED)
                _, score, _, loc = cv2.minMaxLoc(r)
                if best is None or score > best.score:
                    best = Match(icon, float(score), loc[0], loc[1], t.shape[0])
            if best is not None:
                results.append(best)
        results.sort(key=lambda m: m.score, reverse=True)
        results = results[:top]
        if key is not None:
            if len(self._cache) > 2000:
                self._cache.clear()  # keys by position (units' items) pile up over a game
            self._cache[key] = (_thumb(crop), results)
        return results
