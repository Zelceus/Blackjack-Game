// The thin line between the shared game and each phone's Bluetooth.
// Commands go out as small JSON objects, events come back the same way; Android and iOS
// implement exactly the same set (see android/…/BleRadio.java and ios/…/BJRadio.m).
import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes.js';
import { Reassembler, toPackets } from './framing.js';
import { packView, readView } from './codec.js';

export class Radio {
  constructor(post) {
    this.post = post;
    this.listeners = new Map();
  }

  command(cmd) {
    this.post(cmd);
  }

  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type).delete(fn);
  }

  receive(event) {
    const set = this.listeners.get(event.e);
    if (set) for (const fn of [...set]) fn(event);
  }
}

const SEND_TIMEOUT = 8000;
const RETRIES = 4;

/** An ordered message stream to one connected phone. */
export class Link {
  constructor({ radio, clock, id, size, onMessage, onBroken }) {
    this.radio = radio;
    this.clock = clock;
    this.id = id;
    this.size = size;
    this.onMessage = onMessage;
    this.onBroken = onBroken;
    this.queue = [];
    this.later = []; // goes out when there is nothing else to say
    this.packets = null; // what is left of the message being sent
    this.serial = 0;
    this.waiting = false;
    this.failures = 0;
    this.closed = false;
    this.timer = null;
    this.reassembler = new Reassembler();
    this.lastSent = clock.now();
    this.lastHeard = clock.now();
  }

  /** `replace` names a kind of message where only the newest matters, such as table snapshots. */
  send(message, replace) {
    if (this.closed) return;
    const text = message.t === 'v' ? 'V' + packView(message.view) : JSON.stringify(message);
    const item = { bytes: utf8(text), replace: replace || null };
    const old = replace ? this.queue.findIndex((q) => q.replace === replace) : -1;
    if (old >= 0) this.queue.splice(old, 1);
    this.queue.push(item);
    this._pump();
  }

  /** For what can wait, such as pictures: the game's own messages always go first. */
  sendLater(message) {
    if (this.closed) return;
    this.later.push({ bytes: utf8(JSON.stringify(message)), replace: null });
    this._pump();
  }

  get idle() {
    return !this.waiting && !this.packets && this.queue.length === 0;
  }

  _pump() {
    if (this.closed || this.waiting) return;
    if (!this.packets) {
      const next = this.queue.shift() || this.later.shift();
      if (!next) return;
      this.packets = toPackets(next.bytes, this.size, this.serial);
      this.serial = (this.serial + this.packets.length) & 0x3f;
    }
    this.waiting = true;
    this.lastSent = this.clock.now();
    this._awaitSent(this.lastSent, SEND_TIMEOUT);
    this.radio.command({ c: 'send', id: this.id, d: toBase64(this.packets[0]) });
  }

  _awaitSent(since, ms) {
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      // Far too late means this phone was asleep; the answer is probably right behind this timer.
      if (this.clock.now() - since > ms + 1500 && ms === SEND_TIMEOUT) this._awaitSent(this.clock.now(), SEND_TIMEOUT / 4);
      else this._break('no answer from Bluetooth');
    }, ms);
  }

  handleSent(ok) {
    if (this.closed || !this.waiting) return;
    this.waiting = false;
    this._clearTimer();
    if (ok) {
      this.failures = 0;
      this.packets.shift();
      if (this.packets.length === 0) this.packets = null;
      this._pump();
      return;
    }
    if (++this.failures > RETRIES) {
      this._break('could not send');
      return;
    }
    this.waiting = true;
    this.timer = this.clock.setTimeout(() => {
      this.timer = null;
      this.waiting = false;
      this._pump();
    }, 60 * this.failures);
  }

  handleData(b64) {
    if (this.closed) return;
    this.lastHeard = this.clock.now();
    const lost = this.reassembler.lost;
    let whole = null;
    try {
      whole = this.reassembler.push(fromBase64(b64));
    } catch (e) {
      return;
    }
    if (this.reassembler.lost !== lost) this.onMessage({ t: 'damaged' });
    if (!whole) return;
    let message;
    try {
      const text = fromUtf8(whole);
      message = text[0] === 'V' ? { t: 'v', view: readView(text.slice(1)) } : JSON.parse(text);
    } catch (e) {
      this.onMessage({ t: 'damaged' });
      return;
    }
    if (message && typeof message.t === 'string') this.onMessage(message);
  }

  _clearTimer() {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  _break(why) {
    if (this.closed) return;
    this.close();
    this.onBroken(why);
  }

  close() {
    this.closed = true;
    this.queue = [];
    this.later = [];
    this.packets = null;
    this._clearTimer();
  }
}
