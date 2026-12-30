// Puts the chosen card style on the cards, and keeps it moving. This is only about what this phone
// shows: nobody else at the table sees it or is told about it.
//
// Every card always carries a still picture of the style, through style.css. On top of that, the side
// of a card that is in view gets a small canvas for the movement. The cards on the table are windows
// onto one wide painting, so that painting is done once for all of them.
import { SUIT_SHAPES } from './art.js';
import { CARD, THEMES, themeOf } from './themes.js';

const ACROSS = 4; // how many cards wide the painting is
// How sharp the movement is, in pixels to a table unit, and how many milliseconds go by between two
// pictures. A phone that can't keep up goes one step down, and in the end the cards stand still: the
// game itself always comes first.
const STEPS = [{ sharp: 3.6, every: 33 }, { sharp: 2.6, every: 50 }, { sharp: 2, every: 100 }, null];
const LATE = 42; // milliseconds from one frame of the screen to the next, when it is too much work
const STILL = 1.35; // the moment the still pictures show

/** A canvas that is painted in table units, `scale` pixels to each. */
function sheet(w, h, scale) {
  const el = document.createElement('canvas');
  el.width = Math.round(w * scale);
  el.height = Math.round(h * scale);
  el.pen = el.getContext('2d');
  return el;
}

function paint(el, painter, w, h, t) {
  const { pen } = el;
  pen.setTransform(el.width / w, 0, 0, el.height / h, 0, 0);
  painter({ pen, w, h, t });
}

/** The frame and the emblem on the back of every card. */
function trim(pen, theme) {
  const { w, h } = CARD;
  const round = (x, y, wide, high, r) => {
    pen.beginPath();
    pen.moveTo(x + r, y);
    pen.arcTo(x + wide, y, x + wide, y + high, r);
    pen.arcTo(x + wide, y + high, x, y + high, r);
    pen.arcTo(x, y + high, x, y, r);
    pen.arcTo(x, y, x + wide, y, r);
    pen.closePath();
  };
  pen.strokeStyle = theme.trim;
  pen.lineWidth = theme.still ? 5.2 : 2.2;
  round(0, 0, w, h, 4.5);
  pen.stroke();
  if (theme.still) return; // the plain card has always been without an emblem
  pen.lineWidth = 0.7;
  pen.globalAlpha = 0.85;
  round(3.4, 3.4, w - 6.8, h - 6.8, 2.6);
  pen.stroke();
  pen.globalAlpha = 1;
  pen.save();
  pen.translate(w / 2, h / 2);
  pen.fillStyle = 'rgba(0,0,0,.28)';
  pen.beginPath();
  pen.arc(0, 0, 11, 0, Math.PI * 2);
  pen.fill();
  pen.stroke();
  pen.scale(0.145, 0.145);
  pen.translate(-50, -52);
  pen.fillStyle = theme.trim;
  pen.fill(new Path2D(SUIT_SHAPES.spade));
  pen.restore();
}

const stills = new Map();
/** One moment of a style as a picture for style.css: { front, back }. */
function still(theme) {
  if (!stills.has(theme.id)) {
    const picture = (side) => {
      const el = sheet(CARD.w, CARD.h, theme.still ? 8 : 4);
      paint(el, theme[side], CARD.w, CARD.h, STILL);
      if (side === 'back') trim(el.pen, theme);
      return `url(${theme.still ? el.toDataURL() : el.toDataURL('image/jpeg', 0.92)})`;
    };
    stills.set(theme.id, { front: picture('front'), back: picture('back') });
  }
  return stills.get(theme.id);
}

/** Give an element, and every card in it, the look of a style. */
export function wear(el, theme) {
  const { front, back } = still(theme);
  const look = { '--skin-front': front, '--skin-back': back, '--skin-black': theme.black, '--skin-red': theme.red, '--skin-edge': theme.edge, '--skin-end': theme.end };
  for (const [name, value] of Object.entries(look)) el.style.setProperty(name, value);
}

class Skins {
  constructor() {
    this.theme = THEMES[0];
    this.cards = new Map(); // card element -> { theme, cell, near, front, back }
    this.next = 0;
    this.resting = false;
    this.frame = 0;
    this.last = 0;
    this.level = 0; // which of the STEPS this phone is on
    this.gap = 16; // how far apart the frames of the screen have been lately
    this.before = 0;
    this.pause = 0;
    this.calm = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    this.step = (time) => this._step(time);
  }

  /** Change the style of every card in the app, at once. */
  use(id) {
    this.theme = themeOf(id);
    wear(document.documentElement, this.theme);
    this.worlds = null;
    for (const card of this.cards.values()) if (!card.theme) this._strip(card);
    this.wake();
  }

  /**
   * Let a card element take part. `near` is for cards that can come up close, which keep moving while
   * the rest of the table is behind the blur; `theme` is for a card that shows a style of its own.
   */
  dress(el, { near = false, theme = null } = {}) {
    this.cards.set(el, { el, near, theme, cell: this.next++, front: null, back: null });
    this.wake();
  }

  /** Stand still for a moment, so that something bigger can move smoothly. */
  hold(ms) {
    this.pause = performance.now() + ms;
  }

  /** While something is up close the table behind it stands still. */
  rest(on) {
    this.resting = on;
    this.wake();
  }

  wake() {
    if (this.calm || document.hidden || this.frame || !STEPS[this.level]) return;
    this.before = 0;
    this.frame = requestAnimationFrame(this.step);
  }

  _strip(card) {
    for (const side of ['front', 'back']) if (card[side]) { card[side].remove(); card[side] = null; }
  }

  _step(time) {
    this.frame = 0;
    for (const [el, card] of this.cards) if (!el.isConnected) { this._strip(card); this.cards.delete(el); }
    const moving = [...this.cards.values()].filter((card) => !(card.theme || this.theme).still && (card.near || card.theme || !this.resting));
    if (!moving.length || document.hidden) return; // wake() starts it again
    if (this._late(time)) return;
    this.frame = requestAnimationFrame(this.step);
    if (time < this.pause || time - this.last < STEPS[this.level].every - 5) return;
    this.last = time;
    this._paint(moving, time / 1000);
  }

  /** Keep an eye on how the screen is doing, and ease off when it falls behind. True if that was the last step. */
  _late(time) {
    const gap = time - this.before;
    if (this.before && gap < 400) this.gap += (gap - this.gap) * 0.04;
    this.before = time;
    if (this.gap < LATE) return false;
    this.level++;
    this.gap = 20;
    this.worlds = null;
    for (const card of this.cards.values()) this._strip(card);
    return !STEPS[this.level];
  }

  _paint(cards, t) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const scale = Math.min(STEPS[this.level].sharp, Math.max(2, dpr * 1.2));
    const world = {};
    for (const card of cards) {
      const side = card.el.classList.contains('up') ? 'front' : 'back';
      const theme = card.theme || this.theme;
      let own = card[side];
      if (!own) {
        own = sheet(CARD.w, CARD.h, card.theme ? Math.min(2.6, scale) : scale);
        own.className = 'skin';
        const holder = card.el.querySelector(side === 'front' ? '.face' : '.card-back');
        if (!holder) continue;
        holder.insertBefore(own, holder.firstChild);
        card[side] = own;
      }
      const { pen } = own;
      if (card.theme) paint(own, theme[side], CARD.w, CARD.h, t + card.cell * 0.7);
      else {
        if (!world[side]) world[side] = this._world(side, scale, t);
        const w = world[side].width / ACROSS;
        pen.setTransform(1, 0, 0, 1, 0, 0);
        pen.drawImage(world[side], (card.cell % ACROSS) * w, 0, w, world[side].height, 0, 0, own.width, own.height);
      }
      if (side === 'back') {
        pen.setTransform(own.width / CARD.w, 0, 0, own.height / CARD.h, 0, 0);
        trim(pen, theme);
      }
    }
  }

  _world(side, scale, t) {
    if (!this.worlds || this.worlds.scale !== scale) this.worlds = { scale };
    if (!this.worlds[side]) this.worlds[side] = sheet(CARD.w * ACROSS, CARD.h, scale);
    paint(this.worlds[side], this.theme[side], CARD.w * ACROSS, CARD.h, t);
    return this.worlds[side];
  }
}

export const skins = new Skins();
document.addEventListener('visibilitychange', () => skins.wake());
