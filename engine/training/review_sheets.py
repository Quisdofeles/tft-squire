"""Review sheets: every labelled buy of a game, grouped by champion, for checking by eye.

    python -m training.review_sheets <work folder>

One row per buy: buy number, champion, how many crops it labelled, the champion's splash art
(the same skin as in game), then 8 of its crops from first to last (so a unit lost partway
through shows too). A row whose pictures don't match its splash is a wrong label. Writes
C:/TFTSquireData/reports/review/<game>/sheet-N.jpg, 12 rows each.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import cv2
import numpy as np

DATA = Path("C:/TFTSquireData")
REPO = Path(__file__).resolve().parents[2]
CHAMPS = REPO / "assets/set-19/champions"
W, H, N, ART, ROWS = 84, 120, 8, 230, 12


def splash(champ: str, focus: dict[str, float]) -> np.ndarray:
    im = cv2.imread(str(CHAMPS / "splash-full" / f"{champ}.webp"))
    if im is None:
        return np.zeros((H, ART, 3), np.uint8)
    w = int(H * im.shape[1] / im.shape[0])
    im = cv2.resize(im, (w, H))
    x0 = max(0, min(w - ART, int(focus.get(champ, 50) / 100 * w) - ART // 2))
    return cv2.resize(im[:, x0:x0 + ART], (ART, H))


def main() -> None:
    work = Path(sys.argv[1])
    game = work.name
    champions = json.loads((REPO / "data/sets/set-19/champions.json").read_text(encoding="utf-8"))
    focus = {c["id"]: (c.get("splashFocus") or {}).get("x", 50) for c in champions}
    names = {c["id"]: c["name"] for c in champions}
    buys: dict[int, list[dict]] = {}
    for line in (work / "labels.jsonl").read_text(encoding="utf-8").splitlines():
        label = json.loads(line)
        buys.setdefault(label["buy"], []).append(label)
    rows = []
    for buy, labels in sorted(buys.items(), key=lambda t: (names.get(t[1][0]["champion"], ""), t[0])):
        champ = labels[0]["champion"]
        picks = np.linspace(0, len(labels) - 1, min(N, len(labels))).round().astype(int)
        crops = [cv2.resize(cv2.imread(str(DATA / "crops/units" / labels[i]["dir"] / labels[i]["crop"])), (W, H))
                 for i in picks]
        crops += [np.zeros((H, W, 3), np.uint8)] * (N - len(crops))
        text = np.zeros((H, 150, 3), np.uint8)
        cv2.putText(text, f"#{buy}", (4, 30), 0, 0.8, (255, 255, 255), 2)
        cv2.putText(text, names.get(champ, champ)[:13], (4, 65), 0, 0.55, (255, 255, 255), 1)
        cv2.putText(text, f"n={len(labels)}", (4, 95), 0, 0.5, (180, 180, 180), 1)
        gap = np.zeros((H, 2, 3), np.uint8)
        rows.append(np.hstack([text, splash(champ, focus), np.full((H, 6, 3), 255, np.uint8)]
                              + [np.hstack([c, gap]) for c in crops]))
    out = DATA / "reports/review" / game
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    for k in range(0, len(rows), ROWS):
        cv2.imwrite(str(out / f"sheet-{k // ROWS + 1}.jpg"), np.vstack(rows[k:k + ROWS]),
                    [cv2.IMWRITE_JPEG_QUALITY, 88])
    print(f"{len(rows)} buys on {(len(rows) + ROWS - 1) // ROWS} sheets in {out}")


if __name__ == "__main__":
    main()
