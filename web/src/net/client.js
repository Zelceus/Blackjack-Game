import { RULES } from '../core/rules.js';
import { cleanPlayerName } from './host.js';
import { decodeAdvert, PROTOCOL } from './advert.js';
import { IconBook, IconSwap, isIconId } from './icons.js';
import { Link } from './radio.js';
import { sha256Hex } from './sha256.js';

export const REFRESH = 2000; // the room list refreshes every two seconds
const FORGET_AFTER = 6500;
const CONNECT_WITHIN = 25000;
const JOIN_WITHIN = 45000;
const ANSWER_WITHIN = 12000;
const GREET_EVERY = 2500;
const REJOIN_WITHIN = 75000; // the table waits for the first thirty seconds of it, see HOLD in host.js
const QUIET_AFTER = 9000;
const GONE_AFTER = 16000;
const AWAKE_WITHIN = 6000;

/** Listens for rooms and hands over a fresh list every two seconds. */
export class RoomFinder {
  constructor({ radio, clock, onList }) {
    this.radio = radio;
    this.clock = clock;
    this.onList = onList;
    this.rooms = new Map();
    this.running = false;
    this.off = null;
    this.timer = null;
  }

  start() {
    if (this.running) return;
    this.running = true;
    const offs = [
      this.radio.on('found', (e) => this._found(e)),
      // Online, a room that closes says so; over Bluetooth it just falls silent.
      this.radio.on('gone', (e) => { for (const [id, r] of this.rooms) if (r.address === e.id) { this.rooms.delete(id); this._emit(); } }),
    ];
    this.off = () => { for (const off of offs) off(); };
    this.radio.command({ c: 'scan', on: true });
    this._refresh();
  }

  stop() {
    if (!this.running) return;
    this.running = false;
    this.off();
    this.clock.clearTimeout(this.timer);
    this.radio.command({ c: 'scan', on: false });
  }

  _found(e) {
    const room = decodeAdvert(e.u, [e.m, e.n]);
    if (!room) return;
    const old = this.rooms.get(room.id);
    this.rooms.set(room.id, {
      ...room,
      address: e.id,
      signal: e.r,
      seen: this.clock.now(),
      order: old ? old.order : this.rooms.size + this.clock.now(),
    });
    if (!old) this._emit(); // show a new room straight away
  }

  _emit() {
    this.onList([...this.rooms.values()].sort((a, b) => a.order - b.order));
  }

  _refresh() {
    this.timer = this.clock.setTimeout(() => this._refresh(), REFRESH);
    const now = this.clock.now();
    for (const [id, r] of this.rooms) if (now - r.seen > FORGET_AFTER) this.rooms.delete(id);
    this._emit();
  }
}

/**
 * A phone that joined someone else's room.
 *
 * `ui` callbacks: status(state, info), lobby(state, me), started(seat, options), view(view), notice(text, shown), quiet(bool),
 * and optionally away(state) and faces(ids), as in HostSession.
 * States: connecting, password, lobby, playing, reconnecting, closed
 *
 * With the `token` of an earlier visit the host gives the player their old seat back.
 */
export class ClientSession {
  constructor({ radio, clock, name, icon = '', icons = new IconBook(), room, token = null, ui }) {
    this.radio = radio;
    this.clock = clock;
    this.name = cleanPlayerName(name);
    this.icon = icon;
    this.icons = icons;
    this.swap = null; // passes pictures to and from the host
    this.faces = [];
    this.waits = false; // whether this host stops the game for someone who drops out (since version 1.5)
    this.room = room;
    this.ui = ui;
    this.state = 'connecting';
    this.link = null;
    this.address = null;
    this.token = token;
    this.password = null;
    this.nonce = null;
    this.seat = -1;
    this.joined = false; // been let into the room at least once
    this.inGame = false;
    this.joinBy = 0;
    this.attempt = 0;
    this.finder = null;
    this.rejoinBy = 0;
    this.quiet = false;
    this.asked = 0; // "are you still there?" questions sent, and the last one answered
    this.answered = 0;
    this.welcomed = false; // the host has replied to our hello on this connection
    this.timers = new Set();
    this.waitTimer = null;
    this.watch = null;
    this.off = [
      radio.on('up', (e) => this._up(e)),
      // `k` numbers each attempt, so late news about an old connection can't be mistaken for the new one.
      radio.on('down', (e) => { if (e.id === this.address && e.k === this.attempt) this._lost(e.why); }),
      radio.on('size', (e) => { if (this.link && e.id === this.address) this.link.size = e.size; }),
      radio.on('data', (e) => { if (this.link && e.id === this.address) this.link.handleData(e.d); }),
      radio.on('sent', (e) => { if (this.link && e.id === this.address) this.link.handleSent(e.ok !== false); }),
    ];
  }

  join() {
    this.joinBy = this.clock.now() + JOIN_WITHIN;
    this._set('connecting');
    this._connect(this.room.address);
  }

  _set(state, info) {
    this.state = state;
    this.ui.status(state, info || {});
  }

  _expect(ms, fn) {
    this._clearWait();
    this.waitTimer = this.clock.setTimeout(() => {
      this.waitTimer = null;
      fn();
    }, ms);
  }

  _clearWait() {
    if (this.waitTimer !== null) this.clock.clearTimeout(this.waitTimer);
    this.waitTimer = null;
  }

  _connect(address) {
    this.address = address;
    this.attempt++;
    this.radio.command({ c: 'connect', id: address, k: this.attempt });
    this._expect(CONNECT_WITHIN, () => this._giveUp('timeout'));
  }

  /** Hang up ourselves and carry on as if the connection had broken. */
  _giveUp(why) {
    this.radio.command({ c: 'drop', id: this.address });
    this._lost(why);
  }

  _up(e) {
    if (this.state === 'closed' || e.id !== this.address || e.k !== this.attempt) return;
    this._unlink();
    this.link = new Link({
      radio: this.radio,
      clock: this.clock,
      id: e.id,
      size: e.size || 20,
      onMessage: (m) => this._message(m),
      onBroken: () => this._giveUp('broken'),
    });
    this.swap = new IconSwap({ book: this.icons, clock: this.clock, link: this.link, onIcon: () => { if (this.ui.faces) this.ui.faces(this.faces); } });
    const hello = { t: 'hi', v: PROTOCOL, n: this.name, f: this.icon };
    if (this.token) hello.k = this.token;
    this.welcomed = false;
    this._greet(this.link, hello);
    this._expect(ANSWER_WITHIN, () => this._giveUp('timeout'));
    this._startWatch();
  }

  _unlink() {
    if (this.link) this.link.close();
    if (this.swap) this.swap.stop();
    this.link = this.swap = null;
  }

  /** Say hello until the host replies. It ignores repeats, so one too many does no harm. */
  _greet(link, hello) {
    link.send(hello, 'hi');
    const t = this.clock.setTimeout(() => {
      this.timers.delete(t);
      if (this.state !== 'closed' && this.link === link && !link.closed && !this.welcomed) this._greet(link, hello);
    }, GREET_EVERY);
    this.timers.add(t);
  }

  // The host pings every few seconds, so silence means trouble. A long silence can mean the host has
  // given up on this phone while the connection itself stays up (an iPhone host can't hang up), so
  // then we hang up and join again.
  _startWatch() {
    if (this.watch !== null) this.clock.clearTimeout(this.watch);
    const look = () => {
      this.watch = null;
      if (this.state === 'closed' || !this.link || this.link.closed) return;
      const silence = this.clock.now() - this.link.lastHeard;
      if (silence > GONE_AFTER) {
        this._giveUp('timeout');
        return;
      }
      const quiet = silence > QUIET_AFTER;
      if (quiet !== this.quiet) {
        this.quiet = quiet;
        this.ui.quiet(quiet);
      }
      this.watch = this.clock.setTimeout(look, 1000);
    };
    this.watch = this.clock.setTimeout(look, 1000);
  }

  /** The app is back in view. While it was away the host may have moved on without us, so check. */
  wake() {
    const { link } = this;
    if (!link || link.closed || !['lobby', 'playing'].includes(this.state)) return;
    // Only a reply to this very question counts: old messages that piled up meanwhile prove nothing.
    const question = ++this.asked;
    link.send({ t: 'ping', q: question }, 'ping');
    const t = this.clock.setTimeout(() => {
      this.timers.delete(t);
      if (this.state !== 'closed' && this.link === link && !link.closed && this.answered < question) this._giveUp('timeout');
    }, AWAKE_WITHIN);
    this.timers.add(t);
  }

  _message(m) {
    if (this.state === 'closed') return;
    if (this.quiet) {
      this.quiet = false;
      this.ui.quiet(false);
    }
    if (['room', 'ok', 'no', 'lob', 'go'].includes(m.t)) this.welcomed = true;
    switch (m.t) {
      case 'room':
        this.nonce = m.c;
        this.room = { ...this.room, name: m.n || this.room.name };
        this._clearWait();
        if (this.password !== null) this._sendPassword();
        else this._set('password', { room: this.room });
        break;
      case 'no':
        this._refused(m);
        break;
      case 'ok':
        this.token = m.k;
        this.waits = m.f === 1;
        this.joined = true;
        this._clearWait();
        break;
      case 'lob':
        this._clearWait();
        this.inGame = false;
        if (this.state !== 'lobby') this._set('lobby');
        this.ui.lobby(m.l, m.me);
        break;
      case 'go':
        this._clearWait();
        this.seat = m.s;
        this.inGame = true;
        this._set('playing');
        this.ui.started(m.s, m.o);
        break;
      case 'v':
        if (this.state === 'playing') this.ui.view(m.view);
        break;
      case 'note':
        this.ui.notice(String(m.x), m.w === 1);
        break;
      case 'away':
        if (this.state === 'playing' && Array.isArray(m.l) && this.ui.away) {
          this.ui.away({ paused: m.p === 1, seats: m.l.filter((x) => Array.isArray(x)).map(([seat, left]) => ({ seat: Number(seat), left: Number(left) })) });
        }
        break;
      case 'faces':
        if (!Array.isArray(m.l)) break;
        this.faces = m.l.slice(0, RULES.seats).map((id) => (isIconId(id) ? id : ''));
        for (const id of this.faces) if (id) this.swap.want(id);
        if (this.ui.faces) this.ui.faces(this.faces);
        break;
      case 'want':
      case 'pic':
        this.swap.message(m);
        break;
      case 'ping':
        this.link.send({ t: 'pong' }, 'pong');
        break;
      case 'pong':
        this.answered = m.q;
        break;
      case 'damaged':
        this.link.send({ t: 'rs' }, 'rs');
        break;
      default:
    }
  }

  _refused(m) {
    this._clearWait();
    if (m.w === 'password') {
      this.password = null;
      this._set('password', { room: this.room, wrong: true, left: m.left });
      return;
    }
    this._close(m.w);
  }

  tryPassword(text) {
    if (this.state !== 'password' || !this.link) return;
    this.password = text;
    this._sendPassword();
  }

  _sendPassword() {
    this.link.send({ t: 'pw', h: sha256Hex(`${this.nonce}:${this.password}`) });
    this._expect(ANSWER_WITHIN, () => this._giveUp('timeout'));
  }

  _lost(why) {
    if (this.state === 'closed') return;
    this._clearWait();
    this._unlink();
    if (!this.joined) {
      // A host's Bluetooth address can change between being listed and being tapped (another player
      // joining is enough), so look the room up again before giving up.
      if (this.state === 'connecting') this._find(this.joinBy, why === 'timeout' ? 'timeout' : 'connect');
      else this._close('lost');
      return;
    }
    if (this.state !== 'reconnecting') {
      this.rejoinBy = this.clock.now() + REJOIN_WITHIN;
      this._set('reconnecting');
    }
    this._find(this.rejoinBy, 'lost');
  }

  /** Look for the same room again and connect to wherever it is now; give up with `why` after `until`. */
  _find(until, why) {
    if (this.finder) this.finder.stop();
    const left = until - this.clock.now();
    if (left <= 0) {
      this._close(why);
      return;
    }
    const { state } = this;
    let found = false;
    this.finder = new RoomFinder({
      radio: this.radio,
      clock: this.clock,
      onList: (rooms) => {
        const room = rooms.find((r) => r.id === this.room.id);
        if (!room || found || this.state !== state) return;
        found = true;
        this._clearWait();
        // Not from inside the scan callback: let the search finish starting before stopping it.
        const t = this.clock.setTimeout(() => {
          this.timers.delete(t);
          if (this.state !== state) return;
          this.finder.stop();
          this._connect(room.address);
        }, 50);
        this.timers.add(t);
      },
    });
    this.finder.start();
    if (!found) this._expect(left, () => this._close(why));
  }

  _close(why) {
    if (this.state === 'closed') return;
    this._clearWait();
    if (this.watch !== null) this.clock.clearTimeout(this.watch);
    for (const t of this.timers) this.clock.clearTimeout(t);
    if (this.finder) this.finder.stop();
    this._unlink();
    for (const off of this.off) off();
    if (this.address) this.radio.command({ c: 'drop', id: this.address });
    this._set('closed', { why });
  }

  setReady(ready) {
    if (this.state === 'lobby') this.link.send({ t: 'rd', r: ready ? 1 : 0 }, 'ready');
  }

  /** The player picked another icon. */
  setIcon(id) {
    this.icon = id;
    if (this.waits && this.link && ['lobby', 'playing'].includes(this.state)) this.link.send({ t: 'me', f: id }, 'me');
  }

  // Taps at the table go to the host. A repeated tap replaces one that hasn't gone out yet, so
  // impatient fingers can't build up a queue on a slow connection.
  _bets(t, b, replace) {
    if (this.state === 'playing' && this.link) this.link.send({ t, b: b.bet, m: b.match, s: b.tie, h: b.sevens }, replace);
  }
  placeBets(bets) { this._bets('b', bets, 'bets'); }
  ready(bets) { this._bets('d', bets, 'deal'); }
  insure(yes) { if (this.state === 'playing' && this.link) this.link.send({ t: 'i', y: yes ? 1 : 0 }, 'insure'); }
  act(move, turn) { if (this.state === 'playing' && this.link) this.link.send({ t: 'a', m: move, k: turn }, 'move'); }
  cut(at, turn) { if (this.state === 'playing' && this.link) this.link.send({ t: 'c', p: at, k: turn }, 'cut'); }
  buyIn() { if (this.state === 'playing' && this.link) this.link.send({ t: 'buy' }, 'buy'); }

  /** Leave the room. Resolves once Bluetooth is free again. */
  leave() {
    if (!this._leaving) this._leaving = new Promise((resolve) => this._leave(resolve));
    return this._leaving;
  }

  _leave(done) {
    const { link, address } = this;
    if (this.state === 'closed' || !link || link.closed) {
      this._close('left');
      done();
      return;
    }
    link.send({ t: 'bye' });
    // Stop listening now, but let the goodbye go out before hanging up.
    this.state = 'closed';
    if (this.swap) this.swap.stop();
    this._clearWait();
    if (this.watch !== null) this.clock.clearTimeout(this.watch);
    const until = this.clock.now() + 1500;
    const finish = () => {
      if (!link.idle && !link.closed && this.clock.now() < until) {
        this.clock.setTimeout(finish, 60);
        return;
      }
      this.clock.setTimeout(() => {
        link.close();
        for (const off of this.off) off();
        this.radio.command({ c: 'drop', id: address });
        this.clock.setTimeout(done, 250);
      }, 150);
    };
    finish();
    this.ui.status('closed', { why: 'left' });
  }
}
