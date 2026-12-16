"""Replays a recorded match's live reads (reads.jsonl.gz) through today's tracker, without the
video or the models: seconds instead of the ~15 minutes of replay_full. Writes the same lines as
replay_full, so score_replay scores it. (The reads were made with the tracker of the recording's
own version feeding the model its roster: close to, not exactly, what today's would read.)

    python -m training.replay_reads <session folder> <out.jsonl>
"""
import gzip
import json
import sys
from pathlib import Path

ENG = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ENG))
from squire_engine.__main__ import champion_costs  # noqa: E402
from squire_engine.reader import SET_ID  # noqa: E402
from squire_engine.traitmath import TraitCheck, TraitMath  # noqa: E402
from squire_engine.tracker import Tracker  # noqa: E402


def main(session: Path, out_path: Path) -> None:
    data = ENG.parent / "data"
    tracker = Tracker(TraitCheck(TraitMath(data, SET_ID)), champion_costs(data))
    rows = [json.loads(line) for line in gzip.open(session / "reads.jsonl.gz", "rt", encoding="utf-8")]
    rows = [r for r in rows if "t" in r and "reads" in r]
    t0 = json.loads((session / "session.json").read_text(encoding="utf-8"))["startedAt"]
    with open(out_path, "w", encoding="utf-8") as out:
        for r in rows:
            reads = r["reads"]
            game = tracker.update(reads)
            me = game["me"]
            out.write(json.dumps({
                "t": r["t"], "sec": round((r["t"] - t0) / 1000, 1), "round": game["round"], "phase": game["phase"],
                "board": me.get("board"), "bench": me.get("bench"), "shop": game["shop"],
                "panel": reads.get("traitPanel"), "check": game.get("traitCheck"),
                "units": [{"side": u["side"], "hex": u.get("hex"), "benchSlot": u.get("benchSlot"),
                           "champion": (u.get("champion") or {}).get("value"),
                           "conf": (u.get("champion") or {}).get("confidence"),
                           "model": (u.get("champion") or {}).get("model")} for u in reads.get("units") or []],
            }) + "\n")
    print("done", len(rows), "bought", tracker.bought)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
