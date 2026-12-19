"""Extract a clean closed outline from a cloud of points.

Scanned or traced outlines often come as an unordered or badly ordered set of
points, with small gaps. Instead of trying to chain them, we:

1. rasterise the points onto a grid,
2. close the small gaps (dilation) and fill the enclosed region,
3. take the boundary of that region with a marching-squares contour.

The result is an ordered, closed polyline that follows the true outline.
The same approach will serve for outlines extracted from photos.
"""

from __future__ import annotations

import contourpy
import numpy as np
from scipy import ndimage


def closed_outline(
    points,
    grid: int = 768,
    dilate: int = 3,
    sigma: float = 1.8,
    pad: float = 0.05,
) -> np.ndarray:
    """Return the outer boundary enclosed by `points` as an array of shape (K, 2).

    Coordinates are in [0, 1]^2 with the y axis pointing down (canvas order).
    """
    pts = np.asarray(points, dtype=float)
    if pts.ndim != 2 or pts.shape[1] != 2 or len(pts) < 3:
        raise ValueError("At least 3 (x, y) points are required.")

    mn, mx = pts.min(axis=0), pts.max(axis=0)
    size = float(np.max(mx - mn))
    if size <= 0:
        raise ValueError("The outline is empty.")

    # Uniform scaling into the grid, with a margin so the outline never touches the border.
    scaled = pad + (pts - mn) / size * (1.0 - 2.0 * pad)
    ij = np.clip(np.round(scaled * (grid - 1)).astype(int), 0, grid - 1)

    mask = np.zeros((grid, grid), dtype=bool)
    mask[ij[:, 1], ij[:, 0]] = True  # mask[row = y, col = x]
    mask = ndimage.binary_dilation(mask, iterations=dilate)
    mask = ndimage.binary_fill_holes(mask)

    field = ndimage.gaussian_filter(mask.astype(float), sigma)
    axis = np.linspace(0.0, 1.0, grid)
    lines = contourpy.contour_generator(axis, axis, field).lines(0.5)
    if not lines:
        raise ValueError("No closed outline could be extracted.")

    return np.asarray(max(lines, key=len), dtype=float)
