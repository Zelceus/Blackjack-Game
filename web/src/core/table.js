import { Shoe, handTotal, secureRandomInt, valueOf } from './cards.js';
import {
  RULES, SEVENS, TIE_PAYS, houseMustDraw, isNatural, legalMoves, matchCount, sanitizeBets, settleHand, sevensLine,
} from './rules.js';
import { cpuBets, cpuCut, cpuPlay, cpuThinkTime, cpuWantsInsurance, isTenOrAce, makeCpu } from './cpu.js';

const STOPPED = Symbol('table stopped');

/** The bare card numbers of a hand; on the table each card also carries an id for the animation. */
const codes = (cards) => cards.map((x) => x.c);
const movesFor = (seat, hand) => legalMoves(seat, { ...hand, cards: codes(hand.cards) });

export const SPEEDS = { relaxed: 1.5, normal: 1, fast: 0.6 };

export const DEFAULT_OPTIONS = Object.freeze({
  startBank: 50000,
  infinite: false,
  cpuBank: 50000,
  cpuInfinite: false,
  betSeconds: 0,
  turnSeconds: 0,
  speed: 'normal',
  chart: false,
  blazing: false, // Blazing Blackjack: adds the 7s side bet
});

// Pauses between steps, in milliseconds at normal speed.
export const PACE = {
  shuffle: 3000,
  cutThink: 1100,
  cutting: 2700,
  burn: 620,
  beforeDeal: 450,
  card: 360,
  sideBets: 1100,
  sevensWin: 1500,
  sevensBigWin: 2600,
  sevensParty: 5400, // three 7s for a person: time for the celebration, at any dealing speed
  peek: 2300, // the house slides its cards onto the mirror and has a look
  noBlackjack: 800,
  blackjack: 1900, // time to take in what just happened
  beforeTurn: 260,
  afterCard: 480,
  afterMove: 320,
  reveal: 850,
  houseCard: 800,
  result: 3600,
  clear: 650,
  idle: 500,
};

/**
 * The blackjack table. It owns the cards and the money, runs the round from bets to payouts,
 * and plays the CPU seats. People act on it only through the public methods below, and every
 * screen (this phone's or another player's) sees it only through view().
 */
export class Table {
  constructor({ seats, options, clock, randomInt = secureRandomInt, random, shoe, onChange }) {
    this.options = { ...DEFAULT_OPTIONS, ...options };
    this.clock = clock;
    this.random = random || (() => randomInt(1 << 30) / (1 << 30));
    this.shoe = shoe || new Shoe(RULES.decks, randomInt, RULES.cutCard);
    this.onChange = onChange || (() => {});
    this.speed = SPEEDS[this.options.speed] || 1;

    this.version = 0;
    this.round = 0;
    this.turn = 0;
    this.phase = 'idle';
    this.active = null;
    this.asking = false; // true only while a move is being waited for
    this.deadline = null;
    this.house = { cards: [], hidden: true };
    this.cutting = null; // while the pile is out of the shoe: { seat, at }, see _shuffling()
    this.seats = [];
    for (const s of seats) this.seats.push(this._newSeat(s));
    this.nextCut = Math.max(0, seats.findIndex((s) => s.kind === 'human')); // a person has the first cut

    this._waits = new Set();
    this._stopped = false;
    this._uid = 0;
  }

  _newSeat({ name, kind }) {
    const cpu = kind === 'cpu';
    const profile = cpu ? makeCpu(this.random, this.seats.map((s) => s.name)) : null;
    const infinite = cpu ? this.options.cpuInfinite : this.options.infinite;
    return {
      name: name || (profile && profile.name) || 'Player',
      kind,
      profile,
      infinite,
      bank: cpu ? this.options.cpuBank : this.options.startBank,
      buys: 0,
      lastNet: 0,
      ...this._freshRound(),
    };
  }

  _freshRound() {
    return {
      bet: 0,
      match: 0,
      tie: 0,
      sevens: 0,
      ready: false,
      inRound: false,
      hands: [],
      insurance: null, // null = not decided, 0 = declined, otherwise the amount
      insuranceNet: null,
      matchNet: null,
      tieNet: null,
      sevensNet: null,
      net: null,
      staked: 0,
      returned: 0,
      input: null,
    };
  }

  // ---------------------------------------------------------------- running

  /** Runs rounds until stop(). The returned promise settles when the table has stopped. */
  start() {
    if (!this._loop) {
      this._loop = this._run().catch((e) => {
        if (e !== STOPPED) throw e;
      });
    }
    return this._loop;
  }

  stop() {
    this._stopped = true;
    for (const w of [...this._waits]) w.cancel();
  }

  async _run() {
    for (;;) {
      if (this.shoe.needsShuffle) await this._shuffling();
      await this._betting();
      if (!this.seats.some((s) => s.inRound)) {
        await this._sleep(PACE.idle);
        continue;
      }
      await this._dealing();
      const houseBlackjack = await this._insuranceAndPeek();
      if (!houseBlackjack) {
        await this._playing();
        await this._houseTurn();
      }
      await this._paying();
      await this._clearing();
    }
  }

  _changed() {
    this.version++;
    this.onChange(this);
  }

  _wait(ms, wakeable) {
    return new Promise((resolve, reject) => {
      if (this._stopped) {
        reject(STOPPED);
        return;
      }
      const w = { wakeable, timer: null };
      const finish = (fn, value) => {
        if (w.timer !== null) this.clock.clearTimeout(w.timer);
        this._waits.delete(w);
        fn(value);
      };
      w.wake = () => finish(resolve);
      w.cancel = () => finish(reject, STOPPED);
      if (Number.isFinite(ms)) {
        w.timer = this.clock.setTimeout(() => {
          w.timer = null;
          finish(resolve);
        }, ms);
      }
      this._waits.add(w);
    });
  }

  /** A pause in the show, scaled by the dealing speed. */
  _sleep(ms) {
    return this._wait(ms * this.speed, false);
  }

  /** Wait until something happens at the table, or until `ms` has passed. */
  _untilPoked(ms) {
    return this._wait(ms, true);
  }

  _poke() {
    for (const w of [...this._waits]) if (w.wakeable) w.wake();
  }

  _setDeadline(seconds) {
    this.deadline = seconds > 0 ? { at: this.clock.now() + seconds * 1000, total: seconds * 1000 } : null;
  }

  _timeLeft() {
    return this.deadline ? this.deadline.at - this.clock.now() : Infinity;
  }

  _draw() {
    return { c: this.shoe.draw(), u: this._uid++ };
  }

  // ---------------------------------------------------------------- shuffle and cut

  /**
   * Between rounds, once the cut card is out: the house gathers every card, shuffles, and offers the
   * pile to a player to cut. It then moves the cut part to the back, plants the cut card for next
   * time, puts the pile in the shoe and burns the first card.
   *
   * `cutting` is what everyone sees of it: whose cut it is (-1 for the house) and, once decided,
   * where they cut, in percent of the pile from the front.
   */
  async _shuffling() {
    this.phase = 'shuffle';
    this.cutting = { seat: this.nextCut, at: null };
    this.shoe.shuffle();
    this._changed();
    await this._sleep(PACE.shuffle);

    // Every shuffle it is the next player's turn. Whoever passes hands it on to the player after them.
    const first = this.nextCut;
    const n = this.seats.length;
    let at = 0;
    for (let k = 0; k < n && !at; k++) {
      const i = (first + k) % n;
      this.nextCut = (i + 1) % n;
      at = await this._askToCut(i);
    }
    if (!at) {
      this.nextCut = (first + 1) % n;
      this.cutting.seat = -1;
      at = cpuCut(this.random);
    }

    this.phase = 'cutting';
    this.cutting.at = at;
    this.shoe.cut(at);
    this._changed();
    await this._sleep(PACE.cutting);
    this.shoe.burn();
    this._changed();
    await this._sleep(PACE.burn);
    this.cutting = null;
  }

  /** Where the player in seat `i` cuts, or 0 if they pass or let the time run out. */
  async _askToCut(i) {
    const seat = this.seats[i];
    this.phase = 'cut';
    this.cutting = { seat: i, at: null };
    this.turn++;
    seat.input = null;
    if (seat.kind === 'human') this._setDeadline(this.options.turnSeconds);
    this._changed();
    try {
      for (;;) {
        if (seat.kind === 'cpu') {
          if (this.deadline) {
            this.deadline = null;
            this._changed();
          }
          const until = this.clock.now() + PACE.cutThink * seat.profile.pace * this.speed;
          while (seat.kind === 'cpu' && this.clock.now() < until) await this._untilPoked(until - this.clock.now());
          if (seat.kind !== 'cpu') continue; // the player came back just in time
          return cpuCut(this.random);
        }
        if (!this.deadline && this.options.turnSeconds > 0) {
          this._setDeadline(this.options.turnSeconds);
          this._changed();
        }
        if (seat.input !== null) return seat.input;
        const left = this._timeLeft();
        if (left <= 0) return 0;
        await this._untilPoked(left);
      }
    } finally {
      seat.input = null;
      this.deadline = null;
    }
  }

  // ---------------------------------------------------------------- the round

  async _betting() {
    this.round++;
    this._uid = 0;
    this.phase = 'bet';
    this.active = null;
    this.house = { cards: [], hidden: true };
    for (const s of this.seats) {
      Object.assign(s, this._freshRound());
      if (s.kind === 'cpu' && !s.infinite && s.bank < RULES.minBet) this._rebuy(s, this.options.cpuBank);
    }
    this._setDeadline(this.options.betSeconds);

    // CPUs put their chips out one after another rather than all at once.
    const due = new Map();
    let t = this.clock.now() + 300 * this.speed;
    for (const s of this.seats) {
      t += (220 + this.random() * 520) * this.speed;
      due.set(s, t);
    }
    this._changed();

    for (;;) {
      const now = this.clock.now();
      let next = Infinity;
      let placed = false;
      for (const s of this.seats) {
        if (s.kind !== 'cpu' || s.ready) continue;
        const at = Math.max(due.get(s), s.cpuSince || 0);
        if (now >= at) {
          Object.assign(s, cpuBets(s.profile, s, this.random, this.options.blazing), { ready: true });
          placed = true;
        } else {
          next = Math.min(next, at - now);
        }
      }
      if (placed) this._changed();
      if (this.seats.every((s) => s.ready)) break;
      const left = this._timeLeft();
      if (left <= 0) break;
      await this._untilPoked(Math.min(next, left));
    }

    for (const s of this.seats) {
      if (s.kind === 'cpu' && !s.ready) Object.assign(s, cpuBets(s.profile, s, this.random, this.options.blazing));
      Object.assign(s, sanitizeBets(s, s.bank, s.infinite, this.options.blazing));
      s.ready = true;
      if (s.bet < RULES.minBet) {
        s.bet = s.match = s.tie = s.sevens = 0; // sitting this one out
        continue;
      }
      s.inRound = true;
      s.staked = s.bet + s.match + s.tie + s.sevens;
      if (!s.infinite) s.bank -= s.staked;
      s.hands = [this._newHand(s.bet, false)];
    }
    this.deadline = null;
  }

  _newHand(bet, split) {
    return { cards: [], bet, split, doubled: false, done: false, outcome: null, net: null };
  }

  async _dealing() {
    this.phase = 'deal';
    this._changed();
    await this._sleep(PACE.beforeDeal);

    // One face-up card to every player first, then the house's first card face down;
    // then a second card to every player, and the house's second card face up.
    const playing = this.seats.filter((s) => s.inRound);
    for (let pass = 0; pass < 2; pass++) {
      for (const s of playing) {
        s.hands[0].cards.push(this._draw());
        this._changed();
        await this._sleep(PACE.card);
      }
      this.house.cards.push(this._draw());
      this._changed();
      await this._sleep(PACE.card);
    }

    // Match and the 7s bet are decided as soon as the house's face-up card is down.
    const up = this.house.cards[1].c;
    let pause = 0;
    let party = false;
    for (const s of playing) {
      const [first, second] = codes(s.hands[0].cards);
      if (s.match > 0) {
        s.matchNet = this._settleSide(s, s.match, matchCount(first, second, up).pays);
        pause = Math.max(pause, PACE.sideBets);
      }
      if (s.sevens > 0) {
        const line = sevensLine(first, second, up);
        s.sevensNet = this._settleSide(s, s.sevens, line ? line.pays : 0);
        pause = Math.max(pause, !line ? PACE.sideBets : line === SEVENS[0] ? PACE.sevensWin : PACE.sevensBigWin);
        if (line && SEVENS.indexOf(line) > 1 && s.kind === 'human') party = true;
      }
    }
    for (const s of playing) {
      const h = s.hands[0];
      if (isNatural(codes(h.cards))) h.done = true;
    }
    this._changed();
    if (party) await this._wait(PACE.sevensParty, false);
    else if (pause) await this._sleep(pause);
  }

  /** Pays or takes a side bet at `pays` to 1 (0 means it lost). Returns what the seat won or lost. */
  _settleSide(seat, bet, pays) {
    if (pays > 0) this._pay(seat, bet * (1 + pays));
    return pays > 0 ? bet * pays : -bet;
  }

  _pay(seat, amount) {
    seat.returned += amount;
    if (!seat.infinite) seat.bank += amount;
  }

  /** Offers insurance against an ace, then checks for a house blackjack. Returns true if there is one. */
  async _insuranceAndPeek() {
    const up = this.house.cards[1].c;
    const playing = this.seats.filter((s) => s.inRound);

    if (valueOf(up) === 11) {
      this.phase = 'insurance';
      this._setDeadline(this.options.turnSeconds);
      const due = new Map();
      for (const s of playing) {
        due.set(s, this.clock.now() + (500 + this.random() * 900) * this.speed);
        if (!this._canInsure(s)) s.insurance = 0;
      }
      this._changed();
      for (;;) {
        const now = this.clock.now();
        let next = Infinity;
        let decided = false;
        for (const s of playing) {
          if (s.insurance !== null || s.kind !== 'cpu') continue;
          if (now >= due.get(s)) {
            this._takeInsurance(s, this._canInsure(s) && cpuWantsInsurance(s.profile, this.random));
            decided = true;
          } else {
            next = Math.min(next, due.get(s) - now);
          }
        }
        if (decided) this._changed();
        if (playing.every((s) => s.insurance !== null)) break;
        const left = this._timeLeft();
        if (left <= 0) break;
        await this._untilPoked(Math.min(next, left));
      }
      for (const s of playing) if (s.insurance === null) s.insurance = 0;
      this.deadline = null;
    }

    if (!isTenOrAce(up)) return false;

    this.phase = 'peek';
    this._changed();
    await this._sleep(PACE.peek);
    const blackjack = isNatural(codes(this.house.cards));
    if (blackjack) this.house.hidden = false;
    let insured = false;
    for (const s of playing) {
      if (!s.insurance) continue;
      insured = true;
      if (blackjack) this._pay(s, s.insurance * 3);
      s.insuranceNet = blackjack ? s.insurance * 2 : -s.insurance;
    }
    this.turn++; // tells every screen that the house has looked, also when it has nothing to show
    this._changed();
    await this._sleep(blackjack ? PACE.blackjack : insured ? PACE.reveal + PACE.noBlackjack : PACE.noBlackjack);
    return blackjack;
  }

  _canInsure(s) {
    return s.infinite || s.bank >= s.bet / 2;
  }

  _takeInsurance(s, yes) {
    const amount = yes ? s.bet / 2 : 0;
    s.insurance = amount;
    s.staked += amount;
    if (!s.infinite) s.bank -= amount;
  }

  async _playing() {
    this.phase = 'play';
    for (let i = 0; i < this.seats.length; i++) {
      const seat = this.seats[i];
      if (!seat.inRound) continue;
      // Splitting adds hands to the end of the list while this loop is running.
      for (let h = 0; h < seat.hands.length; h++) {
        const hand = seat.hands[h];
        if (hand.done) continue;
        this.active = [i, h];
        if (hand.cards.length === 1) {
          this._changed();
          await this._sleep(PACE.beforeTurn);
          await this._dealTo(seat, hand);
          if (valueOf(hand.cards[0].c) === 11) hand.done = true; // split aces get one card each
        }
        while (!hand.done) {
          if (handTotal(codes(hand.cards)).total >= 21) {
            hand.done = true;
            break;
          }
          const move = await this._nextMove(seat, hand);
          await this._apply(seat, hand, move);
        }
        this.active = null;
        this._changed();
        await this._sleep(PACE.afterMove);
      }
    }
    this.active = null;
  }

  async _dealTo(seat, hand) {
    hand.cards.push(this._draw());
    if (handTotal(codes(hand.cards)).total > 21) {
      hand.done = true;
      hand.outcome = 'bust';
      hand.net = -hand.bet;
      // The Tie bet rides on the first hand. Over 21 can't tie with anything, so the house takes it now.
      if (hand === seat.hands[0] && seat.tie > 0) seat.tieNet = this._settleSide(seat, seat.tie, 0);
    }
    this._changed();
    await this._sleep(PACE.afterCard);
  }

  /** The next legal move for a hand: from the person in the seat, or from the CPU. */
  async _nextMove(seat, hand) {
    this.turn++;
    this.asking = true;
    seat.input = null;
    const values = () => codes(hand.cards);
    if (seat.kind === 'human') this._setDeadline(this.options.turnSeconds);
    this._changed();
    try {
      for (;;) {
        if (seat.kind === 'cpu') {
          if (this.deadline) {
            this.deadline = null;
            this._changed();
          }
          const until = this.clock.now() + cpuThinkTime(seat.profile, values(), this.random) * this.speed;
          while (seat.kind === 'cpu' && this.clock.now() < until) {
            await this._untilPoked(until - this.clock.now());
          }
          if (seat.kind !== 'cpu') continue; // the player came back while the CPU was thinking
          // Only public information goes in: own cards, the face-up card, the allowed moves.
          const seen = { cards: values(), up: this.house.cards[1].c, legal: movesFor(seat, hand) };
          return cpuPlay(seat.profile, seen, this.random);
        }
        if (!this.deadline && this.options.turnSeconds > 0) {
          this._setDeadline(this.options.turnSeconds);
          this._changed();
        }
        const move = seat.input;
        seat.input = null;
        if (move && movesFor(seat, hand)[move]) return move;
        const left = this._timeLeft();
        if (left <= 0) return 'stand'; // out of time
        await this._untilPoked(left);
      }
    } finally {
      this.asking = false;
      this.deadline = null;
    }
  }

  async _apply(seat, hand, move) {
    if (move === 'hit') {
      await this._dealTo(seat, hand);
      return;
    }
    if (move === 'double') {
      seat.staked += hand.bet;
      if (!seat.infinite) seat.bank -= hand.bet;
      hand.bet *= 2;
      hand.doubled = true;
      this._changed();
      await this._sleep(PACE.afterMove);
      await this._dealTo(seat, hand);
      hand.done = true;
      return;
    }
    if (move === 'split') {
      seat.staked += hand.bet;
      if (!seat.infinite) seat.bank -= hand.bet;
      const other = this._newHand(hand.bet, true);
      other.cards.push(hand.cards.pop());
      hand.split = true;
      seat.hands.splice(seat.hands.indexOf(hand) + 1, 0, other);
      this._changed();
      await this._sleep(PACE.afterCard);
      await this._dealTo(seat, hand);
      if (valueOf(hand.cards[0].c) === 11) hand.done = true;
      return;
    }
    hand.done = true;
  }

  async _houseTurn() {
    this.phase = 'house';
    this.house.hidden = false;
    this._changed();
    await this._sleep(PACE.reveal);
    const values = () => codes(this.house.cards);
    // The house only needs to draw if some hand is still waiting on its total.
    const live = this.seats.some((s) => s.hands.some(
      (h) => h.outcome !== 'bust' && (h.split || !isNatural(codes(h.cards))),
    ));
    while (live && houseMustDraw(values())) {
      this.house.cards.push(this._draw());
      this._changed();
      await this._sleep(PACE.houseCard);
    }
  }

  async _paying() {
    this.phase = 'result';
    const house = codes(this.house.cards);
    for (const s of this.seats) {
      if (!s.inRound) continue;
      for (const h of s.hands) {
        const { outcome, returned } = settleHand({ ...h, cards: codes(h.cards) }, house);
        h.done = true;
        h.outcome = outcome;
        h.net = returned - h.bet;
        this._pay(s, returned);
      }
      if (s.tie > 0 && s.tieNet === null) {
        // The Tie bet rides on the seat's first hand. (After a bust it is long gone, see _dealTo.)
        s.tieNet = this._settleSide(s, s.tie, s.hands[0].outcome === 'push' ? TIE_PAYS : 0);
      }
      s.net = s.returned - s.staked;
      s.lastNet = s.net;
    }
    this._changed();
    await this._sleep(PACE.result);
  }

  async _clearing() {
    this.phase = 'clear';
    this.house = { cards: [], hidden: true };
    this.shoe.sweep();
    for (const s of this.seats) {
      const { net } = s;
      Object.assign(s, this._freshRound(), { net });
    }
    this._changed();
    await this._sleep(PACE.clear);
  }

  _rebuy(s, amount) {
    s.bank += amount;
    s.buys++;
  }

  // ---------------------------------------------------------------- what people can do

  /** Put chips out (or take them back) while bets are open. */
  placeBets(i, bets) {
    const s = this.seats[i];
    if (this.phase !== 'bet' || !s || s.kind !== 'human' || s.ready) return false;
    const next = sanitizeBets(bets, s.bank, s.infinite, this.options.blazing);
    if (Object.keys(next).every((k) => next[k] === s[k])) return true;
    Object.assign(s, next);
    this._changed();
    return true;
  }

  /** Lock in the bets. With no main bet the seat sits this round out. */
  ready(i, bets) {
    const s = this.seats[i];
    if (this.phase !== 'bet' || !s || s.kind !== 'human' || s.ready) return false;
    if (bets) Object.assign(s, sanitizeBets(bets, s.bank, s.infinite, this.options.blazing));
    if (s.bet < RULES.minBet) s.bet = s.match = s.tie = s.sevens = 0;
    s.ready = true;
    this._changed();
    this._poke();
    return true;
  }

  insure(i, yes) {
    const s = this.seats[i];
    if (this.phase !== 'insurance' || !s || s.kind !== 'human' || !s.inRound || s.insurance !== null) return false;
    this._takeInsurance(s, Boolean(yes) && this._canInsure(s));
    this._changed();
    this._poke();
    return true;
  }

  /** `turn` must be the turn number the player was looking at, so a stray double tap can't act twice. */
  act(i, move, turn) {
    const s = this.seats[i];
    if (!this.asking || !this.active || this.active[0] !== i || !s || s.kind !== 'human') return false;
    if (turn !== this.turn || s.input) return false;
    if (!movesFor(s, s.hands[this.active[1]])[move]) return false;
    s.input = move;
    this._poke();
    return true;
  }

  /** Cut the pile `at` percent from the front, or pass with 0. `turn` works as it does in act(). */
  cut(i, at, turn) {
    const s = this.seats[i];
    if (this.phase !== 'cut' || this.cutting.seat !== i || !s || s.kind !== 'human') return false;
    if (turn !== this.turn || s.input !== null) return false;
    const n = Math.round(Number(at));
    s.input = n > 0 ? Math.max(RULES.cutFrom, Math.min(RULES.cutTo, n)) : 0;
    this._poke();
    return true;
  }

  /** A player who has run out of chips buys in again for the starting amount. */
  buyIn(i) {
    const s = this.seats[i];
    if (this.phase !== 'bet' || !s || s.infinite || s.bank >= RULES.minBet) return false;
    this._rebuy(s, this.options.startBank);
    this._changed();
    return true;
  }

  /**
   * The person in this seat has gone: a CPU carries on with their cards, bets and money. With
   * `standIn` it does so under their name, because they may come back.
   */
  giveToCpu(i, standIn = false) {
    const s = this.seats[i];
    if (!s || s.kind === 'cpu') return;
    s.profile = makeCpu(this.random, this.seats.map((x) => x.name));
    if (!standIn) s.name = s.profile.name;
    s.kind = 'cpu';
    s.input = null;
    s.cpuSince = this.clock.now() + 600 * this.speed;
    this._changed();
    this._poke();
  }

  /** A person sits back down in a seat a CPU was minding. */
  giveToHuman(i, name) {
    const s = this.seats[i];
    if (!s || s.kind === 'human') return;
    s.kind = 'human';
    s.name = name;
    s.profile = null;
    s.input = null;
    this._changed();
    this._poke();
  }

  /** Send everyone a fresh look at the table, for example after a pause. */
  refresh() {
    this._changed();
  }

  // ---------------------------------------------------------------- what everyone can see

  /** Everything visible at the table. The house's face-down card is never included. */
  view() {
    const betting = this.phase === 'bet';
    const v = {
      n: this.version,
      round: this.round,
      phase: this.phase,
      turn: this.turn,
      active: this.active ? this.active.slice() : null,
      legal: null,
      timer: null,
      shoe: this.shoe.remaining, // how many cards are left to deal
      cut: this.cutting ? { ...this.cutting } : null,
      house: this.house.cards.map((x, i) => (i === 0 && this.house.hidden ? [-1, x.u] : [x.c, x.u])),
      seats: this.seats.map((s) => ({
        name: s.name,
        cpu: s.kind === 'cpu',
        infinite: s.infinite,
        cash: betting ? s.bank - s.bet - s.match - s.tie - s.sevens : s.bank,
        bet: s.bet,
        match: s.match,
        tie: s.tie,
        sevens: s.sevens,
        ready: s.ready,
        inRound: s.inRound,
        insurance: s.insurance,
        insuranceNet: s.insuranceNet,
        matchNet: s.matchNet,
        tieNet: s.tieNet,
        sevensNet: s.sevensNet,
        net: s.net,
        buys: s.buys,
        hands: s.hands.map((h) => ({
          cards: h.cards.map((x) => [x.c, x.u]),
          bet: h.bet,
          split: h.split,
          doubled: h.doubled,
          done: h.done,
          outcome: h.outcome,
          net: h.net,
        })),
      })),
    };
    if (this.asking && this.active) {
      const s = this.seats[this.active[0]];
      v.legal = movesFor(s, s.hands[this.active[1]]);
    }
    if (this.deadline) v.timer = { left: Math.max(0, this._timeLeft()), total: this.deadline.total };
    return v;
  }
}
