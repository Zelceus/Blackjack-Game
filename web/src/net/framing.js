// Bluetooth carries small packets, so messages are cut up and put back together.
// Each packet starts with one byte: 0x80 = first, 0x40 = last, low six bits = a number that keeps
// counting from one message to the next, so pieces of two messages can never be joined together.
const FIRST = 0x80;
const LAST = 0x40;
const MAX_MESSAGE = 16384;

export function toPackets(bytes, size, start = 0) {
  const room = Math.max(1, size - 1);
  const count = Math.max(1, Math.ceil(bytes.length / room));
  const out = [];
  for (let i = 0; i < count; i++) {
    const part = bytes.subarray(i * room, (i + 1) * room);
    const p = new Uint8Array(part.length + 1);
    p[0] = (i === 0 ? FIRST : 0) | (i === count - 1 ? LAST : 0) | ((start + i) & 0x3f);
    p.set(part, 1);
    out.push(p);
  }
  return out;
}

export class Reassembler {
  constructor() {
    this.parts = null;
    this.length = 0;
    this.next = 0;
    this.lost = 0; // how many messages arrived damaged
  }

  _fail() {
    if (this.parts) this.lost++;
    this.parts = null;
    return null;
  }

  /** Feed one packet; returns the whole message once its last packet arrives, otherwise null. */
  push(packet) {
    if (!packet.length) return this._fail();
    const head = packet[0];
    if (head & FIRST) {
      if (this.parts) this.lost++;
      this.parts = [];
      this.length = 0;
      this.next = head & 0x3f;
    } else if (!this.parts) {
      this.lost++;
      return null;
    }
    if ((head & 0x3f) !== (this.next & 0x3f)) return this._fail();
    this.next++;
    this.parts.push(packet.subarray(1));
    this.length += packet.length - 1;
    if (this.length > MAX_MESSAGE) return this._fail();
    if (!(head & LAST)) return null;
    const out = new Uint8Array(this.length);
    let at = 0;
    for (const p of this.parts) {
      out.set(p, at);
      at += p.length;
    }
    this.parts = null;
    return out;
  }
}
