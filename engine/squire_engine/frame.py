"""One captured frame: the cropped regions of the game window, rescaled to the 1440p reference.

The app sends each capture area (layout.CAPTURE) as raw RGBA pixels at whatever size it captured them.
Readers never see the original resolution: every region is resized here so the window would be
REF_H (1440) pixels tall, and readers work in reference pixels. Tests build frames from full
screenshots with `Frame.from_screenshot`, which crops the same regions the app does.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .layout import CAPTURE, PANEL_SHIFT, REF_H, REGIONS, TOCKERS_ONLY, Rect, is_supported_aspect, spot_key


@dataclass
class Region:
    """A region's pixels (BGR, reference scale) and where it sits in the window."""

    name: str
    image: np.ndarray
    rect: Rect
    window_w: float  # the window's width in reference pixels (16:9 -> 2560)

    def local(self, x: float, y: float) -> tuple[float, float]:
        """Window fractions -> pixel coordinates inside this region's image."""
        return (x - self.rect.x) * self.window_w, (y - self.rect.y) * REF_H

    def to_window(self, px_x: float, px_y: float) -> tuple[float, float]:
        """Pixel coordinates inside this region's image -> window fractions."""
        return self.rect.x + px_x / self.window_w, self.rect.y + px_y / REF_H


@dataclass
class Frame:
    width: int  # the game window's real size, in pixels
    height: int
    #: What the app sent: each capture area (layout.CAPTURE; the bottom panel's at every spot).
    captured: dict[str, Region]
    #: The readers' view: each region cut out of its capture area at the current mode's spot,
    #: with the layout.REGIONS rect, so readers work the same in every mode (use_mode).
    regions: dict[str, Region] = None  # type: ignore[assignment]
    mode: str = ""
    shift: int = 0  # the bottom panel's spot (layout.PANEL_SPOTS)

    def __post_init__(self) -> None:
        if self.regions is None:
            self.use_mode("tockers")

    def view(self, name: str, shift: int) -> Region | None:
        """Region `name` with the bottom panel at spot `shift`: its capture area there."""
        cap = self.captured.get(spot_key(name, shift))
        if cap is None:
            return None
        return Region(name, cap.image, REGIONS[name], cap.window_w)

    def use_mode(self, mode: str, shift: int | None = None) -> None:
        """Readers see `mode`'s regions, the bottom panel at `shift` (default: the mode's usual spot)."""
        self.mode = mode
        self.shift = PANEL_SHIFT[mode] if shift is None else shift
        views = {name: self.view(name, self.shift) for name in REGIONS}
        self.regions = {n: r for n, r in views.items() if r is not None and not (mode != "tockers" and n in TOCKERS_ONLY)}

    def brightness(self) -> float:
        """The brightest region's mean (0-255): near 0 only when every crop is black."""
        return max((float(r.image.mean()) for r in self.captured.values()), default=0.0)

    @property
    def aspect_supported(self) -> bool:
        return is_supported_aspect(self.width, self.height)

    @staticmethod
    def from_crops(width: int, height: int, crops: dict[str, np.ndarray], rgba: bool = True, mode: str = "tockers") -> "Frame":
        """Builds a frame from capture-area crops (layout.CAPTURE, any scale), name -> pixels."""
        window_w = width / height * REF_H
        captured: dict[str, Region] = {}
        for name, pixels in crops.items():
            rect = CAPTURE.get(name)
            if rect is None or pixels.size == 0:
                continue
            bgr = cv2.cvtColor(pixels, cv2.COLOR_RGBA2BGR) if rgba else pixels
            target = (max(1, round(rect.w * window_w)), max(1, round(rect.h * REF_H)))
            if (bgr.shape[1], bgr.shape[0]) != target:
                shrinking = target[0] < bgr.shape[1]
                bgr = cv2.resize(bgr, target, interpolation=cv2.INTER_AREA if shrinking else cv2.INTER_CUBIC)
            captured[name] = Region(name, bgr, rect, window_w)
        frame = Frame(width, height, captured, {})
        frame.use_mode(mode)
        return frame

    @staticmethod
    def from_screenshot(image: np.ndarray, mode: str = "tockers") -> "Frame":
        """Tests: crop every capture area out of a full BGR screenshot, like the app does live."""
        h, w = image.shape[:2]
        crops = {name: crop_rect(image, rect) for name, rect in CAPTURE.items()}
        return Frame.from_crops(w, h, crops, rgba=False, mode=mode)


def crop_rect(image: np.ndarray, rect: Rect) -> np.ndarray:
    """The pixels of a window-fraction rectangle (rounded outward to whole pixels)."""
    h, w = image.shape[:2]
    x0, y0 = int(np.floor(rect.x * w)), int(np.floor(rect.y * h))
    x1, y1 = int(np.ceil((rect.x + rect.w) * w)), int(np.ceil((rect.y + rect.h) * h))
    return image[max(0, y0) : min(h, y1), max(0, x0) : min(w, x1)]
