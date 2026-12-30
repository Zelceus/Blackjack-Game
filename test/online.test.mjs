// Multiplayer over the internet: the same rooms and games as over Bluetooth, through message relays.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CODE_LENGTH, spokenCode, tidyCode } from '../web/src/net/online.js';
import { keysFor, seal, unseal } from '../web/src/net/seal.js';
import { utf8 } from '../web/src/net/bytes.js';
import { rng } from './helpers.mjs';
import { inStep, taps, world } from './world.mjs';

const bytes = (r) => (n) => Uint8Array.from({ length: n }, () => Math.floor(r() * 256));

/** Every phone's Internet connection has to come up first, as the app's own screens wait for. */
async function ready(w, phone) {
  let ok = false;
  const off = phone.radio.on('radio', (e) => { ok = e.s === 'ready'; });
  phone.radio.command({ c: 'prepare', role: 'join' });
  await w.run(12000, () => ok);
  off();
  assert.ok(ok, `${phone.name} is online`);
}

async function bring(w, name, password) {
  const g = w.guest(name);
  await ready(w, g.phone);
  g.look();
  assert.ok(await w.run(8000, () => g.rooms.length > 0), 'room found');
  g.join(g.rooms[0]);
  await w.run(30000, () => ['password', 'lobby', 'closed'].includes(g.state) && (g.state !== 'lobby' || g.lobby));
  if (g.state === 'password' && password) { g.session.tryPassword(password); await w.run(10000, () => g.state === 'lobby' && g.lobby); }
  return g;
}

test('sealed messages open only with the right key, and only untouched', () => {
  const r = rng(3);
  const keys = keysFor('KTR4M9');
  for (let i = 0; i < 300; i++) {
    const m = bytes(r)(Math.floor(r() * 1500));
    const s = seal(keys, m, bytes(r));
    assert.deepEqual(unseal(keys, s), m);
    assert.equal(unseal(keysFor('KTR4M8'), s), null);
    const bad = s.slice();
    bad[Math.floor(r() * bad.length)] ^= 1 << Math.floor(r() * 8);
    assert.equal(unseal(keys, bad), null);
    assert.equal(unseal(keys, s.subarray(0, Math.floor(r() * s.length))), null);
  }
  const a = seal(keys, utf8('the same words'), bytes(r));
  const b = seal(keys, utf8('the same words'), bytes(r));
  assert.notDeepEqual(a, b, 'the same message never looks the same twice');
});

test('room codes are easy to pass on', () => {
  const w = world(1, null, true);
  const { radio } = w.ether.phone('a');
  const seen = new Set();
  for (let i = 0; i < 2000; i++) { const c = radio.newCode(); assert.match(c, /^[A-HJKMNP-Z2-9]{6}$/); seen.add(c); }
  assert.ok(seen.size > 1990);
  assert.equal(CODE_LENGTH, 6);
  assert.equal(spokenCode('KTR4M9'), 'KTR 4M9');
  assert.equal(tidyCode(' ktr-4m9 '), 'KTR4M9');
  assert.equal(tidyCode('ktr 4m9 and more'), 'KTR4M9');
});

test('host, find in the list, join, play, close', async () => {
  for (let seed = 1; seed < 8; seed++) {
    const w = world(seed, null, true);
    const phoneReady = w.host({}, { blazing: true });
    const h = phoneReady;
    const names = ['Maria', 'Sam', 'Lee', 'Ivy', 'Bo'];
    const guests = [];
    for (const n of names) guests.push(await bring(w, n));
    assert.deepEqual(guests.map((g) => g.state), Array(5).fill('lobby'));
    assert.equal(guests[0].rooms[0].address, h.code);
    guests[0].session.setReady(true);
    await w.run(1500);
    assert.deepEqual(guests[4].lobby.players.map((p) => p.name), ['Pablo', ...names]);
    assert.equal(guests[4].lobby.players[1].ready, true);
    h.session.start();
    await w.run(2500);
    assert.deepEqual(guests.map((g) => g.seat), [1, 2, 3, 4, 5]);
    assert.ok(h.view.seats.every((s) => !s.cpu), 'six people, no CPUs');
    while (h.view.round < 12) { taps(w); await w.run(300); }
    await inStep(w);
    assert.deepEqual(h.notices.filter((n) => n.includes('lost')), []);
    assert.ok(guests.every((g) => g.quiet === 0));
    const look = w.guest('Nosy');
    await ready(w, look.phone);
    look.look();
    await w.run(3000);
    assert.equal(look.rooms[0].playing, true);
    h.session.leave();
    await w.run(4000);
    for (const g of guests) assert.equal(g.info.why, 'closed');
    assert.equal(look.rooms.length, 0, 'a closed room leaves the list at once');
    look.finder.stop();
    await w.run(60000);
    assert.equal(w.ether.relays.reduce((n, r) => n + r.clients.size, 0), 0, 'every phone hung up');
    assert.deepEqual(w.ether.problems, []);
  }
});

test('nothing readable travels over the public relays', async () => {
  const w = world(20, null, 'unlisted');
  const h = w.host({ name: 'SecretRoom', password: 'rattlesnake' });
  const a = w.guest('Maria');
  await ready(w, a.phone);
  a.phone.radio.seek(h.code);
  a.look();
  await w.run(5000, () => a.rooms.length);
  a.join(a.rooms[0]);
  await w.run(8000, () => a.state === 'password');
  a.session.tryPassword('rattlesnake');
  await w.run(5000, () => a.state === 'lobby');
  h.session.start();
  await w.run(4000);
  assert.equal(a.state, 'playing');
  const all = w.ether.seen.join('\n');
  assert.ok(w.ether.messages > 30, `${w.ether.messages}`);
  for (const word of ['SecretRoom', 'rattlesnake', 'Maria', 'Pablo', h.code, '"room"', 'password']) assert.ok(!all.includes(word), word);
});

test('a room kept out of the list is found by its code only', async () => {
  const w = world(21, null, 'unlisted');
  const h = w.host();
  const a = w.guest('Maria');
  await ready(w, a.phone);
  a.look();
  await w.run(6000);
  assert.equal(a.rooms.length, 0);
  a.phone.radio.seek(h.code);
  await w.run(4000);
  assert.equal(a.rooms.length, 1);
  a.join(a.rooms[0]);
  await w.run(6000, () => a.state === 'lobby');
  assert.equal(a.state, 'lobby');
  // Listing it, and taking it off again, reaches people who are looking.
  const b = w.guest('Sam');
  await ready(w, b.phone);
  b.look();
  await w.run(4000);
  assert.equal(b.rooms.length, 0);
  h.phone.radio.setListed(true);
  await w.run(1000);
  assert.equal(b.rooms.length, 1);
  h.phone.radio.setListed(false);
  await w.run(1000);
  assert.equal(b.rooms.length, 0);
  await w.run(4000);
  assert.equal(a.state, 'lobby', 'nobody inside is affected');
  // Losing the connection to an unlisted room and finding it again.
  h.session.start();
  await w.run(2500);
  w.ether.offline(a.phone);
  assert.ok(await w.run(25000, () => h.gone.paused), 'the table waits');
  assert.equal(h.view.seats[1].cpu, false);
  await w.run(33000);
  assert.equal(h.view.seats[1].cpu, true);
  w.ether.onlineAgain(a.phone);
  a.fresh = true;
  await w.run(40000, () => a.state === 'playing' && !h.view.seats[1].cpu);
  assert.equal(a.state, 'playing');
  assert.equal(h.view.seats[1].name, 'Maria');
  // Leaving on purpose, and going back later with nothing but the code and the note about the seat.
  a.session.leave();
  await w.run(3000);
  assert.equal(h.view.seats[1].cpu, true);
  const again = w.guest('Maria', null, { like: a });
  again.look();
  await w.run(5000);
  again.phone.radio.seek(h.code);
  assert.ok(await w.run(8000, () => again.rooms.length === 1));
  again.join(again.rooms[0]);
  assert.ok(await w.run(20000, () => again.state === 'playing'), again.state);
  assert.equal(again.seat, 1);
  await w.run(1500);
  assert.equal(h.view.seats[1].cpu, false);
  assert.deepEqual(h.gone, { paused: false, seats: [] });
});

test('relays that go down don\u2019t stop the game', async () => {
  for (let seed = 30; seed < 42; seed++) {
    const w = world(seed, null, true);
    w.ether.relayDown(seed % 3); // one was never there
    const h = w.host();
    const a = await bring(w, 'Maria');
    const b = await bring(w, 'Sam');
    h.session.start();
    await w.run(2000);
    a.status = []; b.status = [];
    for (let i = 0; i < 40; i++) { taps(w); await w.run(300); }
    w.ether.relayUp(seed % 3);
    await w.run(9000);
    w.ether.relayDown((seed + 1) % 3);
    for (let i = 0; i < 40; i++) { taps(w); await w.run(300); }
    w.ether.relayDown((seed + 2) % 3);
    for (let i = 0; i < 40; i++) { taps(w); await w.run(300); }
    assert.deepEqual([a.status, b.status], [[], []], `seed ${seed}: nobody noticed`);
    await inStep(w);
  }
});

test('messages that vanish are sent again', async () => {
  for (let seed = 50; seed < 60; seed++) {
    const w = world(seed, null, true);
    w.ether.lose = 0.2;
    const h = w.host({}, { blazing: true });
    const a = await bring(w, 'Maria');
    assert.equal(a.state, 'lobby');
    h.session.start();
    await w.run(4000);
    a.status = [];
    for (let i = 0; i < 160; i++) { taps(w); await w.run(300); }
    assert.deepEqual(a.status, [], `seed ${seed}`);
    w.ether.lose = 0;
    await inStep(w);
  }
});

test('switching from Wi-Fi to mobile data keeps the seat, for guests and for the host', async () => {
  let kept = 0;
  for (let seed = 70; seed < 90; seed++) {
    const w = world(seed, null, true);
    const h = w.host({ password: 'pw' });
    const a = await bring(w, 'Maria', 'pw');
    const b = await bring(w, 'Sam', 'pw');
    h.session.start();
    await w.run(2000);
    for (let i = 0; i < 10; i++) { taps(w); await w.run(300); }
    const mover = seed % 2 ? a.phone : h.phone;
    a.status = [];
    w.ether.offline(mover);
    await w.run(1500);
    w.ether.onlineAgain(mover);
    mover.radio.wake(); // the app hears about it from the phone
    a.fresh = b.fresh = true;
    await w.run(45000, () => a.state === 'playing' && b.state === 'playing' && !h.view.seats[1].cpu && !h.view.seats[2].cpu && w.clock.now() % 7 < 1);
    for (let i = 0; i < 60; i++) { a.fresh = b.fresh = true; taps(w); await w.run(300); }
    await w.run(30000, () => a.state === 'playing' && b.state === 'playing');
    if (!a.status.length) kept++;
    assert.deepEqual(h.view.seats.map((s) => s.name).slice(0, 3), ['Pablo', 'Maria', 'Sam'], `seed ${seed}`);
    await inStep(w);
  }
  assert.ok(kept >= 15, `usually without anyone noticing: ${kept} of 20`);
});

test('without internet the app says so, and carries on once it is back', async () => {
  const w = world(95, null, true);
  const p = w.ether.phone('a');
  const said = [];
  p.radio.on('radio', (e) => said.push([e.role, e.s]));
  w.ether.offline(p);
  p.radio.command({ c: 'prepare', role: 'host' });
  await w.run(10000);
  assert.deepEqual(said, [['host', 'offline']]);
  w.ether.onlineAgain(p);
  await w.run(20000);
  assert.deepEqual(said, [['host', 'offline'], ['host', 'ready']]);
});

test('a wrong code, a closed room and a stranger lead nowhere', async () => {
  const w = world(96, null, true);
  const h = w.host();
  const a = await bring(w, 'Maria');
  h.session.kick(1);
  await w.run(4000);
  assert.equal(a.info.why, 'kicked');
  const g = w.guest('Lost');
  await ready(w, g.phone);
  g.look();
  await w.run(3000);
  const room = g.rooms[0];
  h.session.leave();
  await w.run(3000);
  g.join(room);
  await w.run(60000, () => g.state === 'closed');
  assert.equal(g.state, 'closed');
  assert.equal(g.info.why, 'connect');
});

test('online chaos: networks, relays and people come and go for hours', { timeout: 200000 }, async () => {
  let rounds = 0;
  let rejoins = 0;
  for (let seed = 100; seed < 125; seed++) {
    const w = world(seed, null, true);
    w.ether.lose = [0, 0.03, 0.1][seed % 3];
    const h = w.host({ password: seed % 2 ? 'pw' : '' }, { betSeconds: 15, turnSeconds: 10, blazing: true });
    for (const n of ['Maria', 'Sam', 'Lee', 'Ivy', 'Bo']) if (w.random() < 0.7) await bring(w, n, 'pw');
    h.session.start();
    for (let i = 0; i < 160; i++) {
      if (w.random() < 0.85) taps(w);
      const roll = w.random();
      if (roll < 0.02) { const g = w.guests[Math.floor(w.random() * w.guests.length)]; if (g) { w.ether.offline(g.phone); await w.run(500 + w.random() * 30000); w.ether.onlineAgain(g.phone); g.phone.radio.wake(); if (g.session) g.session.wake(); } }
      else if (roll < 0.03) { const n = Math.floor(w.random() * 3); if (w.ether.relays[n].up) w.ether.relayDown(n); else w.ether.relayUp(n); }
      else if (roll < 0.034) { const g = w.guests[Math.floor(w.random() * w.guests.length)]; if (g && g.state === 'playing') g.session.leave(); }
      for (const g of w.guests) { g.fresh = true; if (g.state === 'reconnecting') g.was = true; else if (g.was && g.state === 'playing') { g.was = false; rejoins++; } }
      await w.run(100 + w.random() * 900);
    }
    rounds += h.view.round;
    for (const i of [0, 1, 2]) w.ether.relayUp(i);
    w.ether.lose = 0;
    for (const g of w.guests) g.fresh = true;
    await w.run(20000); // a phone that was just cut off needs a moment to notice
    await w.run(60000, () => w.guests.every((g) => !['reconnecting', 'connecting'].includes(g.state)));
    await w.run(120000, () => h.view.phase === 'bet' && !h.session.waiting);
    await w.run(5000);
    for (const g of w.guests) if (g.state === 'playing') { assert.equal(h.session.table.seats[g.seat].kind, 'human', `${g.name}, seed ${seed}`); assert.ok(Math.abs(g.view.n - h.view.n) <= 2); }
    assert.equal(h.session.table.seats.filter((s) => s.kind === 'human').length, 1 + w.guests.filter((g) => g.state === 'playing').length, `seed ${seed}`);
    h.session.leave();
    await w.run(60000);
    assert.ok(w.guests.every((g) => g.state === 'closed' || g.state === null), 'nobody is left hanging');
    assert.deepEqual(w.ether.problems, []);
  }
  console.log(`online chaos: ${rounds} rounds, ${rejoins} rejoins`);
});
