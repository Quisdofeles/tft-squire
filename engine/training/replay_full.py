"""Replays a recorded match through the whole engine, as the app runs it: reader + tracker, bench
probes, the trait panel in planning, the roster's weights on my units (champions.py).

    python -m training.replay_full <session folder> <out file .jsonl> [--fps 2] [--no-roster]

Every `1 / fps` seconds of the video (the app's default rate is 2): one read, then the tracker.
Writes one line per frame: {t, sec, round, phase, board, bench, shop, panel, check}: my board and
bench as the page would show them, the game's trait panel as read, and the trait check. Score it
with training.score_replay. Run it at idle priority while the game is open.

    --compressed: find health bars as in lossy video (closer to what the app read live).
    --labels <folder>: also save the crops of my units the tracker locked (named by the game's
    trait panel or by a buy), one per unit spot every LABEL_EVERY seconds, as <folder>/crops/*.png
    + <folder>/labels.jsonl {crop, champion, where, model, p_model, sec, round}: training labels
    (check a sheet by eye before adding them to the manual labels).
"""
import argparse
import json
import sys
from pathlib import Path

import cv2
import numpy as np

ENG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENG))
sys.path.insert(0, str(ENG / "scripts"))
from session import load  # noqa: E402

from squire_engine import champions as CH  # noqa: E402
from squire_engine.__main__ import champion_costs  # noqa: E402
from squire_engine.frame import Frame  # noqa: E402
from squire_engine.reader import SET_ID, Paths, Reader  # noqa: E402
from squire_engine.traitmath import TraitCheck, TraitMath  # noqa: E402
from squire_engine.tracker import OTHER_WEIGHT, Tracker  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("session", type=Path)
ap.add_argument("out", type=Path)
ap.add_argument("--fps", type=float, default=2.0)
ap.add_argument("--no-roster", action="store_true")
ap.add_argument("--labels", type=Path)
ap.add_argument("--start", type=float, default=0.0, help="seconds into the match to start at")
ap.add_argument("--seconds", type=float, default=1e9, help="how much of the match to replay")
ap.add_argument("--model", type=Path, help="a champion model folder (champions.onnx + .json) instead of the engine's")
ap.add_argument("--compressed", action="store_true",
                help="find health bars with the lossy-video test: the recording's H.264 smears a bar's 1 px "
                     "navy frame, so the strict test (the app's, on lossless frames) misses bars the app saw")
args = ap.parse_args()
LABEL_EVERY = 5.0

# The crops the champion model saw, in the order of the reads' units (bars, then bench probes).
stash: list = []
_read = CH.ChampionReader.read


def _stashing(self, board, bars):
    stash.extend(self.crop(board, b["right"], b["top"]) for b in bars)
    return _read(self, board, bars)


if args.labels:
    CH.ChampionReader.read = _stashing
    (args.labels / "crops").mkdir(parents=True, exist_ok=True)
    lab_out = open(args.labels / "labels.jsonl", "w", encoding="utf-8")
last_saved: dict = {}

data = ENG.parent / "data"
reader = Reader(Paths(ENG.parent / "assets", data, ENG / "cache"))
if args.model:
    # A folder <x>/set-19/champions.* or the files themselves in <x>.
    root = args.model if (args.model / SET_ID).exists() else args.model.parent
    if not (args.model / SET_ID).exists():
        raise SystemExit("--model: give a folder that holds set-19/champions.onnx")
    reader.champions = CH.ChampionReader(SET_ID, data, models=root)
if args.compressed:
    _find_bars = reader.items.find_bars
    reader.items.find_bars = lambda frame, compressed=False, **kw: _find_bars(frame, True, **kw)
tracker = Tracker(TraitCheck(TraitMath(data, SET_ID)), champion_costs(data))
s = load(args.session)
args.out.parent.mkdir(parents=True, exist_ok=True)
out = open(args.out, "w", encoding="utf-8")
n = 0
for part in s.parts:
    cap = cv2.VideoCapture(str(args.session / part.file))
    # The recording has a variable frame rate (MediaRecorder): each frame's own time, never
    # frame number / average fps (that drifted by seconds).
    if args.start > 0:
        cap.set(cv2.CAP_PROP_POS_MSEC, max(0.0, s.t0 + args.start * 1000 - part.started_at))
    next_t = -1e18
    while True:
        if not cap.grab():
            break
        t = part.started_at + cap.get(cv2.CAP_PROP_POS_MSEC)
        if t < next_t:
            continue
        ok, img = cap.retrieve()
        if not ok:
            break
        next_t = t + 1000 / args.fps
        if (t - s.t0) / 1000 < args.start:
            continue
        if (t - s.t0) / 1000 > args.start + args.seconds:
            break
        reader.bench_probe = tracker.probe_slots()
        reader.read_trait_panel = tracker.phase in ("planning", "unknown")
        reader.champions.prior = None if args.no_roster else tracker.champion_prior()
        reader.champions.prior_other = OTHER_WEIGHT
        stash.clear()
        reads = reader.read(Frame.from_screenshot(img))
        game = tracker.update(reads)
        me = game["me"]
        sec = (t - s.t0) / 1000
        if args.labels and len(stash) == len(reads.get("units") or []):
            for u, crop in zip(reads["units"], stash):
                if u["side"] != "mine" or crop is None:
                    continue
                if u.get("hex") and tracker.phase == "planning":
                    where = ("hex", tuple(u["hex"]))
                    slot = tracker.me.board.get(where[1])
                elif u.get("benchSlot") is not None and not u.get("empty"):
                    where = ("bench", u["benchSlot"])
                    slot = tracker.me.bench.get(where[1])
                else:
                    continue
                if slot is None or not slot.locked or not slot.champion:
                    continue
                if sec - last_saved.get(where, -1e9) < LABEL_EVERY:
                    continue
                last_saved[where] = sec
                name = f"{n:05d}_{where[0]}{'-'.join(map(str, np.atleast_1d(where[1])))}.png"
                cv2.imwrite(str(args.labels / "crops" / name), crop)
                m = (u.get("champion") or {}).get("model") or {}
                lab_out.write(json.dumps({"crop": name, "champion": slot.champion, "where": where[0], "model": m.get("id"),
                                          "p_model": m.get("p"), "sec": round(sec, 1), "round": game["round"]}) + "\n")
        out.write(json.dumps({
            "t": t, "sec": round((t - s.t0) / 1000, 1), "round": game["round"], "phase": game["phase"],
            "board": me.get("board"), "bench": me.get("bench"), "shop": game["shop"],
            "panel": reads.get("traitPanel"), "check": game.get("traitCheck"),
            "units": [{"side": u["side"], "hex": u.get("hex"), "benchSlot": u.get("benchSlot"),
                       "champion": (u.get("champion") or {}).get("value"),
                       "conf": (u.get("champion") or {}).get("confidence"),
                       "model": (u.get("champion") or {}).get("model")} for u in reads.get("units") or []],
        }) + "\n")
        n += 1
        if n % 500 == 0:
            print(n, flush=True)
print("done", n, "bought", tracker.bought, flush=True)
