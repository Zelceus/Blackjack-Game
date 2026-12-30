// The fire around a 7s bet. Flames are flat shapes in the table's own inks, like the lettering, and
// every ring is drawn on a small canvas of its own so the rest of the table never has to repaint.
const TAU = Math.PI * 2;
const COUNT = 13; // tongues around the ring
const REACH = 50; // how far a canvas extends from the middle of its ring, in table units
const LAYERS = [
  { ink: '#c9291b', tall: 1, wide: 1.6 },
  { ink: '#f0701f', tall: 0.7, wide: 1.1 },
  { ink: '#ffc93f', tall: 0.4, wide: 0.6 },
];

const noise = (seed) => { const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

/** Every tongue has its own place, size and rhythm; `seed` makes the rings differ. */
function tongues(seed) {
  return Array.from({ length: COUNT }, (_, i) => {
    const r = (n) => noise(seed * 57 + i * 13 + n);
    const a = -Math.PI / 2 + ((i + (r(1) - 0.5) * 0.35) / COUNT) * TAU;
    const up = (1 - Math.sin(a)) / 2; // 1 at the top of the ring, 0 at the bottom
    return {
      a,
      tall: (0.26 + 0.74 * up ** 1.5) * (i % 2 ? 0.68 + r(2) * 0.2 : 0.94 + r(2) * 0.24),
      beat: 5.5 + r(3) * 4, phase: r(4) * TAU,
      beat2: 11 + r(5) * 7, phase2: r(6) * TAU,
      sway: 2.4 + r(7) * 2.6, phase3: r(8) * TAU,
    };
  });
}

/**
 * Trace one closed outline of the burning ring. `pen` has moveTo, quadraticCurveTo and closePath, so
 * the same shape can go on a canvas or be printed on the felt.
 */
export function traceFlames(pen, list, t, radius, height, layer) {
  const tip = (g) => {
    const live = 0.78 + 0.2 * Math.sin(t * g.beat + g.phase) + 0.12 * Math.sin(t * g.beat2 + g.phase2);
    const h = height * layer.tall * g.tall * live;
    const c = Math.cos(g.a);
    const s = Math.sin(g.a);
    // Fire rises: tongues at the sides bend along the ring towards the top.
    const bend = Math.sign(c) * Math.abs(c) * 0.95;
    let x = c * 0.8 + s * bend;
    let y = s * 0.8 - c * bend - 0.25 * Math.max(0, -s);
    const n = Math.hypot(x, y) || 1;
    x /= n; y /= n;
    const lean = Math.sin(t * g.sway + g.phase3) * 0.16 * h;
    return { x: c * radius + x * h - y * lean, y: s * radius + y * h + x * lean, dx: x, dy: y, h };
  };
  const valley = (g, next) => {
    let d = next.a - g.a;
    if (d < 0) d += TAU;
    const a = g.a + d / 2;
    const r = radius + layer.wide;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  };
  const n = list.length;
  let from = valley(list[n - 1], list[0]);
  pen.moveTo(from.x, from.y);
  for (let i = 0; i < n; i++) {
    const top = tip(list[i]);
    const to = valley(list[i], list[(i + 1) % n]);
    // One side of a tongue bellies out, the other hollows in; which is which depends on the side of the ring.
    const right = Math.cos(list[i].a) >= 0;
    const near = right ? 0.3 : 0.62;
    const far = right ? 0.62 : 0.3;
    pen.quadraticCurveTo(from.x + top.dx * top.h * near, from.y + top.dy * top.h * near, top.x, top.y);
    pen.quadraticCurveTo(to.x + top.dx * top.h * far, to.y + top.dy * top.h * far, to.x, to.y);
    from = to;
  }
  pen.closePath();
}

/** The printed outline of ring `i` before it is lit, as SVG path data around (0, 0). */
export function printedFlames(radius, i) {
  let d = '';
  const f = (v) => v.toFixed(2);
  const pen = {
    moveTo: (x, y) => { d += `M${f(x)} ${f(y)}`; },
    quadraticCurveTo: (a, b, x, y) => { d += `Q${f(a)} ${f(b)} ${f(x)} ${f(y)}`; },
    closePath: () => { d += 'Z'; },
  };
  traceFlames(pen, tongues(i + 1), 0, radius, 11, LAYERS[0]);
  return d;
}

const HEIGHT = 15; // of the tallest tongue at normal strength, in table units

export class Fire {
  /** `seats` lists the seats whose rings this draws, `radius` the size of the printed ring in table units. */
  constructor(seats, radius) {
    this.radius = radius;
    this.el = document.createElement('div');
    this.el.className = 'layer fire';
    this.rings = [];
    for (const i of seats) {
      const canvas = document.createElement('canvas');
      this.el.append(canvas);
      this.rings[i] = { canvas, pen: canvas.getContext('2d'), list: tongues(i + 1), now: 0, speed: 0, want: 0, until: 0, sparks: [], next: 0, seed: i * 1.7 };
    }
    this.still = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.frame = null;
    this.last = 0;
    this.step = (time) => this._step(time);
  }

  /** Put ring `i` at a point on the screen; `k` is the size of one table unit in pixels. */
  place(i, x, y, k) {
    const ring = this.rings[i];
    const size = Math.ceil(REACH * 2 * k);
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    ring.canvas.width = ring.canvas.height = Math.round(size * dpr);
    ring.canvas.style.width = ring.canvas.style.height = `${size}px`;
    ring.canvas.style.transform = `translate(${(x - size / 2).toFixed(1)}px,${(y - size / 2).toFixed(1)}px)`;
    ring.scale = (ring.canvas.width / size) * k;
    this._draw(ring, this.last / 1000);
  }

  /** The same, for a ring inside a piece that moves: (dx, dy) in table units, drawn sharp up to size `k`. */
  placeOn(i, dx, dy, k) {
    const ring = this.rings[i];
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const size = Math.round(Math.min(720, REACH * 2 * k * dpr));
    if (ring.canvas.width !== size) ring.canvas.width = ring.canvas.height = size;
    ring.canvas.style.width = ring.canvas.style.height = `calc(${REACH * 2} * var(--k))`;
    ring.canvas.style.transform = `translate(calc(${dx - REACH} * var(--k)), calc(${dy - REACH} * var(--k)))`;
    ring.scale = size / (REACH * 2);
    this._draw(ring, this.last / 1000);
  }

  /** Hold the picture still, for when nobody can see it well anyway. */
  rest(on) {
    if (this.resting === on) return;
    this.resting = on;
    if (!on) this._wake();
  }

  /** How strongly ring `i` burns: 0 is out, 1 is lit, more for every 7. */
  set(i, power) {
    const ring = this.rings[i];
    if (ring.want === power) return;
    if (power > ring.want) ring.speed += 9 * Math.min(1, power - ring.want); // catch with a leap
    ring.want = power;
    this._wake();
  }

  /** Blaze up for a moment, then burn at whatever set() last asked for. */
  flare(i, power, ms) {
    const ring = this.rings[i];
    ring.burst = power;
    ring.until = performance.now() + ms;
    ring.speed += 10;
    this._wake();
  }

  _wake() {
    if (this.resting) {
      this.rings.forEach((r) => { if ((r.now > 0) !== (r.want > 0)) { r.now = r.want; r.sparks = []; this._draw(r, 1 + r.seed); } });
      return;
    }
    if (this.still) {
      // Someone who has animations switched off gets the flames as a still picture.
      this.rings.forEach((r) => { r.now = r.want; this._draw(r, 1); });
      return;
    }
    if (this.frame === null) this.frame = requestAnimationFrame(this.step);
  }

  stop() {
    if (this.frame !== null) cancelAnimationFrame(this.frame);
    this.frame = null;
    this.stopped = true;
  }

  /** Anything left to draw for this ring? */
  _busy(r, time) {
    return r.want > 0 || r.now > 0 || r.sparks.length > 0 || time < r.until;
  }

  _step(time) {
    this.frame = null;
    if (this.stopped || this.resting) return;
    const gap = time - this.last;
    if (gap >= 24) {
      const dt = Math.min(gap, 80) / 1000;
      this.last = time;
      this.rings.forEach((r) => this._move(r, dt, time));
    }
    if (this.rings.some((r) => this._busy(r, time))) this.frame = requestAnimationFrame(this.step);
  }

  _move(r, dt, time) {
    if (!this._busy(r, time)) return;
    const goal = time < r.until ? Math.max(r.burst, r.want) : r.want;
    // A light spring, so fire leaps up and settles; when it is put out it just sinks.
    r.speed += ((goal - r.now) * 90 - r.speed * 13) * dt;
    r.now = Math.max(0, r.now + r.speed * dt);
    if (goal === 0 && r.now < 0.02) { r.now = 0; r.speed = 0; }
    r.next -= dt * r.now;
    if (r.next <= 0 && r.now > 0.25) {
      const a = -Math.PI * (0.08 + Math.random() * 0.84);
      r.sparks.push({ x: Math.cos(a) * this.radius, y: Math.sin(a) * this.radius - 4, vx: (Math.random() - 0.5) * 9, vy: -18 - Math.random() * 16, age: 0, life: 0.55 + Math.random() * 0.5, size: 0.7 + Math.random() * 0.8 });
      r.next = 0.16 + Math.random() * 0.3;
    }
    for (const p of r.sparks) { p.age += dt; p.x += (p.vx + Math.sin(p.age * 9 + p.life * 20) * 7) * dt; p.y += p.vy * dt; }
    r.sparks = r.sparks.filter((p) => p.age < p.life);
    this._draw(r, time / 1000 + r.seed);
  }

  _draw(r, t) {
    const { pen, canvas } = r;
    if (!r.scale) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, canvas.width, canvas.height);
    if (r.now <= 0 && !r.sparks.length) return;
    pen.setTransform(r.scale, 0, 0, r.scale, canvas.width / 2, canvas.height / 2);
    const p = Math.min(r.now, 2.4);
    const R = this.radius;
    if (p > 0) {
      // Light thrown on the felt.
      const reach = R + 11 + 7 * p;
      const glow = pen.createRadialGradient(0, -4, R * 0.9, 0, -4, reach);
      const warm = Math.min(0.7, 0.5 * p) * (0.88 + 0.12 * Math.sin(t * 7));
      glow.addColorStop(0, `rgba(255,132,36,${warm.toFixed(3)})`);
      glow.addColorStop(0.45, `rgba(255,110,30,${(warm * 0.34).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(255,100,26,0)');
      pen.fillStyle = glow;
      pen.fillRect(-REACH, -REACH, REACH * 2, REACH * 2);
      pen.globalAlpha = Math.min(1, p * 1.6);
      const height = HEIGHT * Math.min(1.75, p ** 0.75);
      for (const layer of LAYERS) {
        pen.fillStyle = layer.ink;
        pen.beginPath();
        traceFlames(pen, r.list, t, R, height, layer);
        pen.moveTo(R - layer.wide, 0);
        pen.arc(0, 0, R - layer.wide, 0, TAU, true);
        pen.fill('evenodd');
      }
      pen.globalAlpha = 1;
    }
    for (const s of r.sparks) {
      const left = 1 - s.age / s.life;
      pen.globalAlpha = Math.min(1, left * 1.6);
      pen.fillStyle = left > 0.5 ? '#ffd766' : '#f0701f';
      pen.beginPath();
      pen.arc(s.x, s.y, s.size * (0.5 + left * 0.5), 0, TAU);
      pen.fill();
    }
    pen.globalAlpha = 1;
  }
}
