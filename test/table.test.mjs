import test from 'node:test';
import assert from 'node:assert/strict';
import { Table, DEFAULT_OPTIONS } from '../web/src/core/table.js';
import { Shoe, handTotal } from '../web/src/core/cards.js';
import { bestMove } from '../web/src/core/strategy.js';
import { cards, RiggedShoe, rng, runUntil, show, VirtualClock } from './helpers.mjs';

/** One human (seat 0) alone at the table, dealt exactly the listed cards. */
function solo(list, script = {}, options = {}) {
  const clock = new VirtualClock();
  const log = [];
  const moves = (script.moves || []).slice();
  let done = false;
  const table = new Table({
    seats: [{ name: 'You', kind: 'human' }],
    options: { ...DEFAULT_OPTIONS, ...options },
    clock,
    random: rng(1),
    shoe: new RiggedShoe(cards(list)),
    onChange: (t) => {
      const v = t.view();
      log.push(v);
      queueMicrotask(() => {
        if (t.round > 1) return;
        if (v.phase === 'bet' && !v.seats[0].ready) t.ready(0, script.bets || { bet: 1000 });
        if (v.phase === 'insurance' && v.seats[0].insurance === null) t.insure(0, Boolean(script.insure));
        if (v.legal && v.active && v.n === t.version) {
          if (!moves.length) throw new Error('unexpected turn: ' + v.seats[0].hands[v.active[1]].cards.map((c) => show(c[0])));
          t.act(0, moves.shift(), v.turn);
        }
        if (v.phase === 'clear') done = true;
      });
    },
  });
  table.start();
  return runUntil(clock, () => done).then(() => {
    const result = log.filter((v) => v.phase === 'result').pop();
    table.stop();
    assert.equal(moves.length, 0, 'all scripted moves used');
    return { table, log, result, seat: result.seats[0] };
  });
}

test('cards are dealt players first, house first card face down', async () => {
  const clock = new VirtualClock();
  const views = [];
  const table = new Table({
    seats: [0, 1, 2, 3, 4, 5].map((i) => ({ name: 'P' + i, kind: 'human' })),
    options: DEFAULT_OPTIONS,
    clock,
    random: rng(3),
    shoe: new RiggedShoe(cards('2s 3s 4s 5s 3c 4c 9d 6s 7s 8s 9s 8d 9c 10h  2h 2d 2c 3h 3d 3c 4h 4d 4c 5h 5d 5c')),
    onChange: (t) => views.push(t.view()),
  });
  table.start();
  await runUntil(clock, () => false);
  for (let i = 0; i < 6; i++) table.ready(i, { bet: 500 });
  await runUntil(clock, () => table.phase === 'play' || table.phase === 'peek');
  const order = [];
  const seen = new Set();
  for (const v of views) {
    v.seats.forEach((s, i) => s.hands.forEach((h) => h.cards.forEach(([c, u]) => {
      if (!seen.has(u)) order.push(`P${i}:${show(c)}`);
      seen.add(u);
    })));
    v.house.forEach(([c, u]) => {
      if (!seen.has(u)) order.push(`House:${show(c)}`);
      seen.add(u);
    });
  }
  assert.deepEqual(order, [
    'P0:2s', 'P1:3s', 'P2:4s', 'P3:5s', 'P4:3c', 'P5:4c', 'House:??', 'P0:6s', 'P1:7s', 'P2:8s', 'P3:9s', 'P4:8d', 'P5:9c', 'House:10h',
  ]);
  table.stop();
});

test('win, lose, push and bust', async () => {
  // order for one player: you, house down, you, house up
  let r = await solo('10s 10h 9d 8c', { moves: ['stand'] });
  assert.equal(r.seat.hands[0].outcome, 'win');
  assert.equal(r.seat.cash, 51000);
  assert.equal(r.seat.net, 1000);
  r = await solo('10s 10h 7d 8c', { moves: ['stand'] });
  assert.equal(r.seat.hands[0].outcome, 'lose');
  assert.equal(r.seat.cash, 49000);
  r = await solo('10s 10h 8d 8c', { moves: ['stand'] });
  assert.equal(r.seat.hands[0].outcome, 'push');
  assert.equal(r.seat.cash, 50000);
  r = await solo('10s 10h 6d 6c 9s', { moves: ['hit'] });
  assert.equal(r.seat.hands[0].outcome, 'bust');
  assert.equal(r.seat.cash, 49000);
  assert.equal(r.result.house.length, 2, 'house does not draw when everyone has bust');
  assert.ok(r.result.house.every(([c]) => c >= 0), 'but it does turn its card over');
});

test('blackjack pays 3 to 2 and skips the turn', async () => {
  const r = await solo('As 10h Kd 9c', {}, {});
  assert.equal(r.seat.hands[0].outcome, 'blackjack');
  assert.equal(r.seat.cash, 51500);
  assert.equal(r.result.house.length, 2);
});

test('double takes one card and doubles the stake', async () => {
  let r = await solo('6s 10h 5d 6c Kh 10d', { moves: ['double'] });
  assert.equal(r.seat.hands[0].bet, 2000);
  assert.equal(r.seat.hands[0].cards.length, 3);
  assert.equal(r.seat.net, 2000);
  assert.equal(r.seat.cash, 52000);
  r = await solo('6s 10h 5d 6c 2h 2d', { moves: ['double'] }); // 13 against 18
  assert.equal(r.seat.net, -2000);
  assert.equal(r.seat.cash, 48000);
});

test('double is refused without the money, and the hand carries on', async () => {
  const clock = new VirtualClock();
  const table = new Table({
    seats: [{ name: 'You', kind: 'human' }], options: { startBank: 1500 }, clock, random: rng(1),
    shoe: new RiggedShoe(cards('6s 10h 5d 6c 9h 10d 2c')),
  });
  table.start();
  await runUntil(clock, () => false);
  table.ready(0, { bet: 1000 });
  await runUntil(clock, () => table.asking);
  assert.equal(table.view().legal.double, false);
  assert.equal(table.act(0, 'double', table.turn), false);
  assert.equal(table.act(0, 'hit', table.turn - 1), false, 'stale tap ignored');
  assert.equal(table.act(1, 'hit', table.turn), false, 'other seat ignored');
  assert.equal(table.act(0, 'hit', table.turn), true);
  assert.equal(table.act(0, 'hit', table.turn), false, 'second tap ignored');
  await runUntil(clock, () => table.asking && table.seats[0].hands[0].cards.length === 3);
  assert.equal(table.act(0, 'stand', table.turn), true);
  await runUntil(clock, () => table.phase === 'result');
  assert.equal(table.seats[0].bank, 2500); // 20 beats a house bust
  table.stop();
});

test('split, double after split, and settle each hand on its own', async () => {
  // 8,8 vs 6: split; first hand gets 3 (11) and doubles with a 10 = 21; second gets 10 = 18, hold. House 16 + 4 = 20.
  const r = await solo('8s 10h 8d 6c 3h 10d 10c 4s', { moves: ['split', 'double', 'stand'] });
  const [a, b] = r.seat.hands;
  assert.equal(a.outcome, 'win');
  assert.equal(a.net, 2000);
  assert.equal(b.outcome, 'lose');
  assert.equal(b.net, -1000);
  assert.equal(r.seat.net, 1000);
  assert.equal(r.seat.cash, 51000);
});

test('a pair can be split again up to four hands', async () => {
  // 8,8; split -> 8; split -> 8; split -> 10 ; then each hand completes with a ten; house 17
  const r = await solo('8s 10h 8d 7c 8h 8c 10s 10d 10c 10h', { moves: ['split', 'split', 'split', 'stand', 'stand', 'stand', 'stand'] });
  assert.equal(r.seat.hands.length, 4);
  assert.ok(r.seat.hands.every((h) => h.outcome === 'win' && h.cards.length === 2));
  assert.equal(r.seat.net, 4000);
});

test('split aces get one card each and a ten makes 21, not blackjack', async () => {
  const r = await solo('As 10h Ad 9c Kh 5c', { moves: ['split'] });
  const [a, b] = r.seat.hands;
  assert.equal(a.outcome, 'win');
  assert.equal(a.net, 1000); // even money
  assert.equal(b.outcome, 'lose'); // 16 against 19
  assert.equal(r.seat.net, 0);
});

test('insurance pays 2 to 1 when the house has blackjack', async () => {
  let r = await solo('10s Kh 9d Ac', { insure: true });
  assert.equal(r.seat.insurance, 500);
  assert.equal(r.seat.insuranceNet, 1000);
  assert.equal(r.seat.hands[0].outcome, 'lose');
  assert.equal(r.seat.net, 0);
  assert.equal(r.seat.cash, 50000);
  r = await solo('10s 8h 10d Ac', { insure: true, moves: ['stand'] });
  assert.equal(r.seat.insuranceNet, -500);
  assert.equal(r.seat.net, 500); // wins the hand, loses the insurance
  r = await solo('10s Kh 9d Ac', { insure: false });
  assert.equal(r.seat.net, -1000);
  r = await solo('As Kh Jd Ac', { insure: true }); // "even money"
  assert.equal(r.seat.hands[0].outcome, 'push');
  assert.equal(r.seat.net, 1000);
});

test('with a ten showing the house checks quietly and ends the round on blackjack', async () => {
  const r = await solo('10s Ah 9d Kc', {});
  assert.equal(r.seat.hands[0].outcome, 'lose');
  assert.ok(!r.log.some((v) => v.phase === 'insurance'));
  assert.ok(!r.log.some((v) => v.legal));
});

test('Match and Tie side bets', async () => {
  // you 8s 10d, house 10h down, 8s up: suited match pays 11 to 1; you 18, house 18: tie pays 10 to 1
  let r = await solo('8s 10h 10d 8s', { bets: { bet: 1000, match: 500, tie: 250 }, moves: ['stand'] });
  assert.equal(r.seat.matchNet, 5500);
  assert.equal(r.seat.tieNet, 2500);
  assert.equal(r.seat.hands[0].outcome, 'push');
  assert.equal(r.seat.net, 8000);
  assert.equal(r.seat.cash, 58000);
  r = await solo('9s 10h 10d 8s', { bets: { bet: 1000, match: 500, tie: 250 }, moves: ['stand'] });
  assert.equal(r.seat.matchNet, -500);
  assert.equal(r.seat.tieNet, -250);
  assert.equal(r.seat.net, 250);
  // two blackjacks tie
  r = await solo('As Ah Kd Ks', { bets: { bet: 1000, tie: 100 } });
  assert.equal(r.seat.tieNet, 1000);
  // a bust never ties, even though the house also shows a bust-sized total
  r = await solo('10s 10h 6d 6c 9s', { bets: { bet: 1000, tie: 100 }, moves: ['hit'] });
  assert.equal(r.seat.tieNet, -100);
});

test('going over 21 loses the Tie bet at once, and only once', async () => {
  let r = await solo('10s 10h 6d 6c 9s', { bets: { bet: 1000, tie: 500 }, moves: ['hit'] });
  const bust = r.log.find((v) => v.seats[0].hands.length && v.seats[0].hands[0].outcome === 'bust');
  assert.equal(bust.phase, 'play');
  assert.equal(bust.seats[0].tieNet, -500, 'taken together with the bust, not at the end of the round');
  assert.equal(r.seat.net, -1500);
  assert.equal(r.seat.cash, 48500);
  // Doubling into a bust is no different.
  r = await solo('10s 10h 2d 6c 10d', { bets: { bet: 1000, tie: 500 }, moves: ['double'] });
  assert.equal(r.log.find((v) => v.seats[0].tieNet !== null).phase, 'play');
  assert.equal(r.seat.net, -2500);
  // It rides on the first hand of a split: a bust there takes it, a bust on the second doesn't.
  r = await solo('8s 10h 8d 8c 10c 10d 10s', { bets: { bet: 1000, tie: 500 }, moves: ['split', 'hit', 'stand'] });
  assert.deepEqual(r.seat.hands.map((h) => h.outcome), ['bust', 'push']);
  assert.equal(r.log.find((v) => v.seats[0].tieNet !== null).phase, 'play');
  assert.equal(r.seat.net, -1500);
  r = await solo('8s 10h 8d 8c 10c 10d 10s', { bets: { bet: 1000, tie: 500 }, moves: ['split', 'stand', 'hit'] });
  assert.deepEqual(r.seat.hands.map((h) => h.outcome), ['push', 'bust']);
  assert.equal(r.log.find((v) => v.seats[0].tieNet !== null).phase, 'result');
  assert.equal(r.seat.tieNet, 5000);
  assert.equal(r.seat.net, 5000 - 1000);
});

test('every payout, from the smallest chip up, arrives to the cent', async () => {
  // [cards, moves, options, what the bets win on top of the stake, as a multiple of each]
  const match = [['8s 10h 3d 8d', 4], ['8s 10h 8h 8d', 8], ['8d 10h 3c 8d', 11], ['8d 10h 8s 8d', 15], ['8d 10h 8d 8d', 22], ['9d 10h 3d 8d', -1]];
  for (const bet of [100, 250, 500, 2500, 100000]) {
    for (const [deal, pays] of match) {
      const r = await solo(deal, { bets: { bet: 100, match: bet }, moves: ['stand'] }, { infinite: true });
      assert.equal(r.seat.matchNet, pays * bet, `Match, ${deal}`);
    }
    const tie = await solo('10d 10h 8d 8s', { bets: { bet: 100, tie: bet }, moves: ['stand'] }, { infinite: true });
    assert.equal(tie.seat.tieNet, 10 * bet);
    const natural = await solo('As 10h Kd 8s', { bets: { bet } }, { startBank: 500000 });
    assert.equal(natural.seat.net, bet * 1.5, 'blackjack pays 3 to 2');
    assert.equal(natural.seat.cash, 500000 + bet * 1.5);
    const insured = await solo('10s Kh 9d As', { bets: { bet }, insure: true }, { startBank: 500000 });
    assert.equal(insured.seat.insuranceNet, bet, 'insurance pays 2 to 1 on half the bet');
    assert.equal(insured.seat.cash, 500000, 'and so makes up for the lost hand');
    const wasted = await solo('10s 9h 10d As', { bets: { bet }, insure: true, moves: ['stand'] }, { startBank: 500000 });
    assert.equal(wasted.seat.insuranceNet, -bet / 2);
    const doubled = await solo('6s 10h 5d 8s 9c', { bets: { bet }, moves: ['double'] }, { startBank: 500000 });
    assert.equal(doubled.seat.net, bet * 2);
    const level = await solo('10s 10h 8d 8s', { bets: { bet }, moves: ['stand'] }, { startBank: 500000 });
    assert.equal(level.seat.cash, 500000, 'a push gives the bet back');
  }
});

test('the 7s side bet is paid on the first two cards and the house\u2019s face-up card, right after the deal', async () => {
  const cases = [
    ['8s 10h 4d 7s', -500, 'no 7 of your own'],
    ['7s 10h 4d 8s', 2 * 500, 'one 7'],
    ['4d 10h 7s 7c', 2 * 500, 'one 7, and the house shows one'],
    ['7s 10h 7d 8s', 40 * 500, 'two 7s'],
    ['7s 10h 7d 7c', 500 * 500, 'three 7s'],
    ['7h 10h 7d 7h', 1000 * 500, 'three 7s, same color'],
    ['7c 10h 7c 7c', 2000 * 500, 'three 7s, same suit'],
    ['7d 10h 7d 7d', 5000 * 500, 'three 7s of diamonds'],
  ];
  for (const [deal, won, what] of cases) {
    const r = await solo(deal, { bets: { bet: 1000, sevens: 500 }, moves: ['stand'] }, { blazing: true });
    assert.equal(r.seat.sevensNet, won, what);
    const paid = r.log.find((v) => v.seats[0].sevensNet !== null);
    assert.equal(paid.phase, 'deal', 'settled before anyone plays');
    assert.equal(paid.house[0][0], -1, 'with the house\u2019s other card still face down');
    assert.equal(paid.seats[0].cash, 50000 - 1500 + (won > 0 ? won + 500 : 0));
    assert.equal(r.seat.net, r.seat.hands[0].net + won);
    assert.equal(r.seat.cash, 50000 + r.seat.net);
  }
  // Drawing a third 7 yourself doesn't count, and neither does the house's other card.
  const r = await solo('7s 7h 7d 8s 7c 5d', { bets: { bet: 1000, sevens: 500 }, moves: ['hit'] }, { blazing: true });
  assert.equal(r.seat.sevensNet, 40 * 500);
  // All three side bets at once: 7s pair and a suited match, then level with the house.
  const all = await solo('7c 10h 7c 7c 3s', { bets: { bet: 1000, match: 100, tie: 100, sevens: 100 }, moves: ['hit', 'stand'] }, { blazing: true });
  assert.deepEqual([all.seat.matchNet, all.seat.sevensNet, all.seat.tieNet, all.seat.hands[0].outcome], [2200, 200000, 1000, 'push']);
  assert.equal(all.seat.net, 2200 + 200000 + 1000);
});

test('three 7s get time for a celebration, at any dealing speed, and nobody waits that long for less', async () => {
  const pause = async (deal, kind, speed) => {
    const clock = new VirtualClock();
    let [from, to] = [null, null];
    const table = new Table({
      seats: [{ name: 'You', kind: 'human' }, { kind }],
      options: { ...DEFAULT_OPTIONS, blazing: true, speed },
      clock,
      random: rng(1),
      shoe: new RiggedShoe(cards(deal)),
      onChange: (t) => {
        if (from === null && t.seats.some((s) => s.sevensNet !== null)) from = clock.now();
        else if (from !== null && to === null) to = clock.now();
        queueMicrotask(() => {
          t.seats.forEach((s, i) => { if (t.phase === 'bet' && s.kind === 'human' && !s.ready) t.ready(i, { bet: 1000, sevens: i === 1 || kind === 'cpu' ? 0 : 500 }); });
        });
      },
    });
    if (kind === 'cpu') Object.assign(table.seats[1].profile, { sideRate: 1 });
    table.start();
    await runUntil(clock, () => to !== null);
    table.stop();
    return to - from;
  };
  for (const speed of ['relaxed', 'normal', 'fast']) assert.equal(await pause('7h 9s 10h 7d 9d 7s 5c 5d 5h 5s', 'human', speed), 5400, speed);
  assert.equal(await pause('7h 9s 10h 7d 9d 8s 5c 5d 5h 5s', 'human', 'fast'), 2600 * 0.6, 'two 7s');
  assert.equal(await pause('9s 7h 10h 9d 7d 7s 5c 5d 5h 5s', 'cpu', 'normal'), 2600, 'a CPU has no need for it');
});

test('without Blazing Blackjack there is no 7s bet, whatever anyone asks for', async () => {
  const r = await solo('7s 10h 7d 8s', { bets: { bet: 1000, sevens: 500 }, moves: ['stand'] });
  assert.equal(r.seat.sevens, 0);
  assert.equal(r.seat.sevensNet, null);
  assert.equal(r.seat.cash, 50000 + r.seat.hands[0].net);
  for (const blazing of [false, true]) {
    const clock = new VirtualClock();
    const random = rng(11);
    let bets = 0;
    let rounds = 0;
    const table = new Table({
      seats: [0, 1, 2, 3].map(() => ({ kind: 'cpu' })), options: { ...DEFAULT_OPTIONS, blazing }, clock, random, randomInt: (n) => Math.floor(random() * n),
      onChange: (t) => { if (t.phase === 'shuffle' || t.phase !== 'deal' || t.house.cards.length || t.seats.some((s) => s.hands.length && s.hands[0].cards.length)) return; rounds++; bets += t.seats.filter((s) => s.sevens > 0).length; },
    });
    table.start();
    await runUntil(clock, () => table.round > 400, 2e6);
    table.stop();
    const share = bets / rounds / 4;
    if (blazing) assert.ok(share > 0.35 && share < 0.85, `CPUs take the 7s bet now and then: ${share}`);
    else assert.equal(bets, 0);
  }
});

test('side bets need a main bet', async () => {
  const clock = new VirtualClock();
  const table = new Table({ seats: [{ name: 'A', kind: 'human' }, { name: 'B', kind: 'human' }], clock, random: rng(1), options: { blazing: true }, shoe: new RiggedShoe(cards('10s 10h 9d 8c')) });
  table.start();
  await runUntil(clock, () => false);
  table.ready(0, { bet: 0, match: 500, tie: 500, sevens: 500 });
  table.ready(1, { bet: 500 });
  await runUntil(clock, () => table.asking);
  assert.equal(table.seats[0].inRound, false);
  assert.equal(table.seats[0].bank, 50000);
  assert.equal(table.active[0], 1);
  table.stop();
});

test('timers: unanswered bets sit out, unanswered turns hold', async () => {
  const clock = new VirtualClock();
  const table = new Table({
    seats: [{ name: 'A', kind: 'human' }, { name: 'B', kind: 'human' }],
    options: { betSeconds: 15, turnSeconds: 10 }, clock, random: rng(1),
    shoe: new RiggedShoe(cards('10s 10h 2d 8c 10d 9h 9c 9s')),
  });
  table.start();
  for (let i = 0; i < 12; i++) await null;
  assert.equal(table.view().timer.total, 15000);
  table.placeBets(0, { bet: 700 }); // chips are out but "Deal" was never pressed
  await runUntil(clock, () => table.asking);
  assert.ok(clock.now() >= 15000);
  assert.equal(table.seats[0].inRound, true, 'chips already out are played');
  assert.equal(table.seats[1].inRound, false);
  const t0 = clock.now();
  await runUntil(clock, () => table.phase === 'house');
  assert.ok(clock.now() - t0 >= 10000 && clock.now() - t0 < 12000);
  assert.equal(table.seats[0].hands[0].cards.length, 2, 'held on 12');
  table.stop();
});

test('buying back in only works when out of chips', async () => {
  const clock = new VirtualClock();
  const table = new Table({ seats: [{ name: 'A', kind: 'human' }], options: { startBank: 1000 }, clock, random: rng(1), shoe: new RiggedShoe(cards('10s 10h 2d 8c 10d')) });
  table.start();
  await runUntil(clock, () => false);
  assert.equal(table.buyIn(0), false);
  table.ready(0, { bet: 1000 });
  await runUntil(clock, () => table.asking);
  table.act(0, 'hit', table.turn);
  await runUntil(clock, () => table.phase === 'bet');
  assert.equal(table.seats[0].bank, 0);
  assert.equal(table.buyIn(0), true);
  assert.equal(table.seats[0].bank, 1000);
  assert.equal(table.view().seats[0].buys, 1);
  table.stop();
});

/** Six people, no rush, and a shoe they know: for looking at the shuffle and the cut closely. */
function cutTable(options = {}, kinds = ['human', 'human', 'human', 'cpu', 'cpu', 'cpu']) {
  const clock = new VirtualClock();
  const random = rng(5);
  const views = [];
  const table = new Table({ seats: kinds.map((kind, i) => ({ kind, name: 'P' + i })), options, clock, random, randomInt: (n) => Math.floor(random() * n), onChange: (t) => views.push(t.view()) });
  table.start();
  return { clock, table, views, until: (fn) => runUntil(clock, fn) };
}

test('a game opens with a shuffle, a cut by the first person, and a burned card', async () => {
  const { table, views, until } = cutTable();
  assert.equal(table.view().phase, 'shuffle');
  await until(() => table.phase === 'cut');
  assert.deepEqual(table.view().cut, { seat: 0, at: null });
  assert.equal(await until(() => table.phase !== 'cut'), false, 'without a time limit it waits');
  const front = table.shoe.cards.slice(-78).reverse();
  assert.equal(table.cut(1, 25, table.turn), false, 'not their cut');
  assert.equal(table.cut(0, 25, table.turn - 1), false, 'an old tap');
  assert.equal(table.cut(0, 25, table.turn), true);
  assert.equal(table.cut(0, 60, table.turn), false, 'only one cut each');
  await until(() => table.phase === 'cutting');
  assert.deepEqual(table.view().cut, { seat: 0, at: 25 });
  assert.deepEqual(table.shoe.cards.slice(0, 78).reverse(), front, 'the front quarter is now at the back');
  await until(() => table.phase === 'bet');
  assert.equal(table.view().cut, null);
  assert.deepEqual([table.view().shoe, table.shoe.tray.length], [311, 1]);
  assert.equal(views.find((v) => v.phase === 'bet').round, 1);
  table.stop();
});

test('passing hands the cut to the next player, and the house cuts if nobody wants to', async () => {
  const { table, until } = cutTable({}, ['human', 'human', 'human', 'human', 'human', 'human']);
  for (let i = 0; i < 6; i++) {
    await until(() => table.phase === 'cut' && table.cutting.seat === i);
    assert.equal(table.cut(i, 0, table.turn), true);
  }
  await until(() => table.phase === 'cutting');
  assert.equal(table.view().cut.seat, -1);
  assert.ok(table.view().cut.at >= 10 && table.view().cut.at <= 90);
  assert.equal(table.nextCut, 1, 'and the next shuffle starts one player further on');
  table.stop();
});

test('the cut keeps to the time limit, and a CPU takes over from someone who leaves', async () => {
  const { clock, table, until } = cutTable({ turnSeconds: 10 });
  await until(() => table.phase === 'cut');
  assert.equal(table.view().timer.total, 10000);
  const t0 = clock.now();
  await until(() => table.cutting.seat === 1);
  assert.equal(clock.now() - t0, 10000);
  table.giveToCpu(1);
  assert.ok(await until(() => table.phase === 'cutting'));
  assert.equal(table.view().cut.seat, 1);
  assert.equal(table.nextCut, 2);
  // Back in the seat while the CPU is still thinking: the choice is theirs again.
  const b = cutTable({}, ['cpu', 'cpu', 'human', 'cpu', 'cpu', 'cpu']);
  await b.until(() => b.table.phase === 'cut');
  assert.equal(b.table.cutting.seat, 2, 'a person gets the first cut');
  b.table.giveToCpu(2);
  await null;
  b.table.giveToHuman(2, 'Back');
  assert.equal(await b.until(() => b.table.phase === 'cutting'), false);
  assert.equal(b.table.cut(2, 70, b.table.turn), true);
  await b.until(() => b.table.phase === 'cutting');
  assert.equal(b.table.view().cut.at, 70);
  table.stop();
  b.table.stop();
});

/** Thousands of random rounds with people coming and going; every rule that must always hold is checked. */
async function soak(seed, rounds, options) {
  const random = rng(seed);
  const int = (n) => Math.floor(random() * n);
  const clock = new VirtualClock();
  const nHumans = 1 + int(6);
  const seats = [0, 1, 2, 3, 4, 5].map((i) => ({ name: 'P' + i, kind: i < nHumans ? 'human' : 'cpu' }));
  let expected = null;
  let last = null;
  const stats = { rounds: 0, splits: 0, bj: 0, swaps: 0, hands: 0, four: 0, insured: 0, match: 0, tie: 0, sevens: 0, sevensWon: 0, sevensBig: 0, shuffles: 0, cuts: 0, passed: 0 };
  const out = new Map();
  const shoe = new Shoe(6, int);
  const realShuffle = shoe.shuffle.bind(shoe);
  shoe.shuffle = () => { realShuffle(); out.clear(); stats.shuffles++; };
  const realCut = shoe.cut.bind(shoe);
  shoe.cut = (percent) => { assert.ok(percent >= 10 && percent <= 90); assert.equal(shoe.remaining, 312); return realCut(percent); };
  let cutters = []; // whose turn it was to cut, one list for each shuffle

  const table = new Table({
    seats, options, clock, randomInt: int, random, shoe,
    onChange: (t) => {
      const v = t.view();
      // The face-down card must never be visible, not even indirectly.
      if (t.house.hidden && t.house.cards.length) {
        assert.equal(v.house[0][0], -1);
        assert.ok(!JSON.stringify(v.house).includes(`[${t.house.cards[0].c},${t.house.cards[0].u}]`));
      }
      if (last && last.round === v.round) assert.ok(v.n > last.n);
      // Six decks, wherever the cards are, and a shuffle only ever between rounds.
      assert.equal(shoe.cards.length + shoe.out.length + shoe.tray.length, 312);
      assert.equal(v.shoe, shoe.cards.length);
      assert.equal(Boolean(v.cut), ['shuffle', 'cut', 'cutting'].includes(v.phase));
      if (v.cut) assert.ok(!v.house.length && v.seats.every((s) => !s.hands.length));
      if (v.phase === 'bet' && (!last || last.phase !== 'bet')) assert.ok(v.shoe > 78);
      if (v.phase === 'shuffle' && cutters.length === 0) cutters.push([]);
      if (v.phase === 'cut' && (last.phase !== 'cut' || last.cut.seat !== v.cut.seat)) cutters[cutters.length - 1].push(v.cut.seat);
      if (v.phase === 'cutting' && last.phase !== 'cutting') {
        const now = cutters.pop();
        // The offer goes round the table without skipping anyone, starting after the last player to cut.
        now.forEach((seat, k) => { if (k) assert.equal(seat, (now[k - 1] + 1) % 6); });
        if (stats.nextCut !== undefined) assert.equal(now[0], stats.nextCut);
        if (v.cut.seat < 0) assert.equal(now.length, 6, 'the house cuts only when all six have passed');
        else assert.equal(v.cut.seat, now[now.length - 1]);
        stats.nextCut = v.cut.seat < 0 ? (now[0] + 1) % 6 : (v.cut.seat + 1) % 6;
        stats.cuts++;
        stats.passed += now.length - 1;
        cutters = [];
      }
      for (const s of t.seats) {
        assert.ok(Number.isInteger(s.bank) && s.bank >= 0, 'bank ' + s.bank);
        assert.ok(s.hands.length <= 4);
        for (const h of s.hands) {
          assert.ok(h.bet % 50 === 0 && h.bet >= 100);
          const { total } = handTotal(h.cards.map((x) => x.c));
          assert.ok(total <= 31);
          if (h.outcome === 'bust') assert.ok(total > 21);
        }
      }
      // The 7s bet, worked out again here from the cards on the table.
      if (v.phase === 'deal' && last && last.phase === 'deal' && v.house.length === 2) {
        v.seats.forEach((s, i) => {
          if (last.seats[i].sevensNet !== null || s.sevensNet === null) return;
          const seven = (c) => c % 13 === 6;
          const [a, b] = s.hands[0].cards.map((c) => c[0]);
          const up = v.house[1][0];
          const mine = [a, b].filter(seven).length;
          const suits = [a, b, up].map((c) => Math.floor(c / 13));
          const red = suits.map((x) => x === 1 || x === 2);
          let pays = mine === 0 ? -1 : mine === 1 ? 2 : 40;
          if (mine === 2 && seven(up)) pays = suits.every((x) => x === 2) ? 5000 : suits.every((x) => x === suits[0]) ? 2000 : red.every((x) => x === red[0]) ? 1000 : 500;
          assert.equal(s.sevensNet, s.sevens * pays);
          stats.sevens++;
          if (pays > 0) stats.sevensWon++;
          if (pays > 2) stats.sevensBig++;
        });
      }
      if (!options.blazing) assert.ok(v.seats.every((s) => s.sevens === 0 && s.sevensNet === null));
      if (v.phase === 'play') assert.ok(v.seats.every((s) => !s.sevens || s.sevensNet !== null), 'settled before play');
      if (v.phase === 'result' && (!last || last.phase !== 'result')) {
        stats.rounds++;
        const all = [...t.house.cards, ...t.seats.flatMap((s) => s.hands.flatMap((h) => h.cards))];
        assert.equal(new Set(all.map((x) => x.u)).size, all.length, 'every dealt card is unique');
        for (const { c } of all) {
          out.set(c, (out.get(c) || 0) + 1);
          assert.ok(out.get(c) <= 6, 'more than six copies of one card');
        }
        const house = handTotal(t.house.cards.map((x) => x.c)).total;
        const live = t.seats.some((s) => s.hands.some((h) => h.outcome !== 'bust' && h.outcome !== 'blackjack'));
        if (live) assert.ok(house >= 17);
        for (const s of t.seats) {
          if (!s.inRound) continue;
          stats.hands += s.hands.length;
          if (s.hands.length > 1) stats.splits++;
          if (s.hands.length === 4) stats.four++;
          if (s.hands[0].outcome === 'blackjack') stats.bj++;
          if (s.insurance) stats.insured++;
          if (s.matchNet > 0) stats.match++;
          if (s.tieNet > 0) stats.tie++;
          const parts = s.hands.reduce((a, h) => a + h.net, 0) + (s.matchNet || 0) + (s.tieNet || 0) + (s.sevensNet || 0) + (s.insuranceNet || 0);
          assert.equal(s.net, parts, 'the net equals the sum of its parts');
          const key = t.seats.indexOf(s);
          if (!s.infinite) assert.equal(s.bank, expected[key].bank + s.net + (s.buys - expected[key].buys) * 0, 'bank moved by exactly the net');
        }
      }
      if (v.phase === 'bet' && (!last || last.phase !== 'bet')) expected = t.seats.map((s) => ({ bank: s.bank, buys: s.buys }));
      last = v;
    },
  });
  const buyFix = table.buyIn.bind(table);
  table.buyIn = (i) => { const ok = buyFix(i); if (ok) expected[i].bank = table.seats[i].bank; return ok; };

  table.start();
  let guard = 0;
  while (stats.rounds < rounds) {
    if (++guard > rounds * 4000) throw new Error('stuck in phase ' + table.phase);
    for (let k = 0; k < 8; k++) await null;
    const roll = random();
    // People come and go at any moment.
    if (roll < 0.002) {
      const i = int(6);
      if (table.seats[i].kind === 'human') { table.giveToCpu(i); stats.swaps++; } else { table.giveToHuman(i, 'P' + i); stats.swaps++; }
    }
    for (let i = 0; i < 6; i++) {
      const s = table.seats[i];
      if (s.kind !== 'human') continue;
      if (table.phase === 'bet' && !s.ready && random() < 0.5) {
        if (!s.infinite && s.bank < 100) table.buyIn(i);
        const b = { bet: [0, 100, 250, 350, 1000, 5000, 99999][int(7)], match: [0, 0, 100, 250][int(4)], tie: [0, 0, 100, 250][int(4)], sevens: [0, 100, 250, 1000][int(4)] };
        if (random() < 0.4) table.placeBets(i, b);
        else table.ready(i, b);
      }
      if (table.phase === 'cut' && table.cutting.seat === i && random() < 0.5) table.cut(i, [0, 1, 25, 50.4, 99, NaN, '40', undefined][int(8)], random() < 0.9 ? table.turn : table.turn - 1);
      if (table.phase === 'insurance' && s.insurance === null && random() < 0.5) table.insure(i, random() < 0.5);
      if (table.asking && table.active[0] === i && random() < 0.6) {
        const h = s.hands[table.active[1]];
        const v = table.view();
        const good = bestMove(h.cards.map((x) => x.c), table.house.cards[1].c, v.legal);
        table.act(i, random() < 0.7 ? good : ['hit', 'stand', 'double', 'split'][int(4)], random() < 0.95 ? table.turn : table.turn - 1);
      }
    }
    clock.step();
  }
  table.stop();
  return stats;
}

test('thousands of random rounds never break the rules or lose a cent', async () => {
  const total = {};
  for (let seed = 1; seed <= 24; seed++) {
    const o = {
      startBank: [10000, 50000, 500000][seed % 3], cpuBank: [2000, 50000][seed % 2],
      infinite: seed % 5 === 0, cpuInfinite: seed % 7 === 0,
      betSeconds: [0, 15][seed % 2], turnSeconds: [0, 10][(seed >> 1) % 2], speed: ['fast', 'normal', 'relaxed'][seed % 3],
      blazing: seed % 4 !== 0,
    };
    const s = await soak(seed, 700, o);
    delete s.nextCut;
    for (const k of Object.keys(s)) total[k] = (total[k] || 0) + s[k];
  }
  console.log('soak', JSON.stringify(total));
  assert.equal(total.cuts, total.shuffles);
  assert.ok(total.shuffles > 500 && total.passed > 100);
  assert.ok(total.four > 5 && total.splits > 200 && total.swaps > 100 && total.match > 100 && total.tie > 100 && total.insured > 100);
  // One 7 or better turns up in 14.8% of hands, two or more in 0.57%.
  assert.ok(Math.abs(total.sevensWon / total.sevens - 0.1482) < 0.006, `won ${total.sevensWon} of ${total.sevens}`);
  assert.ok(total.sevensBig / total.sevens > 0.003 && total.sevensBig / total.sevens < 0.009);
});
