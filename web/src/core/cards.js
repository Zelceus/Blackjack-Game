// Cards are integers 0..51.  rank = c % 13 (0 = ace … 12 = king), suit = floor(c / 13).
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const SUITS = ['spade', 'heart', 'diamond', 'club'];

export const rankOf = (c) => c % 13;
export const suitOf = (c) => Math.floor(c / 13);
export const isRed = (c) => suitOf(c) === 1 || suitOf(c) === 2;

/** Blackjack value of one card: ace = 11, faces = 10. */
export function valueOf(c) {
  const r = c % 13;
  if (r === 0) return 11;
  return r >= 9 ? 10 : r + 1;
}

/** Best total of a hand, and whether an ace is still counted as 11. */
export function handTotal(cards) {
  let total = 0;
  let aces = 0;
  for (let i = 0; i < cards.length; i++) {
    const v = valueOf(cards[i]);
    total += v;
    if (v === 11) aces++;
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }
  return { total, soft: aces > 0 };
}

/** Unbiased random integer in [0, n) from the device's secure generator. */
export function secureRandomInt(n) {
  const c = globalThis.crypto;
  if (!c || !c.getRandomValues) return Math.floor(Math.random() * n);
  const limit = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do {
    c.getRandomValues(buf);
  } while (buf[0] >= limit);
  return buf[0] % n;
}

/** A multi-deck shoe with a cut card. Reshuffled between rounds once the cut card is reached. */
export class Shoe {
  constructor(decks, randomInt = secureRandomInt, penetration = 0.75) {
    this.decks = decks;
    this.randomInt = randomInt;
    this.size = decks * 52;
    this.cutAt = Math.round(this.size * (1 - penetration));
    this.cards = [];
    this.shuffle();
  }

  shuffle() {
    const a = [];
    for (let d = 0; d < this.decks; d++) for (let c = 0; c < 52; c++) a.push(c);
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    this.cards = a;
  }

  get remaining() {
    return this.cards.length;
  }

  get needsShuffle() {
    return this.cards.length <= this.cutAt;
  }

  draw() {
    // The cut card leaves far more cards than one round can use, so this is only a safety net.
    if (this.cards.length === 0) this.shuffle();
    return this.cards.pop();
  }
}
