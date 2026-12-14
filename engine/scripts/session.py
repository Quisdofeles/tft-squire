"""Replays a recorded match (dev mode's Record matches) and lists where the app may have been wrong.

A session folder (%APPDATA%\\TFT Squire\\sessions\\<time>\\, src/main/live/recording.ts) holds the
TFT window's video (video-<n>.mp4 / .webm) and every read the app made (reads.jsonl.gz: one line
per read, {"t": when its frame arrived, "reads": the engine's answer with the tracker's "game"}).
A read's frame is at (t - part.startedAt) in its video part.

    python scripts/session.py <session folder>                  summary + suspect moments
    python scripts/session.py <folder> --frames <out folder>    + the video frame of each moment
    python scripts/session.py <folder> --at 754.2 --frames out  + the frame at 754.2 s into the match

Suspect moments (each run of reads in a row is one moment, its first read):
  - trait check "mismatch": the game's trait panel disagrees with the traits our board makes
  - a unit shown as unknown ("?") or unverified on my board / bench
  - flicker: a board hex or bench slot whose champion changed back and forth within a few seconds

Recordings are for finding bugs and testing: never training data unless the owner says so.
"""

from __future__ import annotations

import argparse
import gzip
import json
import sys
from dataclasses import dataclass, field
from pathlib import Path

#: A champion that comes back to a spot within this many seconds counts as flicker.
FLICKER_S = 6.0


@dataclass
class Part:
    index: int
    file: str
    started_at: float


@dataclass
class Read:
    t: float
    part: Part | None
    reads: dict

    @property
    def game(self) -> dict:
        return self.reads.get("game") or {}


@dataclass
class Moment:
    kind: str
    start: Read
    end: Read
    detail: str
    count: int = 1


@dataclass
class Session:
    folder: Path
    parts: list[Part] = field(default_factory=list)
    reads: list[Read] = field(default_factory=list)

    @property
    def t0(self) -> float:
        return self.reads[0].t if self.reads else 0.0


def load(folder: Path) -> Session:
    s = Session(folder)
    part: Part | None = None
    path = folder / "reads.jsonl.gz"
    with gzip.open(path, "rt", encoding="utf-8") as f:
        try:
            for line in f:
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    break  # the app was closed mid-line: the rest is lost
                if "part" in obj:
                    part = Part(obj["part"], obj["file"], obj["startedAt"])
                    s.parts.append(part)
                elif "t" in obj:
                    s.reads.append(Read(obj["t"], part, obj.get("reads") or {}))
        except (EOFError, gzip.BadGzipFile, OSError):
            pass  # an unfinished log (the app was closed): everything flushed so far is kept
    return s


def clock(s: Session, r: Read) -> str:
    sec = (r.t - s.t0) / 1000
    return f"{int(sec // 60):02d}:{sec % 60:04.1f}"


def where(r: Read) -> str:
    g = r.game
    return f"{g.get('round') or '?'} {g.get('phase') or ''}".strip()


def unit_label(u: dict) -> str:
    spot = u.get("hex") or u.get("slot")
    name = u.get("champion") or "?"
    return f"{name}@{spot}"


def find_moments(s: Session) -> list[Moment]:
    moments: list[Moment] = []
    open_: dict[str, Moment] = {}

    def mark(kind: str, key: str, r: Read, detail: str) -> None:
        m = open_.get(key)
        if m and m.detail == detail:
            m.end = r
            m.count += 1
        else:
            m = Moment(kind, r, r, detail)
            moments.append(m)
            open_[key] = m

    def clear(key: str) -> None:
        open_.pop(key, None)

    last_seen: dict[tuple, list[tuple[float, str]]] = {}
    for r in s.reads:
        g = r.game
        me = g.get("me") or {}
        check = g.get("traitCheck") or {}
        if check.get("state") == "mismatch":
            diffs = ", ".join(f"{d.get('name') or d['id']} game {d['game']} vs ours {d['ours']}" for d in check.get("diffs", []))
            mark("traits", "traits", r, diffs)
        else:
            clear("traits")
        for where_, units in (("board", me.get("board") or []), ("bench", me.get("bench") or [])):
            odd = [u for u in units if not u.get("champion") or not u.get("certain")]
            key = f"units-{where_}"
            if odd:
                mark("unknown", key, r, f"{where_}: " + ", ".join(unit_label(u) + ("" if u.get("certain") else " (unverified)") for u in odd))
            else:
                clear(key)
            for u in units:
                spot = (where_, json.dumps(u.get("hex") or u.get("slot")))
                hist = last_seen.setdefault(spot, [])
                name = u.get("champion") or "?"
                if hist and hist[-1][1] != name:
                    # A -> B -> A within FLICKER_S: the read went back and forth.
                    if len(hist) >= 2 and hist[-2][1] == name and (r.t - hist[-2][0]) / 1000 <= FLICKER_S:
                        mark("flicker", f"flicker-{spot}", r, f"{where_} {spot[1]}: {hist[-2][1]} -> {hist[-1][1]} -> {name}")
                    hist.append((r.t, name))
                elif not hist:
                    hist.append((r.t, name))
    return moments


def summary(s: Session) -> None:
    if not s.reads:
        print("No reads in this session.")
        return
    dur = (s.reads[-1].t - s.t0) / 1000
    rounds = [r.game.get("round") for r in s.reads if r.game.get("round")]
    modes = {r.game.get("mode") for r in s.reads if r.game.get("mode")}
    print(f"{s.folder.name}: {dur / 60:.1f} min, {len(s.reads)} reads ({len(s.reads) / max(dur, 1):.1f} a second), "
          f"{len(s.parts)} video part(s), mode {', '.join(sorted(modes)) or '?'}, "
          f"rounds {rounds[0] if rounds else '?'} to {rounds[-1] if rounds else '?'}")
    checks = [r.game.get("traitCheck") for r in s.reads if r.game.get("traitCheck")]
    if checks:
        n = {k: sum(1 for c in checks if c.get("state") == k) for k in ("match", "settling", "mismatch")}
        print(f"Trait check: {n['match']} match, {n['settling']} settling, {n['mismatch']} mismatch (reads in planning)")


class Frames:
    """Pulls frames out of the video parts by time (sequential decoding: recorded WebM can't seek)."""

    def __init__(self, s: Session) -> None:
        self.s = s

    def grab(self, wanted: list[tuple[Read, str]], out: Path) -> None:
        import cv2  # only needed for frames

        out.mkdir(parents=True, exist_ok=True)
        by_part: dict[int, list[tuple[float, Read, str]]] = {}
        for r, name in wanted:
            if r.part is None:
                continue
            by_part.setdefault(r.part.index, []).append(((r.t - r.part.started_at) / 1000, r, name))
        for part in self.s.parts:
            todo = sorted(by_part.get(part.index, []), key=lambda x: x[0])
            if not todo:
                continue
            cap = cv2.VideoCapture(str(self.s.folder / part.file))
            if not cap.isOpened():
                print(f"Can't open {part.file}", file=sys.stderr)
                continue
            frame_i = 0
            fps = cap.get(cv2.CAP_PROP_FPS) or 10
            while todo:
                ok, frame = cap.read()
                if not ok:
                    break
                ms = cap.get(cv2.CAP_PROP_POS_MSEC)
                sec = ms / 1000 if ms > 0 else frame_i / fps
                frame_i += 1
                while todo and todo[0][0] <= sec:
                    _, r, name = todo.pop(0)
                    path = out / name
                    cv2.imwrite(str(path), frame)
                    print(f"  {path}")
            cap.release()
            for _, _, name in todo:
                print(f"  (past the end of {part.file}: {name})", file=sys.stderr)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("folder", type=Path)
    ap.add_argument("--frames", type=Path, help="write each suspect moment's video frame here")
    ap.add_argument("--at", type=float, action="append", default=[], help="also the frame at this many seconds into the match")
    ap.add_argument("--kinds", default="traits,unknown,flicker", help="which moments to list (comma separated)")
    args = ap.parse_args()

    s = load(args.folder)
    summary(s)
    kinds = set(args.kinds.split(","))
    moments = [m for m in find_moments(s) if m.kind in kinds]
    for m in moments:
        span = f"{clock(s, m.start)}-{clock(s, m.end)}" if m.count > 1 else clock(s, m.start)
        print(f"{span:>15}  {where(m.start):<14} {m.kind:<8} {m.detail}  ({m.count} reads)")
    if not moments:
        print("No suspect moments.")

    if args.frames:
        wanted = []
        for i, m in enumerate(moments, 1):
            stamp = clock(s, m.start).replace(":", "m").replace(".", "s")
            wanted.append((m.start, f"{i:03d}-{stamp}-{m.kind}.png"))
        for sec in args.at:
            t = s.t0 + sec * 1000
            r = min(s.reads, key=lambda x: abs(x.t - t))
            wanted.append((Read(t, r.part, r.reads), f"at-{sec:.1f}.png"))
        Frames(s).grab(wanted, args.frames)
    return 0


if __name__ == "__main__":
    sys.exit(main())
