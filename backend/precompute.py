"""Build every example once and store it in data/precomputed/.

Run from the project root:

    python -m backend.precompute
"""

from __future__ import annotations

from .examples import EXAMPLES


def main() -> None:
    for example in EXAMPLES.values():
        payload = example.build()
        example.save(payload)
        coefs = payload["coefficients"]
        print(
            f"{example.id}: {len(payload['points'])} outline points, "
            f"{len(coefs)} coefficients stored -> {example.precomputed_path}"
        )


if __name__ == "__main__":
    main()
