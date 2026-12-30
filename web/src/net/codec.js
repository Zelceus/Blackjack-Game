import { RULES } from '../core/rules.js';

// The table as a short line of text, so a whole snapshot fits in one to three Bluetooth packets.
const PHASES = ['idle', 'shuffle', 'bet', 'deal', 'insurance', 'peek', 'play', 'house', 'result', 'clear', 'cut', 'cutting'];
const OUTCOMES = ['bust', 'push', 'blackjack', 'lose', 'win'];
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

const num = (n) => (n === null || n === undefined ? '' : n.toString(36));
const int = (s) => (s === '' ? null : parseInt(s, 36));

const packCards = (cards) => cards.map(([c, u]) => (c < 0 ? '?' : LETTERS[c]) + u.toString(36).padStart(2, '0')).join('');
function readCards(s) {
  const out = [];
  for (let i = 0; i + 2 < s.length; i += 3) {
    out.push([s[i] === '?' ? -1 : LETTERS.indexOf(s[i]), parseInt(s.slice(i + 1, i + 3), 36)]);
  }
  return out;
}

function packHand(h) {
  const flags = (h.split ? 1 : 0) | (h.doubled ? 2 : 0) | (h.done ? 4 : 0);
  return [num(h.bet), num(flags), h.outcome === null ? '' : OUTCOMES.indexOf(h.outcome), num(h.net), packCards(h.cards)].join('|');
}
function readHand(s) {
  const [bet, flags, outcome, net, cards] = s.split('|');
  const f = int(flags);
  return {
    cards: readCards(cards),
    bet: int(bet),
    split: Boolean(f & 1),
    doubled: Boolean(f & 2),
    done: Boolean(f & 4),
    outcome: outcome === '' ? null : OUTCOMES[Number(outcome)],
    net: int(net),
  };
}

function packSeat(s) {
  const flags = (s.cpu ? 1 : 0) | (s.infinite ? 2 : 0) | (s.ready ? 4 : 0) | (s.inRound ? 8 : 0);
  return [
    s.name, num(flags), num(s.cash), num(s.bet), num(s.match), num(s.tie), num(s.insurance),
    num(s.insuranceNet), num(s.matchNet), num(s.tieNet), num(s.net), num(s.buys), s.hands.map(packHand).join('/'),
    num(s.sevens), num(s.sevensNet),
  ].join(',');
}
function readSeat(line) {
  const p = line.split(',');
  if (p.length !== 15) throw new Error('unreadable seat');
  const f = int(p[1]);
  return {
    name: p[0],
    cpu: Boolean(f & 1),
    infinite: Boolean(f & 2),
    cash: int(p[2]),
    bet: int(p[3]),
    match: int(p[4]),
    tie: int(p[5]),
    ready: Boolean(f & 4),
    inRound: Boolean(f & 8),
    insurance: int(p[6]),
    insuranceNet: int(p[7]),
    matchNet: int(p[8]),
    tieNet: int(p[9]),
    net: int(p[10]),
    buys: int(p[11]),
    hands: p[12] ? p[12].split('/').map(readHand) : [],
    sevens: int(p[13]),
    sevensNet: int(p[14]),
  };
}

export function packView(v) {
  const legal = v.legal
    ? (v.legal.hit ? 1 : 0) | (v.legal.stand ? 2 : 0) | (v.legal.double ? 4 : 0) | (v.legal.split ? 8 : 0)
    : null;
  const head = [
    num(v.n), num(v.round), PHASES.indexOf(v.phase), num(v.turn),
    v.active ? v.active[0] : '', v.active ? v.active[1] : '', num(legal),
    v.timer ? num(Math.round(v.timer.left)) : '', v.timer ? num(v.timer.total) : '', num(v.shoe), packCards(v.house),
    v.cut ? num(v.cut.seat) : '', v.cut ? num(v.cut.at) : '',
  ].join(',');
  return [head, ...v.seats.map(packSeat)].join(';');
}

export function readView(text) {
  const [head, ...seats] = text.split(';');
  const p = head.split(',');
  const legal = int(p[6]);
  const phase = PHASES[Number(p[2])];
  if (p.length !== 13 || !phase || seats.length !== RULES.seats) throw new Error('unreadable table snapshot');
  return {
    n: int(p[0]),
    round: int(p[1]),
    phase,
    turn: int(p[3]),
    active: p[4] === '' ? null : [Number(p[4]), Number(p[5])],
    legal: legal === null ? null : { hit: Boolean(legal & 1), stand: Boolean(legal & 2), double: Boolean(legal & 4), split: Boolean(legal & 8) },
    timer: p[7] === '' ? null : { left: int(p[7]), total: int(p[8]) },
    shoe: int(p[9]),
    house: readCards(p[10]),
    cut: p[11] === '' ? null : { seat: int(p[11]), at: int(p[12]) },
    seats: seats.map(readSeat),
  };
}
