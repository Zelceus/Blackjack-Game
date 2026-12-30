import test from 'node:test';
import assert from 'node:assert/strict';
import { handTotal, Shoe, valueOf } from '../web/src/core/cards.js';
import {
  MATCHES, RULES, SEVENS, formatMoney, houseMustDraw, isNatural, legalMoves, matchCount, odds, sanitizeBets, settleHand, sevensLine, shortMoney,
} from '../web/src/core/rules.js';
import { CHART, HOUSE_COLUMNS, bestMove, chartLetter } from '../web/src/core/strategy.js';
import { card, cards, rng } from './helpers.mjs';

test('hand totals', () => {
  const t = (s) => handTotal(cards(s));
  assert.deepEqual(t('As Kh'), { total: 21, soft: true });
  assert.deepEqual(t('As Ah'), { total: 12, soft: true });
  assert.deepEqual(t('As Ah Ad Ac'), { total: 14, soft: true });
  assert.deepEqual(t('As 6h'), { total: 17, soft: true });
  assert.deepEqual(t('As 6h 10d'), { total: 17, soft: false });
  assert.deepEqual(t('10s 6h 5d'), { total: 21, soft: false });
  assert.deepEqual(t('10s 6h 6d'), { total: 22, soft: false });
  assert.deepEqual(t('As 5h 5d'), { total: 21, soft: true });
  assert.deepEqual(t('As Ah 9d'), { total: 21, soft: true });
  assert.deepEqual(t('As Ah 9d 10c'), { total: 21, soft: false });
  assert.deepEqual(t('Js Qh Ad'), { total: 21, soft: false });
});

test('the house draws to 16 and stands on every 17', () => {
  assert.equal(houseMustDraw(cards('10s 6h')), true);
  assert.equal(houseMustDraw(cards('10s 7h')), false);
  assert.equal(houseMustDraw(cards('As 6h')), false);
  assert.equal(houseMustDraw(cards('As 5h')), true);
  assert.equal(houseMustDraw(cards('As 5h 10d')), true); // hard 16
});

test('payouts', () => {
  const pay = (mine, house, extra = {}) => settleHand({ cards: cards(mine), bet: 1000, split: false, ...extra }, cards(house));
  assert.deepEqual(pay('As Kh', '10s 9h'), { outcome: 'blackjack', returned: 2500 });
  assert.deepEqual(pay('As Kh', 'Ad 10h'), { outcome: 'push', returned: 1000 });
  assert.deepEqual(pay('10s 5h 6d', 'Ad 10h'), { outcome: 'lose', returned: 0 }); // 21 loses to a blackjack
  assert.deepEqual(pay('As Kh', '7s 7h 7d'), { outcome: 'blackjack', returned: 2500 }); // blackjack beats 21
  assert.deepEqual(pay('As Kh', '10s 9h', { split: true }), { outcome: 'win', returned: 2000 }); // split ace + ten is just 21
  assert.deepEqual(pay('10s 9h', '10d 8h'), { outcome: 'win', returned: 2000 });
  assert.deepEqual(pay('10s 8h', '10d 8c'), { outcome: 'push', returned: 1000 });
  assert.deepEqual(pay('10s 7h', '10d 8c'), { outcome: 'lose', returned: 0 });
  assert.deepEqual(pay('10s 2h', '10d 6c 9c'), { outcome: 'win', returned: 2000 });
  assert.deepEqual(pay('10s 6h 10c', '10d 6c 9c'), { outcome: 'bust', returned: 0 }); // player busts first, always loses
  // odd bets stay exact to the cent
  assert.equal(settleHand({ cards: cards('As Kh'), bet: 250, split: false }, cards('10s 9h')).returned, 625);
  assert.equal(settleHand({ cards: cards('As Kh'), bet: 350, split: false }, cards('10s 9h')).returned, 875);
});

test('Match side bet payouts', () => {
  const pays = (a, b, up) => matchCount(card(a), card(b), card(up)).pays;
  assert.equal(pays('8h', 'Kd', '8s'), 4);
  assert.equal(pays('8s', 'Kd', '8s'), 11);
  assert.equal(pays('8h', '8d', '8s'), 8);
  assert.equal(pays('8h', '8s', '8s'), 15);
  assert.equal(pays('8s', '8s', '8s'), 22);
  assert.equal(pays('Kh', 'Qd', 'Js'), 0); // tens must match by rank, not by value
  assert.equal(pays('Kh', 'Qd', 'Ks'), 4);
});

test('7s side bet: only the best line, and only with a 7 in the first two cards', () => {
  const pays = (a, b, up) => { const l = sevensLine(card(a), card(b), card(up)); return l ? l.pays : 0; };
  assert.equal(pays('8s', '9d', '7h'), 0, 'the house\u2019s 7 alone is worth nothing');
  assert.equal(pays('Ks', 'Ad', '2h'), 0);
  assert.equal(pays('7s', '9d', 'Kh'), 2);
  assert.equal(pays('9d', '7s', 'Kh'), 2);
  assert.equal(pays('7s', '9d', '7h'), 2, 'one of yours plus the house\u2019s is still one 7');
  assert.equal(pays('7s', '7d', 'Kh'), 40);
  assert.equal(pays('7d', '7d', '8d'), 40);
  assert.equal(pays('7s', '7d', '7c'), 500);
  assert.equal(pays('7d', '7d', '7s'), 500);
  assert.equal(pays('7h', '7d', '7h'), 1000);
  assert.equal(pays('7s', '7c', '7c'), 1000);
  for (const s of ['s', 'h', 'c']) assert.equal(pays('7' + s, '7' + s, '7' + s), 2000);
  assert.equal(pays('7d', '7d', '7d'), 5000);
});

test('7s side bet: exact odds from a full six-deck shoe', () => {
  // Every possible order of three cards, weighed by how many copies are left.
  const seen = new Map();
  let all = 0;
  let net = 0;
  for (let a = 0; a < 52; a++) for (let b = 0; b < 52; b++) for (let c = 0; c < 52; c++) {
    const ways = 6 * (b === a ? 5 : 6) * (6 - (c === a ? 1 : 0) - (c === b ? 1 : 0));
    const line = sevensLine(a, b, c);
    const pays = line ? line.pays : -1;
    all += ways;
    net += ways * pays;
    seen.set(pays, (seen.get(pays) || 0) + ways);
  }
  assert.equal(all, 312 * 311 * 310);
  // Worked out by hand: 24 sevens, 288 other cards.
  assert.equal(seen.get(2), 2 * 24 * 288 * 310);
  assert.equal(seen.get(40), 24 * 23 * 288);
  assert.equal(seen.get(5000), 6 * 5 * 4);
  assert.equal(seen.get(2000), 3 * 6 * 5 * 4);
  assert.equal(seen.get(1000), 2 * 12 * 11 * 10 - 4 * 6 * 5 * 4);
  assert.equal(seen.get(500), 24 * 23 * 22 - 2 * 12 * 11 * 10);
  assert.equal(seen.get(-1), 25623360, 'losing hands, as published for this bet');
  assert.equal((-100 * net / all).toFixed(1), '8.2', 'the house edge on the rules page');
  assert.deepEqual(SEVENS.map((l) => l.pays), [2, 40, 500, 1000, 2000, 5000]);
});

test('legal moves', () => {
  const seat = (bank, hands) => ({ infinite: false, bank, hands });
  const hand = (s, extra = {}) => ({ cards: cards(s), bet: 1000, split: false, done: false, ...extra });
  let h = hand('8s 8h');
  assert.deepEqual(legalMoves(seat(1000, [h]), h), { hit: true, stand: true, double: true, split: true });
  assert.deepEqual(legalMoves(seat(999, [h]), h), { hit: true, stand: true, double: false, split: false });
  assert.equal(legalMoves({ infinite: true, bank: 0, hands: [h] }, h).split, true);
  h = hand('8s 8h 2d');
  assert.deepEqual(legalMoves(seat(9999, [h]), h), { hit: true, stand: true, double: false, split: false });
  h = hand('Ks 10h');
  assert.equal(legalMoves(seat(9999, [h]), h).split, true); // any two ten-value cards
  h = hand('8s 8h', { split: true });
  assert.equal(legalMoves(seat(9999, [h, h, h]), h).split, true);
  assert.equal(legalMoves(seat(9999, [h, h, h, h]), h).split, false); // four hands at most
  h = hand('As Ah', { split: true });
  assert.deepEqual(legalMoves(seat(9999, [h, h]), h), { hit: true, stand: true, double: false, split: false });
  h = hand('8s 8h', { done: true });
  assert.deepEqual(legalMoves(seat(9999, [h]), h), { hit: false, stand: false, double: false, split: false });
});

test('bets are cleaned up before the table accepts them', () => {
  const clean = (req, bank, inf, blazing) => { const b = sanitizeBets(req, bank, inf, blazing); return [b.bet, b.match, b.tie, b.sevens]; };
  assert.deepEqual(clean({ bet: 2500, match: 500, tie: 100 }, 5000, false), [2500, 500, 100, 0]);
  assert.deepEqual(clean({ bet: 9000, match: 500, tie: 100 }, 5000, false), [5000, 0, 0, 0]);
  assert.deepEqual(clean({ bet: 4900, match: 500, tie: 100 }, 5000, false), [4900, 100, 0, 0]);
  assert.deepEqual(clean({ bet: -5, match: NaN, tie: 'x' }, 5000, false), [0, 0, 0, 0]);
  assert.deepEqual(clean({ bet: 1e12, match: 1e12, tie: Infinity }, 0, true), [1000000, 100000, 0, 0]);
  assert.deepEqual(clean(null, 5000, false), [0, 0, 0, 0]);
  assert.deepEqual(clean({ bet: 333.7 }, 5000, false), [300, 0, 0, 0]);
  assert.deepEqual(clean({ bet: 400 }, 375, false), [350, 0, 0, 0]);
  // The 7s bet only exists in Blazing Blackjack, and comes last when money runs short.
  assert.deepEqual(clean({ bet: 1000, match: 100, tie: 100, sevens: 500 }, 5000, false, false), [1000, 100, 100, 0]);
  assert.deepEqual(clean({ bet: 1000, match: 100, tie: 100, sevens: 500 }, 5000, false, true), [1000, 100, 100, 500]);
  assert.deepEqual(clean({ bet: 1000, match: 100, tie: 100, sevens: 500 }, 1350, false, true), [1000, 100, 100, 150]);
  assert.deepEqual(clean({ bet: 1000, sevens: 1e12 }, 0, true, true), [1000, 0, 0, 100000]);
  for (const bad of [-1, NaN, Infinity, 'x', undefined, {}]) assert.equal(clean({ bet: 1000, sevens: bad }, 5000, false, true)[3], 0);
});

test('strategy chart is complete and well formed', () => {
  for (const group of ['hard', 'soft', 'pairs']) {
    for (const row of CHART[group]) {
      assert.equal(row.moves.length, HOUSE_COLUMNS.length, row.key);
      assert.match(row.moves, group === 'pairs' ? /^[HSDP]+$/ : group === 'soft' ? /^[HSDT]+$/ : /^[HSD]+$/);
    }
  }
  // Every possible hand finds a row.
  for (let a = 0; a < 13; a++) for (let b = 0; b < 13; b++) for (let up = 0; up < 13; up++) {
    for (const split of [true, false]) assert.match(chartLetter([a, b], up, split), /^[HSDTP]$/);
  }
});

test('best move falls back sensibly', () => {
  const all = { hit: true, stand: true, double: true, split: true };
  const poor = { hit: true, stand: true, double: false, split: false };
  const m = (s, up, l) => bestMove(cards(s), card(up), l);
  assert.equal(m('8s 8h', '10d', all), 'split');
  assert.equal(m('8s 8h', '10d', poor), 'hit'); // plays as hard 16
  assert.equal(m('As Ah', '6d', poor), 'hit'); // two aces you can't split
  assert.equal(m('6s 5h', '6d', all), 'double');
  assert.equal(m('6s 5h', '6d', poor), 'hit');
  assert.equal(m('As 7h', '4d', all), 'double');
  assert.equal(m('As 7h', '4d', poor), 'stand');
  assert.equal(m('As 7h', '9d', all), 'hit');
  assert.equal(m('Ks Qh', '6d', all), 'stand');
  assert.equal(m('5s 5h', '6d', all), 'double');
  assert.equal(m('9s 9h', '7d', all), 'stand');
  assert.equal(m('10s 2h', '3d', all), 'hit');
  assert.equal(m('10s 2h', '4d', all), 'stand');
});

test('the shoe holds six full decks and shuffles without losing cards', () => {
  const r = rng(7);
  const s = new Shoe(6, (n) => Math.floor(r() * n));
  assert.ok(s.needsShuffle, 'new decks are shuffled before anything else');
  s.shuffle();
  const seen = new Map();
  let drawn = 0;
  while (!s.needsShuffle) {
    const c = s.draw();
    drawn++;
    seen.set(c, (seen.get(c) || 0) + 1);
  }
  assert.equal(drawn, 312 - 78);
  assert.ok([...seen.values()].every((n) => n <= 6));
  s.shuffle();
  assert.equal(s.remaining, 312);
  const count = new Array(52).fill(0);
  for (const c of s.cards) count[c]++;
  assert.ok(count.every((n) => n === 6));
  assert.ok(s.cards.every((c) => valueOf(c) >= 2 && valueOf(c) <= 11));
});

test('a cut moves the front of the pile to the back, and nothing else', () => {
  const r = rng(8);
  const s = new Shoe(6, (n) => Math.floor(r() * n));
  s.shuffle();
  for (const percent of [10, 33, 50, 90]) {
    const order = s.cards.slice().reverse(); // the order they would be dealt in
    const n = s.cut(percent);
    assert.equal(n, Math.round(3.12 * percent));
    assert.deepEqual(s.cards.slice().reverse(), [...order.slice(n), ...order.slice(0, n)]);
  }
  const next = s.cards.slice().reverse();
  s.burn();
  assert.deepEqual([s.tray, s.remaining], [[next[0]], 311]);
  assert.equal(s.draw(), next[1], 'the burned card is gone, the one after it is dealt');
});

test('the shoe never holds more than its six decks, even if it is dealt to the last card', () => {
  const r = rng(9);
  const s = new Shoe(6, (n) => Math.floor(r() * n));
  s.shuffle();
  const all = () => [...s.cards, ...s.out, ...s.tray].sort((a, b) => a - b).join();
  const whole = all();
  for (let round = 0; round < 40; round++) {
    for (let i = 0; i < 20; i++) s.draw();
    assert.equal(all(), whole);
    assert.equal(s.out.length, 20);
    s.sweep();
    assert.equal(s.out.length, 0);
  }
  s.shuffle();
  assert.equal(s.remaining, 312);
  assert.equal(all(), whole);
});

test('the default generator shuffles evenly', () => {
  // First card out of a fresh shoe should be spread evenly over 13 ranks.
  const n = 13000;
  const count = new Array(13).fill(0);
  for (let i = 0; i < n; i++) count[new Shoe(1).draw() % 13]++;
  const chi = count.reduce((a, c) => a + (c - n / 13) ** 2 / (n / 13), 0);
  assert.ok(chi < 40, `chi-square ${chi}`); // 12 degrees of freedom: 40 is far beyond 1 in 10,000
});

test('isNatural and money formatting', () => {
  assert.equal(isNatural(cards('As Kh')), true);
  assert.equal(isNatural(cards('As 5h 5d')), false);
  assert.equal(formatMoney(0), '$0');
  assert.equal(formatMoney(250), '$2.50');
  assert.equal(formatMoney(123450), '$1,234.50');
  assert.equal(formatMoney(100000000), '$1,000,000');
  assert.equal(formatMoney(-1575), '\u2212$15.75');
});

test('odds and short amounts of money', () => {
  assert.equal(odds(2), '2 to 1');
  assert.equal(odds(5000), '5,000 to 1');
  const cases = [[0, '$0'], [95050, '$950'], [999999, '$9,999'], [1000000, '$10K'], [1250099, '$12.5K'], [99999950, '$999.9K'], [100000000, '$1M'], [501234550, '$5.01M'], [-1000000, '\u2212$10K']];
  for (const [cents, words] of cases) assert.equal(shortMoney(cents), words);
});

test('the printed chances of the side bets are right, from a full shoe', () => {
  const left = Array(52).fill(RULES.decks);
  const ways = { match: MATCHES.map(() => 0), sevens: SEVENS.map(() => 0) };
  const all = 312 * 311 * 310;
  // Every first card, second card and face-up card of the house there can be.
  for (let a = 0; a < 52; a++) {
    const na = left[a]--;
    for (let b = 0; b < 52; b++) {
      const nb = left[b]--;
      for (let up = 0; up < 52; up++) {
        const n = na * nb * left[up];
        const line = sevensLine(a, b, up);
        if (line) ways.sevens[SEVENS.indexOf(line)] += n;
        const m = matchCount(a, b, up);
        const k = MATCHES.findIndex((x) => x.offsuit === m.offsuit && x.suited === m.suited);
        if (k >= 0) { ways.match[k] += n; assert.equal(MATCHES[k].pays, m.pays); }
      }
      left[b]++;
    }
    left[a]++;
  }
  const near = (once, n) => assert.ok(Math.abs(once - all / n) <= Math.max(0.5, once * 0.005), `1 in ${once}, really 1 in ${all / n}`);
  SEVENS.forEach((x, i) => near(x.once, ways.sevens[i]));
  MATCHES.forEach((x, i) => near(x.once, ways.match[i]));
});
