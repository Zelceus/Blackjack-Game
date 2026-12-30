// Is the strategy chart right? This works out, from nothing but the rules of this table, what every
// choice is worth in every situation on the chart, and compares the best one with what the chart says.
// It shares no code with the game: cards are counted out of six decks one by one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHART, HOUSE_COLUMNS, bestMove, chartLetter } from '../web/src/core/strategy.js';

// Ranks are 0..9 for ace, 2, 3, ... 9, ten (all sixteen of them per deck).
const DECKS = 6;
const TEN = 9;
const FULL = Array.from({ length: 10 }, (_, r) => (r === TEN ? 16 : 4) * DECKS);

/** Best total of a hand given as counts per rank. */
function total(hand) {
  let sum = 0;
  for (let r = 0; r < 10; r++) sum += hand[r] * (r + 1);
  const soft = hand[0] > 0 && sum + 10 <= 21;
  return { t: soft ? sum + 10 : sum, soft };
}

/** Everything worth knowing against one face-up card, in a game where the house has no blackjack. */
function against(up) {
  const never = up === 0 ? TEN : up === TEN ? 0 : -1; // the hole card the house has just said it doesn't have
  const houseMemo = new Map();

  /** How the house ends up: chances of 17, 18, 19, 20, 21 and going bust, with `shoe` still to come. */
  function house(shoe) {
    const key = shoe.join();
    const known = houseMemo.get(key);
    if (known) return known;
    const out = [0, 0, 0, 0, 0, 0];
    let left = 0;
    for (const n of shoe) left += n;
    const draw = (sum, ace, cards, chance, cardsLeft) => {
      const best = ace && sum + 10 <= 21 ? sum + 10 : sum;
      if (cards > 1 && best >= 17) { out[best > 21 ? 5 : best - 17] += chance; return; } // stands on every 17
      let of = cardsLeft;
      if (cards === 1 && never >= 0) of -= shoe[never];
      for (let r = 0; r < 10; r++) {
        if (!shoe[r] || (cards === 1 && r === never)) continue;
        const p = shoe[r] / of;
        shoe[r]--;
        draw(sum + r + 1, ace || r === 0, cards + 1, chance * p, cardsLeft - 1);
        shoe[r]++;
      }
    };
    draw(up + 1, up === 0, 1, 1, left);
    houseMemo.set(key, out);
    return out;
  }

  /** `gone` is every card out of the shoe apart from the house's own face-up card. */
  function shoeAfter(gone) {
    const shoe = FULL.map((n, r) => n - gone[r]);
    shoe[up]--;
    return shoe;
  }

  function standing(t, gone) {
    if (t > 21) return -1;
    const h = house(shoeAfter(gone));
    let ev = h[5];
    for (let i = 0; i < 5; i++) ev += h[i] * Math.sign(t - (17 + i));
    return ev;
  }

  /** Chance that the next card is rank r, knowing that the hole card isn't `never`. */
  function next(gone) {
    const shoe = shoeAfter(gone);
    let n = 0;
    for (const x of shoe) n += x;
    if (never < 0) return shoe.map((x) => x / n);
    return shoe.map((x, r) => (x / n) * ((n - 1 - (shoe[never] - (r === never ? 1 : 0))) / (n - 1)) / ((n - shoe[never]) / n));
  }

  const plus = (hand, r) => { const h = hand.slice(); h[r]++; return h; };

  /** A player's hand while `extra` other cards are out of the shoe as well. */
  function table(extra) {
    const goneFor = (hand) => hand.map((n, r) => n + extra[r]);
    const memo = new Map();
    const stand = (hand) => standing(total(hand).t, goneFor(hand));
    const hit = (hand) => next(goneFor(hand)).reduce((ev, p, r) => (p ? ev + p * best(plus(hand, r)) : ev), 0);
    const double = (hand) => 2 * next(goneFor(hand)).reduce((ev, p, r) => (p ? ev + p * stand(plus(hand, r)) : ev), 0);
    function best(hand) {
      const { t } = total(hand);
      if (t > 21) return -1;
      const key = hand.join();
      if (memo.has(key)) return memo.get(key);
      const ev = t === 21 ? stand(hand) : Math.max(stand(hand), hit(hand));
      memo.set(key, ev);
      return ev;
    }
    return { stand, hit, double, best };
  }

  const none = FULL.map(() => 0);
  const plain = table(none);

  /** Splitting: up to four hands, any two cards may be doubled, aces get one card each and no more. */
  function split(r) {
    const one = none.slice();
    one[r] = 1;
    const t = table(one); // the other card of the pair is on the table, too
    const chances = next(one.map((n) => n * 2));
    const play = (c) => { const hand = plus(one, c); return r === 0 ? t.stand(hand) : Math.max(t.best(hand), t.double(hand)); };
    if (r === 0) return 2 * chances.reduce((ev, p, c) => (p ? ev + p * play(c) : ev), 0);
    let other = 0;
    chances.forEach((p, c) => { if (c !== r && p) other += p * play(c); });
    const pairs = chances[r];
    const asIs = play(r);
    // `hands` still to be played from one card, `more` splits still allowed.
    const worth = (hands, more) => {
      if (!hands) return 0;
      const keep = other + pairs * asIs + worth(hands - 1, more);
      if (!more) return keep;
      return Math.max(keep, other + (1 - pairs) * worth(hands - 1, more) + pairs * worth(hands + 1, more - 1));
    };
    return worth(2, 2);
  }

  return { ...plain, split, chances: () => next(none) };
}

const upOf = (column) => (column === 9 ? 0 : column + 1); // the chart starts at 2 and ends with the ace

/** Two-card hands that belong in a row of the chart, and how likely each one is. */
function startsOf(kind, totals) {
  const out = [];
  for (let a = 0; a < 10; a++) for (let b = a; b < 10; b++) {
    if (a === b) continue; // pairs have rows of their own
    const hand = FULL.map(() => 0);
    hand[a]++;
    hand[b]++;
    const { t, soft } = total(hand);
    if (soft !== (kind === 'soft') || !totals.includes(t)) continue;
    out.push({ hand, weight: FULL[a] * FULL[b] });
  }
  return out;
}

const LETTERS = { stand: 'S', hit: 'H', double: 'D', split: 'P' };

test('every square of the strategy chart is the best move, worked out card by card', { timeout: 300000 }, () => {
  const close = [];
  let squares = 0;
  for (let column = 0; column < 10; column++) {
    const game = against(upOf(column));
    const check = (row, worth) => {
      squares++;
      const order = Object.keys(worth).sort((x, y) => worth[y] - worth[x]);
      const letter = row.moves[column];
      const said = { S: 'stand', H: 'hit', D: 'double', T: 'double', P: 'split' }[letter];
      const loss = worth[order[0]] - worth[said];
      assert.ok(loss < 1e-9, `${row.label} against ${HOUSE_COLUMNS[column]}: the chart says ${letter}, but ${LETTERS[order[0]]} is better by ${(loss * 100).toFixed(2)}% of the bet`);
      // "Double, or else ...": is the other half of that right as well?
      if (letter === 'T') assert.ok(worth.stand > worth.hit, `${row.label} against ${HOUSE_COLUMNS[column]} without a double`);
      if (letter === 'D') assert.ok(worth.hit > worth.stand, `${row.label} against ${HOUSE_COLUMNS[column]} without a double`);
      const margin = worth[order[0]] - worth[order[1]];
      if (margin < 0.005) close.push(`${row.label} against ${HOUSE_COLUMNS[column]} (${LETTERS[order[0]]} over ${LETTERS[order[1]]} by ${(margin * 100).toFixed(2)}%)`);
    };
    for (const kind of ['hard', 'soft']) for (const row of CHART[kind]) {
      // Each total on its own: a row such as "5 to 8" has to be right for all of them.
      for (const t of row.totals) {
        const starts = startsOf(kind, [t]);
        if (!starts.length) continue;
        const all = starts.reduce((n, x) => n + x.weight, 0);
        const mean = (f) => starts.reduce((ev, x) => ev + (x.weight / all) * f(x.hand), 0);
        check(row, { stand: mean(game.stand), hit: mean(game.hit), double: mean(game.double) });
      }
    }
    for (const row of CHART.pairs) {
      const r = row.value === 11 ? 0 : row.value - 1;
      const hand = FULL.map((_, i) => (i === r ? 2 : 0));
      check(row, { stand: game.stand(hand), hit: game.hit(hand), double: game.double(hand), split: game.split(r) });
    }
  }
  assert.ok(squares >= 280, `${squares} squares`);
  if (process.env.SHOW) console.log(`${squares} situations. Closest calls:\n  ${close.join('\n  ')}`);
});

test('pairs that can\u2019t be split any more, and long hands, are played by their total', () => {
  const any = { hit: true, stand: true, double: false, split: false };
  const c = (...ranks) => ranks.map((r) => (r === 11 ? 0 : r - 1)); // spades
  for (let column = 0; column < 10; column++) {
    const up = upOf(column);
    const move = (hand) => bestMove(hand, up, any);
    assert.equal(move(c(8, 8)), column <= 4 ? 'stand' : 'hit', '16 from two eights');
    assert.equal(move(c(2, 2)), 'hit');
    assert.equal(move(c(10, 10)), 'stand');
    assert.equal(move(c(11, 11)), 'hit', 'a soft 12');
    assert.equal(move(c(6, 5)), 'hit', 'eleven without the money to double');
    assert.equal(move(c(11, 7)), column <= 6 ? 'stand' : 'hit', 'soft 18 without the money to double');
    assert.equal(move(c(11, 2, 4)), 'hit', 'soft 17 in three cards');
    assert.equal(chartLetter(c(11, 9, 11), up, false), 'S', 'soft 21');
  }
});

test('insurance is never worth it, so the chart leaves it out', () => {
  // 96 tens among the 311 cards that aren\u2019t the house\u2019s ace: it would take one in three to break even.
  assert.ok((96 / 311) * 2 - (1 - 96 / 311) < -0.07);
});
