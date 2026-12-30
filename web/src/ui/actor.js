import { h } from './dom.js';

export const GLIDE = 400; // how long a piece takes to come to the front, or to go back

const place = (p, s) => `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${p.rot.toFixed(2)}deg) scale(${s.toFixed(4)})`;

/**
 * A group of things on the table that can move and grow as one piece. Inside it everything is
 * measured in table units through the CSS variable --k. While it moves it is drawn at its larger
 * size and scaled down, and at rest it is drawn at exactly its own size, so it is always sharp.
 */
export class Actor {
  constructor(name, ...kids) {
    this.el = h('div', { class: `actor ${name}` }, kids);
    this.at = null;
    this.timer = null;
  }

  /** Change size and place in one go, with nothing inside noticing. */
  _set(k, transform) {
    const { el } = this;
    el.classList.add('still');
    el.style.setProperty('--k', `${k}px`);
    el.style.transform = transform;
    void el.offsetWidth;
    el.classList.remove('still');
  }

  /** `to` is { x, y, rot, k }: a point on the screen and the size of one table unit there. */
  move(to, glide) {
    const from = this.at;
    if (from && glide && ['x', 'y', 'rot', 'k'].every((v) => Math.abs(from[v] - to[v]) < 0.01)) return;
    clearTimeout(this.timer);
    this.timer = null;
    this.at = to;
    if (!from || !glide) {
      this._set(to.k, place(to, 1));
      return;
    }
    const big = Math.max(from.k, to.k);
    this._set(big, place(from, from.k / big));
    this.el.style.transform = place(to, to.k / big);
    this.timer = setTimeout(() => {
      this.timer = null;
      if (to.k !== big) this._set(to.k, place(to, 1));
    }, GLIDE + 40);
  }

  /** Where a point inside this piece is on the screen. */
  toScreen(dx, dy) {
    const { x, y, rot, k } = this.at;
    const a = (rot * Math.PI) / 180;
    return { x: x + (dx * Math.cos(a) - dy * Math.sin(a)) * k, y: y + (dx * Math.sin(a) + dy * Math.cos(a)) * k, rot };
  }

  /** The other way round: a place on the screen, `size` pixels per table unit, seen from inside. */
  fromScreen(p, size) {
    const { x, y, rot, k } = this.at;
    const a = (-rot * Math.PI) / 180;
    const dx = (p.x - x) / k;
    const dy = (p.y - y) / k;
    return { x: dx * Math.cos(a) - dy * Math.sin(a), y: dx * Math.sin(a) + dy * Math.cos(a), rot: p.rot - rot, scale: size / k };
  }
}
