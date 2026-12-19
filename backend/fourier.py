"""Fourier series of a closed planar curve (pure NumPy / SciPy).

A closed curve is written as a complex function of a parameter t in [0, 1):

    z(t) = x(t) + i * y(t),        z(t + 1) = z(t)

Its Fourier coefficients are

    c_n = integral_0^1  z(t) * exp(-2 i pi n t) dt,

and the curve is recovered by summing rotating circles:

    z(t) ~ sum_n  c_n * exp(2 i pi n t).

The integrals are estimated from M equally spaced samples with an FFT.
"""

from __future__ import annotations

import numpy as np
from scipy.interpolate import CubicSpline


def as_points(points) -> np.ndarray:
    """Validate a list of (x, y) pairs and return it as an array of shape (M, 2)."""
    pts = np.asarray(points, dtype=float)
    if pts.ndim != 2 or pts.shape[1] != 2:
        raise ValueError("Points must be (x, y) pairs.")
    if len(pts) < 3:
        raise ValueError("At least 3 points are required.")
    if not np.all(np.isfinite(pts)):
        raise ValueError("Coordinates must be finite numbers.")
    return pts


def normalize(points) -> np.ndarray:
    """Fit a drawing into the unit square [0, 1]^2, keeping its proportions."""
    pts = as_points(points)
    mn, mx = pts.min(axis=0), pts.max(axis=0)
    size = float(np.max(mx - mn))
    if size <= 0:
        raise ValueError("The drawing is empty or a single point.")
    scaled = (pts - mn) / size
    margin = (1.0 - (mx - mn) / size) / 2.0
    return scaled + margin


def resample_closed(points, samples: int) -> tuple[np.ndarray, np.ndarray]:
    """Resample a closed polygon at `samples` points equally spaced in arc length.

    The polygon is closed (last segment goes back to the first point) and
    interpolated by a periodic cubic spline parameterised by arc length s.
    Returns x and y sampled at s_k = k * L / samples, so that the curve
    is parameterised by t = k / samples.
    """
    pts = as_points(points)

    # Drop consecutive duplicates, which would make the spline ill-defined.
    keep = np.ones(len(pts), dtype=bool)
    keep[1:] = np.linalg.norm(np.diff(pts, axis=0), axis=1) > 1e-12
    pts = pts[keep]
    if len(pts) > 1 and np.allclose(pts[0], pts[-1]):
        pts = pts[:-1]  # the closing segment is added below
    if len(pts) < 3:
        raise ValueError("At least 3 distinct points are required.")

    closed = np.vstack([pts, pts[:1]])
    seg = np.linalg.norm(np.diff(closed, axis=0), axis=1)
    s = np.concatenate([[0.0], np.cumsum(seg)])
    length = s[-1]

    spline_x = CubicSpline(s, closed[:, 0], bc_type="periodic")
    spline_y = CubicSpline(s, closed[:, 1], bc_type="periodic")

    s_new = np.arange(samples) / samples * length
    return spline_x(s_new), spline_y(s_new)


def fourier_coefficients(z: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Discrete Fourier coefficients of M samples z_k = z(k / M).

    c_n = (1/M) * sum_k z_k * exp(-2 i pi n k / M).
    Returns the frequencies n (integers, from -M/2 to M/2 - 1) and the c_n.
    """
    m = len(z)
    c = np.fft.fft(z) / m  # entry k holds c_n for n = k (modulo M)
    n = np.fft.fftfreq(m, d=1.0 / m).round().astype(int)
    return n, c


def compute_fourier(points, samples: int = 1024, terms: int = 200) -> dict:
    """Decompose a closed contour into rotating circles.

    Returns the smoothed contour (`samples` points) and the `terms` coefficients
    of largest modulus, sorted by decreasing modulus.

    Sorting by modulus is optimal: by Parseval's identity the squared error of
    any truncation is the sum of the discarded |c_n|^2, so keeping the largest
    ones minimises it.
    """
    x, y = resample_closed(points, samples)
    z = x + 1j * y

    n, c = fourier_coefficients(z)
    order = np.argsort(-np.abs(c))[: min(terms, len(c))]

    coefficients = [
        {
            "n": int(n[k]),
            "re": round(float(c[k].real), 6),
            "im": round(float(c[k].imag), 6),
            "amp": round(float(abs(c[k])), 6),
        }
        for k in order
    ]

    contour = np.column_stack([x, y]).round(6).tolist()
    return {"points": contour, "coefficients": coefficients}
