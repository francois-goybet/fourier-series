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
    ]
}
