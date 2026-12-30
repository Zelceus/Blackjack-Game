import { PausableClock } from '../core/clock.js';
import { Table } from '../core/table.js';
import { RULES } from '../core/rules.js';
import { cleanName } from './bytes.js';
import { encodeAdvert, PROTOCOL, ROOM_NAME_MAX } from './advert.js';
import { IconBook, IconSwap, isIconId } from './icons.js';
import { Link } from './radio.js';
import { sha256Hex } from './sha256.js';

const TICK = 2000; // the host looks for nearby players every two seconds
const PING_AFTER = 3000;
const GONE_AFTER = 16000;
const HELLO_WITHIN = 12000;
const MAX_TRIES = 5;
/** How long the whole table waits for someone whose connection broke, before a CPU plays for them. */
export const HOLD = 30000;
export const NAME_MAX = 12;

export const cleanPlayerName = (s) => cleanName(s, NAME_MAX, 'Player');
export const cleanRoomName = (s) => cleanName(s, ROOM_NAME_MAX, 'Blackjack room');

const token = (random) => Array.from({ length: 4 }, () => Math.floor(random() * 1679616).toString(36).padStart(4, '0')).join('');

/**
 * The phone that opened the room. It runs the one real table; everyone else sends their taps here
 * and gets back a snapshot of what is on the felt.
 *
 * `ui` callbacks: lobby(state), view(view), started(), notice(text, shown), hosting(ok, why),
 * and optionally away(state) for who is missing and faces(ids) for the player icons, both by seat.
 * `shown` says that a screen which draws away() needs no words about it.
 */
export class HostSession {
  constructor({ radio, clock, name, icon = '', icons = new IconBook(), room, options, ui, random = Math.random, tableExtras = {} }) {
    this.radio = radio;
    this.clock = clock;
    this.ui = ui;
    this.random = random;
    this.tableExtras = tableExtras;
    this.room = {
      id: Math.floor(random() * 65536),
      name: cleanRoomName(room.name),
      password: room.password || '',
      max: Math.min(RULES.seats, Math.max(2, room.max || RULES.seats)),
    };
    this.options = { ...options };
    this.phase = 'lobby';
    this.players = [{ name: cleanPlayerName(name), host: true, ready: true, peer: null, icon }];
    this.icons = icons;
    this.peers = new Map();
    this.known = new Set(); // tokens of everyone let in so far; they don't have to knock again
    // Gone in the middle of a game, but welcome back: token -> { seat, name, icon, until, timer }.
    // The game stands still for whoever has an `until`; for the others a CPU is playing.
    this.away = new Map();
    this.table = null;
    this.tableClock = null; // the table's own clock, which stops while everyone waits
    this.seat = 0;
    this.hosting = null; // null = starting, true, or false
    this.advertised = '';
    this.ticker = null;
    this.lastTick = clock.now();
    this.off = [
      radio.on('up', (e) => this._up(e)),
      radio.on('down', (e) => this._down(e.id, 'lost')),
      radio.on('size', (e) => { const p = this.peers.get(e.id); if (p) p.link.size = e.size; }),
      radio.on('data', (e) => { const p = this.peers.get(e.id); if (p) p.link.handleData(e.d); }),
      radio.on('sent', (e) => { const p = this.peers.get(e.id); if (p) p.link.handleSent(e.ok !== false); }),
      radio.on('hosting', (e) => this._hosting(e)),
    ];
  }

  open() {
    this._advertise(true);
    this._tick();
    this._lobbyChanged();
  }

  // ---------------------------------------------------------------- being found

  _advertise(force) {
    const advert = encodeAdvert({
      id: this.room.id,
      locked: Boolean(this.room.password),
      playing: this.phase === 'playing',
      players: this.players.length,
      max: this.room.max,
      name: this.room.name,
    });
    const key = advert.uuid + advert.tail;
    if (!force && key === this.advertised) return;
    this.advertised = key;
    this.radio.command({ c: 'host', uuid: advert.uuid, tail: advert.tail });
  }

  /** Used when the app comes back to the front. */
  announceAgain() {
    if (this.phase !== 'closed') this._advertise(true);
  }

  _hosting(e) {
    this.hosting = Boolean(e.ok);
    this.ui.hosting(this.hosting, e.why || '');
  }

  _tick() {
    if (this.phase === 'closed') return;
    this.ticker = this.clock.setTimeout(() => this._tick(), TICK);
    // Keep the room findable: if the broadcast stopped (Bluetooth was switched off, say), try again.
    if (this.hosting === false) this._advertise(true);
    const now = this.clock.now();
    if (now - this.lastTick > 3 * TICK) {
      // This phone was the one asleep, so nobody has had a chance to answer it yet. Start counting again.
      for (const p of this.peers.values()) {
        p.link.lastHeard = p.since = now;
        p.link.send({ t: 'ping' }, 'ping');
      }
    }
    this.lastTick = now;
    for (const p of [...this.peers.values()]) {
      if (now - p.link.lastHeard > GONE_AFTER || (p.state === 'new' && now - p.since > HELLO_WITHIN)) {
        this.radio.command({ c: 'drop', id: p.id });
        this._down(p.id, 'lost');
      } else if (now - Math.min(p.link.lastSent, p.link.lastHeard) > PING_AFTER) {
        // Both directions count: a player with nothing to tap is only heard from when we ask.
        p.link.send({ t: 'ping' }, 'ping');
      }
    }
  }

  // ---------------------------------------------------------------- connections

  _up(e) {
    if (this.phase === 'closed') return;
    if (this.peers.has(e.id)) this._down(e.id, 'lost');
    const peer = { id: e.id, state: 'new', name: '', since: this.clock.now(), nonce: token(this.random), tries: 0, token: null, player: null };
    peer.link = new Link({
      radio: this.radio,
      clock: this.clock,
      id: e.id,
      size: e.size || 20,
      onMessage: (m) => this._message(peer, m),
      onBroken: () => {
        this.radio.command({ c: 'drop', id: peer.id });
        this._down(peer.id, 'lost');
      },
    });
    this.peers.set(e.id, peer);
  }

  _down(id, why) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.link.close();
    if (peer.swap) peer.swap.stop();
    this._removePlayer(peer, why);
  }

  _removePlayer(peer, why) {
    const i = this.players.findIndex((p) => p.peer === peer);
    if (i < 0) return;
    const { name, seat, icon } = this.players[i];
    this.players.splice(i, 1);
    if (this.phase === 'playing' && this.table) {
      if (why === 'kicked') {
        this.known.delete(peer.token);
        this.table.giveToCpu(seat);
        this._notice(`${name} left. ${this.table.seats[seat].name} (CPU) takes over.`);
      } else {
        const gone = { seat, name, icon, until: null, timer: null };
        this.away.set(peer.token, gone);
        if (why === 'lost') this._waitFor(gone);
        else {
          this.table.giveToCpu(seat, true);
          this._notice(`${name} left. A CPU plays for them.`);
        }
      }
      this._awayChanged();
      this._facesChanged();
    } else if (why === 'kicked') {
      this.known.delete(peer.token);
    } else {
      this._notice(`${name} left the room.`);
    }
    this._lobbyChanged();
  }

  // ---------------------------------------------------------------- waiting for someone to come back

  /** Is the game standing still for someone? */
  get waiting() {
    return [...this.away.values()].some((a) => a.until !== null);
  }

  /** Someone's connection broke: stop the table, and give them half a minute to get back to it. */
  _waitFor(gone) {
    gone.until = this.clock.now() + HOLD;
    gone.timer = this.clock.setTimeout(() => {
      gone.timer = null;
      this._standIn(gone);
      this._awayChanged();
    }, HOLD);
    this.tableClock.stop();
    this._notice(`${gone.name} lost connection. The game waits up to ${HOLD / 1000} seconds for them.`, true);
  }

  /** The wait is over: a CPU plays on under the same name, until the player is back after all. */
  _standIn(gone) {
    if (gone.timer !== null) this.clock.clearTimeout(gone.timer);
    gone.timer = null;
    gone.until = null;
    this.table.giveToCpu(gone.seat, true);
    this._notice(`${gone.name} isn\u2019t back yet. A CPU plays for them until then.`);
  }

  /** The host has had enough of waiting. */
  stopWaiting() {
    for (const gone of this.away.values()) if (gone.until !== null) this._standIn(gone);
    this._awayChanged();
  }

  _forgetAway() {
    for (const gone of this.away.values()) if (gone.timer !== null) this.clock.clearTimeout(gone.timer);
    this.away.clear();
  }

  /** Who is missing. `left` is how many milliseconds the table still waits, or -1 once a CPU plays for them. */
  awayState() {
    const now = this.clock.now();
    return {
      paused: this.waiting,
      seats: [...this.away.values()].map((a) => ({ seat: a.seat, left: a.until === null ? -1 : Math.max(0, a.until - now) })),
    };
  }

  _awayChanged() {
    if (this.phase !== 'playing' || !this.table) return;
    const state = this.awayState();
    for (const p of this.peers.values()) if (p.state === 'in') this._sendAway(p, state);
    if (this.ui.away) this.ui.away(state);
    if (!state.paused && this.tableClock.stopped) {
      this.tableClock.go();
      this.table.refresh(); // with the time everyone still has
    }
  }

  _sendAway(peer, state) {
    if (peer.swap) peer.link.send({ t: 'away', p: state.paused ? 1 : 0, l: state.seats.map((a) => [a.seat, a.left]) }, 'away');
  }

  // ---------------------------------------------------------------- player icons

  /** The icon ids in the order of the seats; in the lobby, in the order of the list. */
  faces() {
    if (this.phase !== 'playing') return this.players.map((p) => p.icon || '');
    const out = Array(RULES.seats).fill('');
    for (const p of [...this.players, ...this.away.values()]) out[p.seat] = p.icon || '';
    return out;
  }

  _facesChanged() {
    if (this.phase === 'closed') return;
    const faces = this.faces();
    for (const p of this.peers.values()) if (p.state === 'in') this._sendFaces(p, faces);
    if (this.ui.faces) this.ui.faces(faces);
  }

  _sendFaces(peer, faces) {
    const key = `${this.phase}${faces.join()}`;
    if (!peer.swap || peer.faces === key) return;
    peer.faces = key;
    peer.link.send({ t: 'faces', l: faces }, 'faces');
  }

  /** The host picked another icon. */
  setIcon(id) {
    this.players[0].icon = id;
    this._facesChanged();
  }

  _setIcon(peer, id) {
    if (!peer.player || !peer.swap) return;
    peer.player.icon = isIconId(id) ? id : '';
    peer.swap.want(peer.player.icon);
    this._facesChanged();
  }

  /** Say something to one phone, then hang up once it has gone out. */
  _dismiss(peer, why) {
    peer.state = 'gone';
    peer.link.send({ t: 'no', w: why });
    const until = this.clock.now() + 1500;
    const check = () => {
      if (!this.peers.has(peer.id) || this.peers.get(peer.id) !== peer) return;
      if (!peer.link.idle && this.clock.now() < until) {
        this.clock.setTimeout(check, 60);
        return;
      }
      // Give the other phone a moment to read the message and hang up first.
      this.clock.setTimeout(() => {
        if (this.peers.get(peer.id) !== peer) return;
        this.radio.command({ c: 'drop', id: peer.id });
        this._down(peer.id, why);
      }, 400);
    };
    check();
  }

  _message(peer, m) {
    if (this.phase === 'closed' || peer.state === 'gone') return;
    switch (m.t) {
      case 'hi': this._hello(peer, m); return;
      case 'pw': this._password(peer, m); return;
      case 'bye':
        peer.state = 'gone';
        this._removePlayer(peer, 'left');
        return;
      case 'ping': // a guest back from the background, checking it is still with us
        peer.link.send({ t: 'pong', q: m.q }, 'pong');
        return;
      default:
    }
    if (peer.state !== 'in') return;
    if (peer.swap && peer.swap.message(m)) return;
    const player = peer.player;
    if (m.t === 'me') {
      this._setIcon(peer, m.f);
      return;
    }
    if (m.t === 'rs' || m.t === 'damaged') {
      this._sendState(peer);
      return;
    }
    if (this.phase === 'lobby') {
      if (m.t === 'rd') {
        player.ready = Boolean(m.r);
        this._lobbyChanged();
      }
      return;
    }
    const { table } = this;
    if (!table) return;
    const bets = { bet: m.b, match: m.m, tie: m.s, sevens: m.h };
    if (m.t === 'b') table.placeBets(player.seat, bets);
    else if (m.t === 'd') table.ready(player.seat, bets);
    else if (m.t === 'i') table.insure(player.seat, Boolean(m.y));
    else if (m.t === 'a') table.act(player.seat, String(m.m), m.k);
    else if (m.t === 'c') table.cut(player.seat, m.p, m.k);
    else if (m.t === 'buy') table.buyIn(player.seat);
  }

  _hello(peer, m) {
    if (peer.state !== 'new') return;
    if (m.v !== PROTOCOL) {
      this._dismiss(peer, 'version');
      return;
    }
    peer.name = cleanPlayerName(m.n);
    // Since version 1.5 a phone says which icon it has, or '' for none. Older ones know nothing of icons.
    if (typeof m.f === 'string') {
      peer.icon = m.f;
      peer.swap = new IconSwap({
        book: this.icons, clock: this.clock, link: peer.link,
        onIcon: (id) => {
          for (const p of this.peers.values()) if (p.swap) p.swap.arrived(id);
          if (this.ui.faces) this.ui.faces(this.faces());
        },
      });
    }
    if (typeof m.k === 'string') {
      // The same phone reconnecting before we noticed its old connection had died.
      for (const p of [...this.peers.values()]) {
        if (p !== peer && p.state === 'in' && p.token === m.k) {
          this.radio.command({ c: 'drop', id: p.id });
          this._down(p.id, 'lost');
        }
      }
    }
    const back = this.phase === 'playing' && this.table && typeof m.k === 'string' ? this.away.get(m.k) : null;
    if (back) {
      this.away.delete(m.k);
      if (back.timer !== null) this.clock.clearTimeout(back.timer);
      peer.token = m.k;
      peer.state = 'in';
      peer.player = { name: back.name, host: false, ready: true, peer, seat: back.seat, icon: back.icon };
      this.players.push(peer.player);
      this.players.sort((a, b) => a.seat - b.seat); // back where they were in the list, too
      this._welcome(peer);
      this.table.giveToHuman(back.seat, back.name); // if a CPU had taken over by now
      this._sendState(peer);
      this._notice(`${back.name} is back.`);
      if (peer.swap) this._setIcon(peer, peer.icon);
      this._awayChanged();
      this._lobbyChanged();
      return;
    }
    if (!this._hasRoom(peer)) return;
    if (typeof m.k === 'string' && this.known.has(m.k)) { // dropped out of the lobby: no need to ask again
      this._admit(peer, m.k);
      return;
    }
    if (this.room.password) {
      peer.state = 'locked';
      peer.link.send({ t: 'room', n: this.room.name, c: peer.nonce });
      return;
    }
    this._admit(peer);
  }

  _hasRoom(peer) {
    if (this.phase === 'playing') {
      this._dismiss(peer, 'playing');
      return false;
    }
    if (this.players.length >= this.room.max) {
      this._dismiss(peer, 'full');
      return false;
    }
    return true;
  }

  _password(peer, m) {
    if (peer.state !== 'locked' || !this._hasRoom(peer)) return;
    // The password may have been changed or removed while the other player was typing.
    if (!this.room.password || m.h === sha256Hex(`${peer.nonce}:${this.room.password}`)) {
      this._admit(peer);
      return;
    }
    peer.tries++;
    if (peer.tries >= MAX_TRIES) this._dismiss(peer, 'tries');
    else peer.link.send({ t: 'no', w: 'password', left: MAX_TRIES - peer.tries });
  }

  _welcome(peer) {
    peer.link.send({ t: 'ok', k: peer.token, f: 1 }); // f: this host waits for people, and passes on icons
  }

  _admit(peer, known) {
    peer.state = 'in';
    peer.token = known || token(this.random);
    this.known.add(peer.token);
    let name = peer.name;
    for (let n = 2; this.players.some((p) => p.name === name); n++) {
      name = Array.from(peer.name).slice(0, NAME_MAX - 2).join('').trim() + ' ' + n;
    }
    peer.player = { name, host: false, ready: false, peer, seat: -1, icon: '' };
    this.players.push(peer.player);
    this._welcome(peer);
    this._notice(`${name} joined.`);
    this._lobbyChanged();
    if (peer.swap) this._setIcon(peer, peer.icon);
  }

  // ---------------------------------------------------------------- the lobby

  lobby() {
    return {
      name: this.room.name,
      locked: Boolean(this.room.password),
      max: this.room.max,
      players: this.players.map((p) => ({ name: p.name, host: p.host, ready: p.ready })),
      options: { ...this.options },
    };
  }

  _lobbyChanged() {
    if (this.phase === 'closed') return;
    this._advertise(false);
    if (this.phase === 'lobby') {
      const state = this.lobby();
      for (const p of this.peers.values()) if (p.state === 'in') this._sendLobby(p, state);
      this.ui.lobby(state);
      this._facesChanged();
    }
  }

  _sendLobby(peer, state) {
    peer.link.send({ t: 'lob', me: this.players.indexOf(peer.player), l: state }, 'lobby');
  }

  _sendState(peer) {
    if (this.phase === 'lobby') {
      this._sendLobby(peer, this.lobby());
    } else {
      peer.link.send({ t: 'go', s: peer.player.seat, o: this.options });
      peer.link.send({ t: 'v', view: this.table.view() }, 'view');
      this._sendAway(peer, this.awayState());
    }
    peer.faces = '';
    this._sendFaces(peer, this.faces());
  }

  _notice(text, shown) {
    this.ui.notice(text, Boolean(shown));
    for (const p of this.peers.values()) if (p.state === 'in') p.link.send({ t: 'note', x: text, ...(shown ? { w: 1 } : {}) });
  }

  setRoom({ name, password, max }) {
    if (name !== undefined) this.room.name = cleanRoomName(name);
    if (password !== undefined) this.room.password = password;
    if (max !== undefined) this.room.max = Math.min(RULES.seats, Math.max(2, this.players.length, max));
    this._lobbyChanged();
  }

  setName(name) {
    if (this.phase !== 'lobby') return;
    this.players[0].name = cleanPlayerName(name);
    this._lobbyChanged();
  }

  setOptions(options) {
    this.options = { ...this.options, ...options };
    this._lobbyChanged();
  }

  kick(index) {
    const player = this.players[index];
    if (!player || !player.peer) return;
    const { peer } = player;
    this._dismiss(peer, 'kicked');
    this._removePlayer(peer, 'kicked');
  }

  // ---------------------------------------------------------------- the game

  start() {
    if (this.phase !== 'lobby') return;
    this.phase = 'playing';
    this._forgetAway();
    this.players.forEach((p, i) => { p.seat = i; });
    const seats = [];
    for (let i = 0; i < RULES.seats; i++) {
      seats.push(this.players[i] ? { name: this.players[i].name, kind: 'human' } : { kind: 'cpu' });
    }
    this.tableClock = new PausableClock(this.clock);
    this.table = new Table({
      seats,
      options: this.options,
      clock: this.tableClock,
      ...this.tableExtras,
      onChange: (t) => this._broadcast(t),
    });
    this._advertise(false);
    for (const p of this.peers.values()) if (p.state === 'in') p.link.send({ t: 'go', s: p.player.seat, o: this.options });
    this.ui.started(this.seat, this.options);
    this._facesChanged();
    this.table.start();
  }

  _broadcast(table) {
    if (this.phase !== 'playing' || table !== this.table) return;
    const view = table.view();
    for (const p of this.peers.values()) if (p.state === 'in') p.link.send({ t: 'v', view }, 'view');
    this.ui.view(view);
  }

  /** End the game but keep the room and everyone in it. */
  backToLobby() {
    if (this.phase !== 'playing') return;
    this.table.stop();
    this.table = null;
    this.phase = 'lobby';
    this._forgetAway();
    for (const p of this.players) if (!p.host) p.ready = false;
    this._lobbyChanged();
  }

  get others() {
    return this.players.length - 1;
  }

  // The host's own seat.
  placeBets(bets) { if (this.table) this.table.placeBets(this.seat, bets); }
  ready(bets) { if (this.table) this.table.ready(this.seat, bets); }
  insure(yes) { if (this.table) this.table.insure(this.seat, yes); }
  act(move, turn) { if (this.table) this.table.act(this.seat, move, turn); }
  cut(at, turn) { if (this.table) this.table.cut(this.seat, at, turn); }
  buyIn() { if (this.table) this.table.buyIn(this.seat); }

  /** Close the room for everyone. Resolves once Bluetooth is free again. */
  leave() {
    if (!this._leaving) this._leaving = new Promise((resolve) => this._leave(resolve));
    return this._leaving;
  }

  _leave(done) {
    if (this.table) this.table.stop();
    this.table = null;
    this._forgetAway();
    this.phase = 'closed';
    if (this.ticker !== null) this.clock.clearTimeout(this.ticker);
    const links = [];
    for (const p of this.peers.values()) {
      if (p.state === 'in' || p.state === 'locked') {
        p.link.send({ t: 'no', w: 'closed' });
        links.push(p.link);
      }
    }
    const until = this.clock.now() + 1500;
    const finish = () => {
      if (links.some((l) => !l.idle && !l.closed) && this.clock.now() < until) {
        this.clock.setTimeout(finish, 60);
        return;
      }
      this.clock.setTimeout(() => {
        for (const p of this.peers.values()) {
          p.link.close();
          if (p.swap) p.swap.stop();
        }
        this.peers.clear();
        this.radio.command({ c: 'unhost' });
        for (const off of this.off) off();
        done();
      }, links.length ? 400 : 0);
    };
    finish();
  }
}
