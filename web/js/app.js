import { mountPlayer } from "./player.js";
import { coefficientLatex, THEORY } from "./formulas.js";
import { initDemonstration } from "./demonstration.js";

/* ---------- Helpers ---------- */

const $ = (selector) => document.querySelector(selector);

/** JSON request helper: throws an Error with the server's message on failure. */
async function api(path, options) {
  const response = await fetch(path, options);
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
    } catch {
      /* non-JSON error body: keep the generic message */
    }
    throw new Error(message);
  }
  return response.json();
}

/** Render LaTeX into an element with KaTeX. */
function renderMath(element, latex, displayMode = true) {
  // maxExpand: long formulas need more macro expansions than the default.
  katex.render(latex, element, { displayMode, throwOnError: false, maxExpand: 100000 });
}

/** Set a status line with an optional style class (success / error). */
function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = `status ${kind}`.trim();
}

/** Run `fn` at most once per animation frame, with the latest argument. */
function frameThrottle(fn) {
  let pending = null;
  let lastArg;
  return (arg) => {
    lastArg = arg;
    if (pending !== null) return;
    pending = requestAnimationFrame(() => {
      pending = null;
      fn(lastArg);
    });
  };
}

/**
 * Formula panel: only the largest coefficients. The full series is not shown,
 * because it is too long to read.
 */
function renderDetails(container, coefficients, terms) {
  const heading = document.createElement("h3");
  heading.textContent = "Largest coefficients";
  const rows = coefficients.slice(0, Math.min(terms, 5)).map((c) => {
    const row = document.createElement("div");
    row.className = "math-row";
    renderMath(row, coefficientLatex(c), false);
    return row;
  });
  container.replaceChildren(heading, ...rows);
}

/* ---------- Routing ---------- */

const VIEWS = ["gallery", "draw", "demonstration", "image"];
let galleryLoaded = false;
let drawReady = false;
let demonstrationReady = false;
let imageReady = false;

function currentView() {
  const name = location.hash.replace(/^#\//, "");
  return VIEWS.includes(name) ? name : "gallery";
}

function route() {
  const name = currentView();
  for (const view of VIEWS) {
    $(`#view-${view}`).hidden = view !== name;
  }
  document.querySelectorAll("[data-route]").forEach((link) => {
    const active = link.dataset.route === name;
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  window.scrollTo({ top: 0, behavior: "instant" });

  if (name === "gallery" && !galleryLoaded) loadGallery();
  if (name === "draw" && !drawReady) initDraw();
  if (name === "image" && !imageReady) initImage();
  if (name === "demonstration" && !demonstrationReady) {
    demonstrationReady = true;
    initDemonstration();
  }
}

window.addEventListener("hashchange", route);

// In-page links (table of contents) scroll to a section without changing the route.
document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-scroll]");
  if (!link) return;
  event.preventDefault();
  document.getElementById(link.dataset.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" });
});

/* ---------- Gallery ---------- */

function renderTheory() {
  $("#theory").replaceChildren(
    ...THEORY.map((latex) => {
      const row = document.createElement("div");
      row.className = "math-row";
      renderMath(row, latex);
      return row;
    })
  );
}

function buildExampleCard(data) {
  const card = document.createElement("article");
  card.className = "card example";
  card.innerHTML = `
    <div class="example-head">
      <div>
        <h2></h2>
        <p class="muted description"></p>
      </div>
      <button class="btn expand" type="button" aria-expanded="false">Expand</button>
    </div>
    <div class="example-body">
      <div class="example-player"></div>
      <div class="example-details" hidden></div>
    </div>
  `;
  card.querySelector("h2").textContent = data.title;
  card.querySelector(".description").textContent = data.description;

  const detailsEl = card.querySelector(".example-details");
  const expandButton = card.querySelector(".expand");
  let expanded = false;
  let terms = 40;

  const refreshDetails = frameThrottle(() => {
    if (expanded) renderDetails(detailsEl, data.coefficients, terms);
  });

  mountPlayer(card.querySelector(".example-player"), {
    data,
    terms: Math.min(40, data.coefficients.length),
    onTermsChange: (count) => {
      terms = count;
      refreshDetails();
    },
  });

  expandButton.addEventListener("click", () => {
    expanded = !expanded;
    card.classList.toggle("expanded", expanded);
    detailsEl.hidden = !expanded;
    expandButton.textContent = expanded ? "Collapse" : "Expand";
    expandButton.setAttribute("aria-expanded", String(expanded));
    if (expanded) refreshDetails();
  });

  return card;
}

async function loadGallery() {
  galleryLoaded = true;
  const status = $("#gallery-status");
  renderTheory();

  try {
    const list = await api("/api/examples");
    const examples = await Promise.all(
      list.map((item) => api(`/api/examples/${encodeURIComponent(item.id)}`))
    );
    $("#gallery-grid").replaceChildren(...examples.map(buildExampleCard));
    setStatus(status, "");
  } catch (error) {
    galleryLoaded = false;
    setStatus(status, `Could not load the gallery: ${error.message}`, "error");
  }
}

/* ---------- Draw: freehand input and replay ---------- */

let strokes = []; // each stroke is an array of [x, y] normalised to [0, 1]
let isDrawing = false;
let drawCanvas;
let drawContext;
let replay = null; // the mounted player, or null

function redrawStrokes() {
  const rect = drawCanvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  drawCanvas.width = Math.max(1, Math.round(rect.width * dpr));
  drawCanvas.height = Math.max(1, Math.round(rect.height * dpr));
  const ctx = drawContext;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  ctx.strokeStyle = cssColor("--grid");
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    const p = (i / 4) * rect.width;
    ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, rect.height); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(rect.width, p); ctx.stroke();
  }

  ctx.strokeStyle = cssColor("--accent");
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const stroke of strokes) {
    if (stroke.length < 2) continue;
    ctx.beginPath();
    stroke.forEach(([x, y], i) => {
      const px = x * rect.width;
      const py = y * rect.height;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
}

function cssColor(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function pointerPosition(event) {
  const rect = drawCanvas.getBoundingClientRect();
  const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
  const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
  return [x, y];
}

function clearReplay() {
  if (replay) {
    replay.destroy();
    replay = null;
  }
  const placeholder = document.createElement("p");
  placeholder.className = "muted placeholder";
  placeholder.textContent = "Compute the decomposition to see the reconstruction here.";
  $("#draw-player").replaceChildren(placeholder);
  $("#draw-details").replaceChildren();
}

function clearDrawing() {
  strokes = [];
  redrawStrokes();
  clearReplay();
  setStatus($("#draw-status"), "");
}

async function computeDrawing() {
  const status = $("#draw-status");
  const points = strokes.flat();
  if (points.length < 3) {
    setStatus(status, "Draw a shape first.", "error");
    return;
  }

  const button = $("#btn-compute");
  button.disabled = true;
  setStatus(status, "Computing…");

  try {
    const data = await api("/api/fourier", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ points, samples: 1024, terms: 200 }),
    });
    showReplay(data);
    setStatus(status, "Decomposition computed.", "success");
  } catch (error) {
    setStatus(status, error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function showReplay(data) {
  if (replay) replay.destroy();
  const details = $("#draw-details");
  replay = mountPlayer($("#draw-player"), {
    data,
    terms: Math.min(30, data.coefficients.length),
    onTermsChange: (count) => renderDetails(details, data.coefficients, count),
  });
}

function initDraw() {
  drawReady = true;
  drawCanvas = $("#draw-canvas");
  drawContext = drawCanvas.getContext("2d");

  drawCanvas.style.touchAction = "none"; // avoid page scrolling while drawing with a finger
  drawCanvas.addEventListener("pointerdown", (event) => {
    try {
      drawCanvas.setPointerCapture(event.pointerId); // keeps the stroke alive outside the canvas
    } catch {
      /* no active pointer (e.g. synthetic event): drawing still works without capture */
    }
    isDrawing = true;
    strokes.push([pointerPosition(event)]);
    redrawStrokes();
  });
  drawCanvas.addEventListener("pointermove", (event) => {
    if (!isDrawing) return;
    strokes[strokes.length - 1].push(pointerPosition(event));
    redrawStrokes();
  });
  const endStroke = () => {
    isDrawing = false;
  };
  drawCanvas.addEventListener("pointerup", endStroke);
  drawCanvas.addEventListener("pointercancel", endStroke);

  new ResizeObserver(() => redrawStrokes()).observe(drawCanvas);

  $("#btn-clear").addEventListener("click", clearDrawing);
  $("#btn-compute").addEventListener("click", computeDrawing);

  clearReplay();
  redrawStrokes();
}

/* ---------- Image: upload and trace ---------- */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
let imageFile = null;
let imagePlayer = null;
let previewUrl = null;

function setImageFile(file) {
  const status = $("#image-status");
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setStatus(status, "Please choose a picture (PNG, JPEG or WebP).", "error");
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    setStatus(status, "The picture must be 5 MB or smaller.", "error");
    return;
  }
  imageFile = file;
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = URL.createObjectURL(file);
  const preview = $("#image-preview");
  preview.src = previewUrl;
  preview.hidden = false;
  $("#image-drop-text").hidden = true;
  $("#btn-trace").disabled = false;
  setStatus(status, `${file.name} selected.`);
}

async function traceImage() {
  const status = $("#image-status");
  const button = $("#btn-trace");
  if (!imageFile) return;

  button.disabled = true;
  setStatus(status, "Tracing the edges… this can take a few seconds.");
  const form = new FormData();
  form.append("file", imageFile);
  form.append("mode", $("#image-mode").value);
  form.append("detail", $("#image-detail").value);

  try {
    const data = await api("/api/image", { method: "POST", body: form });
    if (imagePlayer) imagePlayer.destroy();
    const details = $("#image-details");
    imagePlayer = mountPlayer($("#image-player"), {
      data,
      terms: Math.min(60, data.coefficients.length),
      onTermsChange: (count) => renderDetails(details, data.coefficients, count),
    });
    setStatus(status, "Edges traced and decomposed.", "success");
  } catch (error) {
    setStatus(status, error.message, "error");
  } finally {
    button.disabled = false;
  }
}

function initImage() {
  imageReady = true;
  const drop = $("#image-drop");
  const input = $("#image-input");

  drop.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      input.click();
    }
  });
  input.addEventListener("change", () => setImageFile(input.files[0]));
  ["dragenter", "dragover"].forEach((type) =>
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add("dragging");
    })
  );
  ["dragleave", "drop"].forEach((type) =>
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.remove("dragging");
    })
  );
  drop.addEventListener("drop", (event) => setImageFile(event.dataTransfer.files[0]));

  $("#btn-trace").addEventListener("click", traceImage);
}

/* ---------- Start ---------- */

// Module scripts run after the DOM is parsed, so routing can start immediately.
route();
