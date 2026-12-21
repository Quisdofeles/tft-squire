"""Items: the item bench (10 slots down the far left) and the icons under units' health bars.

Each slot or icon spot is cut out and compared with every item icon (icons.py). Empty slots and
spots are recognised first by their look (a dark, flat square), so they never get matched to an
item.
"""

from __future__ import annotations

import cv2
import numpy as np

from . import layout as L
from .confidence import match_confidence, read
from .frame import Frame
from .icons import IconLibrary, Match
from .units import StarReader, place

REF = L.REF_H


#: How many matches to rank per crop: enough to see past an icon's look-alikes.
TOP = 4
#: A match that can only be narrowed down to a group of look-alike icons stays below the threshold.
LOOKALIKE_CONF = 0.6


def _confidence(best: float, second: float) -> float:
    return match_confidence(best, second, floor=0.45, good=0.8, margin_full=0.2)


def _item_read(matches: list[Match], aspect_ok: bool, lookalikes: dict | None = None, **extra) -> dict:
    if not matches:
        return read(None, 0.0, name=None, alternative=None, **extra)
    m = matches[0]
    twins = {i.id for i in (lookalikes or {}).get(m.icon.id, [])}
    if twins:
        # Same picture as other icons: sure it's one of the group (margin over the best icon outside
        # it), never which one.
        others = [x for x in matches[1:] if x.icon.id not in twins]
        conf = min(LOOKALIKE_CONF, _confidence(m.score, others[0].score if others else -1.0))
        group = [m.icon.name] + sorted(i.name for i in lookalikes[m.icon.id])
        name, alternative = " or ".join(group), group[1]
    else:
        conf = _confidence(m.score, matches[1].score if len(matches) > 1 else -1.0)
        name, alternative = m.icon.name, matches[1].icon.name if len(matches) > 1 else None
    if not aspect_ok:
        conf = min(conf, 0.5)
    return read(m.icon.id, conf, name=name, alternative=alternative, **extra)


def _looks_empty(square: np.ndarray) -> bool:
    """An empty slot: dark and flat (no icon art)."""
    gray = cv2.cvtColor(square, cv2.COLOR_BGR2GRAY)
    return float(gray.mean()) < 40 and float(gray.std()) < 18


class ItemReader:
    def __init__(self, bench_icons: IconLibrary, unit_icons: IconLibrary):
        self.bench_icons = bench_icons
        self.unit_icons = unit_icons
        self.stars = StarReader()

    # ---- item bench -------------------------------------------------------------------------
    def read_bench(self, frame: Frame) -> list[dict]:
        region = frame.regions.get("bench")
        if region is None:
            return []
        out = []
        half = L.BENCH_SLOT_SIZE * REF / 2
        icon_half = L.BENCH_ICON_SIZE * REF / 2
        for i in range(L.BENCH_SLOTS):
            cx, cy = region.local(L.BENCH_SLOT_X, L.BENCH_SLOT_Y0 + i * L.BENCH_SLOT_PITCH)
            # A little extra room so a few pixels of offset never cut the icon.
            pad = 0.15 * half
            crop = _cut(region.image, cx - half - pad, cy - half - pad, cx + half + pad, cy + half + pad)
            inner = _cut(region.image, cx - icon_half, cy - icon_half, cx + icon_half, cy + icon_half)
            if crop is None or inner is None:
                out.append(read(None, 0.0, slot=i, empty=False, reason="slot outside the frame"))
                continue
            if _looks_empty(inner):
                out.append(read(None, 0.95, slot=i, empty=True))
                continue
            matches = self.bench_icons.rank(crop, top=TOP, key=f"bench{i}")
            out.append(_item_read(matches, frame.aspect_supported, self.bench_icons.lookalikes, slot=i, empty=False))
        return out

    # ---- units' items -----------------------------------------------------------------------
    def find_bars(self, frame: Frame, compressed: bool = False, purple: bool = False, mine: str = "green", teams: bool = False) -> list[dict]:
        """Health bars on the board: their right end, top, and whether the fill is green or red.

        compressed: the frame comes from a lossy video (YouTube, 1080p): colour bleeds into the
        frame's 1 px lines (the top line turns dark green), so any very dark pixel counts as frame.
        purple: the player picked purple health bars for their own units (a game setting some
        streamers use): a purple fill counts as green. Both are for offline training only; live
        capture is lossless and keeps the strict test.
        mine: my units' fill colour: green, or my team's colour in Double Up (yellow, purple,
        cyan, pink). Bars of that colour are reported as "green" (mine).
        teams: Double Up with my team not known here: every team colour makes a bar, and each bar
        says which team's colour it has ("team"); read_units decides which is mine."""
        region = frame.regions.get("board")
        if region is None:
            return []
        img = region.image
        # Masks as 0/1 uint8 from OpenCV's range checks and saturating differences (x - y > k <=>
        # cv2.subtract(x, y) > k for k >= 0), never widening the board to int16: 3x faster.
        img3 = np.ascontiguousarray(img[:, :, :3])
        b, g, r = cv2.split(img3)
        sub = cv2.subtract

        def above(x, k):  # x > k, as 0/1
            return cv2.threshold(x, k, 1, cv2.THRESH_BINARY)[1]

        def box(lo_bgr, hi_bgr):  # every channel inside its range, as 0/1
            return cv2.inRange(img3, lo_bgr, hi_bgr) & 1

        lo, hi = L.BAR_FRAME_RGB_MIN, L.BAR_FRAME_RGB_MAX
        # The navy frame, loosened: rescaled screenshots blend its thin lines with what's next to
        # them. Plus the fill (green, red) and the mana line (blue), so a bar is one solid blob.
        b_r = sub(b, r)
        navy = box((max(0, lo[2] - 12), 0, 0), (min(255, hi[2] + 20), min(255, hi[1] + 14), min(255, hi[0] + 2))) & above(b_r, 17)
        if compressed:
            navy |= box((0, 0, 0), (69, 69, 39))
        green = box((0, 111, 0), (255, 255, 255)) & above(sub(g, r), 60) & above(sub(g, b), 60)
        red = box((0, 0, 91), (39, 39, 255))  # the fill is nearly pure red; the floor isn't
        team = TEAM_FILLS.get("purple" if purple else mine)
        fills = list(TEAM_FILLS.values()) if teams else [team] if team is not None else []
        if fills:
            r16, g16, b16 = r.astype(np.int16), g.astype(np.int16), b.astype(np.int16)
            for fill_test in fills:
                green = green | fill_test(r16, g16, b16).astype(np.uint8)
        # The mana line is cyan (green well above red); a blue arena floor is lavender (g ~ r + 14)
        # and without this test merged every bar into the floor (Game 3, blue arena).
        blue = box((141, 0, 0), (255, 255, 255)) & above(b_r, 90) & above(sub(g, r), 45)
        # The mana line is a few px tall; a cyan floor (the concert arena, the owner's 0.1.23 match:
        # no bar found all game) is wide areas of the same colour: keep only the thin parts.
        thick = max(5, round(L.BAR_H * REF * 0.45))
        floor = cv2.morphologyEx(blue, cv2.MORPH_OPEN, np.ones((thick, thick), np.uint8))
        if floor.any():
            blue = blue & (1 - cv2.dilate(floor, np.ones((3, 3), np.uint8)))
        solid = cv2.morphologyEx(navy | green | red | blue, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))
        bar_w, bar_h = L.BAR_W * REF, L.BAR_H * REF
        # Candidates: a bar is wide in every row; units' bodies (which share the fill colours)
        # aren't. Opening with a wide flat kernel keeps only runs at least half a bar wide. It also
        # trims the ends a little, so the bar is measured again on `solid` below.
        wide = cv2.morphologyEx(solid, cv2.MORPH_OPEN, np.ones((1, max(3, round(bar_w * 0.5))), np.uint8))
        n, _, stats, _ = cv2.connectedComponentsWithStats(wide)
        H, W = solid.shape
        bars = []
        for i in range(1, n):
            x, y, w, h, area = stats[i]
            if not (0.7 * bar_w <= w <= 1.35 * bar_w and 0.25 * bar_h <= h <= 1.8 * bar_h):
                continue
            # The real left-right extent: the longest run of columns that are mostly bar over the
            # candidate's rows (the candidate itself may have caught a weapon or a neighbour).
            cx0, cx1 = max(0, int(x - 0.3 * bar_w)), min(W, int(x + w + 0.3 * bar_w))
            cols = solid[y : y + h, cx0:cx1].mean(axis=0) >= 0.5
            run = _longest_run(cols)
            if run is None or run[1] - run[0] < 0.75 * bar_w:
                continue
            right = cx0 + run[1] - 1
            # The real top and bottom: rows that are mostly bar across the right-hand part (star
            # chevrons on the left can stick out higher).
            x0 = max(0, int(right - 0.8 * bar_w))
            y0, y1 = max(0, int(y - 0.5 * bar_h)), min(H, int(y + h + 0.5 * bar_h))
            cover = solid[y0:y1, x0 : right + 1].mean(axis=1)
            on = np.nonzero(cover >= 0.5)[0]
            if on.size == 0:
                continue
            top, bottom = y0 + int(on[0]), y0 + int(on[-1])
            if bottom - top + 1 > 1.4 * bar_h and compressed:
                # The loose frame test also takes the dark shadow next to the bar: anchor on the
                # fill instead (it starts ~2 px under the frame's top line at 1440p).
                fill = (green | red)[y0:y1, x0 : right + 1].mean(axis=1)
                rows = np.nonzero(fill >= 0.5)[0]
                if rows.size:
                    top = y0 + int(rows[0]) - round(0.12 * bar_h)
                    bottom = top + round(bar_h) - 1
            if bottom - top + 1 > 1.4 * bar_h:
                # Touching something in the bar's colours (a glowing cyan hex edge under a bar,
                # Double Up with a cyan team: a unit blinked off the board for minutes in the
                # owner's recorded game): the bar-tall band whose top and bottom rows are frame.
                band = _frame_band(navy, top, bottom, x0, right, round(bar_h))
                if band is None:
                    continue
                top, bottom = band
            if bottom - top + 1 < 0.6 * bar_h:
                # A champion with no mana (Jhin) has a dark, empty mana slot: only the fill counts
                # as bar, about half its height. Its frame's right end still runs the full height.
                if bottom - top + 1 < 0.4 * bar_h:
                    continue
                full = navy[top : top + round(bar_h), max(0, right - 3) : right + 1].any(axis=1).mean()
                if full < 0.7:
                    continue
                bottom = top + round(bar_h) - 1
            # A real bar has its navy frame along the top or bottom edge (one of the two thin lines
            # can blur into the fill in a rescaled image) and down its right end. Lava grates and
            # other wide red or green shapes don't.
            edge_rows = max(2, round(bar_h * 0.15))
            top_line = navy[top : top + edge_rows, x0 : right + 1].any(axis=0).mean()
            bottom_line = navy[bottom - edge_rows + 1 : bottom + 1, x0 : right + 1].any(axis=0).mean()
            right_line = navy[top : bottom + 1, max(0, right - 3) : right + 1].any(axis=1).mean()
            # Both lines whole: a bar, even when its 1 px right line fades into the floor behind
            # it (Dr. Mundo on a pink floor, the owner's first match: 0.38 there, missed for minutes).
            framed = min(top_line, bottom_line) >= 0.9 and right_line >= 0.2
            if (max(top_line, bottom_line) < 0.5 or right_line < 0.4) and not framed:
                # Measured past the bar's ends (a glow in the bar's colours touching it): look a
                # little left for the frame's right edge and a bar-tall band framed top and bottom.
                fixed = _reanchor(navy, top, bottom, right, bar_w, round(bar_h)) if max(top_line, bottom_line) >= 0.5 else None
                if fixed is None:
                    continue
                top, bottom, right = fixed
                x0 = max(0, int(right - 0.8 * bar_w))
                top_line = 1.0
            # Measure from the bottom line when the top one blurred away: the frame is bar_h tall.
            if top_line < 0.5:
                top = int(round(bottom + 1 - bar_h))
            # Fill colour: the middle of the bar, one third of the way up from the top.
            fy = int(top + bar_h * 0.35)
            fill = img[fy, int(right - bar_w * 0.6) : int(right - bar_w * 0.1)].reshape(-1, 3).astype(int)
            b, g, r = fill[:, 0].mean(), fill[:, 1].mean(), fill[:, 2].mean()
            colour = "green" if g > r + 40 and g > b + 40 else "red" if r > g + 40 and r > b + 40 else "other"
            if team is not None and bool(team(np.array(r), np.array(g), np.array(b))):
                colour = "green"
            bar = {"right": right, "top": top, "colour": colour}
            if teams:
                bar["team"] = next((t for t, test in TEAM_FILLS.items() if bool(test(np.array(r), np.array(g), np.array(b)))), None)
            bars.append(bar)
        bars.sort(key=lambda b: (b["top"], b["right"]))
        # One bar can show up as two candidates (its top and bottom halves): keep one.
        unique: list[dict] = []
        for bar in bars:
            if not any(abs(bar["right"] - u["right"]) < 0.2 * bar_w and abs(bar["top"] - u["top"]) < bar_h for u in unique):
                unique.append(bar)
        bars = unique
        return [dict(b, **{"window": region.to_window(b["right"], b["top"])}) for b in bars]

    def my_team(self, region, bars: list[dict], hint: str | None, me_teams: set[str] | None = None) -> str | None:
        """Double Up: my team's colour, from my bench: every unit there is mine, so the colour
        most of its bars share is my team's (TEAM_FROM_BENCH of them settle it, kept for the
        match). The player list's gold name, the old way, was often found on 2-3 entries (the
        owner's recorded Double Up game took micalh90's yellow team for mine): only a fallback."""
        near_row_y = L.BOARD_ROWS[-1][0]
        votes: dict[str, int] = {}
        for bar in bars:
            _, sy = region.to_window(bar["right"] - L.UNIT_FROM_BAR_RIGHT * REF, bar["top"] + L.UNIT_BELOW_BAR_TOP * REF)
            if sy > (near_row_y + L.UNIT_BENCH_Y) / 2 and bar.get("team"):
                votes[bar["team"]] = votes.get(bar["team"], 0) + 1
        if votes:
            best = max(votes, key=votes.get)
            if votes[best] >= TEAM_FROM_BENCH and votes[best] > sum(votes.values()) - votes[best]:
                self._team = best
            elif len(votes) == 1 and me_teams and best in me_teams and getattr(self, "_team", None) is None:
                # Early on one bench unit: enough when its colour is one of the teams the player
                # list draws a gold name in (that list alone named 2 teams in the owner's game).
                self._team = best
        return getattr(self, "_team", None) or hint

    def read_units(self, frame: Frame, champions=None, mine: str = "green", team_hint: str | None = None,
                   me_teams: set[str] | None = None) -> list[dict]:
        """champions: a ChampionReader (champions.py); without one, `champion` is left out.
        mine="doubleup": my team's colour is told by my bench (see my_team); team_hint (the
        player list's) only when the bench says nothing."""
        region = frame.regions.get("board")
        if region is None:
            return []
        units = []
        size = L.UNIT_ITEM_SIZE * REF
        if mine == "doubleup":
            bars = self.find_bars(frame, teams=True)
            my = self.my_team(region, bars, team_hint, me_teams)
            for bar in bars:
                bar["colour"] = "green" if my is not None and bar.get("team") == my else "red" if bar["colour"] == "red" else "other"
        else:
            # (The Double Up team colour is kept: a frame misread as ranked mid-match used to
            # wipe it, and my units then stopped being mine. The engine's reset clears it.)
            bars = self.find_bars(frame, mine=mine)
        names = champions.read(region.image, bars) if champions is not None else None
        for n, bar in enumerate(bars):
            left0 = bar["right"] - L.UNIT_ITEM_LEFT_FROM_BAR_RIGHT * REF
            top = bar["top"] + L.UNIT_ITEM_TOP_FROM_BAR_TOP * REF
            items = []
            for k in range(L.UNIT_ITEM_MAX):
                x0 = left0 + k * L.UNIT_ITEM_PITCH * REF
                box = L.UNIT_ITEM_BOX * REF
                if not _icon_near(region.image, x0 - 1, top - 1, box):
                    break  # items fill from the left: the first empty spot ends the row
                pad = 0.2 * size
                crop = _cut(region.image, x0 - pad, top - pad, x0 + size + pad, top + size + pad)
                if crop is None or crop.shape[0] < size or crop.shape[1] < size:
                    # A bar at the board region's edge: its items would be cut off (an empty cut
                    # crashed the whole read three times in the owner's third recorded match).
                    break
                # Keyed by where the icon is: an unchanged icon isn't matched again.
                matches = self.unit_icons.rank(crop, top=TOP, key=f"u{round(x0 / 4)},{round(top / 4)}")
                items.append(_item_read(matches, frame.aspect_supported, self.unit_icons.lookalikes, spot=k))
            wx, wy = bar["window"]
            sx, sy = region.to_window(bar["right"] - L.UNIT_FROM_BAR_RIGHT * REF, bar["top"] + L.UNIT_BELOW_BAR_TOP * REF)
            units.append(
                {
                    "bar": bar["colour"],
                    "x": round(wx, 4),
                    "y": round(wy, 4),
                    "items": items,
                    "stars": self.stars.read(region.image, bar["right"], bar["top"]),
                    **({"champion": names[n]} if names is not None else {}),
                    **place(sx, sy, bar["colour"]),
                }
            )
        return units


#: Double Up: how many of my bench's bars must share a team colour to settle which team is mine.
TEAM_FROM_BENCH = 2


#: Double Up team colours of health bar fills (my team's counts as mine), as tests on r, g, b.
TEAM_FILLS = {
    "purple": lambda r, g, b: (b > 140) & (g < 60) & (r > 50) & (b > r + 50),
    "yellow": lambda r, g, b: (r > 150) & (g > 110) & (b < 80) & (r > b + 120) & (r >= g),
    "pink": lambda r, g, b: (r > 170) & (b > 110) & (g < 100) & (r > g + 90),
    # Averaged over the bar a cyan fill is often darker (b 147-234, g 131-209, r 0-30 in the
    # owner's recorded Double Up game; a mostly-empty bar b 93 g 69): a test at 150 missed half.
    "cyan": lambda r, g, b: (b > 80) & (g > 60) & (r < 60) & (b > r + 60) & (g > r + 50) & (b + 15 >= g),
}


def _has_icon(square: np.ndarray) -> bool:
    """An item icon under a bar has a black frame; board floor behind an empty spot doesn't.
    Only the left, right and bottom edges count: star chevrons can overlap the top edge.
    Each edge must hold one dark line (the frame): the darkest row / column near that edge, not
    the share of dark pixels in a band, so light-rimmed icons (emblems) still count after the
    1 px frame is blurred by rescaling."""
    s = square.shape[0]
    t = max(1, s // 16)
    band = max(2, s // 10)
    v = square.max(axis=2).astype(np.float32)  # brightness = brightest channel
    lines = [v[-band:].mean(axis=1).min(), v[:, :band].mean(axis=0).min(), v[:, -band:].mean(axis=0).min()]
    inner = square[t * 3 : s - t * 3, t * 3 : s - t * 3]
    # Measured on the fixture at 720p-4K: item frames average <= 36 (no line above 64), empty
    # board >= 43 with no texture. 40 / 70 sit between them.
    return sum(lines) / 3 < 40 and max(lines) < 70 and float(inner.std()) > 12


def _icon_near(img: np.ndarray, x0: float, y0: float, size: float) -> bool:
    """_has_icon, allowing the spot to be a few pixels off (rescaled screenshots)."""
    slack = max(1, round(size * 0.1))
    for dy in range(-slack, slack + 1, max(1, slack // 2)):
        for dx in range(-slack, slack + 1, max(1, slack // 2)):
            square = _cut(img, x0 + dx, y0 + dy, x0 + dx + size, y0 + dy + size)
            if square is not None and _has_icon(square):
                return True
    return False


def _frame_band(navy: np.ndarray, top: int, bottom: int, x0: int, right: int, bh: int) -> tuple[int, int] | None:
    """Inside rows top..bottom, the bh-tall band whose first and last rows are both mostly the
    bar's navy frame (each counted over 2 rows, as find_bars' own edge test), or None."""
    e = max(2, round(bh * 0.15))
    best, best_score = None, 0.0
    for t in range(top, bottom - bh + 2):
        up = navy[t : t + e, x0 : right + 1].any(axis=0).mean()
        down = navy[t + bh - e : t + bh, x0 : right + 1].any(axis=0).mean()
        if up >= 0.5 and down >= 0.5 and up + down > best_score:
            best, best_score = (t, t + bh - 1), up + down
    return best


def _reanchor(navy: np.ndarray, top: int, bottom: int, right: int, bar_w: float, bh: int) -> tuple[int, int, int] | None:
    """A bar candidate whose frame test failed: its real right end within a quarter bar to the
    left and its rows, by find_bars' own frame test (the top or the bottom line mostly frame, the
    right line down 60% of the band). Rightmost end first, then the band with the most frame
    along its top and bottom; None when nothing passes."""
    H = navy.shape[0]
    e = max(2, round(bh * 0.15))
    ya, yb = max(0, top - bh), min(H, bottom + bh + 1)
    for r in range(right, max(0, int(right - 0.25 * bar_w)) - 1, -1):
        edge = navy[ya:yb, max(0, r - 3) : r + 1].any(axis=1)
        if edge.sum() < 0.6 * bh:
            continue
        x0 = max(0, int(r - 0.8 * bar_w))
        best, best_score = None, 0.0
        for t in range(ya, yb - bh + 1):
            if edge[t - ya : t - ya + bh].mean() < 0.6:
                continue
            up = navy[t : t + e, x0 : r + 1].any(axis=0).mean()
            down = navy[t + bh - e : t + bh, x0 : r + 1].any(axis=0).mean()
            if max(up, down) >= 0.5 and up + down > best_score:
                best, best_score = (t, t + bh - 1, r), up + down
        if best is not None:
            return best
    return None


def _longest_run(flags: np.ndarray) -> tuple[int, int] | None:
    """(start, end) of the longest run of True values (end exclusive), or None."""
    best, start = None, None
    for i, f in enumerate(list(flags) + [False]):
        if f and start is None:
            start = i
        elif not f and start is not None:
            if best is None or i - start > best[1] - best[0]:
                best = (start, i)
            start = None
    return best


def _cut(img: np.ndarray, x0: float, y0: float, x1: float, y1: float) -> np.ndarray | None:
    h, w = img.shape[:2]
    a, b, c, d = int(round(x0)), int(round(y0)), int(round(x1)), int(round(y1))
    if a < 0 or b < 0 or c > w or d > h or c <= a or d <= b:
        return None
    return img[b:d, a:c]
