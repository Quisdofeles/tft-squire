"""Turn a trained model.pt into the file the engine runs (training environment only).

    C:\\TFTSquireData\\venv-train\\Scripts\\python.exe -m training.export <run folder>   (run from engine/)

Writes squire_engine/models/<set>/champions.onnx (float16 weights, float32 in / out: input
N x 3 x SIZE x SIZE RGB, already normalised; output logits) and champions.json (class ids,
input size, normalisation, the crop's offset from the health bar). Then checks that
onnxruntime on the CPU gives the same answers as PyTorch.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import timm
import torch

REPO = Path(__file__).resolve().parents[2]
CERTAIN_AT = 0.4


def main() -> None:
    run = Path(sys.argv[1])
    ck = torch.load(run / "model.pt", map_location="cpu")
    model = timm.create_model(ck["arch"], pretrained=False, num_classes=len(ck["classes"]))
    model.load_state_dict(ck["state"])
    model.eval()
    man = json.loads(Path("C:/TFTSquireData/train/manifest.json").read_text(encoding="utf-8"))
    out = REPO / "engine/squire_engine/models" / man["set"]
    out.mkdir(parents=True, exist_ok=True)
    size = ck["size"]
    x = torch.randn(4, 3, size, size)
    onnx_path = out / "champions.onnx"
    torch.onnx.export(model, (x,), str(onnx_path), input_names=["image"], output_names=["logits"],
                      dynamic_axes={"image": {0: "n"}, "logits": {0: "n"}}, opset_version=17, dynamo=False)
    import onnx
    from onnxruntime.transformers.float16 import convert_float_to_float16

    m = onnx.load(str(onnx_path))
    m = convert_float_to_float16(m, keep_io_types=True)
    onnx.save(m, str(onnx_path))
    (out / "champions.json").write_text(json.dumps({
        "set": man["set"], "arch": ck["arch"], "size": size, "classes": ck["classes"],
        "mean": [0.485, 0.456, 0.406], "std": [0.229, 0.224, 0.225],
        "cropFromBar": {"x": [-170, 30], "y": [-40, 160]},
        # A read is "certain" from this probability up. Chosen on the held-out games
        # (run-20261213-134011: every wrong answer was 0.25 or less; 100% right from 0.5 up).
        "certainAt": CERTAIN_AT,
        "trainedFrom": run.name,
    }, indent=1) + "\n", encoding="utf-8")
    import onnxruntime as ort

    sess = ort.InferenceSession(str(onnx_path), providers=["CPUExecutionProvider"])
    a = sess.run(None, {"image": x.numpy()})[0]
    with torch.no_grad():
        b = model(x).numpy()
    print(f"{onnx_path} {onnx_path.stat().st_size / 1e6:.1f} MB; same top answer: {(a.argmax(1) == b.argmax(1)).all()}, "
          f"max logit diff {np.abs(a - b).max():.3f}")


if __name__ == "__main__":
    main()
