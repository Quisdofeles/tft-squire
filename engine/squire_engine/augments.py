"""Augments: not built yet.

The chosen augments stack in a column just left of the board (the "?" icon in the 1-5 fixture is
one; 3-5 by the end of a game). Their exact slots and size need screenshots with augments picked,
so this reader only says it's waiting. The icon matching itself is ready (icons.IconLibrary): once
the slots are measured, augments are matched against the app's assets/set-19/augments icons.
"""

from __future__ import annotations

from .frame import Frame


def read_augments(frame: Frame) -> dict:
    return {"status": "not-built", "reason": "Needs screenshots with augments picked", "augments": []}
