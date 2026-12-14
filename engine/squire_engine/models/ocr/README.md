# Text recognition model

`rec.onnx` is PaddleOCR's PP-OCRv3 Chinese + English text recognition model
(`ch_PP-OCRv3_rec_infer.onnx`, as shipped in the `rapidocr_onnxruntime` 1.2.3 wheel on PyPI).
It reads one line of text (Latin letters, digits, about 6,600 Chinese characters) and keeps its
character list in the model's metadata (`character`).

License: Apache License 2.0 (PaddleOCR, https://github.com/PaddlePaddle/PaddleOCR). Used by
`squire_engine/ocr.py` for players' names, health and levels in the player list.
