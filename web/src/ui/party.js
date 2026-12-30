// The celebration for three 7s: confetti, money in the air, and the winnings counting up. It is over
// within five seconds, and a game that carries on sooner ends it sooner.
import { formatMoney } from '../core/rules.js';
import { h, text, toggle } from './dom.js';

const TAU = Math.PI * 2;
const LENGTH = 4700; // milliseconds, all of it
const COUNT = 3180; // the counting; the sound that goes with it rings its bell at this moment
const PAPER = ['#f0cf63', '#d4412c', '#faf7ee', '#2d6cb5', '#2a8f59', '#ff8a34', '#e48ba6'];

const between = (a, b) => a + Math.random() * (b - a);
const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** The amount climbs slowly at first, then races, and slows down just before the end. */
export const climb = (p) => (p >= 1 ? 1 : p <= 0 ? 0 : 1 - (1 - p ** 1.7) ** 2.6);

export class Party {
  constructor() {
    this.canvas = h('canvas', {});
    this.pen = this.canvas.getContext('2d');
    this.title = h('div', { class: 'party-title' });
    this.amount = h('div', { class: 'party-amount' });
    this.sign = h('div', { class: 'party-sign', role: 'status' }, this.title, this.amount);
    this.el = h('div', { class: 'party', 'aria-hidden': 'true' }, this.canvas, this.sign);
    this.on = false;
    this.bits = [];
    this.calm = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /**
   * `from` is where the winning bet lies on the screen, `u` the size of a unit. With `cents` the
   * winnings count up in the middle; without, somebody else won and only the confetti flies.
   */
  start({ width, height, u, from, title = '', cents = 0, grand = false }) {
    this.stop();
    this.on = true;
    this.u = u;
    this.width = width;
    this.height = height;
    this.cents = cents;
    this.from = from;
    this.grand = grand;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.dpr = dpr;
    text(this.title, title);
    text(this.amount, cents ? `+${formatMoney(0)}` : '');
    toggle(this.sign, 'on', cents > 0);
    toggle(this.el, 'on', true);
    this.started = this.last = performance.now();
    this.due = 0;
    if (!this.calm) {
      this._burst(from.x, from.y, cents ? 70 : 44);
      if (cents) for (const side of [0.04, 0.96]) this._cannon(width * side, height * 0.94, side < 0.5 ? 1 : -1, grand ? 95 : 72);
    }
    this._tick();
  }

  stop() {
    if (!this.on) return;
    this.on = false;
    cancelAnimationFrame(this.frame);
    clearTimeout(this.timer);
    this.bits = [];
    toggle(this.el, 'on', false);
  }

  _paper(x, y, vx, vy) {
    return { kind: 'paper', x, y, vx, vy, ink: pick(PAPER), w: between(5, 10), h: between(3.2, 5.8), spin: between(-9, 9), a: between(0, TAU), tumble: between(5, 12), drag: 1.7 };
  }

  _money(x, y, vx, vy) {
    return Math.random() < 0.45
      ? { kind: 'bill', x, y, vx, vy, w: 26, h: 12.5, spin: between(-2.4, 2.4), a: between(-0.7, 0.7), tumble: between(2.4, 5), drag: 1.9 }
      : { kind: 'coin', x, y, vx, vy, w: between(9, 13), spin: 0, a: 0, tumble: between(6, 13), drag: 0.25 };
  }

  _burst(x, y, n) {
    for (let i = 0; i < n; i++) {
      const a = between(0, TAU);
      const v = between(60, 330) * this.u;
      const make = i % 3 ? this._paper : this._money;
      this.bits.push(make.call(this, x, y, Math.cos(a) * v, Math.sin(a) * v - 120 * this.u));
    }
  }

  _cannon(x, y, way, n) {
    for (let i = 0; i < n; i++) {
      const v = between(260, 640) * this.u;
      const a = between(0.75, 1.42);
      const make = i % 4 ? this._paper : this._money;
      const bit = make.call(this, x, y, Math.cos(a) * v * way, -Math.sin(a) * v);
      bit.wait = between(0, 0.35);
      this.bits.push(bit);
    }
  }

  _tick() {
    const now = performance.now();
    const past = now - this.started;
    if (past >= LENGTH) { this.stop(); return; }
    if (this.cents) {
      // Round steps while it races, and exactly the right amount at the end.
      const p = climb(past / COUNT);
      const step = this.cents >= 1e6 ? 10000 : this.cents >= 1e5 ? 1000 : 100;
      const shown = p >= 1 ? this.cents : Math.min(this.cents, Math.floor((this.cents * p) / step) * step);
      text(this.amount, `+${formatMoney(shown)}`);
      toggle(this.sign, 'done', p >= 1);
      this.sign.style.transform = `translate(-50%,-50%) scale(${(0.72 + 0.28 * p).toFixed(3)})`;
    }
    this.el.style.opacity = past > LENGTH - 500 ? ((LENGTH - past) / 500).toFixed(2) : '1';
    if (this.calm) { this.timer = setTimeout(() => this._tick(), 40); return; }
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    // Money rains until the counting is done.
    if (this.cents && past > 350 && past < COUNT + 250) {
      this.due += dt * (this.grand ? 78 : 58);
      for (; this.due >= 1; this.due--) {
        const bit = (Math.random() < 0.5 ? this._money : this._paper).call(this, between(0, this.width), -20 * this.u, between(-20, 20) * this.u, between(90, 190) * this.u);
        if (this.bits.length < 320) this.bits.push(bit);
      }
    }
    this._move(dt);
    this._draw();
    this.frame = requestAnimationFrame(() => this._tick());
  }

  _move(dt) {
    const { u } = this;
    for (const b of this.bits) {
      if (b.wait > 0) { b.wait -= dt; continue; }
      const slow = Math.exp(-b.drag * dt);
      b.vx *= slow;
      b.vy = b.vy * slow + (b.kind === 'coin' ? 640 : 380) * u * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.a += b.spin * dt;
      b.age = (b.age || 0) + dt;
    }
    this.bits = this.bits.filter((b) => b.y < this.height + 40 * u);
  }

  _draw() {
    const { pen, dpr, u } = this;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height);
    for (const b of this.bits) {
      if (b.wait > 0) continue;
      const turn = Math.cos((b.age || 0) * b.tumble); // which side is up as it tumbles
      const c = Math.cos(b.a) * dpr * u;
      const s = Math.sin(b.a) * dpr * u;
      if (b.kind === 'coin') {
        pen.setTransform(dpr * u * Math.max(0.12, Math.abs(turn)), 0, 0, dpr * u, b.x * dpr, b.y * dpr);
        pen.fillStyle = turn > 0 ? '#f2c94a' : '#d9a52c';
        pen.beginPath();
        pen.arc(0, 0, b.w / 2, 0, TAU);
        pen.fill();
        pen.strokeStyle = '#8d6417';
        pen.lineWidth = 0.9;
        pen.stroke();
        pen.fillStyle = 'rgba(255,248,214,.9)';
        pen.fillRect(-b.w * 0.09, -b.w * 0.26, b.w * 0.18, b.w * 0.52);
        continue;
      }
      pen.setTransform(c, s, -s * turn, c * turn, b.x * dpr, b.y * dpr);
      if (b.kind === 'paper') {
        pen.fillStyle = b.ink;
        pen.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        continue;
      }
      pen.fillStyle = turn > 0 ? '#7fb98a' : '#66a276';
      pen.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
      pen.strokeStyle = '#e9f5e6';
      pen.lineWidth = 0.9;
      pen.strokeRect(-b.w / 2 + 1.3, -b.h / 2 + 1.3, b.w - 2.6, b.h - 2.6);
      pen.fillStyle = '#2f6b45';
      pen.beginPath();
      pen.arc(0, 0, 3.4, 0, TAU);
      pen.fill();
      pen.fillStyle = '#e9f5e6';
      pen.fillRect(-0.55, -2.3, 1.1, 4.6);
    }
  }
}

export const PARTY = Object.freeze({ length: LENGTH, count: COUNT });
