// A small world for multiplayer checks: phones that host, search, join and tap, in simulated time.
import assert from 'node:assert/strict';
import { HostSession } from '../web/src/net/host.js';
import { ClientSession, RoomFinder } from '../web/src/net/client.js';
import { bestMove } from '../web/src/core/strategy.js';
import { DEFAULT_OPTIONS } from '../web/src/core/table.js';
import { readView, packView } from '../web/src/net/codec.js';
import { IconBook } from '../web/src/net/icons.js';
import { rng, VirtualClock } from './helpers.mjs';
import { Ether, NappingClock } from './ether.mjs';
import { Internet } from './relay.mjs';

/** Phones, a host and guests, in simulated time. `online` swaps Bluetooth for the pretend internet. */
export function world(seed, sizes, online) {
  const random = rng(seed);
  const clock = new VirtualClock();
  const ether = online ? new Internet({ clock, random }) : new Ether({ clock, random, sizes });
  const w = {
    random, clock, ether, guests: [],
    async run(ms, until) {
      const end = clock.now() + ms;
      while (clock.now() < end) {
        for (let k = 0; k < 6; k++) await null;
        if (until && until()) return true;
        if (!clock.step()) return until ? until() : false;
      }
      for (let k = 0; k < 6; k++) await null;
      return until ? until() : true;
    },
    host(room = {}, options = {}, phoneName = 'android-host', picture = '') {
      const phone = ether.phone(phoneName);
      const h = { phone, clock: new NappingClock(clock), notices: [], views: 0, state: null, view: null, started: 0, icons: new IconBook(), faces: [], gone: { paused: false, seats: [] } };
      h.sleep = () => ether.sleep(phone, h.clock);
      h.wake = () => { ether.wake(phone, h.clock); h.session.announceAgain(); };
      h.session = new HostSession({
        radio: phone.radio, clock: h.clock, name: 'Pablo', random, icons: h.icons, icon: picture ? h.icons.add(picture) : '',
        room: { name: "Pablo's table", password: '', max: 6, ...room },
        options: { ...DEFAULT_OPTIONS, speed: 'fast', ...options },
        tableExtras: { random, randomInt: (n) => Math.floor(random() * n) },
        ui: {
          lobby: (s) => { h.state = s; },
          view: (v) => { h.view = v; h.views++; },
          started: () => { h.started++; },
          notice: (t) => h.notices.push(t),
          hosting: (ok) => { h.ok = ok; },
          away: (s) => { h.gone = s; },
          faces: (ids) => { h.faces = ids.map((id) => (id ? h.icons.get(id) || 'coming' : '')); },
        },
      });
      if (online) h.code = phone.radio.setRoom({ listed: online !== 'unlisted' });
      h.session.open();
      w.h = h;
      return h;
    },
    /** `like` is an earlier guest whose app was closed: the same phone and seat, a fresh start for the rest. */
    guest(name, phoneName, { picture = '', like = null } = {}) {
      const phone = like ? like.phone : ether.phone(phoneName || 'android-' + name);
      const g = { name, phone, clock: new NappingClock(clock), rooms: [], status: [], notices: [], lobby: null, me: -1, view: null, seat: -1, session: null, quiet: 0, icons: new IconBook(), faces: [], gone: null };
      g.icon = picture ? g.icons.add(picture) : '';
      g.token = like ? like.session.token : null;
      g.sleep = () => ether.sleep(phone, g.clock);
      g.wake = () => { ether.wake(phone, g.clock); g.session.wake(); };
      g.finder = new RoomFinder({ radio: phone.radio, clock, onList: (r) => { g.rooms = r; g.refreshes = (g.refreshes || 0) + 1; } });
      g.look = () => g.finder.start();
      g.join = (room) => {
        g.finder.stop();
        g.status = [];
        g.session = new ClientSession({
          radio: phone.radio, clock: g.clock, name, room, icon: g.icon, icons: g.icons, token: g.token,
          ui: {
            status: (s, i) => { g.status.push(s); g.info = i; },
            lobby: (l, me) => { g.lobby = l; g.me = me; },
            started: (seat, o) => { g.seat = seat; g.options = o; },
            view: (v) => {
              if (g.view && v.n < g.view.n && !g.fresh) throw new Error('snapshots went backwards');
              g.fresh = false;
              g.view = v;
            },
            notice: (t) => g.notices.push(t),
            quiet: (q) => { g.quiet += q ? 1 : 0; },
            away: (s) => { g.gone = { ...s, at: clock.now() }; },
            faces: (ids) => { g.faces = ids.map((id) => (id ? g.icons.get(id) || 'coming' : '')); },
          },
        });
        g.session.join();
      };
      Object.defineProperty(g, 'state', { get: () => (g.session ? g.session.state : null) });
      w.guests.push(g);
      return g;
    },
    async bring(name, password, phoneName, more) {
      const g = w.guest(name, phoneName, more);
      g.look();
      assert.ok(await w.run(8000, () => g.rooms.length > 0), 'room found');
      for (let i = 0; i < 6; i++) {
        g.join(g.rooms[0]);
        await w.run(30000, () => ['password', 'lobby', 'closed'].includes(g.state) && (g.state !== 'lobby' || g.lobby));
        if (g.state !== 'closed' || !['connect', 'timeout'].includes(g.info.why)) break;
        g.look();
        await w.run(3000);
      }
      if (g.state === 'password' && password !== undefined) {
        g.session.tryPassword(password);
        await w.run(10000, () => g.state === 'lobby' && g.lobby);
      }
      return g;
    },
  };
  return w;
}

/** Everyone taps something sensible. */
export function taps(w) {
  const play = (view, seat, s) => {
    if (!view || !view.seats[seat]) return;
    const me = view.seats[seat];
    if (me.cpu) return;
    if (view.phase === 'bet' && !me.ready) {
      if (!me.infinite && me.cash < 100 && me.bet === 0) s.buyIn();
      const b = { bet: 100 * (1 + Math.floor(w.random() * 20)), match: 250 * Math.floor(w.random() * 2), tie: 100 * Math.floor(w.random() * 2), sevens: 100 * Math.floor(w.random() * 3) };
      if (w.random() < 0.3) s.placeBets(b); else s.ready(b);
    }
    if (view.phase === 'cut' && view.cut.seat === seat && view.cut.at === null) s.cut(w.random() < 0.3 ? 0 : 10 + Math.floor(w.random() * 81), view.turn);
    if (view.phase === 'insurance' && me.insurance === null && me.inRound) s.insure(w.random() < 0.3);
    if (view.legal && view.active && view.active[0] === seat) {
      const hand = me.hands[view.active[1]];
      s.act(bestMove(hand.cards.map((c) => c[0]), view.house[1][0], view.legal), view.turn);
    }
  };
  if (w.h.session.phase === 'playing') play(w.h.view, 0, w.h.session);
  for (const g of w.guests) if (g.state === 'playing') play(g.view, g.seat, g.session);
}

/** Let the table go quiet, then check that every phone shows exactly what the host shows. */
export async function inStep(w) {
  const { session } = w.h;
  await w.run(40000, () => !session.waiting); // nobody taps while the game stands still
  // Freeze the table on whatever comes next that waits for a person, by not tapping anything.
  await w.run(60000, () => {
    const v = w.h.view;
    const waiting = (v.phase === 'bet' && v.seats.every((s) => !s.cpu || s.ready)) || (v.phase === 'insurance' && v.seats.every((s) => !s.cpu || s.insurance !== null || !s.inRound)) || (v.legal && !v.seats[v.active[0]].cpu) || (v.phase === 'cut' && !v.seats[v.cut.seat].cpu);
    return waiting;
  });
  await w.run(2500);
  const strip = (v) => JSON.stringify({ ...v, timer: null });
  const truth = strip(readView(packView(session.table.view())));
  for (const g of w.guests) {
    if (g.state !== 'playing') continue;
    assert.equal(strip(g.view), truth, `${g.name} sees the same table`);
    assert.equal(g.view.seats[g.seat].cpu, false, `${g.name} still owns their seat`);
  }
}
