"""One captured frame: the cropped regions of the game window, rescaled to the 1440p reference.

The app sends each region (layout.REGIONS) as raw RGBA pixels at whatever size it captured them.
Readers never see the original resolution: every region is resized here so the window would be
REF_H (1440) pixels tall, and readers work in reference pixels. Tests build frames from full
screenshots with `Frame.from_screenshot`, which crops the same regions the app does.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from .layout import REF_H, REGIONS, Rect, is_supported_aspect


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
    regions: dict[str, Region]

    def brightness(self) -> float:
        """The brightest region's mean (0-255): near 0 only when every crop is black."""
        return max((float(r.image.mean()) for r in self.regions.values()), default=0.0)

    @property
    def aspect_supported(self) -> bool:
        return is_supported_aspect(self.width, self.height)

    @staticmethod
    def from_crops(width: int, height: int, crops: dict[str, np.ndarray], rgba: bool = True) -> "Frame":
        """Builds a frame from region crops (any scale). `crops` maps region name -> pixels."""
        window_w = width / height * REF_H
        regions: dict[str, Region] = {}
        for name, pixels in crops.items():
            rect = REGIONS.get(name)
            if rect is None or pixels.size == 0:
                continue
            bgr = cv2.cvtColor(pixels, cv2.COLOR_RGBA2BGR) if rgba else pixels
            target = (max(1, round(rect.w * window_w)), max(1, round(rect.h * REF_H)))
            if (bgr.shape[1], bgr.shape[0]) != target:
                shrinking = target[0] < bgr.shape[1]
                bgr = cv2.resize(bgr, target, interpolation=cv2.INTER_AREA if shrinking else cv2.INTER_CUBIC)
            regions[name] = Region(name, bgr, rect, window_w)
        return Frame(width, height, regions)

    @staticmethod
    def from_screenshot(image: np.ndarray) -> "Frame":
        """Tests: crop every region out of a full BGR screenshot, like the app does live."""
        h, w = image.shape[:2]
        crops = {name: crop_rect(image, rect) for name, rect in REGIONS.items()}
        return Frame.from_crops(w, h, crops, rgba=False)


def crop_rect(image: np.ndarray, rect: Rect) -> np.ndarray:
    """The pixels of a window-fraction rectangle (rounded outward to whole pixels)."""
    h, w = image.shape[:2]
    x0, y0 = int(np.floor(rect.x * w)), int(np.floor(rect.y * h))
    x1, y1 = int(np.ceil((rect.x + rect.w) * w)), int(np.ceil((rect.y + rect.h) * h))
    return image[max(0, y0) : min(h, y1), max(0, x0) : min(w, x1)]
