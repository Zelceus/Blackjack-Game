import test from 'node:test';
import assert from 'node:assert/strict';
import { PROTOCOL, sameVersion } from '../web/src/net/advert.js';
import { inStep, taps, world } from './world.mjs';

test('host, find, join, lobby, start, play together', async () => {
  for (const sizes of [[20], [182], [509], undefined]) {
    const w = world(42, sizes);
    const h = w.host();
    assert.equal(h.state.players.length, 1);
    const a = await w.bring('Maria');
    const b = await w.bring('Sam', undefined, 'iphone-sam');
    assert.equal(a.rooms[0].name, "Pablo's table");
    assert.equal(a.state, 'lobby');
    await w.run(3000);
    assert.deepEqual(h.state.players.map((p) => p.name), ['Pablo', 'Maria', 'Sam']);
    assert.deepEqual(a.lobby.players, h.state.players);
    assert.equal(a.me, 1);
    assert.equal(b.me, 2);
    a.session.setReady(true);
    await w.run(2000);
    assert.equal(h.state.players[1].ready, true);
    assert.equal(b.lobby.players[1].ready, true);
    h.session.start();
    await w.run(3000);
    assert.equal(a.state, 'playing');
    assert.equal(a.seat, 1);
    assert.equal(b.seat, 2);
    assert.deepEqual(h.view.seats.map((s) => s.cpu), [false, false, false, true, true, true], 'CPUs fill the empty seats');
    while (h.view.round < 25) { taps(w); await w.run(300); }
    await inStep(w);
    assert.equal(a.quiet, 0);
    h.session.leave();
    await w.run(4000);
    assert.equal(a.state, 'closed');
    assert.equal(a.info.why, 'closed');
    assert.equal(b.info.why, 'closed');
    assert.equal(w.ether.links.size, 0);
    assert.equal(h.phone.advert, null);
  }
});

test('Blazing Blackjack is switched on by the host, and everyone\u2019s 7s bets reach the table', async () => {
  for (const hostPhone of ['android-host', 'iphone-host']) {
    const w = world(43);
    const h = w.host({}, { blazing: false, cpuInfinite: true }, hostPhone);
    const a = await w.bring('Maria');
    const b = await w.bring('Sam', undefined, 'iphone-sam');
    assert.equal(a.lobby.options.blazing, false);
    h.session.setOptions({ blazing: true });
    await w.run(1500);
    assert.equal(a.lobby.options.blazing, true, 'the lobby says so');
    h.session.start();
    while (h.view === null || h.view.phase !== 'bet') { taps(w); await w.run(250); }
    await w.run(1500);
    assert.equal(a.options.blazing, true);
    assert.equal(b.options.blazing, true);
    a.session.placeBets({ bet: 500, match: 0, tie: 0, sevens: 250 });
    await w.run(1500);
    for (const v of [h.view, a.view, b.view]) assert.equal(v.seats[1].sevens, 250, 'chips show before the bet is locked in');
    a.session.ready({ bet: 500, match: 0, tie: 0, sevens: 500 });
    b.session.ready({ bet: 500, match: 0, tie: 0, sevens: 0 });
    h.session.ready({ bet: 500, match: 0, tie: 0, sevens: 100 });
    assert.ok(await w.run(20000, () => a.view && a.view.seats[1].sevensNet !== null));
    await w.run(1200);
    for (const v of [h.view, a.view, b.view]) {
      assert.deepEqual(v.seats.slice(0, 3).map((s) => s.sevens), [100, 500, 0]);
      assert.equal(v.seats[1].sevensNet, h.session.table.seats[1].sevensNet);
      assert.equal(v.seats[2].sevensNet, null);
    }
    let won = 0;
    while (h.view.round < 60) { taps(w); await w.run(250); if (h.view.seats.some((s) => s.sevensNet > 0)) won++; }
    assert.ok(won > 0);
    await inStep(w);
  }
});

test('everyone gets to cut the cards in turn, and every phone sees the same cut', async () => {
  for (const online of [false, true]) {
    const w = world(47, undefined, online);
    const h = w.host({}, { turnSeconds: 0 });
    const a = await w.bring('Maria');
    const b = await w.bring('Sam', undefined, 'iphone-sam');
    h.session.start();
    h.session.table.shoe.cutCard = 300; // shuffle after every round
    const everyone = [h, a, b];
    const offered = (seat) => () => everyone.every((x) => x.view && x.view.phase === 'cut' && x.view.cut.seat === seat);
    const settled = (at) => () => everyone.every((x) => x.view.phase === 'cutting' && x.view.cut.at === at);
    const round = async () => { await w.run(60000, () => { if (h.view.phase === 'shuffle' && h.view.round > 0) return true; taps(w); return false; }); };

    assert.ok(await w.run(20000, offered(0)), 'the host is asked first');
    a.session.cut(30, a.view.turn); // not Maria's turn
    await w.run(1500);
    assert.equal(h.view.phase, 'cut');
    h.session.cut(35, h.view.turn);
    assert.ok(await w.run(3000, settled(35)));
    await round();
    assert.ok(await w.run(20000, offered(1)), 'then the next player');
    a.session.cut(62, a.view.turn);
    a.session.cut(20, a.view.turn); // a second tap changes nothing
    assert.ok(await w.run(3000, settled(62)));
    assert.ok(everyone.every((x) => x.view.cut.seat === 1));
    await round();
    // Sam passes, so it goes to the CPU after him.
    assert.ok(await w.run(20000, offered(2)));
    b.session.cut(0, b.view.turn);
    assert.ok(await w.run(5000, () => everyone.every((x) => x.view.cut && x.view.cut.seat === 3)));
    await round();
    // Someone who drops out while it is their turn doesn't hold up the table.
    h.session.table.nextCut = 1;
    assert.ok(await w.run(20000, () => h.view.phase === 'cut'));
    a.session.leave();
    assert.ok(await w.run(8000, () => h.view.phase === 'cutting'));
    assert.equal(h.view.cut.seat, 1);
    assert.equal(h.view.seats[1].cpu, true);
    await w.run(8000, () => h.view.phase === 'bet');
    await inStep(w);
  }
});

test('phones with another version of the app are turned away, and the list says why', async () => {
  const w = world(44);
  w.host();
  const a = w.guest('Maria');
  a.look();
  await w.run(3000);
  assert.ok(sameVersion(a.rooms[0]));
  // Version 1 of the app introduces itself with a 1.
  const send = a.phone.radio.post;
  a.phone.radio.post = (c) => { if (c.d) { const t = Buffer.from(c.d, 'base64').toString('latin1'); c = { ...c, d: Buffer.from(t.replace(`"v":${PROTOCOL}`, '"v":1'), 'latin1').toString('base64') }; } send(c); };
  a.join(a.rooms[0]);
  await w.run(20000, () => a.state === 'closed');
  assert.equal(a.state, 'closed');
  assert.equal(a.info.why, 'version');
});

test('a password is asked for, checked, and never sent as typed', async () => {
  const w = world(5);
  const h = w.host({ password: 'rattlesnake' });
  const sent = [];
  const a = await w.bring('Maria');
  assert.equal(a.rooms[0].locked, true);
  assert.equal(a.state, 'password');
  assert.equal(h.state.players.length, 1);
  const post = a.phone.radio.post;
  a.phone.radio.post = (c) => { if (c.d) sent.push(Buffer.from(c.d, 'base64').toString('latin1')); post(c); };
  a.session.tryPassword('wrong');
  await w.run(4000);
  assert.equal(a.state, 'password');
  assert.equal(a.info.wrong, true);
  assert.equal(a.info.left, 4);
  a.session.tryPassword('Rattlesnake');
  await w.run(4000);
  assert.equal(a.state, 'password', 'capital letters matter');
  a.session.tryPassword('rattlesnake');
  await w.run(4000);
  assert.equal(a.state, 'lobby');
  assert.equal(h.state.players.length, 2);
  assert.ok(sent.length > 0 && !sent.join('').includes('rattlesnake'));

  const b = await w.bring('Mallory');
  for (let i = 0; i < 5; i++) { b.session.tryPassword('guess' + i); await w.run(3000); }
  assert.equal(b.state, 'closed');
  assert.equal(b.info.why, 'tries');
  assert.equal(h.state.players.length, 2);
});

test('the host can change the password while someone is typing', async () => {
  const w = world(6);
  const h = w.host({ password: 'one' });
  const a = await w.bring('Maria');
  h.session.setRoom({ password: 'two' });
  a.session.tryPassword('one');
  await w.run(3000);
  assert.equal(a.state, 'password');
  a.session.tryPassword('two');
  await w.run(3000);
  assert.equal(a.state, 'lobby');
});

test('a room that is full or already playing turns people away', async () => {
  const w = world(7);
  const h = w.host({ max: 2 });
  await w.bring('Maria');
  let c = await w.bring('Late');
  assert.equal(c.state, 'closed');
  assert.equal(c.info.why, 'full');
  h.session.setRoom({ max: 3 });
  h.session.start();
  await w.run(3000);
  c.look();
  await w.run(3000);
  assert.equal(c.rooms[0].playing, true, 'the list shows the game has started');
  c = await w.bring('Later');
  assert.equal(c.info.why, 'playing');
  assert.equal(h.view.seats[1].cpu, false);
});

test('five people tapping at the same moment all get in, even as the host address keeps changing', async () => {
  for (let seed = 200; seed < 230; seed++) {
    const w = world(seed);
    const h = w.host({}, {}, 'old-android-host');
    const guests = ['Maria', 'Sam', 'Lee', 'Ivy', 'Bo'].map((n) => w.guest(n));
    for (const g of guests) g.look();
    await w.run(3000);
    for (const g of guests) g.join(g.rooms[0]);
    await w.run(60000, () => guests.every((g) => g.state === 'lobby' && g.lobby && g.lobby.players.length === 6));
    assert.deepEqual(guests.map((g) => g.state), Array(5).fill('lobby'), `seed ${seed}`);
    assert.equal(h.state.players.length, 6);
  }
});

test('two people with the same name can be told apart', async () => {
  const w = world(8);
  const h = w.host();
  await w.bring('Pablo');
  await w.bring('Pablo');
  await w.run(1000);
  assert.deepEqual(h.state.players.map((p) => p.name), ['Pablo', 'Pablo 2', 'Pablo 3']);
});

test('the number of players allowed can never drop below who is already in', async () => {
  const w = world(9);
  const h = w.host();
  await w.bring('Maria');
  await w.bring('Sam');
  h.session.setRoom({ max: 2 });
  assert.equal(h.state.max, 3);
});

test('leaving the lobby frees the spot; leaving a game hands the seat to a CPU', async () => {
  const w = world(10);
  const h = w.host();
  const a = await w.bring('Maria');
  const b = await w.bring('Sam');
  await w.run(1000);
  a.session.leave();
  await w.run(3000);
  assert.deepEqual(h.state.players.map((p) => p.name), ['Pablo', 'Sam']);
  assert.equal(b.me, 1, 'Sam moved up the list');
  assert.ok(b.notices.some((n) => n.includes('Maria left')));
  h.session.start();
  await w.run(2000);
  while (h.view.round < 3) { taps(w); await w.run(300); }
  const money = h.session.table.seats[1].bank + h.session.table.seats[1].staked - h.session.table.seats[1].returned;
  assert.ok(money > 0);
  b.session.leave();
  await w.run(3000);
  assert.equal(h.view.seats[1].cpu, true);
  assert.equal(h.view.seats[1].name, 'Sam', 'under the same name, because Sam may come back');
  assert.ok(h.notices.includes('Sam left. A CPU plays for them.'));
  assert.deepEqual(h.gone, { paused: false, seats: [{ seat: 1, left: -1 }] }, 'and nobody waits for someone who said goodbye');
  const r = h.view.round;
  while (h.view.round < r + 3) { taps(w); await w.run(300); }
  assert.equal(b.state, 'closed');
});

test('the host can remove a player, in the lobby or mid-game', async () => {
  const w = world(11);
  const h = w.host();
  const a = await w.bring('Maria');
  const b = await w.bring('Sam');
  h.session.kick(1);
  await w.run(4000);
  assert.equal(a.state, 'closed');
  assert.equal(a.info.why, 'kicked');
  assert.deepEqual(h.state.players.map((p) => p.name), ['Pablo', 'Sam']);
  h.session.start();
  await w.run(2000);
  h.session.kick(1);
  await w.run(4000);
  assert.equal(b.info.why, 'kicked');
  assert.equal(h.view.seats[1].cpu, true);
  assert.notEqual(h.view.seats[1].name, 'Sam', 'someone who was removed isn\u2019t expected back');
  assert.deepEqual(h.gone, { paused: false, seats: [] });
  h.session.kick(0);
  assert.equal(h.session.players.length, 1, 'the host cannot remove themselves');
});

test('a dropped player gets the same seat and money back', async () => {
  const w = world(12);
  const h = w.host({ password: 'pw' });
  const a = await w.bring('Maria', 'pw');
  await w.bring('Sam', 'pw');
  h.session.start();
  await w.run(2000);
  while (h.view.round < 4) { taps(w); await w.run(300); }
  const link = [...w.ether.links].find((l) => l.guest === a.phone);
  w.ether.outOfRangeUntil = w.clock.now() + 5000;
  w.ether.cut(link);
  await w.run(1200);
  assert.equal(h.view.seats[1].cpu, false, 'the seat is still Maria\u2019s');
  assert.equal(h.gone.paused, true, 'and the game waits for her');
  assert.ok(h.notices.some((n) => n.includes('Maria lost connection')));
  assert.equal(a.state, 'reconnecting');
  const frozen = h.view.n;
  a.fresh = true;
  assert.ok(await w.run(29000, () => a.state === 'playing'));
  assert.ok(h.view.n <= frozen + 1, 'nothing happened at the table without her');
  await w.run(1500);
  assert.deepEqual(h.gone, { paused: false, seats: [] });
  assert.equal(h.view.seats[1].cpu, false);
  assert.equal(h.view.seats[1].name, 'Maria');
  assert.equal(a.seat, 1);
  assert.ok(h.notices.some((n) => n.includes('Maria is back')));
  await inStep(w);
});

test('if the host disappears, players are told instead of waiting forever', async () => {
  const w = world(13);
  const h = w.host();
  const a = await w.bring('Maria');
  h.session.start();
  await w.run(3000);
  h.phone.alive = false; // battery died
  for (const l of [...w.ether.links]) w.ether.cut(l);
  await w.run(5000);
  assert.equal(a.state, 'reconnecting');
  await w.run(90000);
  assert.equal(a.state, 'closed');
  assert.equal(a.info.why, 'lost');
});

test('a silent host (app in the background) is noticed', async () => {
  const w = world(14);
  const h = w.host();
  const a = await w.bring('Maria');
  h.phone.alive = false;
  await w.run(12000);
  assert.equal(a.quiet, 1);
  h.phone.alive = true;
});

test('a player who only watches a busy table is never dropped', async () => {
  for (const hostPhone of ['android-host', 'iphone-host']) for (let seed = 400; seed < 406; seed++) {
    const w = world(seed);
    const h = w.host({}, { betSeconds: 0 }, hostPhone);
    const a = await w.bring('Maria', undefined, seed % 2 ? 'iphone-m' : 'android-m');
    h.session.start();
    await w.run(1500);
    a.status = [];
    // The host keeps moving chips about, so the table is never quiet, and Maria doesn't tap at all.
    for (let i = 0; i < 90; i++) { h.session.placeBets({ bet: 100 * (1 + (i % 5)) }); await w.run(900); }
    assert.deepEqual(h.notices.filter((n) => n.includes('lost connection')), [], `${hostPhone}, seed ${seed}`);
    assert.deepEqual(a.status, []);
    assert.equal(a.quiet, 0);
    assert.equal(h.view.seats[1].cpu, false);
  }
});

test('a short look at another app costs nobody their seat', async () => {
  for (const hostPhone of ['android-host', 'iphone-host']) for (let seed = 300; seed < 312; seed++) {
    const w = world(seed);
    const h = w.host({}, {}, hostPhone);
    const a = await w.bring('Maria', undefined, seed % 2 ? 'iphone-m' : 'android-m');
    const b = await w.bring('Sam');
    h.session.start();
    await w.run(2000);
    for (let i = 0; i < 6; i++) { taps(w); await w.run(300); }
    a.status = [];
    b.status = [];
    const napper = seed % 3 === 0 ? h : a;
    napper.sleep();
    await w.run(3000 + w.random() * 4500);
    napper.wake();
    for (let i = 0; i < 40; i++) { taps(w); await w.run(300); }
    assert.deepEqual([a.status, b.status], [[], []], `${hostPhone}, seed ${seed}`);
    assert.deepEqual(h.view.seats.map((s) => s.cpu), [false, false, false, true, true, true]);
    await inStep(w);
  }
});

test('a guest who was away for long gets the seat back, even from a host that cannot hang up', async () => {
  for (const hostPhone of ['android-host', 'iphone-host']) for (let seed = 330; seed < 350; seed++) {
    const w = world(seed);
    const h = w.host({ password: seed % 2 ? 'pw' : '' }, {}, hostPhone);
    const a = await w.bring('Maria', 'pw', seed % 2 ? 'iphone-m' : 'android-m');
    const b = await w.bring('Sam', 'pw');
    h.session.start();
    await w.run(2000);
    for (let i = 0; i < 6; i++) { taps(w); await w.run(300); }
    b.status = [];
    a.sleep();
    await w.run(50000 + w.random() * 60000);
    assert.equal(h.view.seats[1].cpu, true, 'a CPU minds the seat');
    assert.equal(h.view.seats[1].name, 'Maria');
    a.fresh = true;
    a.wake();
    assert.ok(await w.run(30000, () => a.state === 'playing' && !h.view.seats[1].cpu), `${hostPhone}, seed ${seed}: ${a.state}`);
    assert.equal(h.view.seats[1].name, 'Maria');
    assert.deepEqual(b.status, [], 'nobody else notices');
    for (let i = 0; i < 20; i++) { taps(w); await w.run(300); }
    await inStep(w);
  }
});

test('a host who was away comes back to a table with everyone in their seats', async () => {
  for (const hostPhone of ['android-host', 'iphone-host']) for (let seed = 360; seed < 380; seed++) {
    const w = world(seed);
    const h = w.host({}, {}, hostPhone);
    const a = await w.bring('Maria', undefined, seed % 2 ? 'iphone-m' : 'android-m');
    const b = await w.bring('Sam');
    h.session.start();
    await w.run(2000);
    for (let i = 0; i < 6; i++) { taps(w); await w.run(300); }
    h.sleep();
    await w.run(20000 + w.random() * 25000);
    assert.equal(a.state, 'reconnecting');
    a.fresh = b.fresh = true;
    h.wake();
    assert.ok(await w.run(45000, () => a.state === 'playing' && b.state === 'playing' && !h.view.seats[1].cpu && !h.view.seats[2].cpu), `${hostPhone}, seed ${seed}: ${a.state} ${b.state} ${JSON.stringify(a.info)}`);
    assert.deepEqual(h.view.seats.map((s) => s.name).slice(0, 3), ['Pablo', 'Maria', 'Sam']);
    for (let i = 0; i < 20; i++) { a.fresh = b.fresh = true; taps(w); await w.run(300); }
    await inStep(w);
  }
});

test('damaged messages are repaired', async () => {
  const w = world(15, [20]);
  const h = w.host();
  const a = await w.bring('Maria');
  h.session.start();
  await w.run(2000);
  for (let i = 0; i < 30; i++) {
    taps(w);
    w.ether.loseNext = i % 3 === 0 ? 1 : 0;
    await w.run(700);
  }
  w.ether.loseNext = 0;
  if (a.state === 'playing') await inStep(w);
  assert.equal(a.state, 'playing');
});

test('back to the lobby keeps everyone together, and a new game can start', async () => {
  const w = world(16);
  const h = w.host();
  const a = await w.bring('Maria');
  h.session.start();
  await w.run(3000);
  while (h.view.round < 3) { taps(w); await w.run(300); }
  h.session.backToLobby();
  await w.run(2000);
  assert.equal(a.state, 'lobby');
  assert.equal(a.lobby.players[1].ready, false);
  h.session.setOptions({ startBank: 100000, chart: true });
  await w.run(1000);
  assert.equal(a.lobby.options.chart, true);
  h.session.start();
  a.fresh = true;
  await w.run(3000);
  assert.equal(a.state, 'playing');
  assert.equal(a.options.chart, true);
  assert.equal(h.view.seats[1].cash + h.view.seats[1].bet, 100000);
});

test('Bluetooth switched off and on again while hosting: the room comes back', async () => {
  const w = world(17);
  const h = w.host();
  await w.run(1000);
  h.phone.hostOk = false;
  h.phone.advert = null;
  h.phone.emit({ e: 'hosting', ok: false, why: 'off' });
  await w.run(3000);
  assert.equal(h.ok, false);
  h.phone.hostOk = true;
  await w.run(3000);
  assert.equal(h.ok, true);
  const a = await w.bring('Maria');
  assert.equal(a.state, 'lobby');
});

test('rooms refresh every two seconds and vanish when closed', async () => {
  const w = world(18);
  const h = w.host();
  const g = w.guest('Maria');
  g.look();
  await w.run(10100);
  assert.ok(g.refreshes >= 6 && g.refreshes <= 8, `refreshes ${g.refreshes}`);
  assert.equal(g.rooms.length, 1, 'one entry even though the host address keeps changing');
  h.session.setRoom({ name: 'New name' });
  await w.run(3000);
  assert.equal(g.rooms.length, 1);
  assert.equal(g.rooms[0].name, 'New name');
  h.session.leave();
  await w.run(9500);
  assert.equal(g.rooms.length, 0);
});

test('chaos: drops, exits, kicks, rejoins and restarts for hours of play', async () => {
  let games = 0;
  let rejoins = 0;
  let rounds = 0;
  let naps = 0;
  for (let seed = 100; seed < 160; seed++) {
    const w = world(seed);
    const h = w.host({ password: seed % 2 ? 'pw' : '' }, { betSeconds: 15, turnSeconds: 10, blazing: seed % 3 !== 0 }, seed % 4 === 1 ? 'iphone-host' : 'android-host');
    h.phone.oldAndroid = seed % 3 === 0 && seed % 4 !== 1;
    for (const n of ['Maria', 'Sam', 'Lee', 'Ivy', 'Bo']) if (w.random() < 0.7) await w.bring(n, 'pw', (w.random() < 0.5 ? 'iphone-' : 'android-') + n);
    h.session.start();
    games++;
    // Every "lost connection" needs a cause: a cut link, or a phone that was asleep a moment ago.
    const cause = new Map();
    const say = h.session.ui.notice;
    h.session.ui.notice = (t) => {
      say(t);
      const [, name] = /^(.+) lost connection\./.exec(t) || [];
      if (!name) return;
      const g = w.guests.find((x) => x.name === name);
      const ago = w.clock.now() - (cause.has(g) ? cause.get(g) : -1e9);
      assert.ok(g.phone.asleep || ago < 2500, `seed ${seed}: ${name} was dropped for no reason`);
    };
    for (let i = 0; i < 260; i++) {
      if (w.random() < 0.85) taps(w);
      const roll = w.random();
      if (roll < 0.02) {
        const ls = [...w.ether.links];
        const l = ls[Math.floor(w.random() * ls.length)];
        if (l) { cause.set(w.guests.find((g) => g.phone === l.guest), w.clock.now()); w.ether.cut(l); }
      }
      else if (roll < 0.024) { const g = w.guests[Math.floor(w.random() * w.guests.length)]; if (g && g.state === 'playing') g.session.leave(); }
      else if (roll < 0.026 && h.session.players.length > 1) h.session.kick(1);
      else if (roll < 0.034) {
        const awake = w.guests.filter((g) => g.state === 'playing');
        const g = awake[Math.floor(w.random() * awake.length)];
        if (g) { g.sleep(); await w.run(1000 + w.random() * 40000); g.fresh = true; g.wake(); cause.set(g, w.clock.now() + 8000); naps++; }
      }
      else if (roll < 0.038) { h.session.backToLobby(); await w.run(1500); h.session.start(); games++; for (const g of w.guests) g.fresh = true; }
      for (const g of w.guests) if (g.state === 'reconnecting') { g.fresh = true; if (!g.was) { g.was = true; } } else if (g.was && g.state === 'playing') { g.was = false; rejoins++; }
      await w.run(100 + w.random() * 900);
    }
    rounds += h.view.round;
    await w.run(50000, () => w.guests.every((g) => g.state !== 'reconnecting' && g.state !== 'connecting'));
    await w.run(120000, () => h.view.phase === 'bet' && !h.session.waiting);
    await w.run(5000); // the five CPUs are done betting by then
    // Everyone still connected agrees with the host about who sits where.
    for (const g of w.guests) {
      if (g.state !== 'playing') continue;
      const seat = h.session.table.seats[g.seat];
      assert.equal(seat.kind, 'human', `${g.name} (seed ${seed})`);
      assert.ok(Math.abs(g.view.n - h.view.n) <= 2, 'close to live');
    }
    const humans = h.session.table.seats.filter((s) => s.kind === 'human').length;
    assert.equal(humans, 1 + w.guests.filter((g) => g.state === 'playing').length, `seed ${seed}`);
    h.session.leave();
    await w.run(60000);
    assert.ok(w.guests.every((g) => g.state === 'closed' || g.state === null), 'nobody is left hanging');
    assert.equal(w.ether.links.size, 0);
  }
  console.log(`chaos: ${games} games, ${rounds} rounds, ${rejoins} successful rejoins, ${naps} naps`);
  assert.ok(rejoins > 20);
});
