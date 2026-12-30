import { handTotal, valueOf } from '../core/cards.js';
import { CHART, HOUSE_COLUMNS, chartRow, houseColumn } from '../core/strategy.js';
import { h, text, toggle } from './dom.js';

const CELL = {
  H: ['H', 'hit'], S: ['S', 'stand'], D: ['D', 'double'], T: ['Ds', 'double'], P: ['P', 'split'],
};
const LEGEND = [
  ['H', 'hit', 'Hit'], ['S', 'stand', 'Hold (stand)'], ['P', 'split', 'Split'],
  ['D', 'double', 'Double, or hit if you can\u2019t'], ['Ds', 'double', 'Double, or hold if you can\u2019t'],
];
const GROUPS = [['hard', 'Hard totals'], ['soft', 'With an ace counted as 11'], ['pairs', 'Pairs']];

/** The laminated card: every hand against every house card, in the same colours as the buttons. */
export class StrategyChart {
  constructor() {
    this.open = false;
    this.rows = new Map();
    this.heads = [];
    this.lit = [];
    this.now = h('p', { class: 'chart-now' });
    const table = h('table', {});
    const head = h('tr', {}, h('th', { class: 'corner-cell' }, 'You'));
    HOUSE_COLUMNS.forEach((c) => { const th = h('th', { scope: 'col' }, c); this.heads.push(th); head.append(th); });
    table.append(h('thead', {}, head));
    for (const [key, title] of GROUPS) {
      const body = h('tbody', {});
      body.append(h('tr', { class: 'group' }, h('th', { colSpan: 11, scope: 'colgroup' }, h('span', {}, title))));
      for (const row of CHART[key]) {
        const rowHead = h('th', { scope: 'row' }, row.label);
        const cells = Array.from(row.moves, (m) => h('td', { class: CELL[m][1] }, CELL[m][0]));
        this.rows.set(row.key, { rowHead, cells });
        body.append(h('tr', {}, rowHead, cells));
      }
      table.append(body);
    }
    this.scroller = h('div', { class: 'chart-scroll', tabIndex: 0 }, table,
      h('div', { class: 'legend' }, LEGEND.map(([k, cls, words]) => h('div', {}, h('i', { class: cls }, k), h('span', {}, words)))),
      h('p', { class: 'chart-note' }, 'For this table: six decks, house stands on all 17s, double after a split. Never take insurance.'));
    this.el = h('section', { class: 'chart', 'aria-label': 'Basic strategy chart', 'aria-hidden': 'true' },
      h('header', {}, h('div', { class: 'chart-top' }, h('h2', {}, 'Basic strategy'),
        h('div', { class: 'key' }, [['H', 'hit', 'Hit'], ['S', 'stand', 'Hold'], ['D', 'double', 'Double'], ['P', 'split', 'Split']]
          .map(([k, cls, word]) => h('span', {}, h('i', { class: cls }, k), word)))), this.now), this.scroller);
  }

  place(l, side) {
    toggle(this.el, 'at-left', side === 'left');
    toggle(this.el, 'at-right', side === 'right');
    this.el.style.setProperty('--u', `${l.u}px`);
    const wide = Math.min(l.width * 0.5, 372 * l.u);
    this.el.style.width = `${wide}px`;
    this.el.style.top = `${l.safe.t + 6 * l.u}px`;
    this.el.style.bottom = `${l.height - l.base + 6 * l.u + l.rise(l.width * 0.46)}px`;
    this.el.style[side] = `${(side === 'left' ? l.safe.l : l.safe.r) + 6 * l.u}px`;
    this.el.style[side === 'left' ? 'right' : 'left'] = 'auto';
    this.box = { left: side === 'left' ? l.safe.l + 6 * l.u : l.width - l.safe.r - 6 * l.u - wide, width: wide };
  }

  show(open) {
    this.open = open;
    toggle(this.el, 'open', open);
    this.el.setAttribute('aria-hidden', String(!open));
    if (open) this._reveal();
  }

  /** Mark the square for the hand being played. */
  point(cards, up, canSplit) {
    const key = cards ? `${cards.join()}/${up}/${canSplit}` : '';
    if (key === this.key) return;
    this.key = key;
    for (const el of this.lit) el.classList.remove('lit', 'here');
    this.lit = [];
    this.target = null;
    if (!cards) {
      text(this.now, 'House card across the top, your hand down the side.');
      return;
    }
    const row = this.rows.get(chartRow(cards, canSplit).key);
    const col = houseColumn(up);
    const { total, soft } = handTotal(cards);
    const pair = canSplit && cards.length === 2 && valueOf(cards[0]) === valueOf(cards[1]);
    const v = valueOf(cards[0]);
    const mine = pair ? `a pair of ${v === 11 ? 'aces' : v === 10 ? 'tens' : `${v}s`}` : `${soft ? 'soft ' : ''}${total}`;
    const house = HOUSE_COLUMNS[col] === 'A' ? 'an ace' : HOUSE_COLUMNS[col] === '8' ? 'an 8' : `a ${HOUSE_COLUMNS[col]}`;
    text(this.now, `You have ${mine}, the house shows ${house}.`);
    this.lit = [row.rowHead, this.heads[col], row.cells[col]];
    row.rowHead.classList.add('lit');
    this.heads[col].classList.add('lit');
    row.cells[col].classList.add('here');
    this.target = row.cells[col];
    if (this.open) this._reveal();
  }

  _reveal() {
    if (!this.target) return;
    const box = this.scroller;
    const cell = this.target.getBoundingClientRect();
    const own = box.getBoundingClientRect();
    if (!cell.height) return;
    const y = box.scrollTop + cell.top - own.top - own.height * 0.45;
    if (box.scrollTo) box.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
    else box.scrollTop = Math.max(0, y);
  }
}
