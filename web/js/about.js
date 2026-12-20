/**
 * About page:
 *   1. random circles, drawn with the same player as the gallery (speed, zoom, circles);
 *   2. the formula for the coefficients is typeset with KaTeX (auto-render).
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

export function initAbout() {
  renderMathInElement(document.querySelector("#view-about"), {
    delimiters: [
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
    ],
  });
  setupRandomDemo();
}
