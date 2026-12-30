// Playing over the internet. This stands in for a phone's Bluetooth: it takes the same commands and
// reports the same events, so rooms, passwords, rejoining and the game itself work exactly alike.
//
// Two phones first meet through public message relays (relays.js), found by the room's code. While
// they play, they also try to open a direct phone-to-phone connection; when that works the game
// moves onto it, and if it breaks the relays take over again without anyone noticing.
import { fromBase64, fromUtf8, toBase64, utf8 } from './bytes.js';
import { Relay } from './mqtt.js';
import { Radio } from './radio.js';
import { ADDRESS_HELPERS, RELAYS } from './relays.js';
import { keysFor, seal, unseal } from './seal.js';
import { hex, sha256 } from './sha256.js';

const ROOT = 'blazin-blackjack/3';
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // nothing that looks like something else
export const CODE_LENGTH = 6;

const ANNOUNCE_EVERY = 2000;
const KNOCK_EVERY = 800;
const KNOCK_FOR = 9000;
const SIZE = 12000; // bytes per packet; a whole table fits many times over
const WINDOW = 4; // packets on their way before the next one has to wait
const ACK_AFTER = 40;
const GIVE_UP = 15000;
const OFFLINE_AFTER = 9000;
const IDLE_FOR = 20000;
const DIRECT_TRIES = 3;
const DIRECT_AGAIN = 20000;
const GATHER = 2500;
const DIRECT_QUIET = 7000; // both sides speak every few seconds, so this much silence is suspicious

// The first byte of every message.
const KNOCK = 1;
const WELCOME = 2;
const DATA = 3;
const ACK = 4;
const BYE = 5;
// What a DATA message carries.
const GAME = 0;
const SIGNAL = 1;

const PUBLIC = keysFor('the open list'); // for rooms that anyone with the app may find
const roomTopic = (code) => `${ROOT}/r/${hex(sha256(utf8(`room:${code}`))).slice(0, 24)}`;
const OPEN_LIST = `${ROOT}/open`;

/** What someone typed, as a room code: spaces and dashes don't matter, nor do small letters. */
export function tidyCode(typed) {
  return String(typed).toUpperCase().replace(/[^A-HJKMNP-Z2-9]/g, '').slice(0, CODE_LENGTH);
}
/** "KTR4M9" is easier to read out as "KTR 4M9". */
export const spokenCode = (code) => `${code.slice(0, 3)} ${code.slice(3)}`;

const systemRandom = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n));

function systemPeer() {
  const Peer = globalThis.RTCPeerConnection;
  return Peer ? new Peer({ iceServers: [{ urls: ADDRESS_HELPERS }] }) : null;
}

export class OnlineRadio extends Radio {
  constructor({
    clock, relays = globalThis.BLAZIN_RELAYS || RELAYS, openSocket = (url) => new globalThis.WebSocket(url, 'mqtt'),
    makePeer = systemPeer, randomBytes = systemRandom,
  }) {
    super((cmd) => this._command(cmd));
    this.clock = clock;
    this.makePeer = makePeer;
    this.randomBytes = randomBytes;
    this.wires = new Map(); // host: by guest number, guest: by room code
    this.closed = new Set(); // guests we have said goodbye to
    this.room = null; // the room we host: { code, listed, keys, topic, advert }
    this.scanning = false;
    this.seeking = new Set(); // codes of rooms to look for, listed or not
    this.preparing = null;
    this.ticker = null;
    this.idle = null;
    const id = `bj${hex(randomBytes(9))}`;
    this.relays = relays.map((url, i) => new Relay({
      url, clock, openSocket, id: id + i,
      on: { up: () => this._relayUp(), down: () => this._relayDown(), message: (r, topic, bytes) => this._message(r, topic, bytes) },
    }));
  }

  get up() {
    return this.relays.some((r) => r.up);
  }

  /** News for the game never arrives in the middle of a command, just as with real Bluetooth. */
  _emit(event) {
    Promise.resolve().then(() => this.receive(event));
  }

  // ---------------------------------------------------------------- the App's own controls

  newCode() {
    let code = '';
    while (code.length < CODE_LENGTH) {
      const [b] = this.randomBytes(1);
      if (b < 248) code += LETTERS[b % 31]; // 248 = 8 x 31, so every letter is equally likely
    }
    return code;
  }

  /** Decide which room the next `host` command opens. Returns its code. */
  setRoom({ code = this.newCode(), listed }) {
    this.room = { code, listed, keys: keysFor(code), topic: roomTopic(code), advert: null };
    return code;
  }

  setListed(listed) {
    if (!this.room || this.room.listed === listed) return;
    if (!listed) this._announce(true, true); // take it off everyone's list at once
    this.room.listed = listed;
    this._announce();
  }

  /** Also look for one particular room, which may not be in the open list. */
  seek(code) {
    this.seeking.add(code);
    if (this.scanning) this._listen(`${roomTopic(code)}/a`);
  }

  /** The app is back in view, where connections may have died without a word. */
  wake() {
    for (const r of this.relays) r.check();
    for (const w of this.wires.values()) w.hurry();
  }

  // ---------------------------------------------------------------- commands, as for Bluetooth

  _command(cmd) {
    switch (cmd.c) {
      case 'prepare': this._prepare(cmd.role); break;
      case 'host': this._host(cmd); break;
      case 'unhost': this._unhost(); break;
      case 'scan': this._scan(cmd.on); break;
      case 'connect': this._connect(cmd.id, cmd.k); break;
      case 'drop': {
        const w = this.wires.get(cmd.id);
        if (w) { w.bye(); this._remove(w); }
        break;
      }
      case 'send': {
        const w = this.wires.get(cmd.id);
        if (w && w.open) w.sendGame(fromBase64(cmd.d));
        else this._emit({ e: 'sent', id: cmd.id, ok: false });
        break;
      }
      default:
    }
    this._watchIdle();
  }

  _start() {
    for (const r of this.relays) r.start();
  }

  /** Nothing to do online any more? Then hang up, after a moment. */
  _watchIdle() {
    if (this.idle !== null) this.clock.clearTimeout(this.idle);
    this.idle = null;
    if (this.scanning || this.wires.size || (this.room && this.room.advert) || this.preparing) return;
    this.idle = this.clock.setTimeout(() => {
      this.idle = null;
      for (const r of this.relays) r.stop();
    }, IDLE_FOR);
  }

  _prepare(role) {
    this._start();
    if (this.preparing) this.clock.clearTimeout(this.preparing.timer);
    this.preparing = null;
    if (this.up) { this._emit({ e: 'radio', role, s: 'ready' }); return; }
    for (const r of this.relays) r.check();
    const mine = { role, timer: null };
    mine.timer = this.clock.setTimeout(() => {
      // Keep trying, but say so: 'ready' follows by itself if a relay answers after all.
      if (this.preparing === mine) this._emit({ e: 'radio', role, s: 'offline' });
    }, OFFLINE_AFTER);
    this.preparing = mine;
  }

  /** Stop waiting for a connection on behalf of a screen that is gone. */
  unprepare() {
    if (this.preparing) this.clock.clearTimeout(this.preparing.timer);
    this.preparing = null;
    this._watchIdle();
  }

  _relayUp() {
    if (this.preparing) {
      const { role, timer } = this.preparing;
      this.clock.clearTimeout(timer);
      this.preparing = null;
      this._emit({ e: 'radio', role, s: 'ready' });
    }
    if (this.room && this.room.advert) this._announce();
    for (const w of this.wires.values()) w.hurry();
  }

  _relayDown() {
    if (!this.up && this.room && this.room.advert) this._emit({ e: 'hosting', ok: false, why: 'offline' });
  }

  _listen(topic) { for (const r of this.relays) r.subscribe(topic); }
  _ignore(topic) { for (const r of this.relays) r.unsubscribe(topic); }
  _publish(topic, bytes, keys, only) {
    const sealed = seal(keys, bytes, this.randomBytes);
    let sent = false;
    for (const r of only ? [only] : this.relays) sent = r.publish(topic, sealed) || sent;
    return sent;
  }

  // ---------------------------------------------------------------- hosting

  _host({ uuid, tail }) {
    if (!this.room) this.setRoom({ listed: true });
    this._start();
    if (!this.room.advert) this._listen(`${this.room.topic}/h`);
    this.room.advert = { u: uuid, m: tail };
    this._announce();
    if (this.ticker === null) {
      const tick = () => { this.ticker = this.clock.setTimeout(tick, ANNOUNCE_EVERY); this._announce(); };
      this.ticker = this.clock.setTimeout(tick, ANNOUNCE_EVERY);
    }
  }

  _announce(over, listOnly) {
    const { room } = this;
    if (!room || !room.advert) return;
    const words = utf8(JSON.stringify({ c: room.code, ...(over ? { x: 1 } : room.advert) }));
    if (!listOnly) {
      const ok = this._publish(`${room.topic}/a`, words, room.keys);
      if (ok && !over) this._emit({ e: 'hosting', ok: true });
    }
    if (room.listed) this._publish(OPEN_LIST, words, PUBLIC);
  }

  _unhost() {
    if (this.ticker !== null) this.clock.clearTimeout(this.ticker);
    this.ticker = null;
    for (const w of [...this.wires.values()]) if (w.hosting) { w.bye(); this._remove(w); }
    if (!this.room) return;
    if (this.room.advert) {
      this._announce(true);
      this._ignore(`${this.room.topic}/h`);
    }
    this.room = null;
  }

  // ---------------------------------------------------------------- finding rooms

  _scan(on) {
    if (Boolean(on) === this.scanning) return;
    this.scanning = Boolean(on);
    if (on) this._start();
    const topics = [OPEN_LIST, ...[...this.seeking].map((c) => `${roomTopic(c)}/a`)];
    for (const t of topics) { if (on) this._listen(t); else this._ignore(t); }
  }

  _advert(bytes) {
    let ad;
    try { ad = JSON.parse(fromUtf8(bytes)); } catch (e) { return; }
    if (!ad || typeof ad.c !== 'string' || tidyCode(ad.c) !== ad.c || ad.c.length !== CODE_LENGTH) return;
    if (ad.x) this._emit({ e: 'gone', id: ad.c });
    else if (typeof ad.u === 'string') this._emit({ e: 'found', id: ad.c, u: [ad.u], m: ad.m || null, n: null, r: 0 });
  }

  // ---------------------------------------------------------------- connections

  _connect(code, k) {
    const old = this.wires.get(code);
    if (old) { old.bye(); this._remove(old); }
    this._start();
    this.seeking.add(code); // if the connection breaks, look for this room again, listed or not
    const guest = hex(this.randomBytes(8));
    const topic = roomTopic(code);
    const w = new Wire(this, { id: code, guest, keys: keysFor(code), out: `${topic}/h`, hosting: false, k });
    w.inbox = `${topic}/g/${guest}`;
    this.wires.set(code, w);
    this._listen(w.inbox);
    const until = this.clock.now() + KNOCK_FOR;
    const knock = () => {
      w.knocking = null;
      if (w.open || w.dead) return;
      if (this.clock.now() >= until) { this._remove(w); this._emit({ e: 'down', id: code, k, why: 'connect' }); return; }
      w.raw([KNOCK]);
      w.knocking = this.clock.setTimeout(knock, KNOCK_EVERY);
    };
    knock();
  }

  _remove(w) {
    if (this.wires.get(w.id) === w) this.wires.delete(w.id);
    if (w.inbox) this._ignore(w.inbox);
    if (w.hosting) {
      this.closed.add(w.id);
      if (this.closed.size > 200) this.closed.delete(this.closed.values().next().value);
    }
    w.stop();
    this._watchIdle();
  }

  /** A connection that ended for any reason other than our own `drop`. */
  _lost(w, why) {
    if (this.wires.get(w.id) !== w) return;
    this._remove(w);
    this._emit(w.hosting ? { e: 'down', id: w.id, why } : { e: 'down', id: w.id, k: w.k, why });
  }

  _message(relay, topic, sealed) {
    if (topic === OPEN_LIST) {
      const ad = this.scanning && unseal(PUBLIC, sealed);
      if (ad) this._advert(ad);
      return;
    }
    const { room } = this;
    if (room && topic === `${room.topic}/h`) {
      const m = unseal(room.keys, sealed);
      if (m && m.length >= 9) this._fromGuest(m, relay);
      return;
    }
    for (const w of this.wires.values()) {
      if (w.inbox !== topic) continue;
      const m = unseal(w.keys, sealed);
      if (m && m.length >= 9) w.receive(m, relay);
      return;
    }
    if (this.scanning && topic.endsWith('/a')) {
      for (const code of this.seeking) {
        if (topic !== `${roomTopic(code)}/a`) continue;
        const ad = unseal(keysFor(code), sealed);
        if (ad) this._advert(ad);
      }
    }
  }

  _fromGuest(m, relay) {
    const { room } = this;
    const guest = hex(m.subarray(1, 9));
    let w = this.wires.get(guest);
    if (!w) {
      if (m[0] === BYE || !room.advert) return;
      const out = `${room.topic}/g/${guest}`;
      if (m[0] !== KNOCK || this.closed.has(guest)) {
        // Someone we no longer know: tell them, so they can join again.
        this._publish(out, new Uint8Array([BYE, ...m.subarray(1, 9)]), room.keys, relay);
        return;
      }
      w = new Wire(this, { id: guest, guest, keys: room.keys, out, hosting: true });
      w.open = true;
      this.wires.set(guest, w);
      this._watchIdle();
      this._emit({ e: 'up', id: guest, size: SIZE });
    }
    w.receive(m, relay);
  }
}

/** One phone on the other end, over whichever path works: every packet is numbered and confirmed. */
class Wire {
  constructor(radio, { id, guest, keys, out, hosting, k }) {
    Object.assign(this, { radio, id, guest, keys, out, hosting, k });
    this.clock = radio.clock;
    this.mark = Uint8Array.from(guest.match(/../g), (x) => parseInt(x, 16));
    this.open = false;
    this.dead = false;
    this.best = null; // the relay that last brought something from them
    this.next = 1;
    this.sending = []; // packets not confirmed yet
    this.owed = false; // the game is waiting to hear that its last packet is on its way
    this.expect = 1;
    this.early = new Map();
    this.rtt = 400;
    this.ackTimer = null;
    this.resend = null;
    this.direct = null; // the open phone-to-phone channel
    this.peer = null;
    this.tries = 0;
    this.directTimer = null;
    this.directHeard = 0;
  }

  // ---------------------------------------------------------------- sending

  /** Put bytes on the way: a single path normally, every path when in doubt. */
  raw(head, body, everywhere) {
    const bytes = new Uint8Array(9 + (head.length - 1) + (body ? body.length : 0));
    bytes[0] = head[0];
    bytes.set(this.mark, 1);
    bytes.set(head.slice(1), 9);
    if (body) bytes.set(body, 9 + head.length - 1);
    const { direct, best } = this;
    if (direct && direct.readyState === 'open') {
      try {
        direct.send(seal(this.keys, bytes, this.radio.randomBytes));
        if (!everywhere && this.clock.now() - this.directHeard < DIRECT_QUIET) return;
      } catch (e) { /* the relays will do */ }
    }
    const only = !everywhere && best && best.up ? best : null;
    this.radio._publish(this.out, bytes, this.keys, only);
  }

  _number(n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }

  sendGame(bytes) {
    this._send(GAME, bytes);
    if (this.sending.length <= WINDOW) this.radio._emit({ e: 'sent', id: this.id, ok: true });
    else this.owed = true;
  }

  _send(kind, bytes) {
    const now = this.clock.now();
    const p = { n: this.next++, kind, bytes, first: now, last: now, tries: 1 };
    this.sending.push(p);
    this._post(p);
    this._watch();
  }

  _post(p, everywhere) {
    this._acked();
    this.raw([DATA, ...this._number(p.n), ...this._number(this.expect - 1), p.kind], p.bytes, everywhere);
  }

  _acked() {
    if (this.ackTimer !== null) this.clock.clearTimeout(this.ackTimer);
    this.ackTimer = null;
  }

  _watch() {
    if (this.resend !== null || !this.sending.length) return;
    this.resend = this.clock.setTimeout(() => {
      this.resend = null;
      this._again();
    }, 200);
  }

  _again() {
    if (this.dead || !this.sending.length) return;
    const now = this.clock.now();
    if (now - this.sending[0].first > GIVE_UP) {
      this.radio._lost(this, 'lost');
      return;
    }
    for (const p of this.sending) {
      const wait = Math.min(4000, Math.max(500, this.rtt * 2 + 250) * 1.6 ** (p.tries - 1));
      if (now - p.last < wait) continue;
      p.last = now;
      p.tries++;
      this._post(p, true);
    }
    this._watch();
  }

  /** Something changed for the better: don't wait to send what is still unconfirmed. */
  hurry() {
    for (const p of this.sending) { p.last = this.clock.now(); this._post(p, true); }
  }

  bye() {
    this.raw([BYE], null, true);
  }

  // ---------------------------------------------------------------- receiving

  receive(m, via) {
    if (this.dead || hex(m.subarray(1, 9)) !== this.guest) return;
    const type = m[0];
    if (via === 'direct') this.directHeard = this.clock.now();
    else this.best = via;
    if (type === KNOCK) {
      if (this.hosting) this.raw([WELCOME]);
      return;
    }
    if (type === WELCOME) {
      if (this.hosting || this.open) return;
      this.open = true;
      this.radio._emit({ e: 'up', id: this.id, k: this.k, size: SIZE });
      this._reachOut(300);
      return;
    }
    if (type === BYE) {
      this.radio._lost(this, 'lost');
      return;
    }
    if (!this.open) return;
    const view = new DataView(m.buffer, m.byteOffset, m.length);
    if (type === ACK && m.length >= 13) this._confirm(view.getUint32(9));
    if (type !== DATA || m.length < 18) return;
    this._confirm(view.getUint32(13));
    if (this.dead) return;
    const n = view.getUint32(9);
    if (n >= this.expect && n < this.expect + 500) this.early.set(n, { kind: m[17], bytes: m.slice(18) });
    while (this.early.has(this.expect)) {
      const p = this.early.get(this.expect);
      this.early.delete(this.expect++);
      if (p.kind === GAME) this.radio._emit({ e: 'data', id: this.id, d: toBase64(p.bytes) });
      else if (p.kind === SIGNAL) this._signal(p.bytes);
    }
    if (this.ackTimer === null) {
      this.ackTimer = this.clock.setTimeout(() => {
        this.ackTimer = null;
        if (!this.dead) this.raw([ACK, ...this._number(this.expect - 1)]);
      }, ACK_AFTER);
    }
  }

  _confirm(n) {
    const now = this.clock.now();
    while (this.sending.length && this.sending[0].n <= n) {
      const p = this.sending.shift();
      if (p.tries === 1) this.rtt += (now - p.first - this.rtt) * 0.2;
    }
    if (this.owed && this.sending.length <= WINDOW) {
      this.owed = false;
      this.radio._emit({ e: 'sent', id: this.id, ok: true });
    }
  }

  // ---------------------------------------------------------------- the direct connection

  /** The guest makes the offer, after a moment; the host only ever answers. */
  _reachOut(ms) {
    if (this.dead || this.tries >= DIRECT_TRIES || this.directTimer !== null) return;
    this.directTimer = this.clock.setTimeout(() => {
      this.directTimer = null;
      if (this.dead || this.direct) return;
      this.tries++;
      this._offer().catch(() => this._hangUp());
      this._reachOutLater();
    }, ms);
  }

  _reachOutLater() {
    this._reachOut(DIRECT_AGAIN);
  }

  _newPeer() {
    this._hangUp();
    const peer = this.radio.makePeer();
    if (!peer) return null;
    this.peer = peer;
    peer.onconnectionstatechange = () => {
      if (this.peer === peer && ['failed', 'closed'].includes(peer.connectionState)) this._hangUp();
    };
    return peer;
  }

  _channel(peer, channel) {
    channel.binaryType = 'arraybuffer';
    channel.onopen = () => {
      if (this.peer !== peer || this.dead) return;
      this.directHeard = this.clock.now();
      this.direct = channel;
    };
    channel.onmessage = (e) => {
      if (this.peer !== peer || this.dead) return;
      const m = unseal(this.keys, new Uint8Array(e.data));
      if (m && m.length >= 9) this.receive(m, 'direct');
    };
    channel.onclose = () => { if (this.peer === peer) this._hangUp(); };
  }

  /** Our description, once the phone has worked out how it can be reached. */
  async _described(peer) {
    if (peer.iceGatheringState !== 'complete') {
      await new Promise((done) => {
        const t = this.clock.setTimeout(done, GATHER);
        peer.onicegatheringstatechange = () => {
          if (peer.iceGatheringState === 'complete') { this.clock.clearTimeout(t); done(); }
        };
      });
    }
    return peer.localDescription.sdp;
  }

  async _offer() {
    const peer = this._newPeer();
    if (!peer) { this.tries = DIRECT_TRIES; return; }
    this._channel(peer, peer.createDataChannel('table'));
    await peer.setLocalDescription(await peer.createOffer());
    const o = await this._described(peer);
    if (this.peer === peer && !this.dead) this._send(SIGNAL, utf8(JSON.stringify({ o })));
  }

  async _signal(bytes) {
    try {
      const { o, a } = JSON.parse(fromUtf8(bytes));
      if (o && this.hosting) {
        const peer = this._newPeer();
        if (!peer) return;
        peer.ondatachannel = (e) => this._channel(peer, e.channel);
        await peer.setRemoteDescription({ type: 'offer', sdp: o });
        await peer.setLocalDescription(await peer.createAnswer());
        const sdp = await this._described(peer);
        if (this.peer === peer && !this.dead) this._send(SIGNAL, utf8(JSON.stringify({ a: sdp })));
      } else if (a && !this.hosting && this.peer) {
        await this.peer.setRemoteDescription({ type: 'answer', sdp: a });
      }
    } catch (e) {
      this._hangUp(); // the relays carry on
    }
  }

  _hangUp() {
    const { peer } = this;
    const had = this.direct;
    this.peer = null;
    this.direct = null;
    if (peer) { try { peer.close(); } catch (e) { /* already gone */ } }
    if (had && !this.dead) this.hurry();
    if (had && !this.hosting) { this.tries = 0; this._reachOutLater(); }
  }

  stop() {
    this.dead = true;
    this._hangUp();
    for (const t of [this.ackTimer, this.resend, this.knocking, this.directTimer]) if (t !== null && t !== undefined) this.clock.clearTimeout(t);
    this.sending = [];
  }
}
