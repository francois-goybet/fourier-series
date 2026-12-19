/**
 * Rotating-circle animation (epicycles) drawn on a canvas.
 *
 * Coordinates: points live in the unit square [0, 1]^2 with y pointing down,
 * like the canvas. Each coefficient { n, re, im, amp } is a circle of radius
 * |c| whose centre turns at frequency n:
 *
 *     z(t) = sum_k c_k * exp(2 i pi n_k t)
 *
 * The constant term (n = 0) is drawn as a plain offset from the origin: it
 * places the drawing's centre of mass, so it gets no circle of its own.
 *
 * "Track" mode moves the camera so that it follows the tip; the zoom level
 * is chosen by the user and applies in both modes.
 */

const TAU = Math.PI * 2;
const VIEW_MARGIN = 0.08; // margin around the unit square, in world units
const CAMERA_EASING = 0.12; // fraction of the remaining distance covered per frame
const TRAIL_STEPS_PER_CYCLE = 600;

function cssVar(name, fallback) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

export class Epicycles {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object}     options
   * @param {number[][]} options.points         reference outline [[x, y], ...]
   * @param {object[]}   options.coefficients   [{ n, re, im, amp }, ...] sorted by amp
   * @param {number}     [options.terms=40]     number of coefficients to use
   * @param {number}     [options.cyclesPerSecond=0.1]
   * @param {boolean}    [options.autoplay=false]
   */
  constructor(canvas, { points, coefficients, terms = 40, cyclesPerSecond = 0.1, autoplay = false }) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.points = points;
    this.coefficients = coefficients;
    this.maxTerms = coefficients.length;
    this.terms = clamp(terms, 1, this.maxTerms);
    this.speed = cyclesPerSecond;
    this.t = 0;
    this.trail = [];
    this.playing = false;
    this.track = false;
    this.zoomLevel = 1;
    this.camera = { x: 0.5, y: 0.5, zoom: 1 };
    this._raf = null;
    this._cameraRaf = null;
    this._last = null;
    this._tick = this._tick.bind(this);

    this._observer = new ResizeObserver(() => {
      this._resize();
      this.draw();
    });
    this._observer.observe(canvas);
    this._resize();

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (autoplay && !reduceMotion) this.play();
    else this.draw();
  }

  /* ---------- Size and camera ---------- */

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  /** Pixels per world unit, including the current zoom. */
  get _scale() {
    const side = Math.min(this.width, this.height);
    return (side / (1 + 2 * VIEW_MARGIN)) * this.camera.zoom;
  }

  _toPixels(x, y) {
    return [
      (x - this.camera.x) * this._scale + this.width / 2,
      (y - this.camera.y) * this._scale + this.height / 2,
    ];
  }

  /** Move the camera towards its target: the tip while tracking, the whole figure otherwise. */
  _updateCamera(state) {
    const zoom = this.zoomLevel;
    const target = this.track
      ? { x: state.x, y: state.y, zoom }
      : { x: 0.5, y: 0.5, zoom };
    const c = this.camera;
    c.x += (target.x - c.x) * CAMERA_EASING;
    c.y += (target.y - c.y) * CAMERA_EASING;
    c.zoom += (target.zoom - c.zoom) * CAMERA_EASING;

    const settled =
      Math.abs(target.x - c.x) < 1e-4 &&
      Math.abs(target.y - c.y) < 1e-4 &&
      Math.abs(target.zoom - c.zoom) < 1e-3;
    if (!settled && !this.playing && this._cameraRaf === null) {
      this._cameraRaf = requestAnimationFrame(() => {
        this._cameraRaf = null;
        this.draw();
      });
    }
  }

  /* ---------- Maths ---------- */

  /** Tip position and the circles (arms) at time t. */
  _state(t) {
    let x = 0;
    let y = 0;
    const arms = [];
    for (let k = 0; k < this.terms; k++) {
      const { n, re, im, amp } = this.coefficients[k];
      if (n === 0) {
        x += re;
        y += im;
        continue;
      }
      const angle = TAU * n * t;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // (re + i im)(cos + i sin)
      const dx = re * cos - im * sin;
      const dy = re * sin + im * cos;
      arms.push({ cx: x, cy: y, r: amp, ex: x + dx, ey: y + dy });
      x += dx;
      y += dy;
    }
    return { x, y, arms };
  }

  _rebuildTrail() {
    const steps = Math.max(2, Math.floor(this.t * TRAIL_STEPS_PER_CYCLE));
    this.trail = [];
    for (let i = 0; i <= steps; i++) {
      const s = this._state((i / steps) * this.t);
      this.trail.push([s.x, s.y]);
    }
  }

  /* ---------- Public controls ---------- */

  setTerms(count) {
    this.terms = clamp(count, 1, this.maxTerms);
    this._rebuildTrail();
    this.draw();
  }

  /** Drawing speed, in loops per second. */
  setSpeed(cyclesPerSecond) {
    this.speed = cyclesPerSecond;
  }

  setZoom(level) {
    this.zoomLevel = level;
    this.draw();
  }

  setTrack(on) {
    this.track = on;
    this.draw();
  }

  play() {
    if (this.playing) return;
    this.playing = true;
    this._last = null;
    this._raf = requestAnimationFrame(this._tick);
  }

  pause() {
    this.playing = false;
    cancelAnimationFrame(this._raf);
    this._raf = null;
  }

  toggle() {
    if (this.playing) this.pause();
    else this.play();
    return this.playing;
  }

  destroy() {
    this.pause();
    cancelAnimationFrame(this._cameraRaf);
    this._observer.disconnect();
  }

  /* ---------- Animation loop ---------- */

  _tick(now) {
    if (!this.playing) return;
    if (this._last !== null) {
      // Clamp the step so a background tab does not make the drawing jump.
      const dt = Math.min((now - this._last) / 1000, 0.1);
      this._advance(dt * this.speed);
    }
    this._last = now;
    this.draw();
    this._raf = requestAnimationFrame(this._tick);
  }

  _advance(dt) {
    this.t += dt;
    if (this.t >= 1) {
      this.t -= Math.floor(this.t);
      this.trail = [];
    }
    const s = this._state(this.t);
    this.trail.push([s.x, s.y]);
  }

  /* ---------- Rendering ---------- */

  draw() {
    if (!this.width || !this.height) return;
    const ctx = this.ctx;
    const colors = {
      contour: cssVar("--contour", "#d6d3d1"),
      circle: cssVar("--circle", "#78716c"),
      arm: cssVar("--arm", "#44403c"),
      accent: cssVar("--accent", "#4f46e5"),
    };

    ctx.clearRect(0, 0, this.width, this.height);

    const state = this._state(this.t);
    this._updateCamera(state);
    const scale = this._scale;

    // Reference outline
    if (this.points?.length) {
      this._strokePath(this.points, colors.contour, 1.5, true);
    }

    // Circles and arms
    ctx.lineWidth = 1;
    for (const arm of state.arms) {
      const [cx, cy] = this._toPixels(arm.cx, arm.cy);
      const [ex, ey] = this._toPixels(arm.ex, arm.ey);
      const radius = arm.r * scale;

      if (radius > 0.5) {
        ctx.beginPath();
        ctx.arc(cx, cy, radius, 0, TAU);
        ctx.strokeStyle = colors.circle;
        ctx.globalAlpha = 0.3;
        ctx.stroke();
      }

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ex, ey);
      ctx.strokeStyle = colors.arm;
      ctx.globalAlpha = 0.55;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Traced path of the reconstruction
    if (this.trail.length > 1) {
      this._strokePath(this.trail, colors.accent, 2.5 * Math.sqrt(this.camera.zoom), false);
    }

    // Current tip
    const [tipX, tipY] = this._toPixels(state.x, state.y);
    ctx.beginPath();
    ctx.arc(tipX, tipY, 4, 0, TAU);
    ctx.fillStyle = colors.accent;
    ctx.fill();
  }

  _strokePath(points, color, width, closed) {
    const ctx = this.ctx;
    ctx.beginPath();
    points.forEach(([x, y], i) => {
      const [px, py] = this._toPixels(x, y);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    if (closed) ctx.closePath();
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineJoin = "round";
    ctx.stroke();
  }
}
