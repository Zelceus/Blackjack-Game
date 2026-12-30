import { handTotal, isRed, rankOf, suitOf, valueOf } from './cards.js';

// All money is kept in whole cents so that $2.50 chips and 3-to-2 payouts stay exact.
export const CHIPS = [100, 250, 500, 2500, 10000, 50000, 100000];

export const RULES = Object.freeze({
  decks: 6,
  cards: 312, // six decks, and no more until the house shuffles
  cutCard: 78, // the shoe is shuffled once this many cards are left
  cutFrom: 10, // a cut has to leave a tenth of the pile, or more, on either side
  cutTo: 90,
  seats: 6,
  maxHands: 4, // a pair can be split until the seat holds four hands
  minBet: 100,
  maxBet: 1000000, // $10,000 on the main bet
  maxSide: 100000, // $1,000 on each side bet
});

// "Match": each of the player's first two cards that matches the rank of the house's face-up card.
// These are the standard six-deck Match the Dealer payouts.
export const MATCH_OFFSUIT = 4;
export const MATCH_SUITED = 11;
/** Every way a Match bet can win, and `once` in how many hands it comes up, from a full shoe. */
export const MATCHES = Object.freeze([
  { name: '1 card, same rank', offsuit: 1, suited: 0, once: 9.3 },
  { name: '2 cards, same rank', offsuit: 2, suited: 0, once: 315 },
  { name: '1 card, rank and suit', offsuit: 0, suited: 1, once: 33 },
  { name: '1 of each', offsuit: 1, suited: 1, once: 536 },
  { name: '2 cards, rank and suit', offsuit: 0, suited: 2, once: 4821 },
].map((x) => Object.freeze({ ...x, pays: x.offsuit * MATCH_OFFSUIT + x.suited * MATCH_SUITED })));
// "Tie": the player's hand finishes level with the house.
export const TIE_PAYS = 10;

// "7s", the extra side bet in Blazing Blackjack. It needs a 7 in the player's first two cards; with
// two of them, the house's face-up card can make it three. Only the best line pays. These are the
// fixed payouts casinos post for the bet at a six-deck table.
export const SEVENS = Object.freeze([
  { name: 'One 7', pays: 2, once: 7 },
  { name: 'Two 7s', pays: 40, once: 189 },
  { name: 'Three 7s', pays: 500, once: 3165 },
  { name: 'Three 7s, same color', pays: 1000, once: 13926 },
  { name: 'Three 7s, same suit', pays: 2000, once: 83555 },
  { name: 'Three 7s of diamonds', pays: 5000, once: 250666 },
].map(Object.freeze));

export const isSeven = (c) => c >= 0 && rankOf(c) === 6;

/** The line a 7s bet wins on, or null when neither of the player's first two cards is a 7. */
export function sevensLine(first, second, up) {
  const mine = (isSeven(first) ? 1 : 0) + (isSeven(second) ? 1 : 0);
  if (mine === 0) return null;
  if (mine === 1) return SEVENS[0];
  if (!isSeven(up)) return SEVENS[1];
  const three = [first, second, up];
  if (three.every((c) => suitOf(c) === suitOf(up))) return suitOf(up) === 2 ? SEVENS[5] : SEVENS[4];
  return three.every((c) => isRed(c) === isRed(up)) ? SEVENS[3] : SEVENS[2];
}

/** Matches between the player's first two cards and the house's face-up card. */
export function matchCount(first, second, up) {
  let offsuit = 0;
  let suited = 0;
  for (const c of [first, second]) {
    if (rankOf(c) !== rankOf(up)) continue;
    if (suitOf(c) === suitOf(up)) suited++;
    else offsuit++;
  }
  return { offsuit, suited, pays: offsuit * MATCH_OFFSUIT + suited * MATCH_SUITED };
}

/** Two-card 21. Callers must make sure the hand did not come from a split. */
export function isNatural(cards) {
  return cards.length === 2 && handTotal(cards).total === 21;
}

/** The house draws to 16 and stands on every 17, soft or hard. */
export function houseMustDraw(cards) {
  return handTotal(cards).total < 17;
}

/**
 * Outcome of one finished hand against the finished house hand.
 * Returns { outcome, returned } where `returned` is what goes back to the player (stake included).
 */
export function settleHand(hand, houseCards) {
  const bet = hand.bet;
  const mine = handTotal(hand.cards).total;
  const natural = !hand.split && isNatural(hand.cards);
  const houseNatural = isNatural(houseCards);
  const house = handTotal(houseCards).total;

  if (mine > 21) return { outcome: 'bust', returned: 0 };
  if (natural && houseNatural) return { outcome: 'push', returned: bet };
  if (natural) return { outcome: 'blackjack', returned: bet + (bet * 3) / 2 };
  if (houseNatural) return { outcome: 'lose', returned: 0 };
  if (house > 21 || mine > house) return { outcome: 'win', returned: bet * 2 };
  if (mine === house) return { outcome: 'push', returned: bet };
  return { outcome: 'lose', returned: 0 };
}

/** What a seat may do with the hand it is playing. `bank` is what is left to bet with. */
export function legalMoves(seat, hand) {
  const none = { hit: false, stand: false, double: false, split: false };
  if (!hand || hand.done) return none;
  const canCover = seat.infinite || seat.bank >= hand.bet;
  const two = hand.cards.length === 2;
  const pair = two && valueOf(hand.cards[0]) === valueOf(hand.cards[1]);
  const splitAces = hand.split && valueOf(hand.cards[0]) === 11;
  return {
    hit: true,
    stand: true,
    double: two && canCover && !splitAces,
    split: pair && canCover && seat.hands.length < RULES.maxHands && !splitAces,
  };
}

/** Largest amount that can go on a spot right now, given everything else already bet. */
export function clampBet(amount, limit) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  // Bets are made of chips, so they are always a multiple of 50 cents.
  return Math.min(Math.floor(amount / 50) * 50, limit);
}

/** Turn a requested set of bets into one the table can accept. The 7s bet needs Blazing Blackjack. */
export function sanitizeBets(req, bank, infinite, blazing) {
  let bet = clampBet(Number(req && req.bet), RULES.maxBet);
  let match = clampBet(Number(req && req.match), RULES.maxSide);
  let tie = clampBet(Number(req && req.tie), RULES.maxSide);
  let sevens = blazing ? clampBet(Number(req && req.sevens), RULES.maxSide) : 0;
  if (!infinite) {
    bet = Math.min(bet, Math.floor(bank / 50) * 50);
    match = Math.min(match, Math.floor((bank - bet) / 50) * 50);
    tie = Math.min(tie, Math.floor((bank - bet - match) / 50) * 50);
    sevens = Math.min(sevens, Math.floor((bank - bet - match - tie) / 50) * 50);
  }
  return { bet, match, tie, sevens };
}

const commas = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "5,000 to 1" */
export const odds = (pays) => `${commas(pays)} to 1`;

/** "1 in 3,165": how often something comes up. */
export const chanceOf = (once) => `1 in ${once < 1000 ? once : commas(once)}`;

/** Money in few characters, for tight spots: $950, $12.5K, $5.01M. Rounded down, so never flattering. */
export function shortMoney(cents) {
  const dollars = Math.floor(Math.abs(cents) / 100);
  const [unit, letter] = dollars >= 1e6 ? [1e6, 'M'] : dollars >= 1e4 ? [1e3, 'K'] : [1, ''];
  const places = letter === 'M' ? 100 : letter === 'K' ? 10 : 1;
  return (cents < 0 ? '\u2212$' : '$') + (letter ? Math.floor((dollars / unit) * places) / places + letter : commas(dollars));
}

export function formatMoney(cents) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rest = abs % 100;
  return (neg ? '\u2212$' : '$') + commas(dollars) + (rest ? '.' + String(rest).padStart(2, '0') : '');
}
