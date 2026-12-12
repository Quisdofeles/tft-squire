"""The engine as the app runs it: a child process, JSON lines + raw pixels over stdin/stdout."""

from __future__ import annotations

import json
import subprocess
import sys

import cv2

from conftest import ENGINE, FIXTURES, REPO
from squire_engine.frame import crop_rect
from squire_engine.layout import REGIONS


def test_hello_detect_read(paths):
    proc = subprocess.Popen(
        [sys.executable, "-m", "squire_engine", "--assets", str(paths.assets), "--data", str(paths.data), "--cache", str(paths.cache)],
        cwd=ENGINE, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    try:
        def ask(msg, blobs=()):
            proc.stdin.write((json.dumps(msg) + "\n").encode())
            for b in blobs:
                proc.stdin.write(b)
            proc.stdin.flush()
            reply = json.loads(proc.stdout.readline())
            assert reply["id"] == msg["id"], reply
            assert "error" not in reply, reply
            # Every answer carries the engine's own CPU time and memory (the dev stats).
            assert reply["usage"]["cpu"] >= 0 and reply["usage"]["memory"] > 0, reply.get("usage")
            return reply["result"]

        hello = ask({"id": 1, "cmd": "hello"})
        assert set(hello["regions"]) == set(REGIONS) and hello["icons"] > 100

        det = ask({"id": 2, "cmd": "detect"})
        assert isinstance(det["running"], bool)  # TFT may or may not be open on this PC

        img = cv2.imread(str(FIXTURES / "stage-1-5-1440p.png"))
        h, w = img.shape[:2]
        specs, blobs = [], []
        for name, rect in REGIONS.items():
            crop = cv2.cvtColor(crop_rect(img, rect), cv2.COLOR_BGR2RGBA)
            specs.append({"name": name, "width": crop.shape[1], "height": crop.shape[0]})
            blobs.append(crop.tobytes())
        got = ask({"id": 3, "cmd": "read", "width": w, "height": h, "regions": specs, "blobs": [len(b) for b in blobs]}, blobs)
        assert got["gold"]["value"] == 11
        assert len(got["units"]) == 7

        bad = {"id": 4, "cmd": "nope"}
        proc.stdin.write((json.dumps(bad) + "\n").encode()); proc.stdin.flush()
        assert "error" in json.loads(proc.stdout.readline())

        proc.stdin.write(b'{"id": 5, "cmd": "quit"}\n'); proc.stdin.flush()
        assert proc.wait(timeout=10) == 0
    finally:
        if proc.poll() is None:
            proc.kill()
