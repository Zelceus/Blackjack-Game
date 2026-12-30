// Player icons: the small pictures people choose for themselves. A picture is kept on the phone it was
// chosen on. At a shared table every phone asks for the ones it hasn't seen yet, and gets them in
// pieces, in the gaps between the messages of the game, so the cards never have to wait for a picture.
import { fromBase64 } from './bytes.js';
import { sha256Hex } from './sha256.js';

export const ICON_PIXELS = 96;
export const ICON_BYTES = 4200; // the most a picture may weigh; Bluetooth is slow
const PIECES = 60;
const ANSWER_WITHIN = 20000;
const ASK = 3;
const KEEP = 40;

/** Pictures go by a name made from their contents, so the same one is never sent twice. */
export const iconId = (data) => sha256Hex(data).slice(0, 12);
export const isIconId = (id) => typeof id === 'string' && /^[0-9a-f]{12}$/.test(id);

/** Width and height of a JPEG, read from its header. Null for anything else. */
export function jpegSize(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const mark = b[i + 1];
    if (mark === 0xff) { i++; continue; }
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) return { width: (b[i + 7] << 8) | b[i + 8], height: (b[i + 5] << 8) | b[i + 6] };
    if (mark === 0xda || mark === 0xd9) return null;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}

/** Is this really one of our small pictures? They come from other people's phones, so look before showing. */
export function isIcon(data) {
  if (typeof data !== 'string' || data.length > Math.ceil(ICON_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
  let size = null;
  try { size = jpegSize(fromBase64(data)); } catch (e) { return false; }
  return Boolean(size) && size.width > 0 && size.width <= ICON_PIXELS && size.height > 0 && size.height <= ICON_PIXELS;
}

/** All pictures this phone knows: its own, and those of the people it has met since the app was opened. */
export class IconBook {
  constructor() {
    this.pictures = new Map();
  }

  /** Returns the picture's id, or '' if it isn't a proper one. */
  add(data) {
    if (!isIcon(data)) return '';
    const id = iconId(data);
    this.pictures.delete(id);
    this.pictures.set(id, data);
    if (this.pictures.size > KEEP) this.pictures.delete(this.pictures.keys().next().value);
    return id;
  }

  has(id) { return this.pictures.has(id); }

  get(id) { return this.pictures.get(id); }

  url(id) { return this.has(id) ? `data:image/jpeg;base64,${this.get(id)}` : null; }
}

/** The passing of pictures over one connection. Both ends run the same code. */
export class IconSwap {
  constructor({ book, clock, link, onIcon }) {
    this.book = book;
    this.clock = clock;
    this.link = link;
    this.onIcon = onIcon;
    this.asked = new Map(); // id -> { times, timer, pieces }
    this.owed = new Set(); // asked for by the other side before we had it ourselves
    this.given = new Map(); // how often each has been sent
  }

  want(id) {
    if (!isIconId(id) || this.book.has(id) || this.asked.has(id)) return;
    const ask = { times: 0, timer: null, pieces: [] };
    this.asked.set(id, ask);
    this._ask(id, ask);
  }

  _ask(id, ask) {
    if (++ask.times > ASK) return; // it isn't coming; the player goes without
    ask.pieces = [];
    this.link.send({ t: 'want', i: id });
    this._patience(id, ask);
  }

  _patience(id, ask) {
    if (ask.timer !== null) this.clock.clearTimeout(ask.timer);
    ask.timer = this.clock.setTimeout(() => { ask.timer = null; this._ask(id, ask); }, ANSWER_WITHIN);
  }

  /** Returns true if the message was about a picture. */
  message(m) {
    if (m.t === 'want') { this._give(m.i); return true; }
    if (m.t === 'pic') { this._piece(m); return true; }
    return false;
  }

  _give(id) {
    if (!isIconId(id)) return;
    if (!this.book.has(id)) { if (this.owed.size < 12) this.owed.add(id); return; }
    this.owed.delete(id);
    const times = (this.given.get(id) || 0) + 1;
    if (times > ASK) return;
    this.given.set(id, times);
    const data = this.book.get(id);
    const size = Math.max(320, Math.min(6000, this.link.size * 4), Math.ceil(data.length / PIECES));
    const count = Math.ceil(data.length / size);
    for (let n = 0; n < count; n++) this.link.sendLater({ t: 'pic', i: id, n, c: count, d: data.slice(n * size, (n + 1) * size) });
  }

  _piece(m) {
    const ask = this.asked.get(m.i);
    if (!ask || this.book.has(m.i)) return;
    if (!(m.c > 0 && m.c <= PIECES) || !(m.n >= 0 && m.n < m.c) || typeof m.d !== 'string') return;
    ask.pieces[m.n] = m.d;
    for (let n = 0; n < m.c; n++) if (ask.pieces[n] === undefined) { this._patience(m.i, ask); return; }
    if (ask.timer !== null) this.clock.clearTimeout(ask.timer);
    ask.timer = null;
    const data = ask.pieces.slice(0, m.c).join('');
    ask.pieces = [];
    if (!isIcon(data) || iconId(data) !== m.i) return;
    this.book.add(data);
    this.onIcon(m.i);
  }

  /** A picture has arrived from somewhere else: pass it on if this phone has been waiting for it. */
  arrived(id) {
    if (this.owed.has(id)) this._give(id);
  }

  stop() {
    for (const ask of this.asked.values()) if (ask.timer !== null) this.clock.clearTimeout(ask.timer);
    this.asked.clear();
  }
}
