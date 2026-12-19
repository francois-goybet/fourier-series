/**
 * Interactive figures of the Demonstration page:
 *   1. e^{2 i pi n t} as a rotating unit vector,
 *   2. a closed curve through points, as a periodic cubic spline,
 *   3. decay of the Fourier coefficients |c_n|.
 */

const TAU = Math.PI * 2;
const $ = (selector) => document.querySelector(selector);

function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Size a canvas for high-DPI screens and return its 2D context and CSS size. */
function prepareCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

/** Redraw whenever the canvas changes size (responsive layout). */
function onResize(canvas, draw) {
  new ResizeObserver(() => draw()).observe(canvas);
}

function drawArrow(ctx, x0, y0, x1, y1, color) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  const angle = Math.atan2(y1 - y0, x1 - x0);
  const head = 9;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - head * Math.cos(angle - 0.4), y1 - head * Math.sin(angle - 0.4));
  ctx.lineTo(x1 - head * Math.cos(angle + 0.4), y1 - head * Math.sin(angle + 0.4));
  ctx.closePath();
  ctx.fill();
}

/* ==========================================================================
   1. Why does exp(2 i pi n t) describe a circle?
   ========================================================================== */

function setupEuler() {
  const canvas = $("#euler-canvas");
  const nInput = $("#euler-n");
  const tInput = $("#euler-t");
  const playButton = $("#euler-play");
  const readout = $("#euler-readout");
  let time = 0.2;
  let raf = null;
  let last = null;

  function draw() {
    const { ctx, w, h } = prepareCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const cy = h / 2;
    const radius = Math.min(w, h) * 0.36;
    const n = Number(nInput.value);

    ctx.strokeStyle = cssColor("--grid");
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, cy); ctx.lineTo(w, cy);
    ctx.moveTo(cx, 0); ctx.lineTo(cx, h);
    ctx.stroke();

    ctx.strokeStyle = cssColor("--circle");
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, TAU);
    ctx.stroke();

    // Trace of the tip from t = 0 up to the current time
    const steps = Math.max(2, Math.round(time * 800));
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const s = (time * i) / steps;
      const a = TAU * n * s;
      const px = cx + radius * Math.cos(a);
      const py = cy - radius * Math.sin(a); // y axis pointing up, as in mathematics
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = cssColor("--accent");
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.stroke();

    // Current vector e^{2 i pi n t}
    const angle = TAU * n * time;
    const tipX = cx + radius * Math.cos(angle);
    const tipY = cy - radius * Math.sin(angle);
    drawArrow(ctx, cx, cy, tipX, tipY, cssColor("--arm"));
    ctx.beginPath();
    ctx.arc(tipX, tipY, 4, 0, TAU);
    ctx.fillStyle = cssColor("--accent");
    ctx.fill();

    const theta = angle.toFixed(3);
    katex.render(
      String.raw`e^{2i\pi \cdot ${n} \cdot ${time.toFixed(3)}} = \cos(${theta}) + i\,\sin(${theta})` +
        String.raw` = ${Math.cos(angle).toFixed(3)} ${Math.sin(angle) >= 0 ? "+" : "-"} ${Math.abs(Math.sin(angle)).toFixed(3)}\,i`,
      readout,
      { displayMode: true, throwOnError: false }
    );
  }

  function tick(now) {
    if (last !== null) {
      time += ((now - last) / 1000) * 0.15;
      if (time >= 1) time -= 1;
      tInput.value = time;
      draw();
    }
    last = now;
    raf = requestAnimationFrame(tick);
  }

  playButton.addEventListener("click", () => {
    if (raf) {
      cancelAnimationFrame(raf);
      raf = null;
      last = null;
      playButton.textContent = "▶";
    } else {
      raf = requestAnimationFrame(tick);
      playButton.textContent = "❚❚";
    }
  });
  tInput.addEventListener("input", () => {
    time = Number(tInput.value);
    draw();
  });
  nInput.addEventListener("input", () => {
    $("#euler-n-out").textContent = nInput.value;
    draw();
  });

  onResize(canvas, draw);
  draw();
}

/* ==========================================================================
   2. A drawing as a function: points and periodic cubic spline
   ========================================================================== */

/**
 * Same normalisation as the backend: scale the bounding box so its largest
 * side is 1 and centre it in the unit square.
 */
function fitToUnitSquare(points) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs);
  const minY = Math.min(...ys), maxY = Math.max(...ys);
  const size = Math.max(maxX - minX, maxY - minY);
  const marginX = (1 - (maxX - minX) / size) / 2;
  const marginY = (1 - (maxY - minY) / size) / 2;
  return points.map(([x, y]) => [(x - minX) / size + marginX, (y - minY) / size + marginY]);
}

function setupSpline() {
  const canvas = $("#spline-canvas");
  const status = $("#spline-status");
  const clearButton = $("#spline-clear");
  let points = []; // clicked positions in [0, 1]^2, canvas orientation
  let curve = null; // spline samples in the same frame as fitToUnitSquare(points)
  let timer = null;

  function draw() {
    const { ctx, w, h } = prepareCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = cssColor("--grid");
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

    const mapped = points.length ? fitToUnitSquare(points) : [];

    // Straight polygon through the points (what the spline is compared against)
    if (mapped.length >= 3) {
      ctx.beginPath();
      mapped.forEach(([x, y], i) => {
        const px = x * w, py = y * h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = cssColor("--circle");
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Periodic cubic spline
    if (curve) {
      ctx.beginPath();
      curve.forEach(([x, y], i) => {
        const px = x * w, py = y * h;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.strokeStyle = cssColor("--accent");
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // The points themselves
    for (const [x, y] of mapped) {
      ctx.beginPath();
      ctx.arc(x * w, y * h, 4.5, 0, TAU);
      ctx.fillStyle = cssColor("--text");
      ctx.fill();
    }
  }

  async function refresh() {
    if (points.length < 3) {
      curve = null;
      setStatus("Click at least 3 points.");
      draw();
      return;
    }
    try {
      const response = await fetch("/api/fourier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points, samples: 512, terms: 1 }),
      });
      if (!response.ok) throw new Error("the spline could not be computed");
      const data = await response.json();
      curve = data.points;
      setStatus(`Periodic cubic spline through ${points.length} points.`);
    } catch (error) {
      curve = null;
      setStatus(`Error: ${error.message}`, "error");
    }
    draw();
  }

  function setStatus(message, kind = "") {
    status.textContent = message;
    status.className = `status ${kind}`.trim();
  }

  canvas.addEventListener("pointerdown", (event) => {
    const rect = canvas.getBoundingClientRect();
    points.push([
      Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)),
    ]);
    clearTimeout(timer);
    timer = setTimeout(refresh, 150);
    draw();
  });
  canvas.style.touchAction = "none";

  clearButton.addEventListener("click", () => {
    points = [];
    curve = null;
    setStatus("Click at least 3 points.");
    draw();
  });

  onResize(canvas, draw);
  setStatus("Click at least 3 points.");
  draw();
}

/* ==========================================================================
   3. Why the coefficients decay
   ========================================================================== */

async function setupDecay() {
  const canvas = $("#decay-canvas");
  const select = $("#decay-example");
  const status = $("#decay-status");
  const cache = {};

  async function coefficientsOf(id) {
    if (!cache[id]) {
      const response = await fetch(`/api/examples/${encodeURIComponent(id)}`);
      if (!response.ok) throw new Error(`could not load "${id}"`);
      cache[id] = (await response.json()).coefficients;
    }
    return cache[id];
  }

  async function draw() {
    const { ctx, w, h } = prepareCanvas(canvas);
    ctx.clearRect(0, 0, w, h);
    let coefficients;
    try {
      coefficients = await coefficientsOf(select.value);
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message;
      status.className = "status error";
      return;
    }

    const range = 30;
    const amplitude = new Map(coefficients.map((c) => [c.n, c.amp]));
    const values = [];
    for (let n = -range; n <= range; n++) values.push({ n, amp: amplitude.get(n) ?? 0 });
    const maxAmp = Math.max(...values.map((v) => v.amp), 1e-9);

    const padL = 44, padR = 12, padT = 16, padB = 34;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const barW = plotW / values.length;

    // Axes
    ctx.strokeStyle = cssColor("--grid");
    ctx.beginPath();
    ctx.moveTo(padL, padT); ctx.lineTo(padL, padT + plotH); ctx.lineTo(padL + plotW, padT + plotH);
    ctx.stroke();

    ctx.fillStyle = cssColor("--muted");
    ctx.font = "12px Inter, system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (const f of [0, 0.5, 1]) {
      const y = padT + plotH * (1 - f);
      ctx.fillText((maxAmp * f).toFixed(2), padL - 6, y);
    }

    values.forEach(({ n, amp }, i) => {
      const barH = (amp / maxAmp) * plotH;
      ctx.fillStyle = n === 0 ? cssColor("--arm") : cssColor("--accent");
      ctx.globalAlpha = 0.85;
      ctx.fillRect(padL + i * barW + 1, padT + plotH - barH, Math.max(1, barW - 2), barH);
    });
    ctx.globalAlpha = 1;

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let n = -range; n <= range; n += 10) {
      const x = padL + (n + range + 0.5) * barW;
      ctx.fillText(String(n), x, padT + plotH + 8);
    }
    ctx.fillText("n", padL + plotW, padT + plotH + 8);
  }

  select.addEventListener("change", draw);
  onResize(canvas, draw);
  draw();
}

/* ==========================================================================
   Entry point
   ========================================================================== */

export function initDemonstration() {
  // Render the \[ ... \] and \( ... \) formulas written in the HTML.
  if (window.renderMathInElement) {
    renderMathInElement($("#view-demonstration"), {
      delimiters: [
        { left: "\\[", right: "\\]", display: true },
        { left: "\\(", right: "\\)", display: false },
      ],
      throwOnError: false,
    });
  }
  setupEuler();
  setupSpline();
  setupDecay();
}
