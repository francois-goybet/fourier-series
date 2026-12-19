"""Catalogue of the example drawings shown in the gallery.

Each example is built once by `python -m backend.precompute`, which stores its
outline and Fourier coefficients in data/precomputed/<id>.json. The API reads
those files, so changing the number of circles never triggers a computation.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import numpy as np

from .contour import closed_outline
from .fourier import compute_fourier, normalize

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
PRECOMPUTED_DIR = DATA_DIR / "precomputed"

SAMPLES = 1024  # points used for the FFT and the stored outline
MAX_TERMS = 200  # coefficients stored per example


def heart_points(samples: int = 512) -> np.ndarray:
    """Classic heart curve, in canvas orientation (y pointing down).

        x(t) = 16 sin^3 t
        y(t) = 13 cos t - 5 cos 2t - 2 cos 3t - cos 4t
    """
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    x = 16.0 * np.sin(t) ** 3
    y = 13.0 * np.cos(t) - 5.0 * np.cos(2 * t) - 2.0 * np.cos(3 * t) - np.cos(4 * t)
    return np.column_stack([x, -y])


def rose_points(samples: int = 512) -> np.ndarray:
    """Rose curve with 5 petals, r = cos 5t, in canvas orientation.

    For an odd number of petals the curve closes over t in [0, pi).
    """
    t = np.linspace(0.0, np.pi, samples, endpoint=False)
    r = np.cos(5 * t)
    return np.column_stack([r * np.cos(t), -r * np.sin(t)])


def lemniscate_points(samples: int = 512) -> np.ndarray:
    """Lemniscate of Bernoulli (the figure eight), in canvas orientation."""
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    denominator = 1.0 + np.sin(t) ** 2
    x = np.cos(t) / denominator
    y = np.sin(t) * np.cos(t) / denominator
    return np.column_stack([x, -y])


def star_points(samples: int = 512, branches: int = 5, inner: float = 0.45) -> np.ndarray:
    """Star with `branches` points, sampled evenly along its edges, in canvas orientation."""
    k = np.arange(2 * branches)
    angles = np.pi / 2 + k * np.pi / branches
    radii = np.where(k % 2 == 0, 1.0, inner)
    vertices = np.column_stack([radii * np.cos(angles), radii * np.sin(angles)])
    vertices = np.vstack([vertices, vertices[:1]])
    lengths = np.linalg.norm(np.diff(vertices, axis=0), axis=1)
    arc = np.concatenate([[0.0], np.cumsum(lengths)])
    along = np.linspace(0.0, arc[-1], samples, endpoint=False)
    x = np.interp(along, arc, vertices[:, 0])
    y = np.interp(along, arc, vertices[:, 1])
    return np.column_stack([x, -y])


def cardioid_points(samples: int = 512) -> np.ndarray:
    """Cardioid, r = 1 + cos t, in canvas orientation."""
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    r = 1.0 + np.cos(t)
    return np.column_stack([r * np.cos(t), -r * np.sin(t)])


def astroid_points(samples: int = 512) -> np.ndarray:
    """Astroid, x = cos^3 t, y = sin^3 t: four cusps, in canvas orientation."""
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    return np.column_stack([np.cos(t) ** 3, -(np.sin(t) ** 3)])


def lissajous_points(samples: int = 512) -> np.ndarray:
    """Lissajous curve with frequencies 3 and 2, x = sin 3t, y = cos 2t."""
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    return np.column_stack([np.sin(3 * t), -np.cos(2 * t)])


def trefoil_points(samples: int = 512) -> np.ndarray:
    """Trefoil knot seen flat: x = sin t + 2 sin 2t, y = cos t - 2 cos 2t."""
    t = np.linspace(0.0, 2.0 * np.pi, samples, endpoint=False)
    x = np.sin(t) + 2.0 * np.sin(2 * t)
    y = np.cos(t) - 2.0 * np.cos(2 * t)
    return np.column_stack([x, -y])


def butterfly_points(samples: int = 4096) -> np.ndarray:
    """Butterfly curve over t in [0, 12 pi], in canvas orientation.

    Its period is long and its detail is fine, hence the larger sample count.
    """
    t = np.linspace(0.0, 12.0 * np.pi, samples, endpoint=False)
    r = np.exp(np.cos(t)) - 2.0 * np.cos(4 * t) + np.sin((2 * t - np.pi) / 24) ** 5
    return np.column_stack([r * np.sin(t), -r * np.cos(t)])


@dataclass(frozen=True)
class Example:
    """A gallery example.

    `method` says how the outline is obtained from the points:
    - "raster":     unordered or badly ordered dense points (e.g. France),
                    rebuilt with `closed_outline`;
    - "polyline":   points already in drawing order (columns x, y, t sorted by t),
                    used as the closed outline directly (e.g. the Nike swoosh);
    - "parametric": points given by a formula (`generator`), already ordered.
    """

    id: str
    title: str
    description: str
    csv: Optional[Path] = None
    method: str = "raster"
    generator: Optional[Callable[[], np.ndarray]] = None
    samples: int = SAMPLES  # points of the stored outline, used by the FFT

    def load_points(self) -> np.ndarray:
        """Read the (x, y) points with the y axis pointing down, as on the canvas.

        The CSV uses a y axis pointing up, so the y values are mirrored.
        """
        if self.generator is not None:
            return self.generator()
        data = np.loadtxt(self.csv, delimiter=",", skiprows=1)
        if self.method == "polyline":
            data = data[np.argsort(data[:, 2])]  # sort by drawing parameter t
        pts = data[:, :2].copy()
        pts[:, 1] = -pts[:, 1]
        return pts

    def build(self) -> dict:
        """Compute the outline and the Fourier coefficients of this example."""
        points = self.load_points()
        outline = closed_outline(points) if self.method == "raster" else normalize(points)
        # (parametric and polyline outlines are used directly, only rescaled into the unit square)
        result = compute_fourier(outline, samples=self.samples, terms=MAX_TERMS)
        return {"id": self.id, "title": self.title, "description": self.description, **result}

    @property
    def precomputed_path(self) -> Path:
        return PRECOMPUTED_DIR / f"{self.id}.json"

    def load(self) -> dict:
        """Return the stored payload, computing and saving it on first use."""
        if self.precomputed_path.exists():
            return json.loads(self.precomputed_path.read_text(encoding="utf-8"))
        payload = self.build()
        self.save(payload)
        return payload

    def save(self, payload: dict) -> None:
        PRECOMPUTED_DIR.mkdir(parents=True, exist_ok=True)
        self.precomputed_path.write_text(json.dumps(payload), encoding="utf-8")


EXAMPLES: dict[str, Example] = {
    ex.id: ex
    for ex in [
        Example(
            id="france",
            title="Map of France",
            description="The outline of metropolitan France, traced from a dense set of points.",
            csv=DATA_DIR / "france.csv",
        ),
        Example(
            id="nike",
            title="Nike swoosh",
            description="The swoosh logo, traced from a few dozen points.",
            csv=DATA_DIR / "nike.csv",
            method="polyline",
        ),
        Example(
            id="heart",
            title="Heart",
            description="The classic parametric heart curve, a smooth closed shape "
            "whose Fourier coefficients decay quickly.",
            method="parametric",
            generator=heart_points,
        ),
        Example(
            id="rose",
            title="Rose curve",
            description="A five-petal rose, r = cos 5t: the circles line up with the petals.",
            method="parametric",
            generator=rose_points,
        ),
        Example(
            id="lemniscate",
            title="Lemniscate",
            description="The lemniscate of Bernoulli, a figure eight with few significant coefficients.",
            method="parametric",
            generator=lemniscate_points,
        ),
        Example(
            id="star",
            title="Five-pointed star",
            description="A star with sharp corners: the spline rounds them off, so the high "
            "frequencies decay more slowly than for the smooth shapes.",
            method="parametric",
            generator=star_points,
        ),
        Example(
            id="cardioid",
            title="Cardioid",
            description="A heart-like curve with a single cusp, r = 1 + cos t.",
            method="parametric",
            generator=cardioid_points,
        ),
        Example(
            id="astroid",
            title="Astroid",
            description="A four-cusped star with curved sides, x = cos³t, y = sin³t.",
            method="parametric",
            generator=astroid_points,
        ),
        Example(
            id="lissajous",
            title="Lissajous 3:2",
            description="A knot-like curve traced by two oscillations with frequencies 3 and 2.",
            method="parametric",
            generator=lissajous_points,
        ),
        Example(
            id="trefoil",
            title="Trefoil knot",
            description="The trefoil knot seen as a flat curve, with three loops.",
            method="parametric",
            generator=trefoil_points,
        ),
        Example(
            id="butterfly",
            title="Butterfly curve",
            description="The butterfly curve, a symmetric shape with two wings and a long period.",
            method="parametric",
            generator=butterfly_points,
            samples=4096,
        ),
    ]
}
