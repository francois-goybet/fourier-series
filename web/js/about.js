/**
 * About page:
 *   1. random circles, drawn with the same player as the gallery (speed, zoom, circles);
 *   2. the reverse problem: click points, the server computes the spline and the circles;
 *   3. the formula for the coefficients is typeset with KaTeX (auto-render).
 */
import { mountPlayer } from "./player.js";

const MAX_CIRCLES = 20;
const MAX_RADIUS = 10;
const MAX_SPEED = 5;
const DEFAULT_TERMS = 11; // the constant term plus 10 circles

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** Random circles: integer radius and integer speed (turns per loop, never 0). */
function randomCoefficients() {
  const circles = Array.from({ length: MAX_CIRCLES }, () => {
    let speed = 0;
    while (speed === 0) speed = randomInt(-MAX_SPEED, MAX_SPEED);
    // Random starting angle, so the circles do not all line up on the horizontal axis at t = 0.
    return { radius: randomInt(1, MAX_RADIUS), speed, phase: Math.random() * Math.PI * 2 };
  });
  // Display scale only: the coefficients stay integers, and the whole set fits in the unit square.
  const total = circles.reduce((sum, c) => sum + c.radius, 0);
  const k = 1 / (2 * total);
  return [
    { n: 0, re: 0.5, im: 0.5, amp: 0 }, // centre of the picture: the constant term
    ...circles.map(({ radius, speed, phase }) => ({
      n: speed,
      re: radius * k * Math.cos(phase),
      im: radius * k * Math.sin(phase),
      amp: radius * k,
    })),
  ];
}

function setupRandomDemo() {
  const root = document.querySelector("#random-player");
  const button = document.querySelector("#random-new");
  let player = null;

  const remount = () => {
    if (player) player.destroy();
    player = mountPlayer(root, {
      data: { points: null, coefficients: randomCoefficients() },
      terms: DEFAULT_TERMS,
    });
  };

  button.addEventListener("click", remount);
  remount();
}

function setupPointsDemo() {
  const canvas = document.querySelector("#points-canvas");
  const ctx = canvas.getContext("2d");
  const clearButton = document.querySelector("#points-clear");
  const computeButton = document.querySelector("#points-compute");
  const status = document.querySelector("#points-status");
  const playerRoot = document.querySelector("#points-player");
  let points = []; // normalised [x, y] in [0, 1]
  let player = null;

  const cssColor = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

  function redraw() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, rect.width, rect.height);

    const px = points.map(([x, y]) => [x * rect.width, y * rect.height]);
    if (px.length > 1) {
      ctx.strokeStyle = cssColor("--muted");
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      px.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      if (px.length > 2) ctx.closePath();
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.fillStyle = cssColor("--accent");
    for (const [x, y] of px) {
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    computeButton.disabled = points.length < 3;
  }

  canvas.addEventListener("click", (event) => {
    const rect = canvas.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    points.push([x, y]);
    status.textContent = "";
    redraw();
  });

  clearButton.addEventListener("click", () => {
    points = [];
    if (player) {
      player.destroy();
      player = null;
    }
    playerRoot.replaceChildren();
    status.textContent = "";
    redraw();
  });

  computeButton.addEventListener("click", async () => {
    computeButton.disabled = true;
    status.textContent = "Computing…";
    try {
      const response = await fetch("/api/fourier", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ points, samples: 1024, terms: 200 }),
      });
      if (!response.ok) throw new Error(`the circles could not be computed (${response.status})`);
      const data = await response.json();
      if (player) player.destroy();
      player = mountPlayer(playerRoot, { data, terms: Math.min(30, data.coefficients.length) });
      status.textContent = "Circles computed.";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      redraw();
    }
  });

  new ResizeObserver(() => redraw()).observe(canvas);
  redraw();
}

export function initAbout() {
  renderMathInElement(document.querySelector("#view-about"), {
    delimiters: [
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
    ],
  });
  setupRandomDemo();
  setupPointsDemo();
}
