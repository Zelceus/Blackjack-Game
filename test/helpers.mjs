import { VirtualClock } from '../web/src/core/clock.js';
import { RANKS, SUITS } from '../web/src/core/cards.js';

/** '10h' -> card number */
export function card(s) {
  const suit = { s: 0, h: 1, d: 2, c: 3 }[s.slice(-1)];
  const rank = RANKS.indexOf(s.slice(0, -1).toUpperCase());
  if (suit === undefined || rank < 0) throw new Error('bad card ' + s);
  return suit * 13 + rank;
}
export const cards = (str) => str.trim().split(/\s+/).map(card);
export const show = (c) => (c < 0 ? '??' : RANKS[c % 13] + SUITS[Math.floor(c / 13)][0]);

/** A shoe that deals exactly the listed cards, then falls back to low cards. */
export class RiggedShoe {
  constructor(list) {
    this.list = list.slice();
    this.size = 312;
    this.needsShuffle = false;
  }
  get remaining() {
    return this.list.length;
  }
  shuffle() {}
  cut() {}
  burn() {}
  sweep() {}
  draw() {
    if (!this.list.length) throw new Error('rigged shoe ran out');
    return this.list.shift();
  }
}

/** Small fast seedable generator for repeatable tests. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Run the event loop + virtual clock until `done()` or a step limit. */
export async function runUntil(clock, done, max = 200000) {
  for (let i = 0; i < max; i++) {
    for (let k = 0; k < 12; k++) await null;
    if (done()) return true;
    if (!clock.step()) {
      for (let k = 0; k < 12; k++) await null;
      if (done()) return true;
      if (clock.timers.length === 0) return false; // everyone is waiting for a person
    }
  }
  throw new Error('step limit reached');
}
export { VirtualClock };
