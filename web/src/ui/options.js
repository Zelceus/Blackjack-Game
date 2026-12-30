import { SEVENS, formatMoney, odds } from '../core/rules.js';
import { button, h, text, toggle, use } from './dom.js';

let serial = 0;

/** A row of choices where exactly one is picked. */
export function choice(label, items, value, onPick) {
  const id = `c${++serial}`;
  const buttons = items.map((it) => {
    const b = button('seg', it.icon ? use(it.icon, 'inf') : it.label, () => {
      if (b.disabled) return;
      set(it.value);
      onPick(it.value);
    }, { role: 'radio', 'aria-label': it.name || null });
    return b;
  });
  const set = (v) => buttons.forEach((b, i) => {
    const on = items[i].value === v;
    toggle(b, 'on', on);
    b.setAttribute('aria-checked', String(on));
  });
  set(value);
  const row = h('div', { class: 'segs', role: 'radiogroup', 'aria-labelledby': id }, buttons);
  const el = h('div', { class: 'field' }, h('div', { class: 'label', id }, label), row);
  return { el, set, buttons };
}

/** `icon` puts a small picture in front of the label. */
export function checkbox(label, note, value, onChange, icon) {
  const box = h('span', { class: 'tick' }, use('i-check'));
  const b = button('check', null, () => { set(!b.on); onChange(b.on); }, { role: 'checkbox' });
  b.append(box, h('span', { class: 'check-text' }, h('strong', {}, icon ? use(icon) : null, label), note ? h('span', {}, note) : null));
  const set = (v) => { b.on = Boolean(v); toggle(b, 'on', b.on); b.setAttribute('aria-checked', String(b.on)); };
  set(value);
  return { el: b, set };
}

/** A volume slider from 0 to 100. `onDone` is called when the finger lets go. */
export function slider(label, value, onChange, onDone) {
  const input = h('input', { type: 'range', min: '0', max: '100', step: '1', 'aria-label': label });
  const out = h('output', {});
  const show = () => { input.style.setProperty('--full', `${input.value}%`); text(out, `${input.value}%`); };
  const set = (v) => { input.value = String(Math.round(v * 100)); show(); };
  input.addEventListener('input', () => { show(); onChange(Number(input.value) / 100); });
  input.addEventListener('change', () => onDone && onDone());
  set(value);
  return { el: h('label', { class: 'slider' }, h('span', {}, label), input, out), input, set };
}

const MONEY = [10000, 50000, 100000, 500000, 2500000];
const moneyItems = [...MONEY.map((v) => ({ value: v, label: formatMoney(v) })), { value: 'inf', icon: 'i-inf', name: 'Infinite' }];
const seconds = (list) => list.map((v) => ({ value: v, label: v ? `${v} sec` : 'No limit' }));

function blazingBox(value, onChange) {
  const { el } = checkbox('Blazing Blackjack', `Adds the 7s side bet, paying up to ${odds(SEVENS[SEVENS.length - 1].pays)}`, value, onChange, 'i-flame');
  el.classList.add('hot');
  return el;
}

/** The game options, shared by single player and the host of a room. */
export function gameOptions(options, onChange, forRoom) {
  const change = (patch) => { Object.assign(options, patch); onChange(options); };
  const money = (label, bankKey, infKey) => choice(label, moneyItems, options[infKey] ? 'inf' : options[bankKey],
    (v) => change(v === 'inf' ? { [infKey]: true } : { [infKey]: false, [bankKey]: v })).el;
  return {
    money: [
      money(forRoom ? 'Players start with' : 'You start with', 'startBank', 'infinite'),
      money('CPU players start with', 'cpuBank', 'cpuInfinite'),
    ],
    time: [
      choice('Time to bet', seconds([0, 15, 30, 60]), options.betSeconds, (v) => change({ betSeconds: v })).el,
      choice('Time for each move', seconds([0, 10, 20, 30]), options.turnSeconds, (v) => change({ turnSeconds: v })).el,
      choice('Dealing speed', [{ value: 'relaxed', label: 'Relaxed' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }], options.speed, (v) => change({ speed: v })).el,
    ],
    blazing: blazingBox(options.blazing, (v) => change({ blazing: v })),
    chart: checkbox('Basic strategy chart', 'Puts a button at the table that opens and closes the chart', options.chart, (v) => change({ chart: v })).el,
  };
}

/** The same options as a short list, for players who can't change them. */
export function describeOptions(o) {
  const time = (s) => (s ? `${s} seconds` : 'No limit');
  return [
    ['Blazing Blackjack', o.blazing ? 'On' : 'Off'],
    ['Players start with', o.infinite ? 'Infinite chips' : formatMoney(o.startBank)],
    ['CPU players start with', o.cpuInfinite ? 'Infinite chips' : formatMoney(o.cpuBank)],
    ['Time to bet', time(o.betSeconds)],
    ['Time for each move', time(o.turnSeconds)],
    ['Dealing speed', { relaxed: 'Relaxed', normal: 'Normal', fast: 'Fast' }[o.speed] || 'Normal'],
    ['Basic strategy chart', o.chart ? 'On' : 'Off'],
  ];
}
