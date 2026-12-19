# Fourier Series: Drawing with Circles

A website that decomposes an outline into rotating circles (Fourier series)
and animates the reconstruction. All calculations run in Python; the
animations run in the browser.

## Pages

- **Gallery**: examples (map of France, Nike swoosh) with animations, the general
  formulas, and the complete truncated series with every term.
- **Draw**: trace your own outline, then watch it be rebuilt from circles.
- **Demonstration**: the mathematics behind the site, in three parts:
  1. why `exp(2iπnt)` is a rotating circle,
  2. a drawing as a function: points and periodic cubic splines,
  3. why the Fourier coefficients work (orthogonality, Parseval, decay).
- **Image** (planned): extract an outline from a photo.

## Project layout

```
backend/
  fourier.py     Fourier coefficients, spline resampling (NumPy / SciPy)
  contour.py     outline extraction from a cloud of points (raster + contour)
  examples.py    gallery examples (CSV in data/)
  precompute.py  builds the examples once and stores them in data/precomputed/
  app.py         FastAPI application and static website
web/
  index.html     single page, routed with #/gallery, #/draw, #/demonstration, #/image
  css/style.css
  js/app.js            gallery, drawing, routing
  js/epicycles.js      rotating-circle animation on canvas
  js/formulas.js       LaTeX builders for the series
  js/demonstration.js  interactive figures of the Demonstration page
data/
  *.csv          raw points of the examples
  precomputed/   stored outlines and coefficients (generated)
```

## API

| Method | Route | Purpose |
|---|---|---|
| GET | `/api/examples` | list of examples |
| GET | `/api/examples/{id}?terms=200` | stored outline and largest coefficients |
| POST | `/api/fourier` | `{"points": [[x, y], ...], "samples": 1024, "terms": 200}` for a freehand drawing |

## Run locally

```bash
pip install -r requirements.txt
python -m backend.precompute      # only needed when the examples change
uvicorn backend.app:app --reload
```

Then open http://127.0.0.1:8000.

## Deploy

The repository includes a `Dockerfile` and a `render.yaml` (Render Blueprint).
Any host that runs Docker works: connect the repository, and the service
listens on `$PORT`.

```bash
docker build -t fourier-series .
docker run -p 8000:8000 fourier-series
```
