"""FastAPI application: JSON API and static website."""

from __future__ import annotations

from pathlib import Path

import io

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from .examples import EXAMPLES, MAX_TERMS
from .fourier import compute_fourier, normalize
from .image_outline import trace_all_lines, trace_auto, trace_shapes, trace_strokes

WEB_DIR = Path(__file__).resolve().parent.parent / "web"

app = FastAPI(title="Fourier Series Demo", version="0.3.0")

_cache: dict[str, dict] = {}


class DrawRequest(BaseModel):
    points: list[list[float]] = Field(min_length=3, max_length=5000)
    samples: int = Field(default=1024, ge=64, le=4096)
    terms: int = Field(default=200, ge=1, le=1000)


@app.get("/api/examples")
def list_examples() -> list[dict]:
    return [
        {"id": ex.id, "title": ex.title, "description": ex.description}
        for ex in EXAMPLES.values()
    ]


@app.get("/api/examples/{example_id}")
def get_example(
    example_id: str,
    terms: int = Query(default=MAX_TERMS, ge=1, le=MAX_TERMS),
) -> dict:
    """Stored outline and the `terms` largest Fourier coefficients of an example."""
    example = EXAMPLES.get(example_id)
    if example is None:
        raise HTTPException(status_code=404, detail="Unknown example.")
    if example_id not in _cache:
        _cache[example_id] = example.load()
    payload = _cache[example_id]
    return {**payload, "coefficients": payload["coefficients"][:terms]}


@app.post("/api/fourier")
def draw(req: DrawRequest) -> dict:
    """Outline and coefficients of a freehand drawing sent by the user."""
    try:
        pts = normalize(req.points)
        return compute_fourier(pts, samples=req.samples, terms=req.terms)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


MAX_UPLOAD_BYTES = 5 * 1024 * 1024


@app.post("/api/image")
async def trace_image(
    file: UploadFile = File(...),
    mode: str = Form("auto"),
    detail: str = Form("medium"),
) -> dict:
    """Trace an uploaded picture and decompose the resulting path.

    mode "auto" (default): solid shapes or thin strokes, chosen from the ink width;
    mode "strokes": thin black lines (outlined letters, sketches), one line per stroke;
    mode "shapes": the boundary of each filled area (solid letters, silhouettes);
    mode "lines": every edge (photos, paintings). The picture is processed in memory
    and not stored.
    """
    if mode not in ("auto", "strokes", "shapes", "lines"):
        raise HTTPException(status_code=422, detail="mode must be 'auto', 'strokes', 'shapes' or 'lines'.")
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="The picture must be 5 MB or smaller.")
    try:
        if mode == "auto":
            points = trace_auto(io.BytesIO(data))
        elif mode == "strokes":
            points = trace_strokes(io.BytesIO(data))
        elif mode == "shapes":
            points = trace_shapes(io.BytesIO(data))
        else:
            points = trace_all_lines(io.BytesIO(data), detail=detail)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except OSError as exc:  # PIL could not read the file
        raise HTTPException(status_code=422, detail="This file is not a supported image.") from exc
    result = compute_fourier(normalize(points), samples=2048, terms=MAX_TERMS)
    return {"title": "Your picture", **result}


@app.middleware("http")
async def no_cache_website(request: Request, call_next):
    """Always revalidate the website files, so edits show up on reload."""
    response = await call_next(request)
    if not request.url.path.startswith("/api"):
        response.headers["Cache-Control"] = "no-cache"
    return response


# Static website, mounted last so that the API routes take precedence.
app.mount("/", StaticFiles(directory=WEB_DIR, html=True), name="web")
