import { RANKS, SUITS, handTotal, isRed, rankOf, suitOf } from '../core/cards.js';
import { CHIPS, MATCHES, RULES, SEVENS, TIE_PAYS, formatMoney, isSeven, odds, sanitizeBets, shortMoney } from '../core/rules.js';
import { PACE, SPEEDS } from '../core/table.js';
import { button, h, text, toggle, use } from './dom.js';
import { chipsFor } from './art.js';
import { Actor } from './actor.js';
import { drawFelt, ownSpots } from './felt.js';
import { Fire } from './fire.js';
import { MIRROR, SPOTS, atSeat, closeUpBet, closeUpCut, closeUpPlay, computeLayout, openArea, pilePlace, planHands, planHouse, planPeek, planThrown } from './layout.js';
import { PARTY, Party } from './party.js';
import { Pile } from './pile.js';
import { skins } from './skins.js';
import { sound } from './sound.js';
import { StrategyChart } from './chart.js';

const MOVES = [['hit', 'Hit'], ['stand', 'Hold'], ['double', 'Double'], ['split', 'Split']];
const OUTCOME = { win: 'Win', lose: 'Lose', push: 'Push', bust: 'Bust', blackjack: 'Blackjack' };
const SPOT_NAMES = { bet: 'Bet', match: 'Match', tie: 'Tie', sevens: '7s' };
const none = () => ({ bet: 0, match: 0, tie: 0, sevens: 0 });
const betsOf = (s) => ({ bet: s.bet, match: s.match, tie: s.tie, sevens: s.sevens });
const sum = (b) => b.bet + b.match + b.tie + b.sevens;
const signed = (cents, format = formatMoney) => (cents > 0 ? '+' : '') + format(cents);
/** How many characters of money fit side by side on a name plate. */
const PLATE_ROOM = 15;
const faceUp = (cards) => cards.map((c) => c[0]).filter((c) => c >= 0);

/** How long a card takes to reach its place and turn over, in milliseconds. */
const LANDS = 340;
/** How long after three 7s the celebration begins: once everyone has had time to see them. */
const CHEERS = 650;

/** The house's look at its face-down card: when the pair moves on to the mirror, and when the light goes on. */
const PEEK = [430, 870];

const calm = () => Boolean(globalThis.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const point = (x, y) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
/** A place inside an Actor, in table units. */
const units = (x, y) => `translate(calc(${x.toFixed(2)} * var(--k)),calc(${y.toFixed(2)} * var(--k)))`;
const CENTRED = ' translate(-50%,-50%)';

function stackHome(el) {
  el.classList.remove('springs');
  el.style.transform = '';
}

function totalLabel(cards) {
  const { total, soft } = handTotal(faceUp(cards));
  if (soft && total < 21) return `${total - 10}/${total}`;
  return String(total);
}

/**
 * The game screen. It draws whatever the latest table snapshot says, and animates the difference
 * from the one before, so it works the same for a solo game, a host, and a player who joined.
 */
export class TableScreen {
  constructor({ session, seat, options, safe, onMenu, hint, onHintUsed }) {
    this.session = session;
    this.seat = seat;
    this.options = options;
    this.blazing = Boolean(options.blazing); // the 7s side bet is on
    this.spotKeys = Object.keys(SPOT_NAMES).slice(0, this.blazing ? 4 : 3);
    this.safe = safe;
    this.view = null;
    this.cards = new Map();
    this.staged = none();
    this.lastBets = null;
    this.spot = 'bet';
    this.stagedRound = -1;
    this.sentTurn = -1;
    this.sentReady = -1;
    this.sentInsurance = -1;
    this.sentCut = -1;
    this.sentAt = 0;
    this.clock = null;
    this.zoom = null; // what is up close: null, 'bet', 'play' or 'cut'
    this.missing = new Map(); // seats whose player lost the connection: seat -> when the wait ends, or null once a CPU plays for them
    this.paused = false; // the game stands still for one of them
    this.faces = []; // the pictures of the player icons, by seat
    this.speed = SPEEDS[options.speed] || 1;
    this.hint = Boolean(hint);
    this.onHintUsed = onHintUsed || (() => {});

    this.feltEl = h('div', { class: 'felt-art' });
    this.discardEl = h('div', { class: 'discard' }, h('div', { class: 'card-back' }));
    this.shoeEl = h('div', { class: 'shoe' }, h('div', { class: 'shoe-mouth' }, h('div', { class: 'card-back' })), h('div', { class: 'shoe-body' }), h('div', { class: 'shoe-fill' }, h('i', {})));
    this.shoeCount = h('div', { class: 'shoe-count' });
    this.fire = this.blazing ? new Fire([0, 1, 2, 3, 4, 5].filter((i) => i !== seat), SPOTS.sevens.r) : null;
    this.ownFire = this.blazing ? new Fire([seat], SPOTS.sevens.r) : null;
    this.stacksEl = h('div', { class: 'layer at-seats' });
    this.cardsEl = h('div', { class: 'layer cards at-seats' });
    this.labelsEl = h('div', { class: 'layer labels at-seats' });
    this.farFlightsEl = h('div', { class: 'layer flights' });
    this.flightsEl = h('div', { class: 'layer flights' });
    // What comes to the front on this player's own turn: the circles with the chips on them, the
    // player's cards, and the house's cards. Everything else stays behind on the blurred table.
    this.ownStacks = h('div', { class: 'pieces' });
    this.ownTaps = h('div', { class: 'pieces' });
    this.spotsPiece = new Actor('spots', ownSpots(seat, this.blazing), this.ownFire && this.ownFire.el, this.ownStacks, this.ownTaps);
    this.handPiece = new Actor('hand');
    this.housePiece = new Actor('house');
    this.pile = new Pile({ onSound: (name, after, length) => sound.play(name, { after, length }) });
    this.pile.locate = (e) => {
      const own = this.el.getBoundingClientRect();
      return this.pilePiece.fromScreen({ x: e.clientX - own.left, y: e.clientY - own.top, rot: 0 }, 1).x;
    };
    this.pilePiece = new Actor('pile-piece', this.pile.el);
    this.pileStep = ''; // which part of the shuffle is on show
    this.menuButton = button('corner', use('i-menu'), onMenu, { 'aria-label': 'Menu' });
    this.mirrorEl = h('div', { class: 'mirror', 'aria-hidden': 'true' }, h('i', { class: 'glass' }), h('i', { class: 'light' }), h('i', { class: 'echo' }));
    this.peek = null; // the look the house is taking: { round, turn, step }
    this.houseTotal = h('div', { class: 'total house-total' });
    this.houseCount = { el: this.houseTotal };
    this.houseTag = h('div', { class: 'house-tag' }, 'House');
    this.housePiece.el.append(this.houseTag, this.houseTotal);

    this.seats = Array.from({ length: RULES.seats }, (_, i) => this._seat(i));
    this.chart = options.chart ? new StrategyChart() : null;
    this.payCard = this._payCard();
    this.party = new Party();
    this.backEl = h('div', { class: 'far' }, this.feltEl, this.mirrorEl, this.discardEl, this.fire && this.fire.el, this.stacksEl, this.cardsEl, this.shoeEl, this.shoeCount,
      this.labelsEl, this.farFlightsEl);
    this.purse = h('div', { class: 'purse' });
    this.strip = h('div', { class: 'strip' }, h('b', {}), h('span', {}, 'Hold a bet and slide it down to clear it'));
    this.el = h('div', { class: 'table' }, this.backEl, h('div', { class: 'near' }, this.housePiece.el, this.spotsPiece.el, this.handPiece.el, this.pilePiece.el),
      this.payCard, this.purse, this.strip, this.flightsEl, this.menuButton, this.chart && this.chart.el, this.party.el);
    this.rail = this._rail();
    this.ticker = setInterval(() => this._tick(), 200);
  }

  destroy() {
    clearInterval(this.ticker);
    this._endPeek();
    if (this.fire) { this.fire.stop(); this.ownFire.stop(); }
    this.pile.hide();
    this._endParty();
    skins.rest(false);
  }

  // ---------------------------------------------------------------- building

  _seat(i) {
    const name = h('span', { class: 'who' });
    const tag = h('span', { class: 'tag' });
    const cash = h('span', { class: 'cash' });
    const net = h('span', { class: 'net' });
    const bar = h('i', { class: 'bar' });
    const face = h('img', { class: 'face-pic', alt: '', draggable: 'false' });
    const plate = h('div', { class: 'plate' + (i === this.seat ? ' me' : '') }, h('div', { class: 'plate-in' },
      h('div', { class: 'line' }, name, tag), h('div', { class: 'line' }, cash, net), bar), face);
    const beacon = h('div', { class: 'beacon' });
    const spots = {};
    for (const key of this.spotKeys) {
      const stack = h('div', { class: `stack ${key}` });
      (i === this.seat ? this.ownStacks : this.stacksEl).append(stack);
      spots[key] = { el: stack, shown: '' };
    }
    const taps = {};
    if (i === this.seat) {
      for (const key of this.spotKeys) {
        const tap = button(`spot-tap ${key}`, '', () => { if (!tap.slid) this._tapSpot(key); }, { 'aria-label': `Bet on ${key === 'bet' ? 'your hand' : key === 'sevens' ? '7s' : key}` });
        tap.style.transform = units(SPOTS[key].dx, SPOTS[key].dy) + CENTRED;
        this._slidable(tap, key);
        taps[key] = tap;
        this.ownTaps.append(tap);
      }
    }
    this.labelsEl.append(beacon, plate);
    return { i, name, tag, cash, net, bar, plate, face, beacon, spots, taps, hands: [], cashShown: null };
  }

  _rail() {
    const chips = CHIPS.map((v) => {
      const b = button('chip', use(`chip-${v}`, 'chip-art'), (e) => this._tapChip(v, e.currentTarget), { 'aria-label': `Add ${formatMoney(v)}` });
      b.value = v;
      return b;
    });
    this.chipButtons = chips;
    // The circles themselves are the buttons for the other bets; the 7s bet also gets a prompt.
    this.sevensAmount = h('b', {}, '$0');
    this.sevensButton = button('pick sevens', null, () => this._pickSpot('sevens'));
    this.sevensButton.append(h('span', {}, use('i-flame'), SPOT_NAMES.sevens), this.sevensAmount);
    this.clearButton = button('plain', 'Clear', () => this._clearOrRepeat());
    this.dealLabel = h('span', {}, 'Deal');
    this.dealClock = h('small', {});
    this.dealButton = button('deal', null, () => this._deal());
    this.dealButton.append(this.dealLabel, this.dealClock);

    this.moveButtons = {};
    const moves = MOVES.map(([key, label]) => {
      const b = button(`plaque ${key}`, label, () => this._move(key));
      this.moveButtons[key] = b;
      return b;
    });
    this.turnClock = h('div', { class: 'turn-clock' });

    this.insureText = h('div', { class: 'say' });
    this.sayMain = h('strong', {});
    this.saySub = h('span', {});

    this.holdMain = h('strong', {});
    this.holdSub = h('span', {});
    // Only the host can decide that everyone has waited long enough; whoever dropped out can leave.
    this.holdButton = button('plaque pass', '', () => { const act = this.missing.has(this.seat) ? this.onLeave : this.onHold; if (act) act(); });
    this.modes = {
      bet: h('div', { class: `mode bet${this.blazing ? ' blazing' : ''}` },
        this.blazing ? this.sevensButton : null,
        h('div', { class: 'chips' }, chips), this.clearButton),
      play: h('div', { class: 'mode play' }, moves),
      insure: h('div', { class: 'mode insure' }, this.insureText,
        button('plaque hit', 'Take it', () => this._insure(true)), button('plaque stand', 'No thanks', () => this._insure(false))),
      cut: h('div', { class: 'mode insure' }, h('div', { class: 'say' }, h('strong', {}, 'Your turn to cut'), h('span', {}, 'Slide the yellow card, then tap Cut')),
        button('plaque split cut-it', 'Cut', () => this._cut(this.pile.at)), button('plaque pass', 'Pass', () => this._cut(0))),
      broke: h('div', { class: 'mode insure' }, h('div', { class: 'say' }, h('strong', {}, 'You\u2019re out of chips')),
        button('plaque split', `Buy in for ${formatMoney(this.options.startBank)}`, () => this.session.buyIn())),
      hold: h('div', { class: 'mode insure hold' }, h('i', { class: 'signal' }), h('div', { class: 'say' }, this.holdMain, this.holdSub), this.holdButton),
      say: h('div', { class: 'mode say' }, this.sayMain, this.saySub),
    };
    this.chartButton = this.chart
      ? button('chart-toggle', 'Strategy chart', () => this.toggleChart(), { 'aria-expanded': 'false' })
      : null;
    this.right = h('div', { class: 'right' }, this.turnClock, this.dealButton);
    return h('div', { class: 'rail table-rail' }, h('div', { class: 'left' }, this.chartButton),
      h('div', { class: 'centre' }, Object.values(this.modes)), this.right);
  }

  /** Everything the side bets can pay, beside the circles while chips are going on them. */
  _payCard() {
    const line = (name, pays) => h('div', {}, h('dt', {}, name), h('dd', {}, odds(pays)));
    const part = (key, name, words, columns) => h('section', { class: key },
      h('h4', {}, key === 'sevens' ? use('i-flame') : null, name, h('span', {}, words)),
      h('div', { class: 'lines' }, columns.map((list) => h('dl', {}, list))));
    this.payParts = {
      sevens: this.blazing ? part('sevens', SPOT_NAMES.sevens, 'Your first two cards, and the house\u2019s', [SEVENS.slice(0, 3), SEVENS.slice(3)].map((half) => half.map((x) => line(x.name, x.pays)))) : null,
      match: part('match', SPOT_NAMES.match, 'Your first two against the house\u2019s', [[MATCHES[0], MATCHES[1], MATCHES[3]], [MATCHES[2], MATCHES[4]]].map((half) => half.map((x) => line(x.name, x.pays)))),
      tie: part('tie', SPOT_NAMES.tie, 'You finish level with the house', [[line('Any tie', TIE_PAYS)]]),
    };
    return h('div', { class: 'pay-card' }, Object.values(this.payParts));
  }

  // ---------------------------------------------------------------- layout

  resize(width, height, safe) {
    this.safe = safe || this.safe;
    this.layout = computeLayout(width, height, this.safe);
    const l = this.layout;
    this.el.style.setProperty('--k', `${l.k}px`);
    this.el.style.setProperty('--sk', `${l.sk}px`);
    this.el.style.setProperty('--pk', `${l.pk}px`);
    this.feltEl.replaceChildren(drawFelt(l, 'table', this.blazing, this.seat));
    const put = (el, x, y, extra) => { el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) ${extra || ''}`; };
    this.put = put;
    put(this.shoeEl, l.shoe.x, l.shoe.y, `rotate(${l.shoe.rot}deg)`);
    this.mirrorEl.style.setProperty('--k', `${l.k}px`);
    put(this.mirrorEl, l.house.x + MIRROR.x * l.k, l.house.y);
    put(this.shoeCount, l.shoe.x, l.shoe.y + 43 * l.k);
    put(this.discardEl, l.discard.x, l.discard.y, `rotate(${l.discard.rot}deg)`);
    this.menuButton.style.left = `${l.safe.l + 8 * l.u}px`;
    this.menuButton.style.top = `${l.safe.t + 8 * l.u}px`;
    for (const seat of this.seats) {
      const s = l.seats[seat.i];
      put(seat.plate, s.plateX, s.plateY, `rotate(${s.rot.toFixed(2)}deg)`);
      const lamp = atSeat(l, seat.i, 0, -34);
      put(seat.beacon, lamp.x, lamp.y, `rotate(${s.rot.toFixed(2)}deg)`);
      for (const key of this.spotKeys) seat.spots[key].shown = '';
      if (this.fire && seat.i !== this.seat) {
        const p = atSeat(l, seat.i, SPOTS.sevens.dx, SPOTS.sevens.dy);
        this.fire.place(seat.i, p.x, p.y, l.sk);
      }
    }
    if (this.ownFire) this.ownFire.placeOn(this.seat, SPOTS.sevens.dx, SPOTS.sevens.dy, 2.8 * l.u);
    if (this.chart) this.chart.place(l, this.seat < RULES.seats / 2 ? 'left' : 'right');
    if (!this.view) this._aim(null, true);
    if (this.view) this._draw(this.view, this.view, true);
  }

  // ---------------------------------------------------------------- drawing a snapshot

  update(view) {
    const before = this.view;
    this.view = view;
    if (view.phase === 'bet' && this.stagedRound !== view.round) {
      this.stagedRound = view.round;
      const me = view.seats[this.seat];
      this.staged = betsOf(me);
      this.spot = 'bet';
    }
    this.clock = view.timer ? { left: view.timer.left, from: performance.now(), total: view.timer.total } : null;
    if (this.layout) this._draw(view, before, false);
  }

  /** What is left on the clock, or null without one. It stands still along with the game. */
  _timeLeft() {
    const { clock } = this;
    if (!clock) return null;
    return Math.max(0, clock.left - (this.paused ? 0 : performance.now() - clock.from));
  }

  // ---------------------------------------------------------------- someone lost the connection

  /**
   * Who is missing from the table, as in HostSession.awayState(). While `paused` everything waits:
   * no buttons, no clock, and a light on the seat of whoever dropped out.
   */
  away({ paused, seats }) {
    const left = this._timeLeft();
    const was = this.paused;
    this.paused = Boolean(paused);
    if (this.clock) this.clock = { ...this.clock, left, from: performance.now() };
    const now = performance.now();
    this.missing = new Map(seats.filter((x) => x.seat >= 0 && x.seat < RULES.seats).map((x) => [x.seat, x.left < 0 ? null : now + x.left]));
    if (this.paused && !was) sound.play('whoosh', { gain: 0.8 });
    toggle(this.el, 'paused', this.paused);
    if (this.view && this.layout) this._draw(this.view, this.view, false);
  }

  /** The words while the game waits: who for, how long still, and what happens after that. */
  _drawHold() {
    const { view } = this;
    const now = performance.now();
    const waiting = [...this.missing].filter(([, until]) => until !== null);
    if (!view || !waiting.length) return;
    const secs = Math.max(0, Math.ceil((Math.max(...waiting.map(([, until]) => until)) - now) / 1000));
    const own = this.missing.has(this.seat);
    const names = waiting.map(([seat]) => view.seats[seat].name);
    const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
    text(this.holdMain, own ? 'Connection lost' : `Waiting for ${who}`);
    if (own) text(this.holdSub, secs ? `Getting you back. The game waits ${secs}s for you` : 'Still trying. A CPU plays for you meanwhile');
    else text(this.holdSub, `Lost connection. ${names.length > 1 ? 'CPUs take over' : 'A CPU takes over'} in ${secs}s`);
    text(this.holdButton, own ? 'Leave' : 'Don\u2019t wait');
    toggle(this.holdButton, 'gone', !(own ? this.onLeave : this.onHold));
    for (const [seat, until] of waiting) text(this.seats[seat].tag, until > now ? `${Math.ceil((until - now) / 1000)}s` : '');
  }

  /** The player icons, as pictures by seat; null where there is none. */
  showFaces(urls) {
    this.faces = urls;
    this.seats.forEach((seat, i) => {
      const url = urls[i] || '';
      if ((seat.url || '') === url) return;
      seat.url = url;
      if (url) seat.face.src = url; else seat.face.removeAttribute('src');
      toggle(seat.plate, 'faced', Boolean(url));
    });
    if (this.view && this.layout) this._drawSeats(this.view, null);
  }

  _draw(view, before, still) {
    this._aim(this._wantsCloseUp(view), still);
    this._drawPile(view, before, still);
    this._drawPeek(view, before, still);
    this._drawCards(view, still);
    this._drawChips(view, before, still);
    if (this.fire) this._drawFire(view, before, still);
    this._drawSeats(view, before);
    this._drawRail(view);
    if (!still && before && before !== view && before.round === view.round) this._hearHands(view, before);
    if (this.chart) this._drawChart(view);
    skins.wake();
    this._tick();
  }

  /** What should be up close right now? Only ever this player's own bets and hands. */
  _wantsCloseUp(view) {
    const me = view.seats[this.seat];
    if (me.cpu || this.paused) return null; // while waiting for someone, everyone gets to see who
    if (view.phase === 'bet') return !me.ready && !this._sentReady(view) && !this._broke(me) ? 'bet' : null;
    if (view.phase === 'cut') return this._mayCut(view) ? 'cut' : null;
    if (view.phase === 'insurance') return me.inRound && me.insurance === null && this.sentInsurance !== view.round ? 'play' : null;
    if (view.phase !== 'play') return null;
    if (view.active) return view.active[0] === this.seat ? 'play' : null;
    // Between two hands of a split pair nobody is active for a moment. Stay.
    return this.zoom === 'play' && me.hands.some((x) => !x.done) ? 'play' : null;
  }

  /** Is this player being asked to cut the cards, and hasn't answered yet? */
  _mayCut(view) {
    const sent = this.sentCut === view.turn && performance.now() - this.sentAt < 4000;
    return view.phase === 'cut' && view.cut.seat === this.seat && !view.seats[this.seat].cpu && !sent && !this.paused;
  }

  /** Bring the pieces for this moment to the front of the screen, or put them back where they belong. */
  _aim(zoom, still, view = this.view) {
    const l = this.layout;
    const s = l.seats[this.seat];
    const home = { x: s.x, y: s.y, rot: s.rot, k: l.sk };
    const area = openArea(l, this.chart && this.chart.open ? this.chart.box : null);
    const near = zoom === 'cut' ? closeUpCut(l, area) : zoom === 'bet' ? closeUpBet(l, area, this.blazing) : zoom === 'play' ? closeUpPlay(l, area, this.blazing, view.seats[this.seat].hands.map((x) => x.cards)) : {};
    const glide = !still;
    this.spotsPiece.move(near.spots || home, glide);
    this.handPiece.move(near.hand || home, glide);
    this.housePiece.move(near.house || { x: l.house.x, y: l.house.y, rot: 0, k: l.k }, glide);
    this.pilePiece.move(near.pile || pilePlace(l), glide);
    this.handWidth = near.seatW || l.seatWidth;

    toggle(this.payCard, 'on', Boolean(near.card));
    if (near.card) {
      Object.assign(this.payCard.style, { left: `${near.card.x.toFixed(1)}px`, top: `${near.card.y.toFixed(1)}px` });
      this.payCard.style.setProperty('--k', `${near.card.k}px`);
    }
    toggle(this.payCard, 'one', Boolean(near.card && near.card.one));
    toggle(this.strip, 'on', zoom === 'bet');
    if (near.strip) Object.assign(this.strip.style, { left: `${area.cx.toFixed(1)}px`, top: `${near.strip.toFixed(1)}px` });
    toggle(this.purse, 'on', zoom === 'play' && area.wide);
    this.purse.style.right = `${l.safe.r + 16 * l.u}px`;
    this.purse.style.top = `${l.safe.t + 12 * l.u}px`;
    if (zoom === this.zoom) return;
    this.zoom = zoom;
    toggle(this.el, 'close-up', Boolean(zoom));
    toggle(this.rail, 'close-up', Boolean(zoom));
    if (this.fire) this.fire.rest(Boolean(zoom)); // no point in moving flames behind the blur
    skins.rest(Boolean(zoom));
    skins.hold(520); // the change itself has to be smooth
    if (!still) sound.play('whoosh', { gain: zoom ? 1 : 0.7 });
    if (zoom) this._endParty(); // the game goes on
  }

  /** The shuffle, the cut, and what is left in the shoe. */
  _drawPile(view, before, still) {
    const l = this.layout;
    const { cut } = view;
    const away = Boolean(cut) && view.shoe === RULES.cards; // the pile is out on the felt
    const onTable = view.house.length + view.seats.reduce((a, s) => a + s.hands.reduce((b, x) => b + x.cards.length, 0), 0);
    toggle(this.el, 'cutting', Boolean(cut));
    toggle(this.shoeEl, 'empty', away);
    this.shoeEl.lastChild.firstChild.style.transform = `scaleX(${away ? 0 : (view.shoe / RULES.cards).toFixed(3)})`;
    toggle(this.discardEl, 'on', RULES.cards - view.shoe - onTable > 0 && !away);
    const last = view.shoe <= RULES.cutCard;
    text(this.shoeCount, last ? 'Shuffle next' : `${view.shoe} cards left`);
    toggle(this.shoeCount, 'low', last);
    toggle(this.shoeCount, 'on', !away && view.phase !== 'idle');
    if (!cut) {
      if (this.pileStep) { this.pileStep = ''; this.pile.hide(); }
      if (last && before && !before.cut && before.shoe > RULES.cutCard && this.onNotice) this.onNotice('The yellow card is out. The house shuffles after this round.');
      return;
    }
    const size = l.k / this.pilePiece.at.k;
    const spot = (p) => ({ ...this.pilePiece.fromScreen({ ...p, rot: p.rot }, l.k), scale: size });
    const mine = this._mayCut(view);
    const step = view.phase === 'cut' ? `cut${view.turn}${mine}` : view.phase;
    if (step !== this.pileStep) {
      this.pileStep = step;
      if (view.phase === 'shuffle') this.pile.shuffle(PACE.shuffle * this.speed, { left: spot(l.discard), right: spot(l.shoe) });
      else if (view.phase === 'cutting') this.pile.cut(cut.at, PACE.cutting * this.speed, { ...spot(l.shoe), scale: size * 0.36 });
      else if (mine || cut.seat !== this.seat) this.pile.offer(mine);
      else this.pile.release(); // answered; the host is about to say what happens
    } else if (still && view.phase === 'cutting') {
      this.pile.to = { ...spot(l.shoe), scale: size * 0.36 }; // the screen was turned or resized
    }
    // The first card after a cut is burned: straight from the shoe to the discards, face down.
    if (!still && view.phase === 'cutting' && before && before.shoe === RULES.cards && view.shoe < RULES.cards) this._burn();
  }

  _burn() {
    const l = this.layout;
    sound.play('card');
    if (!Element.prototype.animate || document.hidden) return;
    const el = this._newCard();
    el.style.setProperty('--k', `${l.k}px`);
    this.farFlightsEl.append(el);
    const at = (p, scale) => `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%) rotate(${p.rot}deg) scale(${scale})`;
    el.style.transform = at(l.discard, 0.8); // where it ends up, for the moment after the animation
    const anim = el.animate([{ transform: at({ x: l.shoe.x - 14 * l.u, y: l.shoe.y + 6 * l.u, rot: l.shoe.rot - 90 }, 0.86) }, { transform: at(l.discard, 0.8) }], { duration: 460, easing: 'cubic-bezier(.22,.68,.28,1)' });
    anim.onfinish = anim.oncancel = () => el.remove();
    setTimeout(() => el.remove(), 900);
  }

  /**
   * With an ace or a ten the house looks for a blackjack before anyone plays: the face-up card slides
   * over the other one, both slide onto the mirror, and the light goes on.
   */
  _drawPeek(view, before, still) {
    const looking = view.phase === 'peek' && view.house.length === 2 && view.house[0][0] < 0;
    if (!looking) {
      this._endPeek();
    } else if (!this.peek || this.peek.round !== view.round) {
      this._endPeek();
      const peek = { round: view.round, turn: view.turn, step: 1, timers: [] };
      this.peek = peek;
      if (still || !before || document.hidden) {
        peek.step = 3;
      } else {
        sound.play('card', { gain: 0.8 });
        const at = (ms, step) => peek.timers.push(setTimeout(() => {
          if (this.peek !== peek || !this.layout) return;
          peek.step = step;
          if (step === 2) sound.play('card', { gain: 0.7 });
          else sound.play('cut-down', { gain: 0.35 });
          this._lightMirror(this.view);
          this._drawCards(this.view, false);
        }, ms * this.speed));
        PEEK.forEach((ms, i) => at(ms, i + 2));
      }
    } else if (this.peek.turn !== view.turn && this.peek.step) {
      // It has seen enough, and it isn't a blackjack: the cards go back where they were.
      for (const t of this.peek.timers) clearTimeout(t);
      this.peek.step = 0;
      if (!still) sound.play('card', { gain: 0.6 });
    }
    this._lightMirror(view);
  }

  _endPeek() {
    if (this.peek) for (const t of this.peek.timers) clearTimeout(t);
    this.peek = null;
  }

  _lightMirror(view) {
    const caught = view.phase === 'peek' && this._thrown(view);
    toggle(this.mirrorEl, 'lit', caught || Boolean(this.peek && this.peek.step === 3));
    toggle(this.mirrorEl, 'caught', caught);
  }

  /** The house only ever has a blackjack after a look in the mirror, and then it tosses the cards down. */
  _thrown(view) {
    const up = faceUp(view.house);
    return view.house.length === 2 && up.length === 2 && handTotal(up).total === 21;
  }

  /** One card of the house's blackjack, spinning through the air. */
  _toss(el, i) {
    if (!Element.prototype.animate || document.hidden || calm()) return;
    const turns = i ? 190 : -260;
    el.querySelector('.inner').animate([
      { transform: `rotate(${turns}deg) scale(1)` },
      { transform: `rotate(${turns * 0.34}deg) scale(1.34)`, offset: 0.42 },
      { transform: 'rotate(0deg) scale(1)' },
    ], { duration: 560 + i * 90, easing: 'cubic-bezier(.25,.6,.35,1)' });
  }

  _drawCards(view, still) {
    const l = this.layout;
    const wanted = new Map();
    let z = 1;
    // `home` is the piece a card belongs to; without one it lies on the table itself.
    const want = (card, at, home, extra) => wanted.set(`${view.round}:${card[1]}`, { c: card[0], ...at, home, z: z++, ...extra });

    const thrown = this._thrown(view);
    const toss = thrown && !still && this.tossed !== view.round && this.cards.size > 0;
    if (thrown) this.tossed = view.round;
    const house = thrown ? planThrown() : this.peek && this.peek.step ? planPeek(this.peek.step) : planHouse(view.house.length);
    view.house.forEach((card, i) => want(card, { rot: 0, ...house.cards[i] }, this.housePiece, { thrown, toss }));
    if (toss) {
      sound.play('whoosh');
      sound.play('card', { after: 400 });
      sound.play('card', { after: 520 });
    }
    // True while a card of this hand is still on its way from the shoe, or turning over.
    const moving = (cards) => !still && cards.some((c) => {
      const node = this.cards.get(`${view.round}:${c[1]}`);
      return !node || node.face !== c[0];
    });
    const up = faceUp(view.house);
    if (up.length) {
      this._count(this.houseCount, view.house, moving(view.house));
      this.houseTotal.style.transform = units(house.side + 12, 0) + CENTRED;
    }
    toggle(this.houseTotal, 'on', up.length > 0);
    this.houseTag.style.transform = units(-house.side - 14, 0) + CENTRED;

    view.seats.forEach((s, i) => {
      const seat = this.seats[i];
      const own = i === this.seat ? this.handPiece : null;
      const placed = planHands(s.hands.map((x) => x.cards), own ? this.handWidth : l.seatWidth);
      const on = (p) => (own ? { ...p, rot: 0 } : { ...p, ...atSeat(l, i, p.x, p.y) });
      const stick = (el, p, rot) => {
        if (own) el.style.transform = units(p.x, p.y) + CENTRED;
        else { const q = atSeat(l, i, p.x, p.y); this.put(el, q.x, q.y, rot ? `rotate(${q.rot.toFixed(2)}deg)` : ''); }
      };
      const mine = view.active && view.active[0] === i;
      s.hands.forEach((hand, n) => {
        const active = mine && view.active[1] === n;
        const waiting = s.hands.length > 1 && mine && !active;
        hand.cards.forEach((card, c) => want(card, on(placed[n].cards[c]), own, { dim: waiting }));
        if (!seat.hands[n]) {
          const total = h('div', { class: 'total' });
          const result = h('div', { class: 'result' });
          (own ? own.el : this.labelsEl).append(total, result);
          seat.hands[n] = { total, result, count: { el: total } };
        }
        const { total, result, count } = seat.hands[n];
        const cards = faceUp(hand.cards);
        if (cards.length) this._count(count, hand.cards, moving(hand.cards));
        toggle(total, 'on', cards.length > 1 || (cards.length === 1 && s.hands.length > 1));
        toggle(total, 'active', active);
        stick(total, placed[n].top);
        const natural = !hand.split && cards.length === 2 && handTotal(cards).total === 21;
        const word = hand.outcome ? OUTCOME[hand.outcome] : natural && view.phase !== 'deal' ? OUTCOME.blackjack : '';
        toggle(result, 'on', word !== '');
        if (word) {
          text(result, word);
          result.className = `result on ${hand.outcome || 'blackjack'}${placed[n].scale < 0.85 ? ' small' : ''}`;
        }
        stick(result, placed[n].middle, true);
      });
      for (let n = s.hands.length; n < seat.hands.length; n++) {
        toggle(seat.hands[n].total, 'on', false);
        toggle(seat.hands[n].result, 'on', false);
      }
    });

    const pose = (p, home) => `${home ? units(p.x, p.y) : point(p.x, p.y)} translate(-50%,-50%) rotate(${p.rot.toFixed(2)}deg) scale(${p.scale.toFixed(4)})`;
    // A place on the table that isn't at a seat, such as the shoe, for a card that lives in `home`.
    const spot = (p, scale, home) => (home ? pose(home.fromScreen(p, scale * l.k), home) : pose({ ...p, scale: (scale * l.k) / l.sk }));
    toggle(this.el, 'still-cards', still);
    // Gone from the table: slide over to the discard tray.
    let swept = 0;
    for (const [key, node] of this.cards) {
      if (wanted.has(key)) continue;
      this.cards.delete(key);
      if (still) { node.el.remove(); continue; }
      if (swept++ < 3) sound.play('card', { after: swept * 90, gain: 0.6 }); // gathered up in one go
      node.el.classList.remove('up', 'dim');
      node.el.style.setProperty('--late', '0ms');
      node.el.style.transform = spot(l.discard, 0.8, node.home);
      setTimeout(() => node.el.remove(), 480);
    }
    let fresh = 0;
    let turned = false;
    for (const [key, w] of wanted) {
      let node = this.cards.get(key);
      if (!node) {
        node = { el: this._newCard(), face: -2, home: w.home };
        skins.dress(node.el, { near: Boolean(w.home) });
        node.el.style.transform = spot({ x: l.shoe.x - 14 * l.u, y: l.shoe.y + 6 * l.u, rot: l.shoe.rot - 90 }, 0.86, w.home);
        (w.home ? w.home.el : this.cardsEl).append(node.el);
        this.cards.set(key, node);
        if (!still) void node.el.offsetWidth; // start the slide from the shoe
        node.el.style.setProperty('--late', still ? '0ms' : `${fresh * 110}ms`);
        if (!still) sound.play('card', { after: 90 + fresh * 110, gain: w.home ? 1 : 0.8 });
        fresh++;
      } else {
        node.el.style.setProperty('--late', '0ms');
      }
      if (w.c !== node.face) {
        if (node.face === -1) turned = true;
        node.face = w.c;
        if (w.c >= 0) this._printFace(node.el, w.c);
      }
      toggle(node.el, 'up', w.c >= 0);
      toggle(node.el, 'dim', w.dim);
      toggle(node.el, 'thrown', w.thrown);
      if (w.toss) this._toss(node.el, w.z - 1);
      node.el.style.zIndex = w.z;
      node.el.style.transform = pose(w, w.home);
    }
    if (turned && !still) sound.play('card-turn', { after: 60 });
  }

  /** A hand's number changes once its new card has landed, not while it is still in the air. */
  _count(count, cards, moving) {
    const words = totalLabel(cards);
    const bust = handTotal(faceUp(cards)).total > 21;
    if (count.words === words) return;
    count.words = words;
    clearTimeout(count.timer);
    const write = () => { text(count.el, words); toggle(count.el, 'bust', bust); };
    if (moving && count.el.classList.contains('on')) count.timer = setTimeout(write, LANDS);
    else write();
  }

  _newCard() {
    return h('div', { class: 'card' }, h('div', { class: 'inner' }, h('div', { class: 'face' }), h('div', { class: 'card-back' })));
  }

  _printFace(el, c) {
    const face = el.querySelector('.face');
    const suit = `s-${SUITS[suitOf(c)]}`;
    toggle(face, 'red', isRed(c));
    const skin = face.querySelector('.skin'); // the moving part of the card style stays
    face.replaceChildren(
      ...(skin ? [skin] : []),
      h('div', { class: 'corner-mark' + (RANKS[rankOf(c)] === '10' ? ' ten' : '') }, h('b', {}, RANKS[rankOf(c)]), use(suit, 'pip')),
      use(suit, 'big-pip'),
    );
  }

  // ---------------------------------------------------------------- chips

  _stakes(view, i) {
    const s = view.seats[i];
    if (view.phase === 'bet') {
      const b = i === this.seat && !s.ready && !this._sentReady(view) ? this.staged : s;
      return { ...betsOf(b), bet: [b.bet] };
    }
    return {
      bet: s.hands.length ? s.hands.map((x) => (x.outcome === null ? x.bet : 0)) : [0],
      match: s.inRound && s.matchNet === null ? s.match : 0,
      tie: s.inRound && s.tieNet === null ? s.tie : 0,
      sevens: s.inRound && s.sevensNet === null ? s.sevens : 0,
    };
  }

  _drawChips(view, before, still) {
    const l = this.layout;
    const same = before && before.round === view.round;
    // Many chips move at once when a round is settled; one or two sounds are enough for all of them.
    const heard = {};
    const hear = (name, after, gain) => { if (!heard[name + after] || heard[name + after][2] < gain) heard[name + after] = [name, after, gain]; };
    view.seats.forEach((s, i) => {
      const seat = this.seats[i];
      const now = this._stakes(view, i);
      for (const key of this.spotKeys) {
        const amounts = key === 'bet' ? now.bet : [now[key]];
        const spot = seat.spots[key];
        const shown = amounts.join('+');
        if (spot.shown === shown) continue;
        spot.shown = shown;
        this._stack(spot.el, i, key, amounts);
      }
      if (still || !same || !before) return;
      const was = before.seats[i];
      const plate = { x: l.seats[i].plateX, y: l.seats[i].plateY };
      const tray = { x: l.tray.x, y: l.tray.y };
      const place = (key) => this._spotPlace(i, key);
      const near = i === this.seat ? 1 : 0.55; // the other players are further away
      // CPU and remote players put their chips out.
      if (view.phase === 'bet' && i !== this.seat) {
        for (const key of this.spotKeys) {
          if (s[key] <= was[key]) continue;
          this._fly(s[key] - was[key], plate, place(key), { far: true });
          hear(key === 'sevens' ? 'flames' : 'chip', 440, near);
        }
      }
      // Doubling or splitting adds a matching bet.
      const staked = (x) => x.hands.reduce((a, hand) => a + hand.bet, 0);
      if (view.phase === 'play' && was.hands.length && staked(s) > staked(was)) hear('chips', 380, near);
      if (view.phase === 'play' && was.hands.length && staked(s) > staked(was)) this._fly(staked(s) - staked(was), plate, place('bet'), { k: this._chipScale(i) });
      // Money moving when bets are decided.
      const settle = (key, net, stake) => {
        const spot = place(key);
        hear(net > 0 ? 'chips' : 'chip', net > 0 ? 260 : 380, near * (net > 0 ? 1 : 0.7));
        if (net < 0) { this._fly(stake, spot, tray); return; }
        this._fly(stake, spot, plate, { delay: net > 0 ? 620 : 0 });
        if (net > 0) { this._fly(net, tray, spot); this._fly(net, spot, plate, { delay: 620 }); }
      };
      for (const key of ['match', 'tie', 'sevens']) {
        const net = s[`${key}Net`];
        if (was[`${key}Net`] !== null || net === null) continue;
        if (key === 'tie' && view.phase === 'play') {
          // Over 21, so there is nothing left to tie with: these chips go along with the hand's own.
          hear('chip', LANDS + 470, near * 0.7);
          this._fly(s.tie, place(key), tray, { delay: LANDS + 90, waits: true, size: this._chipSize(key, 1), tag: 11, k: this._chipScale(i) });
          continue;
        }
        settle(key, net, s[key]);
        this._pop(place(key), net, key === 'sevens' ? 45 : 24); // clear of the flames
        if (net > 0 && i === this.seat && net < s[key] * SEVENS[2].pays) hear('win', 300, 0.85); // three 7s get a party of their own
      }
      s.hands.forEach((hand, n) => {
        const old = was.hands[n];
        if (!old || old.outcome !== null || hand.outcome === null) return;
        // Going over 21 is known the moment the card is dealt; the chips wait for it to land.
        if (hand.outcome === 'bust' && view.phase === 'play') hear('chip', LANDS + 380, near * 0.7);
        if (hand.outcome === 'bust' && view.phase === 'play') this._fly(hand.bet, this._betPlace(i, n, s.hands.length), tray, { delay: LANDS, waits: true, size: this._chipSize('bet', s.hands.length), tag: s.hands.length === 1 ? 13 : 0, k: this._chipScale(i) });
        else settle('bet', hand.net, hand.bet);
      });
    });
    for (const [name, after, gain] of Object.values(heard)) sound.play(name, { after, gain });
  }

  /** Where the chips of one hand sit; after a split there are several stacks side by side. */
  _betPlace(i, n, hands) {
    return this._onScreen(i, this._betShift(n, hands), SPOTS.bet.dy);
  }

  _betShift(n, hands) {
    return SPOTS.bet.dx + (n - (hands - 1) / 2) * (hands === 2 ? 25 : 17);
  }

  /** A point near seat `i`'s circles, wherever those are at the moment. */
  _onScreen(i, dx, dy) {
    return i === this.seat ? this.spotsPiece.toScreen(dx, dy) : atSeat(this.layout, i, dx, dy);
  }

  _chipScale(i) {
    return i === this.seat ? this.spotsPiece.at.k : this.layout.sk;
  }

  _spotPlace(i, key) {
    return this._onScreen(i, SPOTS[key].dx, SPOTS[key].dy);
  }

  /** Flames around every 7s bet. They climb with each 7 dealt, and leap when the bet wins. */
  _drawFire(view, before, still) {
    view.seats.forEach((s, i) => {
      const was = before && before.round === view.round ? before.seats[i] : null;
      if (!still && was && was.sevensNet === null && s.sevensNet > 0) {
        const big = s.sevensNet > s.sevens * SEVENS[0].pays;
        this._ring(i).flare(i, big ? 2.4 : 1.8, big ? 1900 : 700);
        const line = this._sevensLine(s);
        if (line && SEVENS.indexOf(line) > 1) this._celebrate(i, line, s);
        if (big && line && i !== this.seat && this.onNotice) this.onNotice(`${s.name}: ${line.name.toLowerCase()}, ${signed(s.sevensNet)}`);
      }
      const dealt = view.phase === 'deal' && s.hands.length ? s.hands[0].cards.filter((c) => isSeven(c[0])).length : 0;
      this._ring(i).set(i, this._stakes(view, i).sevens > 0 ? 1 + dealt * 0.45 : 0);
    });
  }

  /** Three 7s! For this player the winnings count up; for anyone else at the table it's confetti and a cheer. */
  _celebrate(i, line, s) {
    const own = i === this.seat;
    if (!own && (this.partyTimer || this.party.on)) return; // one party at a time, and this player's own comes first
    this._endParty();
    this.partyTimer = setTimeout(() => {
      this.partyTimer = null;
      if (!this.layout || this.zoom || document.hidden) return;
      const l = this.layout;
      this.party.start({
        width: l.width, height: l.height, u: l.u, from: this._spotPlace(i, 'sevens'), title: line.name, cents: own ? s.sevensNet : 0, grand: line === SEVENS[SEVENS.length - 1],
      });
      sound.play('cheer', { gain: own ? 1 : 0.45 });
      if (!own) return;
      sound.quieter(PARTY.length / 1000);
      sound.play('fanfare');
      sound.play('count');
    }, CHEERS);
  }

  _endParty() {
    clearTimeout(this.partyTimer);
    this.partyTimer = null;
    if (!this.party.on) return;
    this.party.stop();
    sound.hush('fanfare', 'cheer', 'count');
  }

  /** What there is to say about the hands: 7s, blackjacks, and how the round ended for this player. */
  _hearHands(view, before) {
    const near = (i) => (i === this.seat ? 1 : 0.42); // the other players are further away
    const wasUp = faceUp(before.house);
    const up = faceUp(view.house);
    view.seats.forEach((s, i) => {
      const was = before.seats[i];
      const hand = s.hands[0];
      const old = was.hands[0];
      if (!hand || !old) return;
      const [cards, had] = [faceUp(hand.cards), faceUp(old.cards)];
      if (view.phase === 'deal' && s.sevens > 0) {
        // One 7, two 7s, and the third from the house: every one is a bigger surprise.
        const mine = cards.filter(isSeven).length;
        const third = mine === 2 && up.length > wasUp.length && isSeven(up[0]);
        if (third) sound.play('whoa-3', { after: LANDS, gain: near(i) });
        else if (mine > had.filter(isSeven).length) sound.play(`whoa-${mine}`, { after: LANDS, gain: near(i) });
      }
      if (s.hands.length === 1 && !hand.split && cards.length === 2 && had.length < 2 && handTotal(cards).total === 21) sound.play('blackjack', { after: LANDS, gain: near(i) });
    });
    if (view.house.length === 2 && up.length === 2 && wasUp.length < 2 && handTotal(up).total === 21) sound.play('no-way', { after: LANDS + 240 });

    const me = view.seats[this.seat];
    const mine = before.seats[this.seat];
    if (view.phase === 'result' && mine.net === null && me.net !== null) {
      if (me.net > 0) sound.play('win', { after: 520 });
      else if (me.net < 0 && this.lostRound !== view.round) sound.play('lose', { after: 460 });
    }
    if (view.phase === 'play' && me.hands.length === 1 && me.hands[0].outcome === 'bust' && mine.hands.length === 1 && mine.hands[0].outcome === null) {
      this.lostRound = view.round; // said once is enough
      sound.play('lose', { after: LANDS + 60 });
    }
  }

  _ring(i) {
    return i === this.seat ? this.ownFire : this.fire;
  }

  /** The line a seat's 7s bet won on. Read from what it paid, not from the cards: a phone that missed
      a snapshot may only hear of it once more cards have been drawn or the pair has been split. */
  _sevensLine(s) {
    return SEVENS.find((line) => s.sevens > 0 && s.sevensNet === s.sevens * line.pays) || null;
  }

  _chipSize(key, hands) {
    return (key === 'bet' ? 31 : key === 'sevens' ? 26 : 24) * (hands === 1 ? 1 : hands === 2 ? 0.82 : 0.7);
  }

  _stack(el, i, key, amounts) {
    const own = i === this.seat;
    const at = (dx, dy) => { if (own) return units(dx, dy); const p = atSeat(this.layout, i, dx, dy); return point(p.x, p.y); };
    const live = amounts.filter((a) => a > 0);
    const n = amounts.length;
    const size = this._chipSize(key, n);
    const kids = [];
    amounts.forEach((cents, a) => {
      if (cents <= 0) return;
      const dx = key === 'bet' ? this._betShift(a, n) : SPOTS[key].dx;
      chipsFor(cents, 6).forEach((v, c) => {
        const chip = use(`chip-${v}`, 'chip-art');
        chip.style.cssText = `width:calc(${size} * var(--k));height:calc(${size} * var(--k));transform:${at(dx, SPOTS[key].dy - c * 2.7)}${CENTRED}`;
        kids.push(chip);
      });
    });
    if (live.length) {
      const amount = h('span', { class: 'amount' }, formatMoney(live.reduce((x, y) => x + y, 0)));
      amount.style.transform = at(SPOTS[key].dx, SPOTS[key].dy + (key === 'bet' ? 13 : 11)) + CENTRED;
      kids.push(amount);
    }
    el.replaceChildren(...kids);
  }

  /** Slide chips across the felt. With `waits` they sit in sight at the start until it is time to go. */
  _fly(cents, from, to, { delay = 0, size = 26, waits = false, tag = 0, far = false, k = this.layout.sk } = {}) {
    if (!cents || cents < 0 || !Element.prototype.animate || document.hidden) return;
    const el = h('div', { class: 'flight' });
    el.style.setProperty('--k', `${k}px`);
    chipsFor(cents, waits ? 6 : 4).forEach((v, c) => {
      const chip = use(`chip-${v}`, 'chip-art');
      chip.style.cssText = `width:${size * k}px;height:${size * k}px;transform:translate(-50%,-50%) translateY(${-c * 2.7 * k}px)`;
      el.append(chip);
    });
    if (tag) {
      const amount = h('span', { class: 'amount' }, formatMoney(cents));
      amount.style.transform = `translate(-50%,-50%) translateY(${tag * k}px)`;
      el.append(amount);
      setTimeout(() => amount.remove(), delay);
    }
    (far ? this.farFlightsEl : this.flightsEl).append(el);
    const path = [
      { transform: `translate(${from.x}px,${from.y}px)`, opacity: 1 },
      { transform: `translate(${to.x}px,${to.y}px)`, opacity: 1, offset: 0.92 },
      { transform: `translate(${to.x}px,${to.y}px)`, opacity: 0 },
    ];
    // Before it starts and after it ends the browser may draw it once without the animation. Then it
    // has to be out of sight, and not in the corner of the screen.
    el.style.transform = path[2].transform;
    el.style.opacity = '0';
    const anim = el.animate(path, { duration: 520, delay, easing: 'cubic-bezier(.3,.6,.3,1)', fill: waits ? 'backwards' : 'none' });
    const done = () => el.remove();
    anim.onfinish = done;
    anim.oncancel = done;
    setTimeout(done, 520 + delay + 400);
  }

  _pop(at, net, above) {
    if (net <= 0) return;
    const el = h('div', { class: 'pop' }, signed(net));
    this.put(el, at.x, at.y - above * this.layout.sk);
    this.flightsEl.append(el);
    setTimeout(() => el.remove(), 2200);
  }

  // ---------------------------------------------------------------- plates

  _drawSeats(view, before) {
    view.seats.forEach((s, i) => {
      const seat = this.seats[i];
      const me = i === this.seat;
      text(seat.name, s.name);
      const gone = this.missing.has(i);
      const lost = gone && this.missing.get(i) !== null;
      if (!lost) text(seat.tag, s.cpu ? 'CPU' : me && s.name !== 'You' && !seat.url ? 'you' : '');
      toggle(seat.plate, 'lost', lost);
      toggle(seat.plate, 'standin', gone && !lost);
      toggle(seat.beacon, 'on', lost && this.paused);
      let { cash } = s;
      if (me && view.phase === 'bet' && !s.ready && !this._sentReady(view)) cash = s.cash + sum(s) - sum(this.staged);
      if (me) {
        text(this.strip.firstChild, s.infinite ? 'Infinite chips' : `You have ${formatMoney(cash)}`);
        text(this.purse, s.infinite ? 'Infinite chips' : `You have ${formatMoney(cash)}`);
      }
      const net = view.phase === 'result' || view.phase === 'clear' ? s.net : null;
      let has = s.infinite ? '' : formatMoney(cash);
      let won = net === null ? '' : signed(net);
      const room = seat.url ? PLATE_ROOM - 4 : PLATE_ROOM;
      if (has.length + won.length > room) {
        // Not enough room for both in full: first the cents go, then the big numbers get shorter.
        if (cash < 1e8) has = formatMoney(Math.floor(cash / 100) * 100);
        else has = shortMoney(cash);
        if (won && has.length + won.length > room) won = signed(net, shortMoney);
        if (has.length + won.length > room) has = shortMoney(cash);
        if (won && has.length + won.length > room) has = ''; // next to an icon there is only room for the result
      }
      const words = gone && net === null ? (lost ? 'Reconnecting\u2026' : 'Awaiting connection') : '';
      toggle(seat.cash, 'words', words !== '');
      if (words) {
        if (seat.cashShown !== words) seat.cash.textContent = words;
        seat.cashShown = words;
      } else if (s.infinite && seat.url && won.length > 8) {
        if (seat.cashShown !== '') seat.cash.textContent = '';
        seat.cashShown = '';
      } else if (s.infinite) {
        if (seat.cashShown !== 'inf') seat.cash.replaceChildren(use('i-inf', 'inf'));
        seat.cashShown = 'inf';
      } else if (seat.cashShown !== has) {
        seat.cashShown = has;
        seat.cash.textContent = has;
      }
      text(seat.net, won);
      seat.net.className = `net ${net > 0 ? 'good' : net < 0 ? 'bad' : ''}`;
      const active = !this.paused && (Boolean(view.active && view.active[0] === i)
        || (view.phase === 'insurance' && s.inRound && s.insurance === null)
        || (view.phase === 'cut' && view.cut.seat === i)
        || (view.phase === 'bet' && !s.ready));
      toggle(seat.plate, 'active', active);
      toggle(seat.plate, 'out', !s.inRound && !view.cut && !['bet', 'clear', 'idle'].includes(view.phase));
      if (before && before.round <= view.round && s.buys > before.seats[i].buys && s.cpu && before.seats[i].cpu) {
        this.onNotice && this.onNotice(`${s.name} buys back in.`);
      }
    });
  }

  // ---------------------------------------------------------------- the rail

  _broke(me) {
    return !me.infinite && me.cash + sum(me) < RULES.minBet;
  }

  _sentReady(view) {
    return this.sentReady === view.round && performance.now() - this.sentAt < 4000;
  }

  _drawRail(view) {
    const me = view.seats[this.seat];
    let mode = 'say';
    let main = '';
    let sub = '';
    const turn = view.active ? view.seats[view.active[0]] : null;
    const myTurn = Boolean(view.legal && view.active && view.active[0] === this.seat);
    const waitingFor = view.seats.filter((s, i) => !s.cpu && i !== this.seat && (view.phase === 'bet' ? !s.ready : s.inRound && s.insurance === null)).map((s) => s.name);
    const others = waitingFor.length ? `Waiting for ${waitingFor.join(' and ')}` : '';

    switch (view.phase) {
      case 'bet':
        if (me.ready || this._sentReady(view)) {
          main = me.bet || this.staged.bet ? 'Your bet is in' : 'You\u2019re sitting this one out';
          sub = others;
        } else if (this._broke(me)) {
          mode = 'broke';
        } else {
          mode = 'bet';
        }
        break;
      case 'shuffle':
        main = 'The house shuffles the cards';
        sub = view.cut.seat === this.seat ? 'You get to cut them' : `${view.seats[view.cut.seat].name} gets to cut them`;
        break;
      case 'cut':
        if (this._mayCut(view)) mode = 'cut';
        else if (view.cut.seat === this.seat) main = this.cutAt ? 'You cut the cards' : 'You let the next player cut';
        else main = `${view.seats[view.cut.seat].name} is cutting the cards`;
        break;
      case 'cutting':
        main = view.cut.seat < 0 ? 'The house cuts the cards' : view.cut.seat === this.seat ? 'You cut the cards' : `${view.seats[view.cut.seat].name} cut the cards`;
        sub = view.shoe < RULES.cards ? 'The first card is burned' : 'The front goes to the back';
        break;
      case 'deal': [main, sub] = this._dealWords(view, me); break;
      case 'insurance':
        if (me.inRound && me.insurance === null && this.sentInsurance !== view.round) mode = 'insure';
        else { main = 'The house shows an ace'; sub = others; }
        break;
      case 'peek': {
        main = this._thrown(view) ? 'The house has blackjack' : this.peek && !this.peek.step ? 'No blackjack, play on' : 'The house checks for blackjack';
        if (me.insuranceNet !== null && me.insuranceNet !== 0) sub = `Insurance ${signed(me.insuranceNet)}`;
        break;
      }
      case 'play':
        if (myTurn) mode = 'play';
        else if (view.active && view.active[0] === this.seat) main = 'Your turn';
        else main = turn ? `${turn.name} is playing` : '';
        break;
      case 'house': main = 'The house plays'; break;
      case 'result':
      case 'clear':
        [main, sub] = this._resultWords(me);
        break;
      default:
    }
    if (this.paused) { mode = 'hold'; this._drawHold(); }
    for (const key of Object.keys(this.modes)) toggle(this.modes[key], 'on', key === mode);
    text(this.sayMain, main);
    text(this.saySub, sub);

    toggle(this.dealButton, 'on', mode === 'bet');
    if (mode === 'bet') this._drawBets(view, me);
    if (mode === 'play') {
      const sent = this.sentTurn === view.turn && performance.now() - this.sentAt < 3000;
      for (const [key] of MOVES) this.moveButtons[key].disabled = sent || !view.legal[key];
    }
    if (mode === 'insure') {
      this.insureText.replaceChildren(h('strong', {}, 'Insurance?'), h('span', {}, `Costs ${formatMoney(me.bet / 2)}, pays 2 to 1 if the house has blackjack`));
    }
    toggle(this.el, 'betting', mode === 'bet');
    const about = this.spot === 'bet' ? (this.blazing ? 'sevens' : 'match') : this.spot;
    for (const [key, el] of Object.entries(this.payParts)) {
      if (!el) continue;
      toggle(el, 'picked', mode === 'bet' && this.spot === key);
      toggle(el, 'shown', about === key); // on a narrow screen there is room for one
    }
    if (this.blazing) {
      toggle(this.seats[this.seat].taps.sevens, 'lit', this.staged.sevens > 0);
      // The button asks for a 7s bet until there is one.
      toggle(this.sevensButton, 'asking', mode === 'bet' && this.staged.sevens === 0 && this.spot !== 'sevens');
    }
    this.mode = mode;
  }

  /** While dealing, and for the moment in which Match and the 7s bet are paid. */
  _dealWords(view, me) {
    const match = me.matchNet > 0 ? `Match ${signed(me.matchNet)}` : '';
    if (me.sevensNet === null) return ['Dealing', match];
    const line = this._sevensLine(me);
    if (!line) return ['No 7s this time', match];
    return [`${line.name}: ${odds(line.pays)}`, [`7s ${signed(me.sevensNet)}`, match].filter(Boolean).join('   ')];
  }

  _resultWords(me) {
    if (me.net === null) return ['Next hand coming up', ''];
    const parts = [];
    if (me.matchNet) parts.push(`Match ${signed(me.matchNet)}`);
    if (me.tieNet) parts.push(`Tie ${signed(me.tieNet)}`);
    if (me.sevensNet) parts.push(`7s ${signed(me.sevensNet)}`);
    if (me.insuranceNet) parts.push(`Insurance ${signed(me.insuranceNet)}`);
    const hands = me.hands.reduce((a, x) => a + (x.net || 0), 0);
    if (parts.length && me.hands.length) parts.unshift(`Hand ${hands === 0 ? 'push' : signed(hands)}`);
    const main = me.net > 0 ? `You win ${formatMoney(me.net)}` : me.net < 0 ? `You lose ${formatMoney(-me.net)}` : 'You break even';
    if (me.hands.length) this.lastWords = parts.join('   ');
    return [main, this.lastWords || ''];
  }

  _drawBets(view, me) {
    const bank = me.cash + sum(me);
    const left = me.infinite ? Infinity : bank - sum(this.staged);
    for (const key of this.spotKeys) {
      const tap = this.seats[this.seat].taps[key];
      toggle(tap, 'on', this.spot === key);
      tap.setAttribute('aria-pressed', String(this.spot === key));
    }
    if (this.blazing) {
      text(this.sevensAmount, formatMoney(this.staged.sevens));
      toggle(this.sevensButton, 'on', this.spot === 'sevens');
    }
    toggle(this.spotsPiece.el, 'no-bet', this.staged.bet === 0);
    toggle(this.strip, 'hinting', this.hint && sum(this.staged) > 0);
    const limit = this.spot === 'bet' ? RULES.maxBet : RULES.maxSide;
    for (const b of this.chipButtons) {
      const v = Number(b.value);
      b.disabled = v > left || this.staged[this.spot] + v > limit;
      // Hide the biggest chips from players who could never use them.
      toggle(b, 'gone', v > 50000 && !me.infinite && bank < v);
    }
    const repeat = sum(this.staged) === 0 && this.lastBets && (me.infinite || bank >= RULES.minBet);
    text(this.clearButton, repeat ? 'Same bet' : 'Clear');
    this.clearButton.disabled = !repeat && sum(this.staged) === 0;
    const people = view.seats.filter((s) => !s.cpu).length;
    const ready = this.staged.bet >= RULES.minBet;
    const sitOut = !ready && people > 1 && sum(this.staged) === 0;
    text(this.dealLabel, sitOut ? 'Sit out' : 'Deal');
    toggle(this.dealButton, 'quiet', sitOut);
    this.dealButton.disabled = !ready && !sitOut;
  }

  _tick() {
    const { clock, view } = this;
    const left = this._timeLeft();
    if (this.paused) this._drawHold();
    const secs = left === null ? '' : String(Math.ceil(left / 1000));
    text(this.dealClock, this.mode === 'bet' && secs ? `${secs}s` : '');
    const show = left !== null && ['play', 'insure', 'cut'].includes(this.mode);
    toggle(this.turnClock, 'on', show);
    if (show) text(this.turnClock, secs);
    toggle(this.turnClock, 'hurry', show && left < 5500);
    toggle(this.dealButton, 'hurry', left !== null && left < 5500);
    // The last five seconds can be heard, too.
    const last = left !== null && left > 0 && left < 5000 && ['bet', 'play', 'insure', 'cut'].includes(this.mode) ? secs : '';
    if (last && last !== this.ticked) sound.play('tick');
    this.ticked = last;
    if (!view) return;
    this.seats.forEach((seat, i) => {
      const on = left !== null && seat.plate.classList.contains('active') && !view.seats[i].cpu;
      seat.bar.style.transform = `scaleX(${on ? (left / clock.total).toFixed(3) : 0})`;
    });
  }

  // ---------------------------------------------------------------- taps

  _pickSpot(key) {
    this.spot = key;
    if (this.view) this._drawRail(this.view);
  }

  _tapSpot(key) {
    if (this.mode === 'bet') this._pickSpot(key);
  }

  _tapChip(value, from) {
    if (this.mode !== 'bet') return;
    this.staged = { ...this.staged, [this.spot]: this.staged[this.spot] + value };
    sound.play('chip', { gain: this.spot === 'sevens' ? 0.6 : 1 });
    if (this.spot === 'sevens') sound.play('flames');
    this._stagedChanged();
    const box = from.getBoundingClientRect();
    const own = this.el.getBoundingClientRect();
    this._fly(value, { x: box.left + box.width / 2 - own.left, y: box.top + box.height / 2 - own.top }, this._spotPlace(this.seat, this.spot), { k: this._chipScale(this.seat) });
  }

  /** Hold a bet and slide it straight down to take back just that one. */
  _slidable(tap, key) {
    let from = null;
    const stack = () => this.seats[this.seat].spots[key].el;
    const letGo = () => {
      if (!from) return;
      from = null;
      stack().classList.add('springs');
      stack().style.transform = '';
    };
    tap.addEventListener('pointerdown', (e) => {
      tap.slid = false;
      if (this.mode !== 'bet' || !this.staged[key] || (e.button && e.pointerType === 'mouse')) return;
      from = { id: e.pointerId, x: e.clientX, y: e.clientY };
      stack().classList.remove('springs');
      try { tap.setPointerCapture(e.pointerId); } catch (err) { /* the finger is already up */ }
    });
    tap.addEventListener('pointermove', (e) => {
      if (!from || e.pointerId !== from.id) return;
      const down = e.clientY - from.y;
      const across = Math.abs(e.clientX - from.x);
      if (across > 26 * this.layout.u && across > down) { tap.slid = true; letGo(); return; } // not straight down
      stack().style.transform = `translateY(${Math.max(0, down).toFixed(1)}px)`;
      if (down > 8) tap.slid = true; // a slide that stops halfway isn't a tap either
      if (down < 34 * this.layout.u) return;
      from = null;
      this._clearSpot(key, down);
    });
    tap.addEventListener('pointerup', letGo);
    tap.addEventListener('pointercancel', letGo);
    tap.addEventListener('lostpointercapture', letGo);
  }

  _clearSpot(key, slid = 0) {
    stackHome(this.seats[this.seat].spots[key].el);
    if (this.mode !== 'bet' || !this.staged[key]) return;
    const amount = this.staged[key];
    this.staged = { ...this.staged, [key]: 0 };
    sound.play('chips', { gain: 0.8 });
    this.spot = key;
    if (this.hint) { this.hint = false; this.onHintUsed(); }
    this._stagedChanged();
    const at = this._spotPlace(this.seat, key);
    const k = this._chipScale(this.seat);
    this._fly(amount, { x: at.x, y: at.y + slid }, { x: at.x, y: this.layout.height + 30 * k }, { k });
  }

  _clearOrRepeat() {
    if (this.mode !== 'bet') return;
    const me = this.view.seats[this.seat];
    sound.play('chips', { gain: 0.8 });
    if (sum(this.staged) === 0 && this.lastBets) this.staged = sanitizeBets(this.lastBets, me.cash + sum(me), me.infinite, this.blazing);
    else this.staged = none();
    this.spot = 'bet';
    this._stagedChanged();
  }

  _stagedChanged() {
    this.session.placeBets(this.staged);
    this._drawChips(this.view, null, true);
    if (this.fire) this._drawFire(this.view, null, false);
    this._drawSeats(this.view, null);
    this._drawRail(this.view);
  }

  _deal() {
    if (this.mode !== 'bet' || !this.view) return;
    if (this.staged.bet >= RULES.minBet) this.lastBets = { ...this.staged };
    this.sentReady = this.view.round;
    this.sentAt = performance.now();
    this.session.ready(this.staged);
    this._settle();
  }

  /** Show at once that a choice was made, without waiting for the host's answer. */
  _settle() {
    this._draw(this.view, this.view, false);
  }

  _insure(yes) {
    if (this.mode !== 'insure') return;
    this.sentInsurance = this.view.round;
    this.session.insure(yes);
    this._settle();
  }

  /** Cut the cards `at` percent from the front, or pass with 0. */
  _cut(at) {
    if (this.mode !== 'cut') return;
    this.sentCut = this.view.turn;
    this.sentAt = performance.now();
    this.cutAt = at;
    this.session.cut(at, this.view.turn);
    this._settle();
  }

  _move(key) {
    const { view } = this;
    if (this.mode !== 'play' || !view.legal || !view.legal[key] || this.moveButtons[key].disabled) return;
    this.sentTurn = view.turn;
    this.sentAt = performance.now();
    this.session.act(key, view.turn);
    if (this.view === view) this._drawRail(view);
  }

  // ---------------------------------------------------------------- the strategy chart

  toggleChart(open) {
    if (!this.chart) return;
    const next = open === undefined ? !this.chart.open : open;
    this.chart.show(next);
    sound.play('whoosh', { gain: 0.8 });
    text(this.chartButton, next ? 'Close chart' : 'Strategy chart');
    this.chartButton.setAttribute('aria-expanded', String(next));
    toggle(this.chartButton, 'on', next);
    if (this.view) this._draw(this.view, this.view, false);
  }

  _drawChart(view) {
    const me = view.seats[this.seat];
    let hand = null;
    let canSplit = false;
    if (['deal', 'insurance', 'peek', 'play'].includes(view.phase) && view.house.length === 2 && me.hands.length) {
      const mine = view.active && view.active[0] === this.seat;
      hand = mine ? me.hands[view.active[1]] : me.hands.find((x) => !x.done) || null;
      if (hand) canSplit = mine && view.legal ? view.legal.split : hand.cards.length === 2 && me.hands.length < RULES.maxHands;
    }
    const cards = hand ? faceUp(hand.cards) : [];
    if (hand && !hand.done && cards.length >= 2) this.chart.point(cards, view.house[1][0], canSplit);
    else this.chart.point(null);
  }
}

