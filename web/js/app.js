import { mountPlayer } from "./player.js";
import { initAbout } from "./about.js";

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

/** Set a status line with an optional style class (success / error). */
function setStatus(element, message, kind = "") {
  element.textContent = message;
  element.className = `status ${kind}`.trim();
}

/* ---------- Routing ---------- */

const VIEWS = ["gallery", "demo", "about"];
let galleryLoaded = false;
let demoReady = false;
let aboutReady = false;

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
  if (name === "demo" && !demoReady) initDemo();
  if (name === "about" && !aboutReady) {
    aboutReady = true;
    initAbout();
  }
}

window.addEventListener("hashchange", route);

/* ---------- Gallery ---------- */

function buildExampleCard(data) {
  const card = document.createElement("article");
  card.className = "card example";
  card.innerHTML = `
    <div class="example-head">
      <h2></h2>
      <button class="btn expand" type="button" aria-expanded="false">Expand</button>
    </div>
    <div class="example-body">
      <div class="example-player"></div>
    </div>
  `;
  card.querySelector("h2").textContent = data.title;

  mountPlayer(card.querySelector(".example-player"), {
    data,
    terms: Math.min(40, data.coefficients.length),
  });

  const expandButton = card.querySelector(".expand");
  expandButton.addEventListener("click", () => {
    const expanded = !card.classList.contains("expanded");
    card.classList.toggle("expanded", expanded);
    expandButton.textContent = expanded ? "Collapse" : "Expand";
    expandButton.setAttribute("aria-expanded", String(expanded));
  });

  return card;
}

async function loadGallery() {
  galleryLoaded = true;
  const status = $("#gallery-status");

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

/* ---------- Demo: freehand input and replay ---------- */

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
  replay = mountPlayer($("#draw-player"), {
    data,
    terms: Math.min(30, data.coefficients.length),
  });
}

function initDemo() {
  demoReady = true;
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

/* ---------- Start ---------- */

// Module scripts run after the DOM is parsed, so routing can start immediately.
route();
