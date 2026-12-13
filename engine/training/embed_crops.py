"""Embed every unit crop with DINOv2 and spread the purchase labels.

Run with the training venv (C:\\TFTSquireData\\venv-train), from engine/:
    python -m training.embed_crops <work folder>

Writes <work>/embed.npy + embed_names.json (L2-normalised features) and
<work>/propagated.jsonl: crops whose nearest labelled crops agree, with
their cosine similarity. These are candidates for the owner's review, not
final labels.
"""

from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

import cv2
import numpy as np
import timm
import torch

DATA = Path("C:/TFTSquireData")
SIM = 0.80  # cosine to the nearest seeds
K = 5


def main(work: Path) -> None:
    crops = DATA / "crops/units" / work.name
    names = sorted(p.name for p in crops.glob("*.png"))
    model = timm.create_model("vit_small_patch14_dinov2.lvd142m", pretrained=True,
                              num_classes=0, img_size=224).cuda().eval().half()
    mean = np.array([0.485, 0.456, 0.406], np.float32)
    std = np.array([0.229, 0.224, 0.225], np.float32)
    feats = []
    with torch.no_grad():
        for i in range(0, len(names), 256):
            batch = []
            for n in names[i:i + 256]:
                im = cv2.cvtColor(cv2.imread(str(crops / n)), cv2.COLOR_BGR2RGB)
                im = im[im.shape[0] // 6:]  # drop most of the health bar
                im = cv2.resize(im, (224, 224)).astype(np.float32) / 255
                batch.append(((im - mean) / std).transpose(2, 0, 1))
            x = torch.from_numpy(np.stack(batch)).cuda().half()
            f = torch.nn.functional.normalize(model(x).float(), dim=1)
            feats.append(f.cpu().numpy())
    feats = np.concatenate(feats)
    np.save(work / "embed.npy", feats)
    (work / "embed_names.json").write_text(json.dumps(names))

    idx = {n: i for i, n in enumerate(names)}
    seeds = [json.loads(l) for l in open(work / "labels.jsonl", encoding="utf-8")]
    seeds = [s for s in seeds if s["crop"] in idx]
    sf = feats[[idx[s["crop"]] for s in seeds]]
    sl = [s["champion"] for s in seeds]
    seeded = {s["crop"] for s in seeds}
    sims = feats @ sf.T
    out, counts = [], Counter()
    for i, n in enumerate(names):
        if n in seeded:
            continue
        top = np.argsort(-sims[i])[:K]
        votes = Counter(sl[j] for j in top if sims[i, j] >= SIM)
        if not votes:
            continue
        champ, v = votes.most_common(1)[0]
        if v >= 3 and v == sum(votes.values()):
            out.append({"crop": n, "champion": champ, "sim": round(float(sims[i, top[0]]), 3)})
            counts[champ] += 1
    with open(work / "propagated.jsonl", "w", encoding="utf-8") as f:
        for o in out:
            f.write(json.dumps(o) + "\n")
    print(f"{len(names)} crops, {len(seeds)} seeds, {len(out)} propagated")
    for c, n in counts.most_common():
        print(f"  {c}: {n}")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
