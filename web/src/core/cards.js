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

/**
 * A real shoe: so many decks, and no more. Cards go from the shoe to the table and from the table to
 * the discard tray, and only a shuffle brings them back. The house plants a cut card a quarter of the
 * way from the back; once play reaches it, this is the last round before the next shuffle.
 */
export class Shoe {
  constructor(decks, randomInt = secureRandomInt, cutCard = decks * 13) {
    this.randomInt = randomInt;
    this.size = decks * 52;
    this.cutCard = cutCard;
    this.cards = []; // waiting to be dealt; the next card out is the last one here
    this.out = []; // on the table
    this.tray = []; // finished with; new decks start here, to be shuffled before the first round
    for (let d = 0; d < decks; d++) for (let c = 0; c < 52; c++) this.tray.push(c);
  }

  get remaining() {
    return this.cards.length;
  }

  get needsShuffle() {
    return this.cards.length <= this.cutCard;
  }

  _mix(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = this.randomInt(i + 1);
      const t = a[i];
      a[i] = a[j];
      a[j] = t;
    }
    return a;
  }

  /** Gather every card there is into one pile and shuffle it. */
  shuffle() {
    this.cards = this._mix([...this.tray, ...this.out, ...this.cards]);
    this.out = [];
    this.tray = [];
  }

  /** Cut the pile: `percent` of it is lifted off the front, where the next card comes from, and goes to the back. */
  cut(percent) {
    const n = Math.max(1, Math.min(this.cards.length - 1, Math.round((this.cards.length * percent) / 100)));
    const at = this.cards.length - n;
    this.cards = [...this.cards.slice(at), ...this.cards.slice(0, at)];
    return n;
  }

  draw() {
    // The cut card leaves far more cards than one round can use. If they ever did run out, the
    // house would shuffle the discards, never the cards still on the table.
    if (this.cards.length === 0) {
      this.cards = this._mix(this.tray);
      this.tray = [];
    }
    const c = this.cards.pop();
    this.out.push(c);
    return c;
  }

  /** The first card after a cut goes straight to the discard tray, unseen. */
  burn() {
    this.draw();
    this.tray.push(this.out.pop());
  }

  /** The round is over: everything on the table goes to the discard tray. */
  sweep() {
    this.tray.push(...this.out);
    this.out = [];
  }
}
