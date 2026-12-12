"""In a match or not: is the match HUD on screen?

The TFT client process runs in the lobby too, so the process list alone can't tell a match from
the lobby. Six parts of the match HUD that never change are matched at their fixed spots (window
fractions, so any 16:9 size), in three places so that no single one is needed:
- bottom: the gold coin left of the gold number;
- the shop's buttons: the "Buy XP" label, the XP chevrons, the Reroll arrows;
- top right / right edge: the three square menu buttons, and the player list's two tabs.
The Buy XP button can change (level 10, under 4 gold) and the shop may hide (knocked out and
spectating); the coin, the menu and the tabs still make two. Each is a crop of a real screenshot
(squire_engine/hud/*.png, cut from the stage 1-5 fixture at 2560x1440).

Two or more found: in a match. None: no HUD (lobby, loading screen, alt-tab art, a black frame).
Exactly one: unsure (the app keeps what it last knew).
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np

from .confidence import read
from .frame import Frame
from .icons import load_bgr
from .layout import Rect

HUD_DIR = Path(__file__).resolve().parent / "hud"
SEARCH = 16  # px at 1440p around the expected spot (a window a few pixels off, rescaling)


@dataclass(frozen=True)
class Anchor:
    name: str
    region: str  # the capture region it sits in (layout.REGIONS)
    rect: Rect  # where it is, window fractions (2560x1440 pixels / size)
    threshold: float  # match score that counts as found (TM_CCOEFF_NORMED, grey)


def _r(x0: int, y0: int, x1: int, y1: int) -> Rect:
    return Rect(x=x0 / 2560, y=y0 / 1440, w=(x1 - x0) / 2560, h=(y1 - y0) / 1440)


# Measured on the fixture at 720p-4K: 0.97-1.0 at the spot. Best match anywhere else in the frame:
# coin 0.83 (the shop's and Buy XP's small coins look alike: hence 0.9), the others 0.46-0.62.
ANCHORS = (
    Anchor("coin", "hud_coin", _r(1184, 1182, 1224, 1220), 0.9),
    Anchor("buyxp", "hud_shop", _r(338, 1248, 446, 1282), 0.75),
    Anchor("chevron", "hud_shop", _r(494, 1258, 558, 1312), 0.75),
    Anchor("reroll", "hud_shop", _r(494, 1352, 560, 1416), 0.75),
    # Elsewhere best 0.52 / 0.63.
    Anchor("menu", "hud_menu", _r(2095, 2, 2307, 48), 0.75),
    Anchor("tabs", "hud_tabs", _r(2510, 125, 2556, 218), 0.75),
)

# found -> (in a match?, confidence)
VERDICT = {0: (False, 0.95), 1: (None, 0.4), 2: (True, 0.8), 3: (True, 0.9), 4: (True, 0.95), 5: (True, 0.99), 6: (True, 0.99)}


class HudReader:
    def __init__(self, folder: Path = HUD_DIR):
        self.templates: dict[str, np.ndarray] = {}
        for a in ANCHORS:
            img = load_bgr(folder / f"{a.name}.png")
            if img is None:
                raise FileNotFoundError(f"HUD anchor missing: {folder / (a.name + '.png')}")
            self.templates[a.name] = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)

    def read(self, frame: Frame) -> dict:
        scores: dict[str, float | None] = {}
        for a in ANCHORS:
            region = frame.regions.get(a.region)
            if region is None:
                scores[a.name] = None
                continue
            t = self.templates[a.name]
            x0, y0 = region.local(a.rect.x, a.rect.y)
            th, tw = t.shape
            xa, ya = max(0, round(x0) - SEARCH), max(0, round(y0) - SEARCH)
            win = region.image[ya : round(y0) + th + SEARCH, xa : round(x0) + tw + SEARCH]
            if win.shape[0] < th or win.shape[1] < tw:
                scores[a.name] = None
                continue
            grey = cv2.cvtColor(win, cv2.COLOR_BGR2GRAY)
            scores[a.name] = round(float(cv2.matchTemplate(grey, t, cv2.TM_CCOEFF_NORMED).max()), 3)
        if all(s is None for s in scores.values()):
            return read(None, 0.0, found=0, anchors=scores, reason="no HUD regions in this frame")
        found = sum(1 for a in ANCHORS if (scores[a.name] or 0) >= a.threshold)
        value, conf = VERDICT[found]
        if not frame.aspect_supported:
            conf = min(conf, 0.5)  # spots measured at 16:9 only
        return read(value, conf, found=found, anchors=scores)

