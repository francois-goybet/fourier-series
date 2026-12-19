/**
 * About page: a sum of random circles, drawn with the same Epicycles animation
 * as the gallery, plus the short Fourier argument (typeset with KaTeX).
 */
import { Epicycles } from "./epicycles.js";

const MAX_CIRCLES = 20;
const MAX_RADIUS = 10;
const MAX_SPEED = 5;
const CYCLES_PER_SECOND = 0.1;

const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

/** Random circles: integer radius and integer speed (turns per loop, never 0). */
function randomCircles(count) {
  return Array.from({ length: count }, () => {
    let speed = 0;
    while (speed === 0) speed = randomInt(-MAX_SPEED, MAX_SPEED);
    return { radius: randomInt(1, MAX_RADIUS), speed };
  });
}

export function initAbout() {
  renderMathInElement(document.querySelector("#view-about"), {
    delimiters: [
      { left: "\\[", right: "\\]", display: true },
      { left: "\\(", right: "\\)", display: false },
    ],
  });

  const canvas = document.querySelector("#random-canvas");
  const slider = document.querySelector("#random-count");
  const output = document.querySelector("#random-count-out");
  const button = document.querySelector("#random-new");
  const list = document.querySelector("#random-list");

  let circles = randomCircles(MAX_CIRCLES);
  let count = Number(slider.value);
  let animation = null;

  function renderList() {
    list.replaceChildren(
      ...circles.slice(0, count).map(({ radius, speed }, i) => {
        const item = document.createElement("li");
        item.textContent = `Circle ${i + 1}: radius ${radius}, speed ${speed}`;
        return item;
      })
    );
  }

  function build() {
    if (animation) animation.destroy();
    // Display scale only: the coefficients stay integers. The whole pool fits in the unit square.
    const total = circles.reduce((sum, c) => sum + c.radius, 0);
    const k = 1 / (2 * total);
    const coefficients = [
      { n: 0, re: 0.5, im: 0.5, amp: 0 }, // centre of the picture, no circle
      ...circles.map(({ radius, speed }) => ({ n: speed, re: radius * k, im: 0, amp: radius * k })),
    ];
    animation = new Epicycles(canvas, {
      points: null,
      coefficients,
      terms: count + 1,
      cyclesPerSecond: CYCLES_PER_SECOND,
      autoplay: true,
    });
    renderList();
  }

  slider.addEventListener("input", () => {
    count = Number(slider.value);
    output.textContent = String(count);
    animation.setTerms(count + 1);
    renderList();
  });

  button.addEventListener("click", () => {
    circles = randomCircles(MAX_CIRCLES);
    build();
  });

  build();
}
