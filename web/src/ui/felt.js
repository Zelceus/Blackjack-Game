import { s } from './dom.js';
import { printedFlames } from './fire.js';
import { CARD_H, CARD_W, SPOTS } from './layout.js';
import { MATCHES, RULES, SEVENS, TIE_PAYS, odds } from '../core/rules.js';

const YELLOW = '#f0cf63';
const CHALK = '#eaf3e6';
const EMBER = '#d4412c';
const FIRE_RED = '#e2492f';

/** An arc that runs parallel to the rail and crosses the middle of the table at height y. */
function arc(l, y, reach) {
  const r = l.R - (l.base - y);
  const d = Math.min(reach, r * 0.9);
  const up = r - Math.sqrt(r * r - d * d);
  return `M${(l.cx - d).toFixed(1)} ${(y - up).toFixed(1)}A${r.toFixed(1)} ${r.toFixed(1)} 0 0 0 ${(l.cx + d).toFixed(1)} ${(y - up).toFixed(1)}`;
}

let serial = 0;

function lettering(l, y, size, words, look) {
  const id = `arc${++serial}`;
  const font = look.face === 'display'
    ? { 'font-family': "'Goblin One', serif", 'font-weight': 400 }
    : { 'font-family': "Barlow, sans-serif", 'font-weight': 600 };
  const line = (dx, dy, fill, opacity) => s('text', {
    ...font, 'font-size': size, 'text-anchor': 'middle', fill, 'fill-opacity': opacity,
    'letter-spacing': (look.space || 0) * size, transform: `translate(${dx} ${dy})`,
  }, s('textPath', { href: `#${id}`, startOffset: '50%' }, words));
  return s('g', {},
    s('path', { id, d: arc(l, y, l.width), fill: 'none' }),
    look.shade ? line(size * 0.055, size * 0.085, look.shade, 1) : null,
    line(0, 0, look.fill, look.opacity || 1));
}

/** The words screen-printed on the felt between the house and the players. */
function tablePrint(l, blazing) {
  const { u } = l;
  const g = s('g', {});
  const words = s('g', { class: 'words' });
  const space = l.lettering.bottom - l.lettering.top;
  const f = Math.max(0.8, Math.min(1.7, space / (58 * u)));
  const at = (n) => l.lettering.top + n * f * u;
  words.append(
    lettering(l, at(17), 17.5 * f * u, 'BLACKJACK PAYS 3 TO 2', { face: 'display', fill: YELLOW, shade: EMBER, space: 0.02 }),
    lettering(l, at(29.5), 9.6 * f * u, 'House must draw to 16 and stand on all 17s', { fill: CHALK, opacity: 0.85, space: 0.03 }),
    s('path', { d: arc(l, at(36.5), l.width * 0.265), fill: 'none', stroke: YELLOW, 'stroke-width': 1.3 * u, 'stroke-opacity': 0.75 }),
    lettering(l, at(47.5), 9 * f * u, 'INSURANCE PAYS 2 TO 1', { face: 'display', fill: YELLOW, opacity: 0.9, space: 0.05 }),
    s('path', { d: arc(l, at(52.5), l.width * 0.265), fill: 'none', stroke: YELLOW, 'stroke-width': 1.3 * u, 'stroke-opacity': 0.75 }),
  );
  // Everything the side bets can pay, printed either side of the house: between the discards and the
  // word "House" on one side, between the house's number and the shoe on the other.
  const { k } = l;
  const ink = { 'font-family': 'Barlow, sans-serif', 'font-weight': 600, fill: CHALK, 'font-size': 9.6 };
  const heading = (x, y, words, anchor) => s('text', { x, y, 'text-anchor': anchor, 'font-size': 11.5, fill: YELLOW, 'font-family': "'Goblin One', serif", 'font-weight': 400 }, words);
  const row = (x, w, y, name, pays) => [s('text', { ...ink, x, y, 'fill-opacity': 0.92 }, name),
    s('text', { ...ink, x: x + w, y, 'text-anchor': 'end', 'font-weight': 700, fill: YELLOW }, `${odds(pays).replace(' to ', ':')}`)];
  const rows = (x, w, y, list) => list.flatMap(([name, pays], i) => row(x, w, y + i * 10.4, name, pays));
  /** `wide` and `high` are what the block needs, from the base of its heading down, in its own units. */
  const board = (from, to, wide, high, ...kids) => {
    const x = (from + to) / 2;
    const top = l.safe.t + 21 * u;
    const outer = Math.max(Math.abs(from), Math.abs(to));
    const floor = l.lettering.top + 2.5 * f * u - l.rise(outer);
    const size = Math.min(1.2 * u, (to - from) / wide, (floor - top) / high);
    return s('g', { class: 'odds-print', transform: `translate(${l.cx + x} ${top}) rotate(${l.tilt(x) * 0.35}) scale(${size})` }, kids);
  };
  const left = [l.discard.x + 25 * k - l.cx, -(CARD_W + 2 + 45) * k];
  const right = [(CARD_W + 2 + 36) * k, l.shoe.x - 44 * k - l.cx];
  g.append(words, board(...right, 122, 53, heading(0, 0, 'Match', 'middle'), rows(-60, 120, 12, MATCHES.map((x) => [x.name, x.pays]))));
  if (blazing) {
    const names = ['One 7', 'Two 7s', 'Three 7s', '3 same color', '3 same suit', '3 diamonds'];
    const list = SEVENS.map((x, i) => [names[i], x.pays]);
    g.append(board(...left, 146, 47.5, heading(0, 0, '7s', 'middle'), rows(-73, 60, 12, list.slice(0, 3)), rows(-5, 78, 12, list.slice(3)),
      heading(-73, 46.5, 'Tie', 'start'), row(-41, 114, 46.5, 'Level with the house', TIE_PAYS)));
  } else g.append(board(...left, 126, 34, heading(0, 9, 'Tie', 'middle'), row(-60, 120, 22, 'Level with the house', TIE_PAYS)));
  return g;
}

/** The 7s circle: a red ring in an outline of flames, which the real ones fill once chips are down. */
function sevensPrint(i, rot) {
  const p = SPOTS.sevens;
  return s('g', { transform: `translate(${p.dx} ${p.dy})`, class: 'sevens-print' },
    s('path', { d: printedFlames(p.r, i), transform: `rotate(${-rot})`, fill: '#8f1f16', 'fill-opacity': 0.4, stroke: FIRE_RED, 'stroke-width': 1.3, 'stroke-linejoin': 'round' }),
    s('circle', { r: p.r, fill: '#4a0f0b', 'fill-opacity': 0.75, stroke: FIRE_RED, 'stroke-width': 2.2 }),
    s('circle', { r: p.r - 3.2, fill: 'none', stroke: YELLOW, 'stroke-width': 0.7, 'stroke-opacity': 0.6 }),
    s('text', { y: 4.8, 'text-anchor': 'middle', 'font-family': "'Goblin One', serif", 'font-size': 13, fill: YELLOW }, '7s'));
}

function seatPrint(l, i, blazing) {
  const seat = l.seats[i];
  return s('g', { transform: `translate(${seat.x} ${seat.y}) rotate(${seat.rot}) scale(${l.sk})` }, spotPrint(i, blazing, seat.rot));
}

/** The circles of one seat, in table units around the main one. */
function spotPrint(i, blazing, rot) {
  const g = s('g', {});
  g.append(s('circle', { r: SPOTS.bet.r, fill: '#000', 'fill-opacity': 0.1, stroke: CHALK, 'stroke-width': 1.6, 'stroke-opacity': 0.9 }));
  g.append(s('circle', { r: SPOTS.bet.r - 3.6, fill: 'none', stroke: CHALK, 'stroke-width': 0.7, 'stroke-opacity': 0.5 }));
  for (const [name, label] of [['tie', 'Tie'], ['match', 'Match']]) {
    const p = SPOTS[name];
    g.append(
      s('circle', { cx: p.dx, cy: p.dy, r: p.r, fill: '#000', 'fill-opacity': 0.1, stroke: YELLOW, 'stroke-width': 1.3, 'stroke-opacity': 0.9 }),
      s('text', { x: p.dx, y: p.dy + 3.2, 'text-anchor': 'middle', 'font-family': 'Barlow, sans-serif', 'font-weight': 600, 'font-size': 9.4, fill: YELLOW }, label),
    );
  }
  if (blazing) g.append(sevensPrint(i, rot));
  return g;
}

/** Your own circles are a drawing of their own, because they come to the front on your turn. */
export function ownSpots(i, blazing) {
  return s('svg', { class: 'own-spots', viewBox: '-100 -70 200 110', 'aria-hidden': 'true' }, spotPrint(i, blazing, 0),
    s('text', { class: 'close-only', y: 4, 'text-anchor': 'middle', 'font-family': 'Barlow, sans-serif', 'font-weight': 600, 'font-size': 11.5, fill: CHALK }, 'Bet'));
}

/** Where the house's first two cards go. */
function housePrint(l) {
  const w = CARD_W * l.k;
  const hh = CARD_H * l.k;
  const g = s('g', { fill: '#000', 'fill-opacity': 0.08, stroke: CHALK, 'stroke-width': 1.2 * l.u, 'stroke-opacity': 0.38 });
  for (const side of [-1, 1]) g.append(s('rect', { x: l.house.x + side * (w / 2 + 2 * l.k) - w / 2, y: l.house.y - hh / 2, width: w, height: hh, rx: 4.5 * l.k }));
  return g;
}

/** The padded armrest along the players' side. It also carries every main button in the app. */
function rail(l, height, leather) {
  const { u, cx, width, base } = l;
  const edge = (offset) => {
    const r = l.R + offset;
    const y = (d) => base + offset - (r - Math.sqrt(r * r - d * d));
    return { start: `M0 ${y(cx).toFixed(1)}`, sweep: `A${r} ${r} 0 0 0 ${width} ${y(width - cx).toFixed(1)}` };
  };
  const line = (offset, props) => { const e = edge(offset); return s('path', { d: e.start + e.sweep, fill: 'none', ...props }); };
  const e = edge(0);
  return s('g', {},
    line(-2 * u, { stroke: '#000', 'stroke-opacity': 0.16, 'stroke-width': 13 * u }),
    line(0, { stroke: '#000', 'stroke-opacity': 0.28, 'stroke-width': 5 * u }),
    s('path', { d: `${e.start}${e.sweep}L${width} ${height}L0 ${height}Z`, fill: `url(#${leather})` }),
    line(1.2 * u, { stroke: '#8c4a4e', 'stroke-opacity': 0.85, 'stroke-width': 1.4 * u }),
    line(5.5 * u, { stroke: '#e9b7a0', 'stroke-opacity': 0.32, 'stroke-width': 1.1 * u, 'stroke-dasharray': `${4.5 * u} ${3 * u}` }));
}

function chipTray(l) {
  const { u } = l;
  const cols = ['#e8ecee', '#e48ba6', '#bf2f33', '#bf2f33', '#1c8450', '#1c8450', '#23272d', '#23272d', '#66409c', '#e7b02c', '#1c8450', '#bf2f33', '#e8ecee'];
  const w = 15;
  const total = cols.length * w + 8;
  const g = s('g', { transform: `translate(${l.cx} ${l.safe.t}) scale(${u})` });
  g.append(s('path', { d: `M${-total / 2} -4H${total / 2}V8a6 6 0 0 1-6 6H${-total / 2 + 6}a6 6 0 0 1-6-6z`, fill: '#0b1512', 'fill-opacity': 0.75 }));
  cols.forEach((c, i) => {
    const x = -total / 2 + 4 + i * w + 1;
    g.append(s('rect', { x, y: -4, width: w - 2, height: 14, rx: 2, fill: c }));
    for (let y = -2.5; y < 9; y += 2.6) g.append(s('rect', { x, y, width: w - 2, height: 0.8, fill: '#000', 'fill-opacity': 0.35 }));
    g.append(s('rect', { x: x + 4.5, y: -4, width: 4, height: 14, fill: c === '#e8ecee' ? '#3f6fb3' : '#fff', 'fill-opacity': 0.55 }));
  });
  return g;
}

/** Draws the table for a screen: 'table' has the full layout, anything else just felt and rail.
    `blazing` adds the 7s circles; `own` is the seat whose circles are drawn separately. */
export function drawFelt(l, kind, blazing, own) {
  const svg = s('svg', { width: l.width, height: l.height, viewBox: `0 0 ${l.width} ${l.height}`, 'aria-hidden': 'true' });
  const leather = `leather${++serial}`; // ids must differ: a gradient inside a hidden drawing paints nothing
  svg.append(s('defs', {},
    s('linearGradient', { id: leather, x1: 0, y1: 0, x2: 0, y2: 1 },
      s('stop', { offset: '0', 'stop-color': '#542329' }),
      s('stop', { offset: '.35', 'stop-color': '#3a171c' }),
      s('stop', { offset: '1', 'stop-color': '#1d0b0e' }))));
  if (kind === 'table') {
    svg.append(chipTray(l), housePrint(l), tablePrint(l, blazing));
    for (let i = 0; i < RULES.seats; i++) if (i !== own) svg.append(seatPrint(l, i, blazing));
  }
  if (kind === 'home') {
    const { u } = l;
    const y = l.safe.t + (92 + l.extra * 0.3) * u;
    svg.append(
      chipTray(l),
      lettering(l, y, 41 * u * Math.min(1.25, 1 + l.extra * 0.001), 'BLAZIN\u2019 BLACKJACK', { face: 'display', fill: YELLOW, shade: EMBER }),
      s('path', { d: arc(l, y + 17 * u, l.width * 0.4), fill: 'none', stroke: YELLOW, 'stroke-width': 1.4 * u, 'stroke-opacity': 0.75 }),
      lettering(l, y + 32 * u, 10.5 * u, 'PAYS 3 TO 2', { face: 'display', fill: YELLOW, space: 0.12, opacity: 0.9 }),
      s('path', { d: arc(l, y + 39 * u, l.width * 0.4), fill: 'none', stroke: YELLOW, 'stroke-width': 1.4 * u, 'stroke-opacity': 0.75 }),
    );
  }
  svg.append(rail(l, l.height, leather));
  return svg;
}

