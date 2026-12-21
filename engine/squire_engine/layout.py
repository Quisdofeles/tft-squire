"""Where things are on the TFT screen, as fractions of the game window.

Every position is a fraction of the window: x of its width, y of its height, so the same numbers
work at 1080p, 1440p and 4K. Sizes of small things (icons, digits) are fractions of the window
HEIGHT, because the game scales its HUD with the height.

Measured on a 16:9 screenshot (tests/fixtures/stage-1-5-1440p.png, ~2560x1440). Only 16:9 is
supported for now: on other shapes the HUD may be anchored differently (see ASPECT below and the
engine README).

The capture side (Electron) crops only the REGIONS below out of each frame and sends them here.
"""

from __future__ import annotations

from dataclasses import dataclass

# Reference window height the pixel measurements were taken at. Readers rescale every crop so the
# window would be this tall; templates are built once at this scale.
REF_H = 1440

# 16:9 is the only supported shape for now. A window within this tolerance counts as 16:9.
ASPECT = 16 / 9
ASPECT_TOLERANCE = 0.03


def px(v: float) -> float:
    """A measurement in 1440p pixels as a fraction of the window height."""
    return v / REF_H


@dataclass(frozen=True)
class Rect:
    """A rectangle as fractions of the window (x, w of the width; y, h of the height)."""

    x: float
    y: float
    w: float
    h: float

    def to_json(self) -> dict:
        return {"x": self.x, "y": self.y, "w": self.w, "h": self.h}


# The crops the capture side sends with every frame. Keep them tight: they're all that crosses
# from the app to the engine.
REGIONS: dict[str, Rect] = {
    # Gold: the number right of the coin, bottom middle (room for 3 digits).
    "gold": Rect(x=1212 / 2560, y=1168 / 1440, w=96 / 2560, h=52 / 1440),
    # Item bench: the column of 10 item slots at the far left (traits are right of it).
    "bench": Rect(x=0.0, y=330 / 1440, w=78 / 2560, h=740 / 1440),
    # Board + unit bench: where units (and the item icons under their health bars) can be.
    # Leaves out the trait list on the left, the HUD at the bottom and the player list right.
    "board": Rect(x=330 / 2560, y=60 / 1440, w=1960 / 2560, h=1095 / 1440),
    # Match HUD (hud.py), with room for hud.SEARCH around each anchor: the gold coin, the Buy XP /
    # Reroll buttons bottom left...
    "hud_coin": Rect(x=1160 / 2560, y=1158 / 1440, w=90 / 2560, h=86 / 1440),
    "hud_shop": Rect(x=310 / 2560, y=1222 / 1440, w=280 / 2560, h=218 / 1440),
    # ...the three menu buttons top right, and the player list's tabs on the right edge.
    "hud_menu": Rect(x=2075 / 2560, y=0.0, w=255 / 2560, h=70 / 1440),
    "hud_tabs": Rect(x=2490 / 2560, y=105 / 1440, w=70 / 2560, h=135 / 1440),
    # Numbers (numbers.py), measured on the owner's Tocker's Trials frames (tests/fixtures/tockers-*):
    # the level after "Lvl." bottom left (room for "10")...
    "level": Rect(x=372 / 2560, y=1172 / 1440, w=58 / 2560, h=42 / 1440),
    # ...the XP progress right of it ("4/20", right-aligned at x ~536; room for "48/84")...
    "xp": Rect(x=462 / 2560, y=1176 / 1440, w=86 / 2560, h=36 / 1440),
    # ...my health on the plate left of my portrait, top right (Tocker's Trials; room for "100")...
    "health": Rect(x=2390 / 2560, y=290 / 1440, w=60 / 2560, h=38 / 1440),
    # ...the level badge on my portrait (it touches the window's right edge)...
    "badge": Rect(x=2530 / 2560, y=338 / 1440, w=30 / 2560, h=30 / 1440),
    # ...and the round in the top bar, right of the person icon ("1-7"; room for "7-10").
    "round": Rect(x=944 / 2560, y=6 / 1440, w=80 / 2560, h=36 / 1440),
    # Augments (augments.py): the row of tiles above the sword standard, left of the board, wide
    # enough for 5 tiles around its centre.
    "augments": Rect(x=535 / 2560, y=293 / 1440, w=291 / 2560, h=70 / 1440),
    # The shop (shop.py): the 5 champion cards, bottom middle, right of Buy XP / Reroll: their art
    # and, under it, the strip with each card's name and cost.
    "shop": Rect(x=590 / 2560, y=1236 / 1440, w=1346 / 2560, h=196 / 1440),
    # The top bar (topbar.py): the round ("3-2"), the row of round icons and the timer. The bar is
    # centred and its width depends on the number of icons, so the round is searched for in it.
    "top": Rect(x=820 / 2560, y=0.0, w=920 / 2560, h=56 / 1440),
    # The player list on the right edge (players.py): 8 players, or 4 teams of 2 in Double Up.
    "players": Rect(x=2180 / 2560, y=150 / 1440, w=380 / 2560, h=1010 / 1440),
    # The game's own trait panel left of the board (traitpanel.py): one row every ~71 px, the
    # trait's name, its count in a box (active) or "n / m" under the name (inactive). The same
    # spot in every mode.
    "traits": Rect(x=80 / 2560, y=340 / 1440, w=380 / 2560, h=740 / 1440),
    # The combat recap's opponent column (recap.py), left of the player list: their name and the
    # portraits of their units that fought (my own column is inside "players").
    "recap_opp": Rect(x=2060 / 2560, y=330 / 1440, w=270 / 2560, h=830 / 1440),
    # The title of a choice overlay ("Choose One" over 3 augment cards: choice.py).
    "centre": Rect(x=1000 / 2560, y=220 / 1440, w=560 / 2560, h=100 / 1440),
    # The names on its three cards (choice.py: CARD_X), one line each in white.
    "cards": Rect(x=440 / 2560, y=700 / 1440, w=1680 / 2560, h=56 / 1440),
}

# Game modes. Ranked, Normal and Hyper Roll share one layout ("ranked"); Double Up has the same
# HUD with a teams player list; Tocker's Trials moves the whole bottom panel left (no shop odds
# panel on its left). Measured on the owner's recordings (Game 1-4: ranked) and screenshots
# (tests/fixtures: tockers-*, doubleup-*), 1440p.
MODES = ("ranked", "doubleup", "tockers")
#: The bottom panel's (Lvl. / XP / Buy XP / Reroll / gold / shop) sideways shift from the
#: REGIONS above (measured in Tocker's Trials), 1440p pixels.
PANEL_SHIFT = {"ranked": 137, "doubleup": 137, "tockers": 0}
#: Every spot the bottom panel has been seen at. 48: ranked in the owner's 0.1.23 match (a game
#: patch moved it 89 px left; nothing was read from it). Calibration scores each spot.
PANEL_SPOTS = (0, 48, 137)
PANEL_REGIONS = ("gold", "hud_coin", "hud_shop", "level", "xp", "shop")
#: Regions only Tocker's Trials has (my health plate and portrait badge, top right); the other
#: modes read health and level from the player list.
TOCKERS_ONLY = ("health", "badge")


def spot_rect(name: str, shift: int) -> Rect:
    """Where region `name` is with the bottom panel `shift` px right of the Tocker's spot."""
    r = REGIONS[name]
    dx = shift / 2560 if name in PANEL_REGIONS else 0.0
    return Rect(x=r.x + dx, y=r.y, w=r.w, h=r.h)


def spot_key(name: str, shift: int) -> str:
    """The capture area region `name` is cut from at that spot: "xp" or "xp@137"."""
    shift = shift if name in PANEL_REGIONS else 0
    return f"{name}@{shift}" if shift else name


def mode_rect(name: str, mode: str) -> Rect:
    """Where region `name` is in `mode` (at its usual spot)."""
    return spot_rect(name, PANEL_SHIFT[mode])


def capture_key(name: str, mode: str) -> str:
    """The capture area region `name` is cut from in `mode` (at its usual spot)."""
    return spot_key(name, PANEL_SHIFT[mode])


#: What the app actually crops from every frame: every region at each spot it can have (the
#: bottom panel's regions twice, at the Tocker's Trials and the ranked spot; they're small), so
#: the engine can work out the mode itself (calibration) and give each reader its area from the
#: right spot, cut exactly as before.
CAPTURE: dict[str, Rect] = {spot_key(name, s): spot_rect(name, s) for name in REGIONS for s in PANEL_SPOTS}

# Shop cards: art 255 x 145 px (1440p), 269 px apart. The left edge of the first card's art and
# the art's top, as window fractions. Measured on the owner's frames (tests/fixtures/tockers-*,
# stage-1-5). The right 150 x 145 of each card's art is the champion's Team Planner card
# (assets/<set>/champions/planner-cards) at 150 px, give or take ~10 px sideways.
SHOP_SLOTS = 5
SHOP_X0 = 595 / 2560
SHOP_Y = 1240 / 1440
SHOP_PITCH = 269 / 2560
SHOP_ART_W = px(255)
SHOP_ART_H = px(145)
#: The name strip under each card's art: the champion's name from the card's left edge (the cost
#: sits at its right end, past NAME_W). Measured on the owner's recorded ranked match, 1440p.
SHOP_NAME_Y = 1392 / 1440
SHOP_NAME_H = px(36)
SHOP_NAME_W = px(195)

# My half of the board: 4 rows of 7 hexes, centres measured on the owner's screenshot with every
# hex outlined (a unit being dragged), 1440p. Row 0 is the far row (nearest the enemy), row 3
# the near one. The camera's perspective makes near rows wider: each row has its own pitch.
# (y, x of the first hex, pitch), all window fractions.
BOARD_ROWS = (
    (595.9 / 1440, 748.0 / 2560, 153.3 / 2560),
    (690.4 / 1440, 808.8 / 2560, 158.55 / 2560),
    (791.8 / 1440, 710.1 / 2560, 164.2 / 2560),
    (900.5 / 1440, 774.1 / 2560, 170.3 / 2560),
)
BOARD_COLS = 7
# The unit bench: 9 squares in a row under the board.
UNIT_BENCH_SLOTS = 9
UNIT_BENCH_Y = 1049.3 / 1440
UNIT_BENCH_X0 = 572.7 / 2560
UNIT_BENCH_PITCH = 155.3 / 2560
# Where a unit stands relative to its health bar: the bar's right end is ~20-45 px right of the
# unit, its top ~85-110 px above the unit's spot (taller champions have higher bars). Measured on
# tests/fixtures/tockers-b-1-2 (5 units on the bench and the board, planning).
UNIT_FROM_BAR_RIGHT = px(33)
UNIT_BELOW_BAR_TOP = px(97)

# The augment row: tiles 50 px (1440p), 52 px apart, centred on AUGMENT_ROW_X (window fraction),
# their tops at AUGMENT_ROW_Y. Tocker's Trials; a normal game's arena isn't measured yet.
AUGMENT_ROW_X = 680.5 / 2560
AUGMENT_ROW_Y = 303 / 1440
AUGMENT_PITCH = px(52)
AUGMENT_MAX = 5

# Item bench slots: 10 squares down the left edge. Centres in window fractions.
BENCH_SLOTS = 10
BENCH_SLOT_X = 37 / 2560
BENCH_SLOT_Y0 = 377 / 1440
BENCH_SLOT_PITCH = px(71.9)
BENCH_SLOT_SIZE = px(60)  # the framed square
BENCH_ICON_SIZE = px(48)  # the art inside the frame

# Health bars: a dark navy frame (always the same colour) with a green or red fill.
BAR_FRAME_RGB_MIN = (0, 12, 28)
BAR_FRAME_RGB_MAX = (10, 26, 44)
BAR_W = px(107)  # frame width, right part (star chevrons on the left make some bars wider)
BAR_H = px(18)
# Item icons under a bar: up to 3, left edge measured from the bar's RIGHT end (the left end moves
# with the star chevrons), top just under the frame.
UNIT_ITEM_MAX = 3
UNIT_ITEM_LEFT_FROM_BAR_RIGHT = px(101)
UNIT_ITEM_TOP_FROM_BAR_TOP = px(17)
UNIT_ITEM_PITCH = px(35)
UNIT_ITEM_SIZE = px(33)  # with its 1px black frame
# The frame's outer size, measured: 34-35 px (the left line is often 2 px). The "is there an
# item" check looks at a box this big, 1 px up and left of the item, so all three frame lines fit.
UNIT_ITEM_BOX = px(35)
UNIT_ICON_SIZE = px(31)  # the art

# Gold digits: white text, about 21px tall at 1440p.
GOLD_DIGIT_H = px(21)
# The other numbers' digit heights (1440p): level, health and round in Beaufort, XP in Gill Sans,
# the portrait badge smaller.
LEVEL_DIGIT_H = px(21)
XP_DIGIT_H = px(16)
HEALTH_DIGIT_H = px(21)
BADGE_DIGIT_H = px(14)
ROUND_DIGIT_H = px(20)


def is_supported_aspect(width: int, height: int) -> bool:
    return height > 0 and abs(width / height - ASPECT) / ASPECT <= ASPECT_TOLERANCE
