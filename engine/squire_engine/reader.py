"""All readers together: one call per captured frame."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

from . import layout as L
from .augments import AugmentReader
from .champions import ChampionReader
from .confidence import read
from .frame import Frame
from .gold import GoldReader
from .hud import HudReader
from .icons import IconLibrary, item_icons
from .items import ItemReader
from .numbers import NumberReader
from .shop import ShopReader

SET_ID = "set-19"
REF = L.REF_H
#: Every crop darker than this on average (0-255) = a black frame. The game's darkest HUD crops
#: are far brighter (its panels, text and icons).
BLACK_BELOW = 4.0


@dataclass
class Paths:
    assets: Path  # the app's assets/ folder (item icons)
    data: Path  # the app's data/ folder (items.json)
    cache: Path  # engine/cache (extra icons, the font)


class Reader:
    def __init__(self, paths: Paths):
        icons = item_icons(paths.assets, paths.data, SET_ID, paths.cache)
        b = round(L.BENCH_ICON_SIZE * REF)
        u = round(L.UNIT_ICON_SIZE * REF)
        # A few sizes each: the game draws some icons' art smaller inside the frame.
        self.items = ItemReader(
            IconLibrary(icons, [round(b * f) for f in (0.8, 0.88, 0.96, 1.04)]),
            IconLibrary(icons, [round(u * f) for f in (0.84, 0.92, 1.0, 1.06)]),
        )
        self.hud = HudReader()
        self.gold = GoldReader(paths.cache / "fonts" / "beaufortforlol-bold.otf")
        self.numbers = NumberReader(paths.cache)
        self.augments = AugmentReader(paths.assets, paths.data, SET_ID)
        self.shop = ShopReader(paths.assets, paths.data, SET_ID)
        self.champions = ChampionReader(SET_ID, paths.data)
        self.icon_count = len(self.items.bench_icons)

    def read(self, frame: Frame) -> dict:
        t0 = time.perf_counter()
        brightness = frame.brightness()
        black = brightness < BLACK_BELOW
        hud = self.hud.read(frame)
        if black:
            # A black capture (e.g. a game in exclusive fullscreen Windows can't capture) isn't the
            # lobby: say we can't tell, so the phase stays what it was.
            hud = {**hud, **read(None, 0.0, reason="the captured frame is black")}
        out = {
            "window": {"width": frame.width, "height": frame.height, "aspectSupported": frame.aspect_supported},
            "frame": {"black": black, "brightness": round(brightness, 1)},
            "hud": hud,
        }
        if black or hud["value"] is False:
            # A black frame, or no match HUD (lobby, loading screen): nothing to read, and no work
            # for the readers.
            why = "black frame" if black else "not in a match"
            out.update(
                gold=read(None, 0.0, reason=why),
                level=read(None, 0.0, reason=why, hud=None, badge=None),
                xp=read(None, 0.0, reason=why),
                health=read(None, 0.0, reason=why),
                round=read(None, 0.0, reason=why),
                bench=[],
                units=[],
                augments={"status": "ok", "reason": why, "augments": []},
                shop={"status": "ok", "reason": why, "slots": []},
            )
        else:
            out.update(
                gold=self.gold.read(frame),
                level=self.numbers.level(frame),
                xp=self.numbers.xp(frame),
                health=self.numbers.health(frame),
                round=self.numbers.round(frame),
                bench=self.items.read_bench(frame),
                units=self.items.read_units(frame, self.champions),
                augments=self.augments.read(frame),
                shop=self.shop.read(frame),
            )
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return out
