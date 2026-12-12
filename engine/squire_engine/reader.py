"""All readers together: one call per captured frame."""

from __future__ import annotations

import time
from dataclasses import dataclass
from pathlib import Path

from . import layout as L
from .augments import read_augments
from .confidence import read
from .frame import Frame
from .gold import GoldReader
from .hud import HudReader
from .icons import IconLibrary, item_icons
from .items import ItemReader

SET_ID = "set-19"
REF = L.REF_H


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
        self.icon_count = len(self.items.bench_icons)

    def read(self, frame: Frame) -> dict:
        t0 = time.perf_counter()
        hud = self.hud.read(frame)
        out = {
            "window": {"width": frame.width, "height": frame.height, "aspectSupported": frame.aspect_supported},
            "hud": hud,
        }
        if hud["value"] is False:
            # No match HUD (lobby, loading screen): nothing to read, and no work for the readers.
            out.update(gold=read(None, 0.0, reason="not in a match"), bench=[], units=[], augments=read_augments(frame))
        else:
            out.update(
                gold=self.gold.read(frame),
                bench=self.items.read_bench(frame),
                units=self.items.read_units(frame),
                augments=read_augments(frame),
            )
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return out
