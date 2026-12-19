"""Extract drawing lines from a photo or painting by edge detection.

Two uses:

- `trace_all_lines`: every edge of the picture, joined into ONE closed path.
  The Fourier series needs a single curve, so the strokes are chained together
  (the joins are straight segments).

  1. upscale and grayscale, then Gaussian smoothing;
  2. gradient magnitude (Sobel): strong where brightness changes sharply;
  3. keep the strongest edges (quantile threshold), drop small specks;
  4. skeletonise: each edge becomes a one-pixel line;
  5. chain all skeleton pixels into one path (greedy edge matching).

- `trace_strokes`: for thin black lines on white (an outlined letter, a sketch): the
  centre line of each stroke, skeletonised and chained. One line per stroke.

- `trace_shapes`: for filled shapes (a letter, a silhouette): the boundary of each dark
  area, one closed line per shape, chained together. This avoids tracing both sides
  of a thick stroke.

- `outline_from_image`: the single closed contour of one region (kept for reference).

Coordinates are in pixels as (x = column, y = row), y pointing down, like the canvas.
"""

from __future__ import annotations

from pathlib import Path

import contourpy
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree
from skan import Skeleton, summarize
from skimage.filters import threshold_otsu
from skimage.morphology import remove_small_objects, skeletonize


def load_gray(path: Path) -> np.ndarray:
    """Grayscale image as floats in [0, 1]."""
    return np.asarray(Image.open(path).convert("L"), dtype=float) / 255.0


def edge_strength(gray: np.ndarray, sigma: float) -> np.ndarray:
    """Gradient magnitude of the smoothed image."""
    smoothed = ndimage.gaussian_filter(gray, sigma)
    return np.hypot(ndimage.sobel(smoothed, 0), ndimage.sobel(smoothed, 1))


def region_at(gray: np.ndarray, seed: tuple[int, int], quantile: float, sigma: float) -> np.ndarray:
    """Boolean mask of the region enclosed by the strongest edges, around `seed` (row, col)."""
    strength = edge_strength(gray, sigma)
    edges = strength > np.quantile(strength, quantile)
    edges = ndimage.binary_closing(edges, iterations=2)
    filled = ndimage.binary_fill_holes(edges)
    labels, _ = ndimage.label(filled)
    label = labels[seed]
    if label == 0:
        raise ValueError(f"No enclosed region found at seed {seed}; adjust quantile or seed.")
    return labels == label


def boundary(region: np.ndarray, sigma: float = 1.0) -> np.ndarray:
    """Outer boundary of a mask, as an array of (x, y) pixel positions, closed."""
    field = ndimage.gaussian_filter(region.astype(float), sigma)
    rows, cols = region.shape
    lines = contourpy.contour_generator(
        np.arange(cols, dtype=float), np.arange(rows, dtype=float), field
    ).lines(0.5)
    if not lines:
        raise ValueError("The region has no boundary.")
    return np.asarray(max(lines, key=len), dtype=float)


def outline_from_image(
    path: Path,
    seed: tuple[int, int],
    quantile: float = 0.93,
    sigma: float = 1.5,
) -> np.ndarray:
    """Closed outline (x, y) in pixels of the region around `seed` in the image at `path`."""
    gray = load_gray(path)
    return boundary(region_at(gray, seed, quantile, sigma))


def edge_pixels(
    source,
    scale: int = 3,
    sigma: float = 1.2,
    quantile: float = 0.88,
    min_size: int = 30,
    max_side: int = 300,
) -> np.ndarray:
    """One-pixel-wide edge lines of the image, as (x, y) positions in the upscaled image.

    `source` is a path or a file-like object. Large pictures are reduced to
    `max_side` pixels first, to keep the processing fast.
    """
    img = Image.open(source).convert("L")
    img.thumbnail((max_side, max_side))
    img = img.resize((img.width * scale, img.height * scale), Image.BICUBIC)
    gray = np.asarray(img, dtype=float) / 255.0
    smoothed = ndimage.gaussian_filter(gray, sigma * scale)
    strength = np.hypot(ndimage.sobel(smoothed, 0), ndimage.sobel(smoothed, 1))
    edges = strength > np.quantile(strength, quantile)
    edges = remove_small_objects(edges, min_size=min_size)
    rows, cols = np.nonzero(skeletonize(edges))
    return np.column_stack([cols, rows]).astype(float)


def chain_points(points: np.ndarray, k: int = 8) -> np.ndarray:
    """Order scattered points into one path, greedily linking the closest pairs first.

    Pairs are added shortest-first while each point keeps at most two links and no
    loop closes early. Remaining fragments are then joined by their nearest free
    endpoints. Returns the indices of `points` in path order.
    """
    n = len(points)
    tree = cKDTree(points)
    dist, idx = tree.query(points, k=min(k + 1, n))
    candidates = sorted(
        (d, i, j) for i in range(n) for d, j in zip(dist[i, 1:], idx[i, 1:]) if i < j
    )

    parent = list(range(n))
    degree = np.zeros(n, dtype=int)
    adjacent: list[list[int]] = [[] for _ in range(n)]

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    def link(a: int, b: int) -> None:
        parent[find(a)] = find(b)
        degree[a] += 1
        degree[b] += 1
        adjacent[a].append(b)
        adjacent[b].append(a)

    for _, i, j in candidates:
        if degree[i] < 2 and degree[j] < 2 and find(i) != find(j):
            link(i, j)

    # Join the remaining fragments by their nearest free endpoints.
    while True:
        ends = np.array([i for i in range(n) if degree[i] < 2])
        roots = np.array([find(i) for i in ends])
        if len(set(roots.tolist())) <= 1:
            break
        end_tree = cKDTree(points[ends])
        best = None
        for a_pos in range(len(ends)):
            d, j_pos = end_tree.query(points[ends[a_pos]], k=min(len(ends), 12))
            for dd, jj in zip(np.atleast_1d(d), np.atleast_1d(j_pos)):
                if roots[jj] != roots[a_pos]:
                    best = (dd, ends[a_pos], ends[jj])
                    break
            if best:
                break
        _, a, b = best
        link(a, b)

    start = next(i for i in range(n) if degree[i] < 2)
    order = [start]
    previous, current = -1, start
    while True:
        following = [x for x in adjacent[current] if x != previous]
        if not following:
            break
        previous, current = current, following[0]
        order.append(current)
    return np.array(order)


EDGE_QUANTILES = {"low": 0.93, "medium": 0.88, "high": 0.82}


def trace_all_lines(source, detail: str = "medium") -> np.ndarray:
    """All edges of the image as one path of (x, y) positions.

    `detail` is "low", "medium" or "high": higher detail keeps more weak edges.
    """
    if detail not in EDGE_QUANTILES:
        raise ValueError("detail must be 'low', 'medium' or 'high'.")
    points = edge_pixels(source, quantile=EDGE_QUANTILES[detail])
    if len(points) < 3:
        raise ValueError("No edges found in this picture. Try a more detailed one.")
    return points[chain_points(points)]


def ink_mask(source, max_side: int = 300, scale: int = 3) -> np.ndarray:
    """Dark ink on light paper, as a boolean mask (inverted if the background is dark)."""
    img = Image.open(source).convert("L")
    img.thumbnail((max_side, max_side))
    img = img.resize((img.width * scale, img.height * scale), Image.BICUBIC)
    smoothed = ndimage.gaussian_filter(np.asarray(img, dtype=float) / 255.0, 2 * scale / 3)
    mask = smoothed < threshold_otsu(smoothed)
    if mask.mean() > 0.5:  # most of the picture is "ink": the background is the dark part
        mask = ~mask
    return remove_small_objects(mask, min_size=50)


def shape_loops(mask: np.ndarray, min_points: int = 8) -> list[np.ndarray]:
    """Boundaries of every filled region, as closed (x, y) loops."""
    field = ndimage.gaussian_filter(mask.astype(float), 1.0)
    rows, cols = mask.shape
    lines = contourpy.contour_generator(
        np.arange(cols, dtype=float), np.arange(rows, dtype=float), field
    ).lines(0.5)
    loops = []
    for line in lines:
        if len(line) < min_points:
            continue
        if np.allclose(line[0], line[-1]):
            line = line[:-1]
        loops.append(np.asarray(line, dtype=float))
    return loops


def chain_loops(loops: list[np.ndarray]) -> np.ndarray:
    """Join closed loops into one path: each loop is entered at the point nearest to where we are."""
    loops = sorted(loops, key=len, reverse=True)
    path = [loops[0]]
    position = loops[0][0]
    remaining = list(range(1, len(loops)))
    while remaining:
        best = None
        for idx in remaining:
            distances = np.linalg.norm(loops[idx] - position, axis=1)
            k = int(np.argmin(distances))
            if best is None or distances[k] < best[0]:
                best = (distances[k], idx, k)
        _, idx, k = best
        remaining.remove(idx)
        loop = np.roll(loops[idx], -k, axis=0)  # start the loop at its nearest point
        path.append(loop)
        position = loop[0]
    return np.vstack(path)


# Mean ink width, relative to the picture size: thin strokes are below it, solid shapes above.
# Measured: a thin outlined letter gives about 0.017, a solid logo about 0.09.
SHAPE_WIDTH_THRESHOLD = 0.04
# Share of the enclosed area that is not ink: a closed outline encloses most of its picture.
ENCLOSED_THRESHOLD = 0.3


def skeleton_segments(skeleton: np.ndarray) -> list[np.ndarray]:
    """Split a one-pixel skeleton into segments between junctions and endpoints.

    Each segment is an array of (x, y) positions.
    """
    graph = Skeleton(skeleton.astype(np.uint8), keep_images=False)
    summary = summarize(graph, separator="-")
    segments = []
    for i in range(len(summary)):
        coords = np.asarray(graph.path_coordinates(i))
        if len(coords) >= 2:
            segments.append(coords[:, ::-1].astype(float))  # (row, col) -> (x, y)
    return segments


def drop_spurs(segments: list[np.ndarray], max_length: float = 12.0, tolerance: float = 8.0) -> list[np.ndarray]:
    """Remove short side branches: a segment that is short and has one free end.

    Such spurs come from skeleton noise; each one would cost an extra connector.
    """
    if not segments:
        return segments
    points = np.array([p for seg in segments for p in (seg[0], seg[-1])])
    tree = cKDTree(points)
    kept = []
    for seg in segments:
        free_ends = 0
        for end in (seg[0], seg[-1]):
            # the segment's own two ends are always near it; any other end means it is connected
            if len(tree.query_ball_point(end, tolerance)) <= 2:
                free_ends += 1
        if not (len(seg) < max_length and free_ends >= 1):
            kept.append(seg)
    return kept


def euler_strokes(segments: list[np.ndarray], tolerance: float = 8.0) -> np.ndarray:
    """Walk every stroke once, joining the pieces with the shortest possible connectors.

    The strokes form a graph: segments are edges, their touching ends are nodes.
    An Euler path visits each edge exactly once; it exists once every node has an
    even degree. So we add connectors (straight lines) only where needed:
    first from each separate part to the main network (the nearest points), then
    between the remaining odd nodes (greedy, shortest first). Hierholzer's algorithm
    then gives the walk.
    """
    # 1. Cluster the segment ends into nodes.
    ends = np.array([p for seg in segments for p in (seg[0], seg[-1])])
    parent = list(range(len(ends)))

    def find(a: int) -> int:
        while parent[a] != a:
            parent[a] = parent[parent[a]]
            a = parent[a]
        return a

    for a, b in cKDTree(ends).query_pairs(tolerance):
        parent[find(a)] = find(b)
    roots = [find(i) for i in range(len(ends))]
    node_ids = {r: k for k, r in enumerate(dict.fromkeys(roots))}
    node_of = np.array([node_ids[r] for r in roots])
    node_pos = np.array([ends[node_of == k].mean(axis=0) for k in range(len(node_ids))])

    # 2. Edges: (start node, end node, polyline).
    edges = []
    for k, seg in enumerate(segments):
        edges.append((int(node_of[2 * k]), int(node_of[2 * k + 1]), seg))
    n_nodes = len(node_pos)

    def add_connector(u: int, v: int) -> None:
        line = np.array([node_pos[u], node_pos[v]])
        edges.append((u, v, line))

    # 3. Connect separate parts to the largest one.
    comp = list(range(n_nodes))

    def cfind(a: int) -> int:
        while comp[a] != a:
            comp[a] = comp[comp[a]]
            a = comp[a]
        return a

    for u, v, _ in edges:
        comp[cfind(u)] = cfind(v)
    groups: dict[int, list[int]] = {}
    for k in range(n_nodes):
        groups.setdefault(cfind(k), []).append(k)
    ordered = sorted(groups.values(), key=len, reverse=True)
    main_nodes = ordered[0]
    for part in ordered[1:]:
        best = min(
            ((np.linalg.norm(node_pos[u] - node_pos[v]), u, v) for u in part for v in main_nodes),
            key=lambda t: t[0],
        )
        add_connector(best[1], best[2])
        main_nodes = main_nodes + part

    # 4. Pair the odd-degree nodes greedily, nearest first.
    degree = np.zeros(n_nodes, dtype=int)
    for u, v, _ in edges:
        degree[u] += 1
        degree[v] += 1
    odd = [k for k in range(n_nodes) if degree[k] % 2 == 1]
    pairs = sorted(
        ((np.linalg.norm(node_pos[a] - node_pos[b]), a, b) for i, a in enumerate(odd) for b in odd[i + 1:]),
        key=lambda t: t[0],
    )
    matched: set[int] = set()
    for _, a, b in pairs:
        if a not in matched and b not in matched:
            matched.update((a, b))
            add_connector(a, b)

    # 5. Hierholzer: one walk over all edges.
    incident: list[list[int]] = [[] for _ in range(n_nodes)]
    for idx, (u, v, _) in enumerate(edges):
        incident[u].append(idx)
        if v != u:
            incident[v].append(idx)
    used = [False] * len(edges)
    stack: list[tuple[int, tuple[int, bool] | None]] = [(0, None)]
    circuit: list[tuple[int, bool]] = []
    while stack:
        node, arrived = stack[-1]
        while incident[node] and used[incident[node][-1]]:
            incident[node].pop()
        if incident[node]:
            idx = incident[node].pop()
            used[idx] = True
            u, v, _ = edges[idx]
            forward = u == node
            other = v if forward else u
            stack.append((other, (idx, forward)))
        else:
            stack.pop()
            if arrived is not None:
                circuit.append(arrived)
    circuit.reverse()

    pieces = []
    for idx, forward in circuit:
        line = edges[idx][2]
        pieces.append(line if forward else line[::-1])
    return np.vstack(pieces)


def strokes_from_mask(mask: np.ndarray) -> np.ndarray:
    """Centre line of every dark stroke, walked as one path (see `euler_strokes`)."""
    skeleton = skeletonize(mask)
    if skeleton.sum() < 3:
        raise ValueError("No strokes found in this picture. Try a higher contrast photo.")
    segments = drop_spurs(skeleton_segments(skeleton))
    if not segments:
        raise ValueError("No strokes found in this picture. Try a higher contrast photo.")
    return euler_strokes(segments)


def trace_strokes(source) -> np.ndarray:
    return strokes_from_mask(ink_mask(source))


def shapes_from_mask(mask: np.ndarray) -> np.ndarray:
    """One closed line per filled shape of the picture, chained into one path."""
    loops = shape_loops(mask)
    if not loops:
        raise ValueError("No filled shape found in this picture. Try a higher contrast photo.")
    return chain_loops(loops)


def trace_shapes(source) -> np.ndarray:
    return shapes_from_mask(ink_mask(source))


def trace_auto(source) -> np.ndarray:
    """Pick the tracing that fits the picture.

    - A network of borders (a map of regions): many separate enclosed areas, so every
      border is traced, as strokes.
    - Closed outlines (a map outline, a letter drawn as a loop): the ink encloses one
      region, so the outer edge of that region is traced. This avoids a line on each side.
    - Solid shapes (logos, silhouettes): the boundary of the dark area.
    - Open thin strokes (sketches): the centre line of each stroke.
    """
    mask = ink_mask(source)
    skeleton_length = int(skeletonize(mask).sum())
    if skeleton_length == 0:
        raise ValueError("No dark ink found in this picture. Try a higher contrast photo.")
    closed = ndimage.binary_closing(mask, structure=np.ones((3, 3)), iterations=3)
    filled = ndimage.binary_fill_holes(closed)
    enclosed = filled & ~mask
    enclosed_share = enclosed.sum() / max(filled.sum(), 1)
    relative_width = (mask.sum() / skeleton_length) / min(mask.shape)

    labels, count = ndimage.label(enclosed)
    sizes = ndimage.sum(enclosed, labels, range(1, count + 1)) if count else np.array([])
    large_regions = int((sizes > 0.01 * filled.sum()).sum()) if count else 0

    if large_regions >= 3:  # several areas: a map of regions, keep every border
        return strokes_from_mask(mask)
    if enclosed_share > ENCLOSED_THRESHOLD:
        return shapes_from_mask(filled)
    if relative_width > SHAPE_WIDTH_THRESHOLD:
        return shapes_from_mask(mask)
    return strokes_from_mask(mask)
