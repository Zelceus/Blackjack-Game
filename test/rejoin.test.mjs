// What happens when a phone drops out of a game: everyone waits, a CPU stands in, and there is a way
// back. And the player icons that travel between the phones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PausableClock } from '../web/src/core/clock.js';
import { HOLD } from '../web/src/net/host.js';
import { ICON_BYTES, IconBook, iconId, isIcon, jpegSize } from '../web/src/net/icons.js';
import { picture, VirtualClock } from './helpers.mjs';
import { inStep, taps, world } from './world.mjs';

const cut = (w, g) => { const l = [...w.ether.links].find((x) => x.guest === g.phone); if (l) w.ether.cut(l); };

async function playTo(w, round) {
  for (let i = 0; i < 4000 && w.h.view.round < round; i++) { taps(w); await w.run(300); }
  assert.ok(w.h.view.round >= round, `the game got stuck in round ${w.h.view.round}, ${w.h.view.phase}`);
}

async function table(seed, names, options = {}, phoneName) {
  const w = world(seed);
  const h = w.host({}, options, phoneName);
  const guests = [];
  for (const n of names) guests.push(await w.bring(n));
  h.session.start();
  await w.run(1500);
  return [w, h, ...guests];
}

test('a clock that can be stopped keeps every timer for later', () => {
  const base = new VirtualClock();
  const clock = new PausableClock(base);
  const rang = [];
  clock.setTimeout(() => rang.push(['a', base.now(), clock.now()]), 100);
  const off = clock.setTimeout(() => rang.push('never'), 150);
  clock.setTimeout(() => rang.push(['b', base.now(), clock.now()]), 200);
  const until = (t) => { base.setTimeout(() => {}, t - base.now()); while (base.now() < t) base.step(); };
  until(120);
  clock.stop();
  clock.stop();
  clock.clearTimeout(off);
  clock.setTimeout(() => rang.push(['c', base.now(), clock.now()]), 30);
  until(1000);
  assert.deepEqual(rang, [['a', 100, 100]]);
  assert.equal(clock.now(), 120);
  clock.go();
  clock.go();
  until(2000);
  assert.deepEqual(rang, [['a', 100, 100], ['c', 1030, 150], ['b', 1080, 200]]);
});

test('the whole table waits for a lost phone, and says who and how long', async () => {
  const [w, h, a, b] = await table(701, ['Maria', 'Sam'], { turnSeconds: 30, betSeconds: 30 });
  await playTo(w, 2);
  // Stop at a moment when the clock is running for someone who is still there.
  assert.ok(await w.run(60000, () => h.view.phase === 'bet' && h.view.timer && !h.view.seats[0].ready));
  await w.run(4000);
  const left = h.session.table.view().timer.left;
  w.ether.outOfRangeUntil = w.clock.now() + 20000;
  cut(w, a);
  await w.run(1500);
  assert.equal(h.gone.paused, true);
  assert.deepEqual(h.gone.seats.map((x) => x.seat), [1]);
  assert.equal(b.gone.paused, true, 'the other player is told as well');
  assert.deepEqual(b.gone.seats.map((x) => x.seat), [1]);
  assert.ok(b.gone.seats[0].left > HOLD - 1500 && b.gone.seats[0].left <= HOLD);
  const { n } = h.view;
  await w.run(15000);
  assert.equal(h.view.n, n, 'not a card moves');
  const now = h.session.table.view().timer.left;
  assert.ok(now <= left && now > left - 1600, `the time to bet stands still: ${left}, then ${now}`);
  a.fresh = true;
  assert.ok(await w.run(14000, () => a.state === 'playing'), a.state);
  await w.run(1500);
  assert.deepEqual([h.gone.paused, b.gone.paused, a.gone.paused], [false, false, false]);
  assert.equal(h.view.seats[1].cpu, false, 'a CPU never had to touch her cards');
  assert.ok(h.session.table.view().timer.left < now, 'and the clock runs again');
  await playTo(w, h.view.round + 2);
  await inStep(w);
});

test('after thirty seconds a CPU plays on under the same name, until the player is back', async () => {
  for (const phoneName of ['android-host', 'iphone-host']) {
    const [w, h, a, b] = await table(702, ['Maria', 'Sam'], {}, phoneName);
    await playTo(w, 2);
    const money = () => { const s = h.session.table.seats[1]; return s.bank; };
    w.ether.outOfRangeUntil = w.clock.now() + 1e9;
    cut(w, a);
    assert.ok(await w.run(3000, () => h.gone.paused));
    const from = w.clock.now();
    assert.ok(await w.run(40000, () => !h.gone.paused));
    const waited = w.clock.now() - from;
    assert.ok(Math.abs(waited - HOLD) < 1500, `waited ${waited} ms`);
    assert.deepEqual(h.gone.seats, [{ seat: 1, left: -1 }]);
    assert.deepEqual([h.view.seats[1].cpu, h.view.seats[1].name], [true, 'Maria']);
    await w.run(500);
    assert.deepEqual(b.gone.seats, [{ seat: 1, left: -1 }]);
    assert.equal(b.view.seats[1].name, 'Maria');
    const { round } = h.view;
    await playTo(w, round + 2);
    const kept = money();
    // Back in range, long after that.
    w.ether.outOfRangeUntil = 0;
    a.fresh = true;
    if (a.state === 'closed') { // her phone had stopped trying by itself; she taps "Try to get back"
      const again = w.guest('Maria', null, { like: a });
      again.look();
      assert.ok(await w.run(8000, () => again.rooms.length > 0));
      again.join(again.rooms[0]);
      assert.ok(await w.run(30000, () => again.state === 'playing'), again.state);
      assert.equal(again.seat, 1);
    } else assert.ok(await w.run(40000, () => a.state === 'playing'), a.state);
    await w.run(1000);
    assert.equal(h.view.seats[1].cpu, false);
    assert.deepEqual(h.gone, { paused: false, seats: [] });
    assert.ok(Math.abs(money() - kept) < 200000, 'with the money the CPU had left');
    await playTo(w, h.view.round + 2);
  }
});

test('someone who left the table, or closed the app, can come back to the same seat', async () => {
  const [w, h, a, b] = await table(703, ['Maria', 'Sam']);
  await playTo(w, 3);
  a.session.leave();
  await w.run(2500);
  assert.equal(h.gone.paused, false, 'nobody has to wait for a player who left on purpose');
  assert.deepEqual([h.view.seats[1].cpu, h.view.seats[1].name], [true, 'Maria']);
  await playTo(w, h.view.round + 1);
  const back = async (g) => {
    const again = w.guest(g.name, null, { like: g });
    again.look();
    assert.ok(await w.run(8000, () => again.rooms.length > 0));
    assert.equal(again.rooms[0].playing, true);
    for (let i = 0; i < 5 && again.state !== 'playing'; i++) { again.join(again.rooms[0]); await w.run(30000, () => ['playing', 'closed'].includes(again.state)); }
    assert.equal(again.state, 'playing', JSON.stringify(again.info));
    await w.run(800);
    return again;
  };
  const a2 = await back(a);
  assert.equal(a2.seat, 1);
  assert.equal(h.view.seats[1].cpu, false);
  assert.ok(h.notices.includes('Maria is back.'));
  // Sam's phone restarts: nothing is left of the app but the note about the seat.
  b.session.ui = { status() {}, lobby() {}, started() {}, view() {}, notice() {}, quiet() {} };
  b.session.state = 'closed';
  cut(w, b);
  await w.run(3000);
  const b2 = await back(b);
  assert.equal(b2.seat, 2);
  assert.deepEqual(h.view.seats.map((s) => s.cpu), [false, false, false, true, true, true]);
  w.guests = [a2, b2];
  await playTo(w, h.view.round + 2);
  await inStep(w);
});

test('a seat is only given back to its own player, and only while that game lasts', async () => {
  const [w, h, a, b] = await table(704, ['Maria', 'Sam']);
  const come = async (g, token) => {
    const again = w.guest(g.name, null, { like: g });
    if (token !== undefined) again.token = token;
    again.look();
    assert.ok(await w.run(8000, () => again.rooms.length > 0));
    for (let i = 0; i < 6; i++) { again.join(again.rooms[0]); await w.run(30000, () => ['playing', 'lobby', 'closed'].includes(again.state)); if (!(again.state === 'closed' && ['connect', 'timeout'].includes(again.info.why))) break; }
    return again;
  };
  a.session.leave();
  await w.run(2500);
  let x = await come(a, 'somebodyelse0000');
  assert.deepEqual([x.state, x.info.why], ['closed', 'playing']);
  assert.equal(h.view.seats[1].cpu, true);
  // Removed by the host: that is final.
  h.session.kick(1);
  await w.run(3000);
  x = await come(b);
  assert.deepEqual([x.state, x.info.why], ['closed', 'playing']);
  assert.notEqual(h.view.seats[2].name, 'Sam');
  // Back in the lobby there is no seat to go back to, but Maria may walk straight in.
  h.session.setRoom({ password: 'secret' });
  h.session.backToLobby();
  await w.run(1000);
  x = await come(a);
  assert.equal(x.state, 'lobby', 'without typing the password again');
  await w.run(500);
  assert.deepEqual(h.state.players.map((p) => p.name), ['Pablo', 'Maria']);
  // A new game knows nothing of old seats.
  x.session.leave();
  await w.run(2500);
  h.session.start();
  await w.run(1000);
  x = await come(a);
  assert.deepEqual([x.state, x.info.why], ['closed', 'playing']);
});

test('two phones lost at once, one back in time, and a host who won\u2019t wait', async () => {
  const [w, h, a, b, c] = await table(705, ['Maria', 'Sam', 'Lee']);
  await playTo(w, 2);
  b.phone.alive = false; // Sam's battery is empty
  cut(w, a);
  cut(w, b);
  await w.run(1500);
  a.fresh = true;
  assert.ok(await w.run(25000, () => a.state === 'playing'));
  await w.run(1000);
  assert.equal(h.gone.paused, true, 'still waiting for Sam');
  assert.deepEqual(h.gone.seats.map((s) => s.seat), [2]);
  assert.equal(a.gone.paused, true, 'and Maria knows');
  const { n } = h.view;
  await w.run(1500);
  assert.equal(h.view.n, n);
  h.session.stopWaiting();
  await w.run(600);
  assert.deepEqual([h.gone.paused, a.gone.paused, c.gone.paused], [false, false, false]);
  assert.deepEqual([h.view.seats[2].cpu, h.view.seats[2].name], [true, 'Sam']);
  w.guests = [a, c];
  await playTo(w, h.view.round + 2);
  await inStep(w);
});

test('leaving the game or going back to the lobby during a pause leaves nothing behind', async () => {
  for (const end of ['lobby', 'leave']) {
    const [w, h, a, b] = await table(706, ['Maria', 'Sam']);
    a.phone.alive = false;
    cut(w, a);
    assert.ok(await w.run(3000, () => h.gone.paused));
    if (end === 'leave') {
      h.session.leave();
      await w.run(60000);
      assert.equal(b.state, 'closed');
      assert.equal(w.ether.links.size, 0);
      continue;
    }
    h.session.backToLobby();
    await w.run(2000);
    assert.equal(b.state, 'lobby');
    h.gone = { paused: false, seats: [] };
    h.session.start();
    b.fresh = true;
    w.guests = [b];
    await playTo(w, 3);
    assert.deepEqual(h.gone.seats.filter((x) => x.left >= 0), []);
    assert.equal(h.view.seats[1].name, 'Sam');
    await inStep(w);
  }
});

// ---------------------------------------------------------------- player icons

test('only small JPEG pictures count as icons', () => {
  const book = new IconBook();
  const good = picture(1);
  assert.deepEqual(jpegSize(Uint8Array.from(atob(good), (c) => c.charCodeAt(0))), { width: 96, height: 96 });
  assert.equal(book.add(good), iconId(good));
  assert.ok(book.url(iconId(good)).startsWith('data:image/jpeg;base64,/9j/'));
  for (const bad of ['', null, 7, 'hello', good.slice(40), `${good}"><script>`, picture(2, ICON_BYTES + 200), picture(3, 3000, 4000), picture(3, 3000, 0), 'data:image/svg+xml,<svg/>']) {
    assert.equal(isIcon(bad), false, String(bad).slice(0, 30));
    assert.equal(book.add(bad), '');
  }
  for (let i = 0; i < 60; i++) book.add(picture(100 + i, 600));
  assert.ok(book.pictures.size <= 40, 'old pictures make room for new ones');
});

test('everyone sees everyone\u2019s icon, over any kind of Bluetooth link, and the cards never wait for one', async () => {
  for (const [seed, sizes] of [[720, [20]], [721, [182]], [722, [509]]]) {
    const w = world(seed, sizes);
    const [ph, pa, pb] = [picture(seed + 1000), picture(seed + 2000, 4000), picture(seed + 3000, 1500)];
    const h = w.host({}, {}, 'android-host', ph);
    const a = await w.bring('Maria', undefined, undefined, { picture: pa });
    const b = await w.bring('Sam', undefined, 'iphone-sam', { picture: pb });
    const c = await w.bring('Lee'); // has none
    // Start right away, while the pictures are still on their way.
    h.session.start();
    let slowest = 0;
    for (let i = 0; i < 60; i++) {
      taps(w);
      await w.run(300);
      const want = h.view.n;
      const from = w.clock.now();
      await w.run(6000, () => w.guests.every((g) => g.view && g.view.n >= want));
      slowest = Math.max(slowest, w.clock.now() - from);
    }
    assert.ok(slowest < (sizes[0] === 20 ? 2600 : 700), `${sizes[0]}-byte packets: a snapshot took ${slowest} ms`);
    await w.run(30000);
    const all = [ph, pa, pb, '', '', ''];
    assert.deepEqual(h.faces, all);
    for (const g of [a, b, c]) assert.deepEqual(g.faces, all, `${g.name}, ${sizes[0]}-byte packets`);
  }
});

test('icons can be changed or removed at any moment, and stay with the seat of someone who is away', async () => {
  const w = world(730, [182, 244, 509]);
  const [p1, p2] = [picture(1), picture(2)];
  const h = w.host();
  const a = await w.bring('Maria', undefined, undefined, { picture: p1 });
  const b = await w.bring('Sam');
  await w.run(6000);
  assert.deepEqual([h.faces, b.faces], [['', p1, ''], ['', p1, '']]);
  h.session.start();
  await playTo(w, 2);
  a.session.setIcon(a.icons.add(p2));
  h.session.setIcon(h.icons.add(p1));
  await w.run(6000);
  assert.deepEqual(b.faces, [p1, p2, '', '', '', '']);
  assert.deepEqual(a.faces, b.faces);
  a.session.leave();
  await w.run(3000);
  assert.deepEqual(b.faces, [p1, p2, '', '', '', ''], 'the CPU that stands in keeps her icon');
  h.session.setIcon('');
  await w.run(1000);
  assert.deepEqual(b.faces, ['', p2, '', '', '', '']);
  // Back with a phone that knows nothing any more: the pictures are sent again.
  const again = w.guest('Maria', null, { like: a, picture: p2 });
  again.look();
  assert.ok(await w.run(8000, () => again.rooms.length > 0));
  again.join(again.rooms[0]);
  assert.ok(await w.run(30000, () => again.state === 'playing'));
  await w.run(5000);
  assert.deepEqual(again.faces, ['', p2, '', '', '', '']);
});

test('a picture that gets damaged on the way is asked for again, and a forged one is never shown', async () => {
  const w = world(731, [20]);
  const p = picture(5);
  const h = w.host();
  const a = await w.bring('Maria', undefined, undefined, { picture: p });
  await w.run(1000);
  for (let i = 0; i < 6; i++) { w.ether.loseNext = 1; await w.run(400); }
  await w.run(60000);
  assert.deepEqual(h.faces, ['', p]);
  // Someone sends another picture under a known name, or no picture at all.
  const id = iconId(picture(6));
  a.session.link.send({ t: 'me', f: id });
  await w.run(500);
  const real = a.session.swap._give.bind(a.session.swap);
  a.session.swap._give = () => {};
  await w.run(500);
  for (const d of [picture(7), '<img onerror=alert(1)>', '']) a.session.link.send({ t: 'pic', i: id, n: 0, c: 1, d });
  a.session.link.send({ t: 'pic', i: id, n: 5, c: 1e9, d: 'x' });
  a.session.link.send({ t: 'faces', l: 'nonsense' });
  a.session.link.send({ t: 'want', i: { evil: 1 } });
  await w.run(3000);
  assert.equal(h.icons.has(id), false);
  assert.equal(h.faces[1], 'coming');
  a.session.swap._give = real;
  assert.equal(a.state, 'lobby', 'and nobody is bothered by it');
});

test('phones with version 1.4 play along without icons and without knowing about the pause', async () => {
  const w = world(740);
  const h = w.host({}, {}, 'android-host', picture(9));
  const a = await w.bring('Maria', undefined, undefined, { picture: picture(8) });
  const old = w.guest('Olda');
  // What 1.4 doesn't know: it never says anything about icons, and ignores what it doesn't understand.
  old.look();
  assert.ok(await w.run(8000, () => old.rooms.length > 0));
  old.join(old.rooms[0]);
  const { session } = old;
  const seen = [];
  const greet = session._greet.bind(session);
  session._greet = (link, hello) => { delete hello.f; greet(link, hello); };
  const hear = session._message.bind(session);
  session._message = (m) => { seen.push(m.t); if (!['away', 'faces', 'want', 'pic'].includes(m.t)) hear(m); };
  assert.ok(await w.run(30000, () => old.state === 'lobby'), old.state);
  h.session.start();
  await playTo(w, 2);
  cut(w, a);
  await w.run(1000);
  a.fresh = true;
  assert.ok(await w.run(29000, () => a.state === 'playing'));
  await playTo(w, h.view.round + 2);
  assert.deepEqual(seen.filter((t) => ['away', 'faces', 'want', 'pic'].includes(t)), [], 'the host doesn\u2019t waste a word on it');
  assert.ok(old.notices.some((t) => t.includes('Maria lost connection. The game waits')), 'but it does get told why nothing happens');
  await inStep(w);
});
