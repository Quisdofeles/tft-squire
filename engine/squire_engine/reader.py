"""All readers together: one call per captured frame."""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from pathlib import Path

from . import layout as L
from .augments import AugmentReader
from .recap import RecapReader
from .champions import ChampionReader
from .choice import ChoiceReader
from .confidence import read
from .frame import Frame
from .gold import GoldReader
from .hud import HudReader
from .icons import IconLibrary, item_icons
from .items import ItemReader
from .numbers import NumberReader
from .players import PlayerListReader
from .traitpanel import TraitPanelReader
from .shop import ShopReader
from .topbar import TopBarReader
from .units import probe_bench

SET_ID = "set-19"
#: Frames of a Double Up player list in a match (and 3x more than ranked ones) after which the
#: match stays Double Up.
DOUBLEUP_STAYS = 5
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
        self.champions = ChampionReader(SET_ID, paths.data)
        self.players = PlayerListReader(self.numbers.beaufort)
        self.recap = RecapReader(paths.assets, paths.data, SET_ID, text=self.players.text)
        self.shop = ShopReader(paths.assets, paths.data, SET_ID, self.players.text)
        self.top = TopBarReader(self.numbers.beaufort)
        aug = json.loads((paths.data / "sets" / SET_ID / "augments.json").read_text(encoding="utf-8"))
        self.choice = ChoiceReader(self.players.text, aug if isinstance(aug, list) else aug.get("augments"))
        self.trait_panel = TraitPanelReader(paths.data, SET_ID, self.players.text)
        #: Read the game's trait panel (set by the engine from the tracker: in planning only,
        #: when it's compared with our board).
        self.read_trait_panel = True
        self.icon_count = len(self.items.bench_icons)
        #: The game mode (layout.MODES), worked out from the frames (calibrate) and kept while
        #: they can't tell (the bottom panel hidden: carousel, augment choice).
        self.mode = "ranked"
        self.shift = L.PANEL_SHIFT["ranked"]  # the bottom panel's spot outside Tocker's Trials
        #: Bench squares to read without bars (units.probe_bench), set by the engine from the
        #: tracker: all of them in combat (the bench's bars are hidden then), else the ones it has
        #: a unit in (the bars go a moment before combat is told).
        self.bench_probe: set[int] = set()
        #: Frames this match the player list looked like each mode's (see calibrate).
        self._list_seen = {"ranked": 0, "doubleup": 0}

    def reset_match(self) -> None:
        """A match starts or ends: nothing carries over (mode memory, Double Up team colour)."""
        self._list_seen = {"ranked": 0, "doubleup": 0}
        self.items._team = None

    def calibrate(self, frame: Frame) -> dict:
        """Which mode's layout this frame has. The bottom panel (Buy XP, Reroll, the gold coin)
        sits 137 px further right in ranked / Double Up than in Tocker's Trials, or 48 since a game
        patch (layout.PANEL_SPOTS): the HUD anchors are scored at every spot, and the ranked spot
        that wins is kept. Double Up is told from ranked by its team brackets."""
        spots = {}
        for shift in L.PANEL_SPOTS:
            frame.use_mode("tockers" if shift == 0 else "ranked", shift)
            h = self.hud.read(frame)
            panel = [a for a in ("coin", "buyxp", "chevron", "reroll") if (h["anchors"].get(a) or 0) >= 0.75]
            spots[shift] = (len(panel), sum(h["anchors"].get(a) or 0 for a in ("coin", "buyxp", "chevron", "reroll")))
        top = max(spots, key=lambda s: spots[s])
        panel_seen = spots[top][0] >= 2 and all(spots[top][0] > v[0] for s, v in spots.items() if s != top)
        if panel_seen and top != 0:
            self.shift = top  # the ranked / Double Up panel's spot, kept while the panel is hidden
        best = "tockers" if top == 0 else "ranked"
        scores = {"tockers": spots[0], "ranked": max(v for s, v in spots.items() if s != 0)}
        list_mode, _ = self.players.mode(frame)
        if list_mode in ("ranked", "doubleup"):
            self._list_seen[list_mode] += 1
        if panel_seen:
            if best == "tockers":
                self.mode = "tockers"
            else:
                self.mode = "doubleup" if list_mode == "doubleup" else "ranked"
        elif self.mode != "tockers" and list_mode in ("ranked", "doubleup"):
            self.mode = list_mode
        du, rk = self._list_seen["doubleup"], self._list_seen["ranked"]
        if self.mode == "ranked" and du >= DOUBLEUP_STAYS and du > 3 * rk:
            # A match doesn't change mode: a frame whose team brackets weren't seen (the list
            # covered) is still Double Up. Cleared when a match starts or ends (reset_match).
            self.mode = "doubleup"
        frame.use_mode(self.mode, None if self.mode == "tockers" else self.shift)
        return {"mode": self.mode, "panel": panel_seen, "spot": frame.shift, "scores": {m: round(v[1], 2) for m, v in scores.items()}}

    def read(self, frame: Frame) -> dict:
        t0 = time.perf_counter()
        brightness = frame.brightness()
        black = brightness < BLACK_BELOW
        calibration = self.calibrate(frame)
        hud = self.hud.read(frame)
        if black:
            # A black capture (e.g. a game in exclusive fullscreen Windows can't capture) isn't the
            # lobby: say we can't tell, so the phase stays what it was.
            hud = {**hud, **read(None, 0.0, reason="the captured frame is black")}
        out = {
            "window": {"width": frame.width, "height": frame.height, "aspectSupported": frame.aspect_supported},
            "frame": {"black": black, "brightness": round(brightness, 1)},
            "hud": hud,
            "calibration": calibration,
            "mode": self.mode,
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
                timer=read(None, 0.0, reason=why),
                players={"status": "ok", "reason": why, "entries": [], "big": None},
                choice=read(None, 0.0, reason=why),
                bench=[],
                units=[],
                augments={"status": "ok", "reason": why, "augments": []},
                shop={"status": "ok", "reason": why, "slots": []},
                traitPanel={"status": "ok", "reason": why, "traits": [], "full": False},
                recap={"status": "ok", "reason": why, "value": None, "units": [], "complete": False},
            )
        else:
            top = self.top.read(frame)
            players = self.players.read(frame, self.mode) if self.mode != "tockers" else {"status": "ok", "entries": [], "big": None}
            mine, hint = "green", None
            if self.mode == "doubleup":
                # My team's colour comes from my bench's bars (items.my_team); the player list's
                # gold name only when the bench is empty.
                mes = [e for e in players["entries"] if e.get("me") and e.get("team")]
                hint = mes[0]["team"] if len({e["team"] for e in mes}) == 1 else None
                me_teams = {e["team"] for e in mes}
                mine = "doubleup"
            else:
                me_teams = None
            units = self.items.read_units(frame, self.champions, mine=mine, team_hint=hint, me_teams=me_teams)
            if self.mode == "tockers":
                health = self.numbers.health(frame)
            else:
                # My health: my own (gold) entry, else the big entry while my units are on screen
                # (the big entry is whoever's board is shown).
                me = next((e for e in players["entries"] if e.get("me")), None)
                big = players.get("big")
                if me is not None:
                    health = me["health"]
                elif big is not None and any(u["side"] == "mine" for u in units):
                    health = big["health"]
                else:
                    health = read(None, 0.0, reason="my health isn't on screen")
            if self.bench_probe:
                units = units + probe_bench(frame.regions.get("board"), self.champions, units, self.bench_probe)
            out.update(
                gold=self.gold.read(frame),
                level=self.numbers.level(frame),
                xp=self.numbers.xp(frame),
                health=health,
                round=top["round"],
                timer=top["timer"],
                players=players,
                # The combat recap over the player list (recap.py): which champions of mine fought.
                recap=self.recap.read(frame, self.mode) if self.mode != "tockers" else {"status": "ok", "value": None, "units": [], "complete": False},
                # Only looked for while the bottom panel is hidden (it is, under the overlay).
                choice=self.choice.read(frame) if not calibration["panel"] else read(False, 0.9),
                bench=self.items.read_bench(frame),
                units=units,
                augments=self.augments.read(frame),
                shop=self.shop.read(frame),
                traitPanel=self.trait_panel.read(frame)
                if self.read_trait_panel
                else {"status": "ok", "reason": "only read in planning", "traits": [], "full": False},
            )
        out["ms"] = round((time.perf_counter() - t0) * 1000, 1)
        return out
