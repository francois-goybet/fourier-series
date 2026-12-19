/**
 * Reusable player: canvas + play/pause + Track + circle count + speed + zoom.
 * Used by the gallery cards and by the Draw page.
 */

import { Epicycles } from "./epicycles.js";

const BASE_SPEED = 0.1; // loops per second at speed x1
const LEVELS = [0.25, 0.5, 1, 1.5, 2, 3]; // speed and zoom levels
const DEFAULT_LEVEL = 2; // x1
// The constant term (n = 0) is drawn as an offset, not as a circle: it is not counted.
const CONSTANT_TERM = 1;

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/**
 * Mount a player inside `root`.
 *
 * @param {HTMLElement} root
 * @param {object} options
 * @param {{points, coefficients}} options.data
 * @param {number}  [options.terms=40]    number of coefficients in use (including the constant term)
 * @param {boolean} [options.autoplay=true]
 * @param {(terms: number) => void} [options.onTermsChange]
 * @returns {{ destroy(): void }}
 */
export function mountPlayer(root, { data, terms = 40, autoplay = true, onTermsChange = () => {} }) {
  const maxTerms = data.coefficients.length;
  const maxCircles = maxTerms - CONSTANT_TERM;
  let count = clamp(terms, CONSTANT_TERM + 1, maxTerms);
  const initialCircles = count - CONSTANT_TERM;
  const defaultCount = count;
  const levelLabel = (level) => `×${LEVELS[level]}`;

  root.classList.add("player");
  root.innerHTML = `
    <div class="square"><canvas></canvas></div>
    <div class="player-controls">
      <div class="control-row">
        <button class="btn icon" type="button" data-action="play" aria-label="Play or pause">❚❚</button>
        <button class="btn toggle" type="button" data-action="track" aria-pressed="false">Track</button>
        <button class="btn toggle" type="button" data-action="reset">Reset</button>
      </div>
      <div class="control-row">
        <span class="control-label">Circles</span>
        <button class="btn small" type="button" data-step="-10" aria-label="Remove 10 circles">−10</button>
        <button class="btn small" type="button" data-step="-1" aria-label="Remove one circle">−1</button>
        <input class="circles-slider" type="range" min="1" max="${maxCircles}" value="${initialCircles}" aria-label="Number of circles">
        <button class="btn small" type="button" data-step="1" aria-label="Add one circle">+1</button>
        <button class="btn small" type="button" data-step="10" aria-label="Add 10 circles">+10</button>
        <output class="circles-value" aria-live="polite">${initialCircles}</output>
      </div>
      <div class="control-row">
        <span class="control-label">Speed</span>
        <input class="level-slider speed-slider" type="range" min="0" max="${LEVELS.length - 1}" step="1" value="${DEFAULT_LEVEL}" aria-label="Drawing speed">
        <output class="speed-value">${levelLabel(DEFAULT_LEVEL)}</output>
      </div>
      <div class="control-row">
        <span class="control-label">Zoom</span>
        <input class="level-slider zoom-slider" type="range" min="0" max="${LEVELS.length - 1}" step="1" value="${DEFAULT_LEVEL}" aria-label="Zoom">
        <output class="zoom-value">${levelLabel(DEFAULT_LEVEL)}</output>
      </div>
    </div>
  `;

  const canvas = root.querySelector("canvas");
  const playButton = root.querySelector('[data-action="play"]');
  const trackButton = root.querySelector('[data-action="track"]');
  const circlesSlider = root.querySelector(".circles-slider");
  const circlesValue = root.querySelector(".circles-value");
  const speedSlider = root.querySelector(".speed-slider");
  const speedValue = root.querySelector(".speed-value");
  const zoomSlider = root.querySelector(".zoom-slider");
  const zoomValue = root.querySelector(".zoom-value");

  const animation = new Epicycles(canvas, {
    points: data.points,
    coefficients: data.coefficients,
    terms: count,
    cyclesPerSecond: BASE_SPEED * LEVELS[DEFAULT_LEVEL],
    autoplay,
  });
  animation.setZoom(LEVELS[DEFAULT_LEVEL]);
  playButton.textContent = animation.playing ? "❚❚" : "▶";

  /** `circles` is what the user sees: the constant term is not counted. */
  function setCircles(next) {
    const circles = clamp(next, 1, maxCircles);
    count = circles + CONSTANT_TERM;
    circlesSlider.value = circles;
    circlesValue.textContent = circles;
    animation.setTerms(count);
    onTermsChange(count);
  }

  root.querySelectorAll("[data-step]").forEach((button) => {
    button.addEventListener("click", () => setCircles(count - CONSTANT_TERM + Number(button.dataset.step)));
  });
  circlesSlider.addEventListener("input", () => setCircles(Number(circlesSlider.value)));

  playButton.addEventListener("click", () => {
    playButton.textContent = animation.toggle() ? "❚❚" : "▶";
  });

  speedSlider.addEventListener("input", () => setSpeedLevel(Number(speedSlider.value)));
  zoomSlider.addEventListener("input", () => setZoomLevel(Number(zoomSlider.value)));

  function setSpeedLevel(level) {
    speedSlider.value = level;
    speedValue.textContent = levelLabel(level);
    animation.setSpeed(BASE_SPEED * LEVELS[level]);
  }

  function setZoomLevel(level) {
    zoomSlider.value = level;
    zoomValue.textContent = levelLabel(level);
    animation.setZoom(LEVELS[level]);
  }

  root.querySelector('[data-action="reset"]').addEventListener("click", () => {
    setCircles(defaultCount - CONSTANT_TERM);
    setSpeedLevel(DEFAULT_LEVEL);
    setZoomLevel(DEFAULT_LEVEL);
  });

  trackButton.addEventListener("click", () => {
    const on = !animation.track;
    animation.setTrack(on);
    trackButton.setAttribute("aria-pressed", String(on));
    trackButton.classList.toggle("active", on);
  });

  onTermsChange(count);

  return {
    destroy() {
      animation.destroy();
      root.replaceChildren();
      root.classList.remove("player");
    },
  };
}
