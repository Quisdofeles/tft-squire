"""Which champion a unit is: a small trained image model (ONNX, CPU) looks at the crop under its
health bar.

The model (squire_engine/models/<set>/champions.onnx + champions.json) is trained offline from
labelled crops of recorded games (engine/training: dataset, train, export); nothing here learns.
Each unit's crop is cut at a fixed offset from its bar (the bar's right end and top, 1440p
reference pixels: the same cut the training crops had), scaled to the model's input size, and all
units of a frame go through the model in one batch. The answer is the champion with the highest
probability; its confidence is that probability, so a unit the model isn't sure about (half
hidden, mid-animation, a champion it hasn't seen enough) reads as uncertain.

My own units (green bars, and the bench squares read without bars) can also be weighed by what the
game has shown me so far (`prior`, set by the engine from the tracker): champions I bought or that
were surely named before count fully, champions seen in my shop less, any other a little (a unit
can come from a carousel, an orb or an augment). The model's own answer is kept as `model`.

Missing model or onnxruntime (e.g. a dev venv without it): every unit reads None, nothing breaks.
"""

from __future__ import annotations

import json
from pathlib import Path

import cv2
import numpy as np

from .confidence import read

MODELS = Path(__file__).resolve().parent / "models"


#: Side of the thumbnail an unchanged unit is told by, and the mean difference (0-255) under
#: which it counts as unchanged.
THUMB = 16
UNCHANGED = 3.0


class ChampionReader:
    def __init__(self, set_id: str, data: Path | None = None, models: Path = MODELS):
        """data: the app's data/ folder, for the champions' names (ids only without it)."""
        self.session = None
        self.why = None
        #: Weights for my own units' answers, champion id -> weight (others: prior_other); None =
        #: the model alone. Set by the engine from the tracker every frame.
        self.prior: dict[str, float] | None = None
        self.prior_other = 1.0
        self._cache: dict = {}
        self.names: dict[str, str] = {}
        if data is not None and (data / "sets" / set_id / "champions.json").exists():
            champs = json.loads((data / "sets" / set_id / "champions.json").read_text(encoding="utf-8"))
            self.names = {c["id"]: c["name"] for c in champs}
        meta = models / set_id / "champions.json"
        onnx = models / set_id / "champions.onnx"
        if not meta.exists() or not onnx.exists():
            self.why = "no champion model for this set"
            return
        try:
            import onnxruntime as ort
        except ImportError:
            self.why = "onnxruntime is not installed"
            return
        self.meta = json.loads(meta.read_text(encoding="utf-8"))
        self.classes: list[str] = self.meta["classes"]
        self.size: int = self.meta["size"]
        # Label smoothing keeps the model's probabilities modest: its own "certain" line, chosen
        # on games it never trained on, replaces the readers' common 0.7.
        self.certain_at: float = self.meta.get("certainAt", 0.7)
        self.cx, self.cy = self.meta["cropFromBar"]["x"], self.meta["cropFromBar"]["y"]
        self.mean = np.array(self.meta["mean"], np.float32).reshape(1, 3, 1, 1)
        self.std = np.array(self.meta["std"], np.float32).reshape(1, 3, 1, 1)
        opts = ort.SessionOptions()
        # The engine runs at below-normal priority on one thread, next to the game.
        opts.intra_op_num_threads = 1
        opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(onnx), opts, providers=["CPUExecutionProvider"])

    def crop(self, board: np.ndarray, right: float, top: float) -> np.ndarray | None:
        """The model's input crop for one bar (board region pixels, reference scale). Parts outside
        the region are filled from its edge (training crops were whole; the region's edge is far
        from where units stand)."""
        x0, x1 = round(right) + self.cx[0], round(right) + self.cx[1]
        y0, y1 = round(top) + self.cy[0], round(top) + self.cy[1]
        h, w = board.shape[:2]
        if x1 <= 0 or y1 <= 0 or x0 >= w or y0 >= h:
            return None
        pad = (max(0, -y0), max(0, y1 - h), max(0, -x0), max(0, x1 - w))
        c = board[max(0, y0):min(h, y1), max(0, x0):min(w, x1)]
        if any(pad):
            c = cv2.copyMakeBorder(c, *pad, cv2.BORDER_REPLICATE)
        return c

    def _answer(self, row: np.ndarray, mine: bool) -> dict:
        """The read for one unit from the model's probabilities (weighed by the prior if mine)."""
        raw = int(np.argmax(row))
        q = row
        if mine and self.prior:
            w = np.array([self.prior.get(c, self.prior_other) for c in self.classes])
            q = row * w
            q = q / q.sum()
        order = np.argsort(-q)[:8]
        best, second = self.classes[order[0]], self.classes[order[1]]
        r = read(best, float(q[order[0]]), name=self.names.get(best), alternative=self.names.get(second, second),
                 alternatives=[{"id": self.classes[j], "p": round(float(q[j]), 3)} for j in order[1:]])
        r["certain"] = r["confidence"] >= self.certain_at
        r["model"] = {"id": self.classes[raw], "p": round(float(row[raw]), 3)}
        return r

    def read(self, board: np.ndarray, bars: list[dict]) -> list[dict]:
        """One read per bar ({right, top} in board region pixels, colour): value = champion id.
        Bars of mine (colour "green", or no colour: bench squares read without bars) are weighed
        by the prior."""
        if self.session is None:
            return [read(None, 0.0, name=None, alternative=None, reason=self.why) for _ in bars]
        crops, idx, keys = [], [], []
        out = [read(None, 0.0, name=None, alternative=None, reason="the unit is outside the board") for _ in bars]
        cache: dict = {}
        for k, b in enumerate(bars):
            c = self.crop(board, b["right"], b["top"])
            if c is not None:
                c = cv2.resize(c[:, :, :3], (self.size, self.size), interpolation=cv2.INTER_AREA)
                # A unit standing still since the last frame (same spot, same pixels, give or take
                # its idle animation) keeps its read: the model only looks at what changed.
                key = (round(b["right"] / 4), round(b["top"] / 4))
                thumb = cv2.resize(c, (THUMB, THUMB), interpolation=cv2.INTER_AREA).astype(np.float32)
                prev = self._cache.get(key)
                if prev is not None and float(np.abs(prev[0] - thumb).mean()) < UNCHANGED:
                    out[k] = self._answer(prev[1], b.get("colour", "green") == "green")
                    cache[key] = prev
                    continue
                crops.append(cv2.cvtColor(c, cv2.COLOR_BGR2RGB))
                idx.append(k)
                keys.append((key, thumb))
        self._cache = cache
        if not crops:
            return out
        x = np.stack(crops).astype(np.float32).transpose(0, 3, 1, 2) / 255
        x = (x - self.mean) / self.std
        logits = self.session.run(None, {"image": x})[0].astype(np.float64)
        p = np.exp(logits - logits.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        for (key, thumb), k, row in zip(keys, idx, p):
            out[k] = self._answer(row, bars[k].get("colour", "green") == "green")
            self._cache[key] = (thumb, row)
        return out
