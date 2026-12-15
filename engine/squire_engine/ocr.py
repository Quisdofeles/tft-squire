"""One line of text -> a string: players' names (any language, Chinese included) and numbers.

PaddleOCR's PP-OCRv3 recognition model (models/ocr, Apache 2.0) on onnxruntime, CPU, one thread,
~10 ms a line. Recognition only: the caller finds the line (players.py). The model gives each
of ~40 columns a character (or "blank"); repeated characters and blanks are collapsed (CTC).

Reads are cached: a line whose pixels barely changed since the last read keeps its text, so a
player list that doesn't change costs no model runs.
"""

from __future__ import annotations

from pathlib import Path

import cv2
import numpy as np

MODEL = Path(__file__).resolve().parent / "models" / "ocr" / "rec.onnx"
INPUT_H = 48
#: Mean pixel difference (0-255, on the 48 px tall line) under which a cached read is reused.
SAME_BELOW = 6.0
#: A line cut a few pixels wider or narrower than last time (the text's edge moves a pixel with
#: video noise) is still the same line: compared after scaling it to the cached width. Without
#: this the trait panel's rows missed the cache nearly every frame in the owner's recordings,
#: and the panel was read completely in 16 of 1,500 planning frames.
SAME_WIDTH = 0.12


def _same(cached: np.ndarray, line: np.ndarray) -> bool:
    if cached.shape != line.shape:
        if abs(cached.shape[1] - line.shape[1]) > SAME_WIDTH * cached.shape[1]:
            return False
        line = cv2.resize(line, (cached.shape[1], cached.shape[0]), interpolation=cv2.INTER_AREA)
    return float(cv2.absdiff(cached, line).mean()) < SAME_BELOW


class TextReader:
    def __init__(self, model: Path = MODEL):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 1
        opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(model), opts, providers=["CPUExecutionProvider"])
        self.input = self.session.get_inputs()[0].name
        chars = self.session.get_modelmeta().custom_metadata_map["character"].splitlines()
        self.chars = [""] + chars + [" "]
        self.cache: dict[str, tuple[np.ndarray, str, float]] = {}
        self.runs = 0  # model runs, for tests and stats

    @staticmethod
    def _line(img: np.ndarray) -> np.ndarray | None:
        if img.size == 0 or img.shape[0] < 4 or img.shape[1] < 4:
            return None
        h, w = img.shape[:2]
        nw = max(16, int(np.ceil(INPUT_H * w / h)))
        return cv2.resize(img, (nw, INPUT_H), interpolation=cv2.INTER_CUBIC if h < INPUT_H else cv2.INTER_AREA)

    def cached(self, img: np.ndarray, key: str) -> tuple[str, float] | None:
        """The cached read of `key` if the line still looks the same, else None (no model run)."""
        line = self._line(img)
        if line is None:
            return "", 0.0
        hit = self.cache.get(key)
        if hit is not None and _same(hit[0], line):
            return hit[1], hit[2]
        return None

    def read(self, img: np.ndarray, key: str | None = None) -> tuple[str, float]:
        """(text, confidence 0-1) of one line of text (BGR). With a key, the last read of that
        key is reused while the line looks the same."""
        line = self._line(img)
        if line is None:
            return "", 0.0
        if key is not None:
            hit = self.cache.get(key)
            if hit is not None and _same(hit[0], line):
                return hit[1], hit[2]
        x = (line.astype(np.float32) / 255.0 - 0.5) / 0.5
        x = x.transpose(2, 0, 1)[None]  # CHW, BGR as PaddleOCR trains it
        probs = self.session.run(None, {self.input: np.ascontiguousarray(x)})[0][0]
        self.runs += 1
        idx, best = probs.argmax(1), probs.max(1)
        text, confs, last = [], [], 0
        for i, p in zip(idx, best):
            if i != last and i != 0:
                text.append(self.chars[i])
                confs.append(float(p))
            last = i
        out = "".join(text).strip(), (round(float(np.mean(confs)), 3) if confs else 0.0)
        if key is not None:
            self.cache[key] = (line, *out)
        return out
