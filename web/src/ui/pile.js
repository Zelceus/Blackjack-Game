import { RULES } from '../core/rules.js';
import { h, toggle } from './dom.js';
import { CARD_H, CARD_W } from './layout.js';

// The whole shoe out on the felt: six decks being shuffled, then lying on their side in one long
// row to be cut. The front of the row, where the next card comes from, is its right end.
// Everything here is measured in table units around the middle of the pile.
export const ROW_W = 176;
export const ROW_H = CARD_W;
const LOOSE = 18; // cards seen falling in one riffle
const QUARTER = ROW_W * (RULES.cutCard / RULES.cards);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** How far `t` has got from `a` to `b`, as 0 to 1. */
const part = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const settle = (t) => 1 - (1 - t) ** 3;
const mix = (a, b, t) => a + (b - a) * t;
const units = (v) => `calc(${v.toFixed(2)} * var(--k))`;

// When each step of the two shows happens, as a share of its length.
const SHUFFLE = { gather: 0.15, first: [0.17, 0.47], split: [0.54, 0.62], second: [0.62, 0.9], row: [0.94, 1] };
const CUT = { drop: [0, 0.13], over: [0.17, 0.5], plant: [0.54, 0.7], away: [0.75, 1] };

/** Where the row is cut, as a distance from its middle, for a cut `at` percent from the front. */
const cutX = (at) => ROW_W / 2 - (ROW_W * at) / 100;

export class Pile {
  /** `onSound(name, after, length)` is told what can be heard, in milliseconds from now. */
  constructor({ onSound }) {
    this.onSound = onSound || (() => {});
    const packet = (cls) => h('div', { class: `packet ${cls}` }, h('i', {}), h('div', { class: 'card-back' }));
    this.left = packet('left');
    this.right = packet('right');
    this.whole = packet('whole');
    this.loose = Array.from({ length: LOOSE }, (_, i) => {
      const el = h('div', { class: 'packet loose' }, h('div', { class: 'card-back' }));
      // No two cards land quite alike.
      const wild = (n) => Math.sin((i + 1) * n * 12.9898) % 1;
      el.lie = { x: wild(3) * 2.6, y: wild(5) * 1.8, rot: wild(7) * 5 };
      return el;
    });
    const block = (cls) => h('div', { class: `block ${cls}` }, h('i', { class: 'top' }), h('i', { class: 'side' }), h('i', { class: 'end' }));
    this.rest = block('rest');
    this.front = block('front');
    this.yellow = h('div', { class: 'cut-card' }, h('i', {}));
    this.hit = h('div', { class: 'cut-hit', role: 'slider', tabIndex: 0, 'aria-label': 'Where to cut the cards', 'aria-valuemin': RULES.cutFrom, 'aria-valuemax': RULES.cutTo });
    this.row = h('div', { class: 'row' }, h('i', { class: 'ground' }), this.rest, this.front, this.yellow, this.hit);
    this.el = h('div', { class: 'pile' }, this.left, this.right, this.whole, this.loose, this.row);
    this.show = null; // what is playing: { name, start, length, ... }
    this.at = 50;
    this.frame = 0;
    this._listen();
    this.hide();
  }

  // ---------------------------------------------------------------- the player's hand on the yellow card

  /** `locate(event)` turns a touch into a distance from the middle of the row. */
  _listen() {
    let finger = null;
    const move = (e) => {
      if (!this.locate) return;
      this._slide(Math.round(((ROW_W / 2 - this.locate(e)) / ROW_W) * 100));
    };
    this.hit.addEventListener('pointerdown', (e) => {
      if (!this.mine) return;
      finger = e.pointerId;
      try { this.hit.setPointerCapture(e.pointerId); } catch (err) { /* already lifted */ }
      move(e);
    });
    this.hit.addEventListener('pointermove', (e) => { if (this.mine && e.pointerId === finger) move(e); });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) this.hit.addEventListener(end, () => { finger = null; });
    this.hit.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: 2, ArrowDown: 2, ArrowRight: -2, ArrowUp: -2 }[e.key];
      if (!this.mine || !step) return;
      e.preventDefault();
      this._slide(this.at + step);
    });
  }

  _slide(at) {
    const next = clamp(at, RULES.cutFrom, RULES.cutTo);
    if (next === this.at) return;
    this.at = next;
    this.hit.setAttribute('aria-valuenow', String(next));
    this._drawCard(cutX(next), 0);
  }

  // ---------------------------------------------------------------- the shows

  /** Shuffle. `from` says where the discards and the end of the old shoe are lying: { left, right }. */
  shuffle(length, from) {
    this.from = from;
    this._start({ name: 'shuffle', length });
    const span = ([a, b]) => [a * length, (b - a) * length];
    this.onSound('shuffle', ...span(SHUFFLE.first));
    this.onSound('shuffle', ...span(SHUFFLE.second));
  }

  /** The row lies ready. With `mine` the yellow card follows the player's finger; if not it hovers. */
  offer(mine) {
    if (mine) {
      this.at = 50;
      this.hit.setAttribute('aria-valuenow', '50');
    }
    this._start({ name: mine ? 'mine' : 'offer', length: 0 });
  }

  /** The cut itself, until the pile is in the shoe at `to`. The yellow card starts from where it is. */
  cut(at, length, to) {
    this.to = to;
    const { x, lift } = this.card || { x: 0, lift: 1 };
    this._start({ name: 'cutting', length, at, x, lift });
    this.onSound('cut', lift > 0.5 ? CUT.drop[1] * length * 0.6 : 0);
    this.onSound('cut-down', CUT.over[1] * length * 0.96);
    this.onSound('card-turn', CUT.plant[1] * length * 0.92);
    this.onSound('card', mix(...CUT.away, 0.55) * length);
  }

  /** The player has answered: the yellow card stays where it is and stops listening. */
  release() {
    this.mine = false;
    toggle(this.el, 'mine', false);
  }

  hide() {
    this.show = null;
    this.mine = false;
    cancelAnimationFrame(this.frame);
    toggle(this.el, 'on', false);
  }

  _start(show) {
    cancelAnimationFrame(this.frame);
    this.show = { ...show, start: performance.now() };
    this.mine = show.name === 'mine';
    toggle(this.el, 'on', true);
    toggle(this.el, 'mine', this.mine);
    this._tick();
  }

  _tick() {
    const { show } = this;
    if (!show) return;
    const past = performance.now() - show.start;
    const t = show.length ? Math.min(1, past / show.length) : 1;
    this.draw(show.name, t, past);
    const more = show.length ? t < 1 : show.name === 'offer';
    if (more) this.frame = requestAnimationFrame(() => this._tick());
  }

  // ---------------------------------------------------------------- drawing one moment

  /** One moment of a show; `t` runs from 0 to 1. */
  draw(name, t, past = 0) {
    if (name === 'shuffle') this._drawShuffle(t);
    else if (name === 'cutting') this._drawCut(t);
    else {
      this._packets(null);
      this._drawRow(100, 0);
      if (name === 'mine') this._drawCard(cutX(this.at), 0);
      else this._drawCard(Math.sin(past / 640) * ROW_W * 0.2, 1); // looking for a place
    }
  }

  /** `p` is { x, y, rot, scale, thick }, or null to put it out of sight. */
  _put(el, p) {
    const on = Boolean(p);
    if (el.seen !== on) { el.seen = on; el.style.visibility = on ? 'inherit' : 'hidden'; }
    if (!on) return;
    const { x, y, rot = 0, scale = 1, thick = 0 } = p;
    el.style.transform = `translate(${units(x)},${units(y - thick)}) translate(-50%,-50%) rotate(${rot.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
    if (el.thick !== thick) { el.thick = thick; el.style.setProperty('--thick', thick.toFixed(2)); }
  }

  _packets(p) {
    this._put(this.left, p && p.left);
    this._put(this.right, p && p.right);
    this._put(this.whole, p && p.whole);
    this.loose.forEach((el, i) => this._put(el, p && p.loose ? p.loose(i, el.lie) : null));
  }

  _drawShuffle(t) {
    const HALF = 7; // how thick half the pile looks
    const side = (s) => ({ x: s * 37, y: 0, rot: s * 9 });
    const row = part(t, ...SHUFFLE.row);
    this._drawRow(100, row, row === 0);
    this._drawCard(0, 1, row < 1);
    if (t < SHUFFLE.gather) {
      // The discards come over from the tray, and what was left in the shoe from the other side.
      const go = ease(t / SHUFFLE.gather);
      const come = (from, s) => {
        const to = side(s);
        return { x: mix(from.x, to.x, go), y: mix(from.y, to.y, go) - Math.sin(go * Math.PI) * 8, rot: mix(from.rot, to.rot, go), scale: mix(from.scale, 1, go), thick: HALF };
      };
      this._packets({ left: come(this.from.left, -1), right: come(this.from.right, 1) });
      return;
    }
    const second = t >= SHUFFLE.split[0];
    const [a, b] = second ? SHUFFLE.second : SHUFFLE.first;
    if (second && t < SHUFFLE.split[1]) {
      // The squared pile comes apart into two halves again.
      const go = ease(part(t, ...SHUFFLE.split));
      const out = (s) => ({ x: s * 37 * go, y: 0, rot: s * 9 * go, thick: HALF * (1 + (1 - go) * 0.4) });
      this._packets({ left: out(-1), right: out(1) });
      return;
    }
    const r = part(t, a, b);
    const square = part(t, b, b + 0.05); // tapped straight
    if (square === 1) {
      const turn = ease(row);
      this._packets(row < 1 ? { whole: { x: 0, y: 0, rot: 0, scale: mix(1, 0.8, turn), thick: HALF * 2 * (1 - turn) } } : null);
      this.whole.style.opacity = row > 0.4 ? String(Math.max(0, 1 - (row - 0.4) / 0.4)) : '1';
      return;
    }
    this.whole.style.opacity = '1';
    const FALL = 0.26; // each card is in the air for this share of the riffle
    const left = Math.max(0, 1 - r * 1.12);
    this._packets({
      left: left > 0.02 ? { ...side(-1), x: -37 + r * 7, thick: HALF * left } : null,
      right: left > 0.02 ? { ...side(1), x: 37 - r * 7, thick: HALF * left } : null,
      loose: (i, lie) => {
        const p = part(r, (i / LOOSE) * (1 - FALL), (i / LOOSE) * (1 - FALL) + FALL);
        if (p === 0) return null;
        const s = i % 2 ? 1 : -1;
        const go = settle(p);
        const messy = 1 - square;
        const height = (i / LOOSE) * HALF * 2;
        return { x: mix(s * 32, lie.x * messy, go), y: mix(-HALF, lie.y * messy - height, go) - Math.sin(p * Math.PI) * 9, rot: mix(s * 24, lie.rot * messy, go) };
      },
    });
  }

  /** The row in two blocks, split `at` percent from the front. `over` moves the front block to the back. */
  _drawRow(at, open, hidden) {
    if (this.row.off !== Boolean(hidden)) { this.row.off = Boolean(hidden); this.row.style.visibility = hidden ? 'hidden' : 'inherit'; }
    if (hidden) return;
    const wide = open > 0 && open < 1 ? mix(CARD_W / ROW_W, 1, ease(open)) : 1;
    this.row.style.transform = wide === 1 ? '' : `scale(${wide.toFixed(3)},${mix(CARD_H / ROW_H, 1, ease(open)).toFixed(3)})`;
    this.row.style.opacity = open > 0 && open < 0.4 ? (open / 0.4).toFixed(3) : '1';
    this._blocks(at, 0);
  }

  _blocks(at, over) {
    const front = (ROW_W * at) / 100;
    const rest = ROW_W - front;
    const go = ease(over);
    const place = (el, w, x, y) => {
      if (el.wide !== w) { el.wide = w; el.style.width = units(w); }
      el.style.transform = `translate(${units(x)},${units(y)})`;
    };
    // The front lifts and passes behind the rest, which slides up to the shoe's side to make room behind it.
    place(this.front, front, mix(ROW_W / 2 - front, -ROW_W / 2, go), -Math.sin(go * Math.PI) * 33);
    place(this.rest, rest, mix(-ROW_W / 2, -ROW_W / 2 + front, go), 0);
    toggle(this.row, 'swapped', go > 0.5);
    toggle(this.row, 'joined', go === 0 || go === 1);
  }

  /** The yellow card: `lift` is 1 while it hovers over the row and 0 when it is in. */
  _drawCard(x, lift, hidden) {
    this.card = { x, lift };
    this.yellow.style.transform = `translate(${units(x)},${units(-lift * 24)})`;
    if (this.yellow.off !== Boolean(hidden)) { this.yellow.off = Boolean(hidden); this.yellow.style.visibility = hidden ? 'hidden' : 'inherit'; }
  }

  _drawCut(t) {
    const { at, x, lift } = this.show && this.show.name === 'cutting' ? this.show : this.last;
    this.last = { at, x, lift };
    this._packets(null);
    this._drawRow(at, 0);
    const over = part(t, ...CUT.over);
    this._blocks(at, over);
    const drop = part(t, ...CUT.drop);
    // It goes in where the cut is, stays on the new front, then the house plants it near the back.
    const cut = cutX(at);
    let cx = mix(x, cut, ease(Math.min(1, drop * 1.5)));
    let up = drop < 1 ? mix(lift, 0, ease(part(drop, 0.45, 1))) : 0;
    if (over > 0) cx = mix(cut, ROW_W / 2 - 1.5, ease(over));
    const plant = part(t, ...CUT.plant);
    if (plant > 0) {
      cx = mix(ROW_W / 2 - 1.5, -ROW_W / 2 + QUARTER, ease(plant));
      up = Math.sin(ease(plant) * Math.PI);
    }
    this._drawCard(cx, up);
    const away = ease(part(t, ...CUT.away));
    const { to } = this;
    this.row.style.transform = away ? `translate(${units(to.x * away)},${units(to.y * away - Math.sin(away * Math.PI) * 6)}) rotate(${(to.rot * away).toFixed(2)}deg) scale(${mix(1, to.scale, away).toFixed(3)})` : '';
    this.row.style.opacity = away > 0.8 ? ((1 - away) / 0.2).toFixed(3) : '1';
  }
}
