"""Train the champion recognizer (training environment only: PyTorch + timm, never shipped).

    C:\\TFTSquireData\\venv-train\\Scripts\\python.exe -m training.train [--epochs 30]   (run from engine/)

Reads C:\\TFTSquireData\\train\\manifest.json (training.dataset), trains a small ImageNet-pretrained
MobileNetV3 on the 200 x 200 unit crops (cut at a fixed offset from each health bar, 1440p
scale, the same cut the engine makes live), and writes to C:\\TFTSquireData\\train\\run-<time>\\:
model.pt, report.json (accuracy per champion on val, the commonest mix-ups) and log.txt.
training.export turns model.pt into the ONNX file the engine runs on the CPU.
"""

from __future__ import annotations

import argparse
import json
import math
import time
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
import timm
import torch
import torch.nn.functional as F

DATA = Path("C:/TFTSquireData")
SIZE = 160          # model input (the 200 px crop scaled down)
ARCH = "mobilenetv3_large_100"
MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1)
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1)


def load_images(rows: list[dict]) -> torch.Tensor:
    out = np.zeros((len(rows), SIZE, SIZE, 3), np.uint8)
    for i, r in enumerate(rows):
        im = cv2.imread(str(DATA / "crops/units" / r["dir"] / r["crop"]))
        out[i] = cv2.cvtColor(cv2.resize(im, (SIZE, SIZE), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    return torch.from_numpy(out).permute(0, 3, 1, 2).contiguous()  # uint8 N,3,H,W


#: Where the unit's body sits in the crop (fractions): under the bar, right of the crop's middle.
BODY_CX, BODY_CY, BODY_RX, BODY_RY = 0.6, 0.6, 0.26, 0.42


def background_mix(x: torch.Tensor, p: float) -> torch.Tensor:
    """With probability p, keep only a soft ellipse around the unit's body and take everything
    else from another crop of the batch (another arena, bench spot or game), so the arena and
    the spot can't tell the champion; only the unit can."""
    n, _, h, w = x.shape
    dev = x.device
    pick = torch.rand(n, device=dev) < p
    if not pick.any():
        return x
    other = x[torch.randperm(n, device=dev)]
    yy = torch.linspace(0, 1, h, device=dev).view(1, h, 1)
    xx = torch.linspace(0, 1, w, device=dev).view(1, 1, w)
    j = lambda lo, hi: torch.empty(n, 1, 1, device=dev).uniform_(lo, hi)
    cx, cy = BODY_CX + j(-0.05, 0.05), BODY_CY + j(-0.05, 0.05)
    rx, ry = BODY_RX * j(0.9, 1.25), BODY_RY * j(0.9, 1.2)
    d = ((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2
    m = torch.clamp((1.3 - d) / 0.6, 0, 1).unsqueeze(1)  # 1 inside, soft edge
    mixed = m * x + (1 - m) * other
    return torch.where(pick.view(n, 1, 1, 1), mixed, x)


def augment(x: torch.Tensor, bgmix: float = 0.0) -> torch.Tensor:
    """x: float 0..1 on the GPU. Background mix (see above), small shifts / zoom (bars sit a few
    px differently), mirror, light and contrast (arenas, compression), blur, random erasing
    (other units, tooltips, items)."""
    n = x.shape[0]
    dev = x.device
    x = background_mix(x, bgmix)
    s = torch.empty(n, device=dev).uniform_(0.88, 1.08)
    tx = torch.empty(n, device=dev).uniform_(-0.08, 0.08)
    ty = torch.empty(n, device=dev).uniform_(-0.08, 0.08)
    flip = (torch.rand(n, device=dev) < 0.5).float() * 2 - 1
    theta = torch.zeros(n, 2, 3, device=dev)
    theta[:, 0, 0] = s * flip
    theta[:, 1, 1] = s
    theta[:, 0, 2] = tx
    theta[:, 1, 2] = ty
    grid = F.affine_grid(theta, x.shape, align_corners=False)
    x = F.grid_sample(x, grid, padding_mode="reflection", align_corners=False)
    b = torch.empty(n, 1, 1, 1, device=dev).uniform_(0.75, 1.25)
    c = torch.empty(n, 1, 1, 1, device=dev).uniform_(0.75, 1.25)
    sat = torch.empty(n, 1, 1, 1, device=dev).uniform_(0.8, 1.2)
    m = x.mean(dim=(1, 2, 3), keepdim=True)
    x = (x - m) * c + m
    x = x * b
    g = x.mean(dim=1, keepdim=True)
    x = (x - g) * sat + g
    # blur now and then (YouTube compression)
    if n:
        k = torch.tensor([1.0, 2.0, 1.0], device=dev)
        k = (k[:, None] * k[None, :]) / 16
        blurred = F.conv2d(F.pad(x, (1, 1, 1, 1), mode="reflect"), k.expand(3, 1, 3, 3), groups=3)
        pick = (torch.rand(n, 1, 1, 1, device=dev) < 0.3).float()
        x = pick * blurred + (1 - pick) * x
    # random erasing: one box, 0-25% of the area, on half the crops
    for i in torch.nonzero(torch.rand(n) < 0.5).flatten().tolist():
        a = np.random.uniform(0.02, 0.25) * SIZE * SIZE
        ar = math.exp(np.random.uniform(math.log(0.4), math.log(2.5)))
        h = int(min(SIZE, math.sqrt(a * ar)))
        w = int(min(SIZE, math.sqrt(a / ar)))
        y0 = np.random.randint(0, SIZE - h + 1)
        x0 = np.random.randint(0, SIZE - w + 1)
        x[i, :, y0:y0 + h, x0:x0 + w] = torch.rand(3, 1, 1, device=dev)
    return x.clamp(0, 1)


def norm(x: torch.Tensor) -> torch.Tensor:
    return (x - MEAN.to(x.device)) / STD.to(x.device)


def evaluate(model, X, y, bs=256):
    model.eval()
    probs = []
    with torch.no_grad(), torch.autocast("cuda", dtype=torch.float16):
        for i in range(0, len(X), bs):
            xb = norm(X[i:i + bs].cuda().float() / 255)
            probs.append(F.softmax(model(xb).float(), 1).cpu())
    return torch.cat(probs)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--bs", type=int, default=128)
    ap.add_argument("--lr", type=float, default=1.5e-3)
    ap.add_argument("--bgmix", type=float, default=0.5, help="share of crops whose background is swapped")
    ap.add_argument("--all", action="store_true", help="train on train + val (the final model)")
    args = ap.parse_args()
    torch.manual_seed(0)
    np.random.seed(0)
    man = json.loads((DATA / "train/manifest.json").read_text(encoding="utf-8"))
    classes = man["classes"]
    cid = {c: i for i, c in enumerate(classes)}
    tr = [r for r in man["rows"] if r["split"] == "train" or args.all]
    va = [r for r in man["rows"] if r["split"] == "val"]
    run = DATA / "train" / time.strftime("run-%Y%m%d-%H%M%S")
    run.mkdir(parents=True)
    log = open(run / "log.txt", "w", encoding="utf-8")

    def say(s):
        print(s, flush=True)
        log.write(s + "\n")
        log.flush()

    t0 = time.time()
    Xtr, Xva = load_images(tr), load_images(va)
    ytr = torch.tensor([cid[r["champion"]] for r in tr])
    yva = torch.tensor([cid[r["champion"]] for r in va])
    say(f"{len(tr)} train, {len(va)} val, {len(classes)} classes; images loaded in {time.time() - t0:.0f} s")

    # Balanced-ish sampling: weight 1/sqrt(count), so rare champions are seen more often.
    cnt = Counter(ytr.tolist())
    w = torch.tensor([1 / math.sqrt(cnt[c]) for c in ytr.tolist()], dtype=torch.double)
    steps = math.ceil(len(tr) / args.bs)

    model = timm.create_model(ARCH, pretrained=True, num_classes=len(classes), drop_rate=0.2).cuda()
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.05)
    total = args.epochs * steps
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=args.lr, total_steps=total, pct_start=0.1)
    scaler = torch.amp.GradScaler()
    for ep in range(args.epochs):
        model.train()
        idx = torch.multinomial(w, steps * args.bs, replacement=True)
        tl, tc, t1 = 0.0, 0, time.time()
        for s in range(steps):
            b = idx[s * args.bs:(s + 1) * args.bs]
            xb = augment(Xtr[b].cuda().float() / 255, args.bgmix)
            yb = ytr[b].cuda()
            with torch.autocast("cuda", dtype=torch.float16):
                out = model(norm(xb))
                loss = F.cross_entropy(out, yb, label_smoothing=0.1)
            opt.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.step(opt)
            scaler.update()
            sched.step()
            tl += loss.item()
            tc += (out.argmax(1) == yb).sum().item()
        msg = f"epoch {ep + 1}/{args.epochs}: loss {tl / steps:.3f}, train acc {tc / (steps * args.bs):.3f}"
        if va and (ep % 5 == 4 or ep == args.epochs - 1):
            p = evaluate(model, Xva, yva)
            msg += f", val acc {(p.argmax(1) == yva).float().mean():.3f}"
        say(msg + f" ({time.time() - t1:.0f} s)")

    torch.save({"arch": ARCH, "size": SIZE, "classes": classes, "state": model.state_dict()}, run / "model.pt")
    rep = {"arch": ARCH, "size": SIZE, "epochs": args.epochs, "bgmix": args.bgmix, "all": args.all, "minutes": round((time.time() - t0) / 60, 1)}
    if va:
        p = evaluate(model, Xva, yva)
        conf, pred = p.max(1)
        ok = pred == yva
        per = defaultdict(lambda: [0, 0])
        mix = Counter()
        for r, o, pr in zip(va, ok.tolist(), pred.tolist()):
            per[r["champion"]][0] += o
            per[r["champion"]][1] += 1
            if not o:
                mix[(r["champion"], classes[pr])] += 1
        # precision at confidence thresholds: what share of "sure" answers are right
        th = {}
        for t in (0.5, 0.7, 0.8, 0.9, 0.95):
            m = conf >= t
            th[str(t)] = {"answered": round(m.float().mean().item(), 3),
                          "precision": round(ok[m].float().mean().item(), 4) if m.any() else None}
        by = {}
        for kind in ("game", "time"):
            m = torch.tensor([r["valBy"] == kind for r in va])
            by[kind] = round(ok[m].float().mean().item(), 3) if m.any() else None
        rep.update({
            "valAcc": round(ok.float().mean().item(), 4), "valAccBy": by, "thresholds": th,
            "perChampion": {c: {"acc": round(a / n, 3), "n": n, "valBy": next(r["valBy"] for r in va if r["champion"] == c)}
                            for c, (a, n) in sorted(per.items(), key=lambda kv: kv[1][0] / kv[1][1])},
            "mixUps": [{"truth": a, "said": b, "n": n} for (a, b), n in mix.most_common(40)],
            "wrong": [{"dir": r["dir"], "crop": r["crop"], "truth": r["champion"], "said": classes[pr], "conf": round(c, 3)}
                      for r, o, pr, c in zip(va, ok.tolist(), pred.tolist(), conf.tolist()) if not o],
        })
        say(f"val acc {rep['valAcc']}, by game {by['game']}, by time {by['time']}; thresholds {th}")
    (run / "report.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    say(f"done in {(time.time() - t0) / 60:.1f} min -> {run}")


if __name__ == "__main__":
    main()
