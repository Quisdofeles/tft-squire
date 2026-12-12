"""Confidence scores. Every read carries one (0-1); below THRESHOLD it's shown as uncertain.

Template matching gives a similarity score (normalised cross-correlation, -1..1) for the best
candidate and for the runner-up. Confidence combines how good the best match is with how clearly
it beats the runner-up: a match that is good but nearly tied with another item is not trusted.
"""

from __future__ import annotations

# Reads below this are shown as uncertain instead of as a value.
THRESHOLD = 0.7


def clamp01(v: float) -> float:
    return 0.0 if v < 0 else 1.0 if v > 1 else v


def match_confidence(best: float, runner_up: float, *, floor: float, good: float, margin_full: float) -> float:
    """best / runner_up: similarity scores. `floor` scores as 0 and `good` as 1; a lead over the
    runner-up of `margin_full` or more counts fully."""
    quality = clamp01((best - floor) / (good - floor))
    lead = clamp01((best - runner_up) / margin_full)
    return round(0.5 * quality + 0.5 * lead, 3)


def read(value, confidence: float, **extra) -> dict:
    """The shape of every read sent to the app."""
    confidence = round(float(confidence), 3)
    return {"value": value, "confidence": confidence, "certain": value is not None and confidence >= THRESHOLD, **extra}
