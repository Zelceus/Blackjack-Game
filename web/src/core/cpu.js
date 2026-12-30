import { handTotal, valueOf } from './cards.js';
import { RULES, clampBet } from './rules.js';
import { bestMove, houseColumn } from './strategy.js';

export const CPU_NAMES = [
  'Dusty', 'Roxie', 'Slim', 'Mags', 'Tex', 'Jolene', 'Duke', 'Vera',
  'Hank', 'Lola', 'Rusty', 'Birdie', 'Wyatt', 'Opal', 'Reno', 'Pearl',
];

// How often the house goes bust from each face-up card (2 … A), once it has no blackjack.
const HOUSE_BUST = [0.35, 0.37, 0.4, 0.42, 0.42, 0.26, 0.24, 0.23, 0.23, 0.17];

/** A computer player: how closely it follows the chart, how bold it is, and how it likes to bet. */
export function makeCpu(random, taken = []) {
  const free = CPU_NAMES.filter((n) => !taken.includes(n));
  const pool = free.length ? free : CPU_NAMES;
  return {
    name: pool[Math.floor(random() * pool.length) % pool.length],
    skill: 0.74 + random() * 0.24, // share of decisions taken straight from basic strategy
    nerve: (random() - 0.5) * 0.5, // leans toward hitting (+) or holding (-) on a hunch
    betShare: 0.012 + random() * 0.045, // typical bet as a share of its money
    sideRate: 0.06 + random() * 0.3, // chance of putting a chip on each side bet
    pace: 0.75 + random() * 0.6,
  };
}

/** Share of the 13 card ranks that would take this hand over 21. */
export function bustChance(cards) {
  const { total, soft } = handTotal(cards);
  if (soft || total <= 11) return 0;
  let bad = 0;
  for (let r = 0; r < 13; r++) {
    const v = r === 0 ? 1 : r >= 9 ? 10 : r + 1;
    if (total + v > 21) bad++;
  }
  return bad / 13;
}

/**
 * Pick a move. `seen` holds only what anyone at the table can see:
 * the CPU's own cards, the house's face-up card, and which moves are allowed.
 */
export function cpuPlay(profile, seen, random) {
  const { cards, up, legal } = seen;
  if (random() < profile.skill) return bestMove(cards, up, legal);

  // Otherwise it plays the odds on a hunch: its own chance of busting against the house's.
  const { total, soft } = handTotal(cards);
  if (total >= 19) return 'stand';
  if (total <= 11 || (soft && total <= 17)) {
    const feelsGood = total >= 9 && total <= 11 && random() < 0.35 + profile.nerve;
    return legal.double && feelsGood ? 'double' : 'hit';
  }
  const pHit = 1 - bustChance(cards) - HOUSE_BUST[houseColumn(up)] * 0.6 + profile.nerve * 0.6;
  return random() < Math.min(0.95, Math.max(0.03, pHit)) ? 'hit' : 'stand';
}

export function cpuWantsInsurance(profile, random) {
  return random() < (1 - profile.skill) * 0.6;
}

function tidy(cents) {
  const unit = cents >= 100000 ? 25000 : cents >= 20000 ? 5000 : cents >= 5000 ? 2500 : cents >= 1000 ? 500 : 100;
  return Math.max(unit, Math.round(cents / unit) * unit);
}

/** `blazing` says whether the table offers the 7s bet; CPUs who like side bets like that one best. */
export function cpuBets(profile, seat, random, blazing) {
  const money = seat.infinite ? 100000 : seat.bank;
  const most = seat.infinite ? RULES.maxBet : Math.floor(seat.bank / 50) * 50;
  let target = money * profile.betShare * (0.6 + random() * 0.9);
  if (seat.lastNet > 0 && random() < 0.35) target *= 1.6; // pressing after a win
  let bet = tidy(target);
  if (bet > most) bet = clampBet(Math.floor(most / 100) * 100, RULES.maxBet);
  bet = Math.min(Math.max(bet, RULES.minBet), RULES.maxBet);
  let left = most - bet;
  const side = (rate) => {
    if (random() >= rate) return 0;
    const sizes = [100, 250, 500, 1000, 2500].filter((v) => v <= Math.max(100, bet * 0.5) && v <= left);
    if (!sizes.length) return 0;
    const v = sizes[Math.floor(random() * sizes.length) % sizes.length];
    left -= v;
    return v;
  };
  const match = side(profile.sideRate);
  const tie = side(profile.sideRate);
  const sevens = blazing ? side(0.3 + profile.sideRate * 1.5) : 0;
  return { bet, match, tie, sevens };
}

export function cpuThinkTime(profile, cards, random) {
  const { total, soft } = handTotal(cards);
  const hard = !soft && total >= 12 && total <= 16 ? 1.35 : 1; // the awkward hands take longer
  return (520 + random() * 620) * profile.pace * hard;
}

/** Where a CPU player cuts the pile, in percent from the front: never too close to either end. */
export const cpuCut = (random) => 20 + Math.floor(random() * 61);

export const isTenOrAce = (c) => valueOf(c) >= 10;
