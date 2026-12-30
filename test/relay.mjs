// A pretend internet: message relays that speak real MQTT to the app's own connection code, with
// delays, packets split in odd places, and relays or phones that drop off whenever a test says so.
import { OnlineRadio } from '../web/src/net/online.js';

const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

function frame(type, flags, body) {
  const head = [(type << 4) | flags];
  let left = body.length;
  do { let b = left % 128; left = Math.floor(left / 128); if (left) b |= 128; head.push(b); } while (left);
  return join([head, body]);
}

export class Internet {
  constructor({ clock, random, relays = 3 }) {
    this.clock = clock;
    this.random = random;
    this.relays = Array.from({ length: relays }, (_, i) => ({ url: `wss://relay${i}/mqtt`, up: true, clients: new Set() }));
    this.delay = [15, 90];
    this.lose = 0; // share of published messages that vanish
    this.messages = 0;
    this.seen = []; // everything a nosy stranger could collect
    this.problems = [];
  }

  phone(name) {
    const phone = { name, online: true, sockets: new Set() };
    phone.radio = new OnlineRadio({
      clock: this.clock, relays: this.relays.map((r) => r.url), makePeer: () => null,
      randomBytes: (n) => Uint8Array.from({ length: n }, () => Math.floor(this.random() * 256)),
      openSocket: (url) => this._socket(phone, this.relays.find((r) => r.url === url)),
    });
    phone.receive = phone.radio.receive.bind(phone.radio);
    return phone;
  }

  wait(range = this.delay) { return range[0] + this.random() * (range[1] - range[0]); }

  _socket(phone, relay) {
    const s = { phone, relay, open: false, buffer: new Uint8Array(0), topics: new Set(), clear: 0, inClear: 0, connected: false };
    phone.sockets.add(s);
    const api = {
      send: (bytes) => {
        if (!s.open) return;
        const copy = Uint8Array.from(bytes);
        s.inClear = Math.max(s.inClear, this.clock.now() + this.wait());
        this.clock.setTimeout(() => { if (s.open && !s.silent) this._read(s, copy); }, s.inClear - this.clock.now());
      },
      close: () => this._close(s, false),
    };
    s.api = api;
    this.clock.setTimeout(() => {
      if (!phone.online || !relay.up) { if (phone.online) this._close(s, true); return; } // no network: silence
      s.open = true;
      relay.clients.add(s);
      if (api.onopen) api.onopen({});
    }, this.wait([40, 300]));
    return api;
  }

  _close(s, tell) {
    const was = s.open;
    s.open = false;
    s.relay.clients.delete(s);
    s.phone.sockets.delete(s);
    if (tell && s.api.onclose) this.clock.setTimeout(() => s.api.onclose({}), was ? 5 : 0);
  }

  _write(s, bytes) {
    s.clear = Math.max(s.clear, this.clock.now() + this.wait());
    // Sometimes in two pieces, as real networks do.
    const cut = this.random() < 0.3 && bytes.length > 2 ? 1 + Math.floor(this.random() * (bytes.length - 1)) : bytes.length;
    for (const part of [bytes.slice(0, cut), bytes.slice(cut)]) {
      if (!part.length) continue;
      this.clock.setTimeout(() => { if (s.open && !s.silent && s.api.onmessage) s.api.onmessage({ data: part.buffer.slice(part.byteOffset, part.byteOffset + part.length) }); }, s.clear - this.clock.now());
    }
  }

  _read(s, bytes) {
    s.buffer = join([s.buffer, bytes]);
    for (;;) {
      const b = s.buffer;
      if (b.length < 2) return;
      let len = 0, size = 1, p = 1, whole = false;
      while (p < b.length) { const x = b[p++]; len += (x & 127) * size; size *= 128; if (!(x & 128)) { whole = true; break; } }
      if (!whole || b.length - p < len) return;
      this._packet(s, b[0], b.subarray(p, p + len));
      s.buffer = b.slice(p + len);
    }
  }

  _packet(s, head, body) {
    const type = head >> 4;
    const str = (at) => { const n = (body[at] << 8) | body[at + 1]; return [new TextDecoder().decode(body.subarray(at + 2, at + 2 + n)), at + 2 + n]; };
    const expect = (ok, what) => { if (!ok) this.problems.push(what); };
    if (type === 1) {
      const [name, at] = str(0);
      expect(name === 'MQTT' && body[at] === 4 && body[at + 1] === 2, 'bad CONNECT');
      const [id, end] = str(at + 4);
      expect(id.length > 8 && id.length <= 23 && end === body.length, `bad client id ${id}`);
      s.connected = true;
      this._write(s, Uint8Array.from([0x20, 2, 0, 0]));
      return;
    }
    expect(s.connected, 'spoke before connecting');
    if (type === 8 || type === 10) {
      expect((head & 15) === 2, 'bad SUBSCRIBE flags');
      let at = 2;
      let n = 0;
      while (at < body.length) { const [t, end] = str(at); at = end; if (type === 8) { at++; s.topics.add(t); } else s.topics.delete(t); n++; }
      expect(at === body.length && n > 0, 'bad SUBSCRIBE');
      this._write(s, type === 8 ? frame(9, 0, Uint8Array.from([body[0], body[1], ...Array(n).fill(0)])) : Uint8Array.from([0xb0, 2, body[0], body[1]]));
    } else if (type === 3) {
      const [topic] = str(0);
      this.messages++;
      if (this.seen.length < 4000) this.seen.push(new TextDecoder().decode(body));
      if (this.random() < this.lose) return;
      for (const c of s.relay.clients) if (c.topics.has(topic)) this._write(c, frame(3, 0, body.slice()));
    } else if (type === 12) this._write(s, Uint8Array.from([0xd0, 0]));
    else if (type === 14) this._close(s, false);
    else expect(false, `packet type ${type}`);
  }

  /** A relay goes away and takes every connection with it, or comes back. */
  relayDown(i) { const r = this.relays[i]; r.up = false; for (const s of [...r.clients]) this._close(s, true); }
  relayUp(i) { this.relays[i].up = true; }

  /** The phone loses its network. Its sockets don't notice; they simply go silent. */
  offline(phone) { phone.online = false; for (const s of phone.sockets) s.silent = true; }
  /** Back again, usually with a new address, so the old sockets stay dead. */
  onlineAgain(phone) { phone.online = true; }
}
