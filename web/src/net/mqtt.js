// One connection to a message relay: just enough of MQTT 3.1.1 to subscribe, publish and stay
// connected, over a WebSocket. It reconnects by itself for as long as it is wanted.
import { fromUtf8, utf8 } from './bytes.js';

const OPEN_WITHIN = 9000;
const PING_EVERY = 9000;
const DEAD_AFTER = 21000; // nothing heard, not even an answer to a ping
const DOUBTFUL_AFTER = 13000;
const WAIT = [500, 1000, 2000, 4000, 8000];

const CONNECT = 1;
const CONNACK = 2;
const PUBLISH = 3;
const SUBSCRIBE = 8;
const UNSUBSCRIBE = 10;
const PINGREQ = 12;
const DISCONNECT = 14;

function text(s) {
  const b = utf8(s);
  return [b.length >> 8, b.length & 255, ...b];
}

function packet(type, flags, ...parts) {
  const length = parts.reduce((n, p) => n + p.length, 0);
  const head = [(type << 4) | flags];
  let left = length;
  do {
    let byte = left % 128;
    left = Math.floor(left / 128);
    if (left > 0) byte |= 128;
    head.push(byte);
  } while (left > 0);
  const out = new Uint8Array(head.length + length);
  out.set(head, 0);
  let at = head.length;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export class Relay {
  /** `on` callbacks: up(relay), down(relay), message(relay, topic, bytes) */
  constructor({ url, clock, openSocket, id, on }) {
    this.url = url;
    this.clock = clock;
    this.openSocket = openSocket;
    this.id = id;
    this.on = on;
    this.topics = new Set();
    this.up = false;
    this.wanted = false;
    this.failures = 0;
    this.serial = 0;
    this.socket = null;
    this.timer = null;
    this.beat = null;
  }

  start() {
    if (this.wanted) return;
    this.wanted = true;
    this.failures = 0;
    this._open();
  }

  stop() {
    this.wanted = false;
    if (this.up) this._send(packet(DISCONNECT, 0));
    this._drop();
    this._clear();
  }

  /** After the app was out of sight: find out quickly whether the connection survived. */
  check() {
    if (!this.wanted) return;
    if (!this.up) {
      if (this.timer !== null && !this.socket) { this._clear(); this._open(); }
      return;
    }
    if (this.clock.now() - this.heard > DOUBTFUL_AFTER) { this._drop(); this._open(); return; }
    const { socket } = this;
    const before = this.heard;
    this._send(packet(PINGREQ, 0));
    this.clock.setTimeout(() => { if (this.socket === socket && this.up && this.heard === before) this._failed(); }, 3000);
  }

  subscribe(topic) {
    if (this.topics.has(topic)) return;
    this.topics.add(topic);
    if (this.up) this._subscribe([topic]);
  }

  unsubscribe(topic) {
    if (!this.topics.delete(topic) || !this.up) return;
    this._send(packet(UNSUBSCRIBE, 2, this._number(), text(topic)));
  }

  publish(topic, bytes) {
    if (!this.up) return false;
    this._send(packet(PUBLISH, 0, text(topic), bytes));
    return true;
  }

  // ---------------------------------------------------------------- inside

  _number() {
    this.serial = (this.serial % 65535) + 1;
    return [this.serial >> 8, this.serial & 255];
  }

  _subscribe(topics) {
    this._send(packet(SUBSCRIBE, 2, this._number(), ...topics.map((t) => [...text(t), 0])));
  }

  _send(bytes) {
    try {
      this.socket.send(bytes);
    } catch (e) { /* the close event follows */ }
  }

  _clear() {
    if (this.timer !== null) this.clock.clearTimeout(this.timer);
    this.timer = null;
  }

  _open() {
    this.timer = null;
    let socket;
    try {
      socket = this.openSocket(this.url);
    } catch (e) {
      this._again();
      return;
    }
    this.socket = socket;
    this.buffer = new Uint8Array(0);
    socket.binaryType = 'arraybuffer';
    const mine = (fn) => (e) => { if (this.socket === socket) fn(e); };
    socket.onopen = mine(() => this._send(packet(CONNECT, 0, text('MQTT'), [4, 2, 0, 30], text(this.id))));
    socket.onmessage = mine((e) => this._data(new Uint8Array(e.data)));
    socket.onclose = mine(() => this._failed());
    socket.onerror = () => {};
    this.timer = this.clock.setTimeout(() => { this.timer = null; if (!this.up) this._failed(); }, OPEN_WITHIN);
  }

  _drop() {
    const { socket } = this;
    this.socket = null;
    if (this.beat !== null) this.clock.clearTimeout(this.beat);
    this.beat = null;
    if (socket) { try { socket.close(); } catch (e) { /* already closed */ } }
    if (this.up) {
      this.up = false;
      this.on.down(this);
    }
  }

  _failed() {
    this._drop();
    this._clear();
    if (this.wanted) this._again();
  }

  _again() {
    const ms = WAIT[Math.min(this.failures++, WAIT.length - 1)];
    this.timer = this.clock.setTimeout(() => { this.timer = null; if (this.wanted) this._open(); }, ms);
  }

  _pulse() {
    this.beat = this.clock.setTimeout(() => {
      this.beat = null;
      if (!this.up) return;
      if (this.clock.now() - this.heard > DEAD_AFTER) { this._failed(); return; }
      this._send(packet(PINGREQ, 0));
      this._pulse();
    }, PING_EVERY);
  }

  /** Relays may split or join packets however they like, so collect bytes until one is whole. */
  _data(bytes) {
    this.heard = this.clock.now();
    let all = bytes;
    if (this.buffer.length) {
      all = new Uint8Array(this.buffer.length + bytes.length);
      all.set(this.buffer, 0);
      all.set(bytes, this.buffer.length);
    }
    let at = 0;
    const { socket } = this;
    while (all.length - at >= 2) {
      let length = 0;
      let size = 1;
      let p = at + 1;
      let whole = false;
      while (p < all.length && p < at + 5) {
        const byte = all[p++];
        length += (byte & 127) * size;
        size *= 128;
        if (!(byte & 128)) { whole = true; break; }
      }
      if (!whole) {
        if (p >= at + 5) { this._failed(); return; } // not MQTT
        break;
      }
      if (all.length - p < length) break;
      this._packet(all[at], all.subarray(p, p + length));
      if (this.socket !== socket) return;
      at = p + length;
    }
    this.buffer = all.slice(at);
  }

  _packet(head, body) {
    const type = head >> 4;
    if (type === CONNACK) {
      if (body[1] !== 0) { this._failed(); return; }
      this._clear();
      this.up = true;
      this.failures = 0;
      if (this.topics.size) this._subscribe([...this.topics]);
      this._pulse();
      this.on.up(this);
    } else if (type === PUBLISH && body.length >= 2) {
      const n = (body[0] << 8) | body[1];
      const from = 2 + n + ((head & 6) ? 2 : 0);
      this.on.message(this, fromUtf8(body.subarray(2, 2 + n)), body.subarray(from));
    }
  }
}
