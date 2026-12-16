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


#: Where a unit's items sit in its 200 px crop (the bar's top at y 40, its right end at x 170:
#: champions.json cropFromBar), from layout.UNIT_ITEM_*: up to 3 icons of 33 px (1 px black
#: frame) every 35 px, left-aligned from 101 px left of the bar's right end, 17 px below its top.
ITEM_X0, ITEM_Y, ITEM_PITCH, ITEM_SIZE = 69, 57, 35, 33
REPO = Path(__file__).resolve().parents[2]


def load_item_icons(set_id: str = "set-19") -> torch.Tensor:
    """Every item a unit can hold (not consumables), as framed icons at model scale (uint8 N,3,h,w)."""
    items = json.loads((REPO / "data/sets" / set_id / "items.json").read_text(encoding="utf-8"))
    side = round(ITEM_SIZE * SIZE / 200)
    out = []
    for it in items:
        if it["kind"] == "consumable":
            continue
        im = cv2.imread(str(REPO / "assets" / it["iconPath"]), cv2.IMREAD_COLOR)
        if im is None:
            continue
        im = cv2.resize(im, (side - 2, side - 2), interpolation=cv2.INTER_AREA)
        im = cv2.copyMakeBorder(im, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=(0, 0, 0))
        out.append(cv2.cvtColor(im, cv2.COLOR_BGR2RGB))
    return torch.from_numpy(np.stack(out)).permute(0, 3, 1, 2).contiguous()


def paste_items(x: torch.Tensor, icons: torch.Tensor, p: float, gen: torch.Generator | None = None) -> torch.Tensor:
    """With probability p, give the crop 1-3 item icons where the game draws a unit's items:
    they cover the head of a unit that carries them, and the training crops (mostly early-game
    purchases) rarely had any, so a unit with items read unsure or wrong (Amumu with two items as
    Kobuko, Illaoi 0.91 bare and 0.22 with two). Done before the shifts, so items move with the bar."""
    if p <= 0 or icons is None:
        return x
    n = x.shape[0]
    side = icons.shape[-1]
    k = SIZE / 200
    pick = torch.rand(n, generator=gen) < p
    for i in torch.nonzero(pick).flatten().tolist():
        count = int(torch.randint(1, 4, (1,), generator=gen))
        dx, dy = (int(v) for v in torch.randint(-1, 2, (2,), generator=gen))
        for j in range(count):
            ic = icons[int(torch.randint(len(icons), (1,), generator=gen))]
            x0 = round((ITEM_X0 + j * ITEM_PITCH) * k) + dx
            y0 = round(ITEM_Y * k) + dy
            x[i, :, y0:y0 + side, x0:x0 + side] = ic.to(x.device, x.dtype) / 255
    return x


def augment(x: torch.Tensor, bgmix: float = 0.0, icons: torch.Tensor | None = None, items: float = 0.0,
            zoom: float = 1.0) -> torch.Tensor:
    """x: float 0..1 on the GPU. Background mix (see above), item icons (see paste_items), small
    shifts / zoom (bars sit a few px differently), mirror, light and contrast (arenas,
    compression), blur, random erasing (other units, tooltips)."""
    n = x.shape[0]
    dev = x.device
    x = background_mix(x, bgmix)
    x = paste_items(x, icons, items)
    s = torch.empty(n, device=dev).uniform_(0.88, 1.08)
    if zoom > 1:
        # A third of the crops drawn bigger, as 2- and 3-star units are (most crops are 1-star
        # buys); zoomed about the body, which sits right of and below the crop's middle.
        big = torch.rand(n, device=dev) < 1 / 3
        s = torch.where(big, 1 / torch.empty(n, device=dev).uniform_(1.08, zoom), s)
    tx = torch.empty(n, device=dev).uniform_(-0.08, 0.08)
    ty = torch.empty(n, device=dev).uniform_(-0.08, 0.08)
    flip = (torch.rand(n, device=dev) < 0.5).float() * 2 - 1
    theta = torch.zeros(n, 2, 3, device=dev)
    theta[:, 0, 0] = s * flip
    theta[:, 1, 1] = s
    # Zoom about the body's centre, not the crop's (s < 1 = bigger).
    theta[:, 0, 2] = tx + (2 * BODY_CX - 1) * (1 - s)
    theta[:, 1, 2] = ty + (2 * BODY_CY - 1) * (1 - s)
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


def live_test(model, cid: dict, say) -> dict | None:
    """The owner's Save last frame units (C:\\TFTSquireData\\live-test, checked by eye): a test
    set only, never trained on."""
    lab = DATA / "live-test/labels.json"
    if not lab.exists():
        return None
    rows = [r for r in json.loads(lab.read_text(encoding="utf-8"))["rows"] if r["champion"] in cid]
    X = np.zeros((len(rows), SIZE, SIZE, 3), np.uint8)
    for i, r in enumerate(rows):
        im = cv2.imread(str(DATA / "live-test" / r["crop"]))
        X[i] = cv2.cvtColor(cv2.resize(im, (SIZE, SIZE), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2RGB)
    p = evaluate(model, torch.from_numpy(X).permute(0, 3, 1, 2).contiguous(), torch.zeros(len(rows)))
    inv = {i: c for c, i in cid.items()}
    out = []
    for r, row in zip(rows, p):
        c, k = row.max(0)
        out.append({"crop": r["crop"], "truth": r["champion"], "said": inv[int(k)], "conf": round(float(c), 3),
                    "truthConf": round(float(row[cid[r["champion"]]]), 3), "items": r["items"]})
    ok = [o["said"] == o["truth"] for o in out]
    sure = [o["conf"] >= 0.4 for o in out]
    res = {"n": len(out), "acc": round(sum(ok) / len(out), 3),
           "sureRight": sum(a and b for a, b in zip(ok, sure)), "sureWrong": sum(b and not a for a, b in zip(ok, sure)),
           "meanTruthConf": round(sum(o["truthConf"] for o in out) / len(out), 3),
           "withItemsTruthConf": round(sum(o["truthConf"] for o in out if o["items"]) / max(1, sum(1 for o in out if o["items"])), 3),
           "units": out}
    say(f"live test: {res['acc']} right, {res['sureRight']} sure and right, {res['sureWrong']} sure and wrong, "
        f"truth conf {res['meanTruthConf']} (with items {res['withItemsTruthConf']})")
    return res


def main() -> None:
    global SIZE
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--bs", type=int, default=128)
    ap.add_argument("--lr", type=float, default=1.5e-3)
    ap.add_argument("--bgmix", type=float, default=0.5, help="share of crops whose background is swapped")
    ap.add_argument("--all", action="store_true", help="train on train + val (the final model)")
    ap.add_argument("--items", type=float, default=0.0, help="share of crops given 1-3 item icons (paste_items)")
    ap.add_argument("--seed", type=int, default=0, help="runs differ by ~1-2%% on held-out games: compare settings over seeds")
    ap.add_argument("--size", type=int, default=SIZE, help="model input px (the crops are 200: 200 = full resolution)")
    ap.add_argument("--balance", type=float, default=0.5, help="sampling weight 1/count^balance (0.5 = 1/sqrt; 1 = every champion equally)")
    ap.add_argument("--zoom", type=float, default=1.0, help="max zoom-in for a third of the crops (bigger 2- / 3-star units), e.g. 1.3")
    args = ap.parse_args()
    SIZE = args.size
    torch.manual_seed(args.seed)
    np.random.seed(args.seed)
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
    icons = load_item_icons(man["set"]) if args.items > 0 else None

    # Balanced-ish sampling: weight 1/sqrt(count), so rare champions are seen more often.
    cnt = Counter(ytr.tolist())
    w = torch.tensor([cnt[c] ** -args.balance for c in ytr.tolist()], dtype=torch.double)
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
            xb = augment(Xtr[b].cuda().float() / 255, args.bgmix, icons, args.items, args.zoom)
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
    rep = {"arch": ARCH, "size": SIZE, "epochs": args.epochs, "bgmix": args.bgmix, "items": args.items, "seed": args.seed, "all": args.all,
           "balance": args.balance, "zoom": args.zoom, "minutes": round((time.time() - t0) / 60, 1)}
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
        # The same val crops, each given 1-3 item icons (seeded: every run sees the same ones).
        icons_all = icons if icons is not None else load_item_icons(man["set"])
        Xvi = (paste_items(Xva.float() / 255, icons_all, 1.0, torch.Generator().manual_seed(0)) * 255).round().to(torch.uint8)
        pi = evaluate(model, Xvi, yva)
        ci, qi = pi.max(1)
        rep["valItems"] = {"acc": round((qi == yva).float().mean().item(), 4),
                           "sureAt0.4": round((ci >= 0.4).float().mean().item(), 3),
                           "meanConf": round(ci.mean().item(), 3)}
        say(f"val with items: {rep['valItems']}")
    rep["live"] = live_test(model, cid, say)
    (run / "report.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    say(f"done in {(time.time() - t0) / 60:.1f} min -> {run}")


if __name__ == "__main__":
    main()
