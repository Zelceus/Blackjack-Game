import { RANKS, SUITS, isRed, rankOf, suitOf } from '../core/cards.js';
import { MATCHES, RULES, SEVENS, TIE_PAYS, chanceOf, odds } from '../core/rules.js';
import { sameVersion } from '../net/advert.js';
import { CODE_LENGTH, spokenCode, tidyCode } from '../net/online.js';
import { button, h, text, toggle, use } from './dom.js';
import { iconButton } from './icon.js';
import { checkbox, choice, describeOptions, gameOptions } from './options.js';
import { skins, wear } from './skins.js';
import { sound } from './sound.js';
import { THEMES } from './themes.js';

/** The printed betting circles double as the big choices on the menus. */
function circle(title, note, onTap) {
  const chip = use('chip-500', 'chip-art circle-chip');
  const b = button('circle', null, () => {
    if (b.classList.contains('picked')) return;
    b.classList.add('picked');
    sound.play('chip', { after: 110 });
    // Let the chip land before moving on.
    setTimeout(() => { b.classList.remove('picked'); onTap(); }, 210);
  });
  b.append(h('span', { class: 'circle-title' }, title), note ? h('span', { class: 'circle-note' }, note) : '', chip);
  return b;
}

const rail = (left, right, centre) => h('div', { class: 'rail menu-rail' },
  h('div', { class: 'left' }, left), h('div', { class: 'centre' }, centre), h('div', { class: 'right' }, right));

function bigCard(c, up = true) {
  const suit = `s-${SUITS[suitOf(c)]}`;
  return h('div', { class: `card${up ? ' up' : ''}` }, h('div', { class: 'inner' },
    h('div', { class: `face${isRed(c) ? ' red' : ''}` },
      h('div', { class: 'corner-mark' }, h('b', {}, RANKS[rankOf(c)]), use(suit, 'pip')), use(suit, 'big-pip')),
    h('div', { class: 'card-back' })));
}

/** Two cards that show a card style: its back, and a face. */
function miniCards(theme) {
  const el = h('span', { class: 'mini', 'aria-hidden': 'true' }, bigCard(0, false), bigCard(32)); // the seven of diamonds
  if (theme) wear(el, theme);
  for (const card of el.children) skins.dress(card, { near: true, theme });
  return el;
}

/** The button that says which card style is on. */
export function styleButton(onTap) {
  const b = button('act style-now', null, onTap);
  b.append(miniCards(null), h('span', {}, 'Card style', h('b', {}, skins.theme.name)));
  return b;
}

/** All card styles to pick from. What is picked is on every card at once, on this phone only. */
export function stylePicker(onPick) {
  const about = h('span', { class: 'styles-about' });
  const tiles = THEMES.map((theme) => {
    const b = button('style', null, () => { onPick(theme.id); show(); }, { role: 'radio', 'aria-label': `${theme.name}: ${theme.about}` });
    b.append(miniCards(theme), h('b', {}, theme.name));
    return b;
  });
  const show = () => {
    text(about, `${skins.theme.name}: ${skins.theme.about.charAt(0).toLowerCase()}${skins.theme.about.slice(1)}`);
    tiles.forEach((b, i) => { const on = THEMES[i] === skins.theme; toggle(b, 'on', on); b.setAttribute('aria-checked', String(on)); });
  };
  show();
  return { body: h('div', { class: 'styles', role: 'radiogroup', 'aria-label': 'Card style' }, tiles), about };
}

export function homeScreen({ onSolo, onMulti, onRules, onSound, onStyles, onIcon }) {
  const cards = [bigCard(0), bigCard(23)]; // ace of spades, jack of hearts
  const hero = h('div', { class: 'hero-cards', 'aria-hidden': 'true' }, cards);
  const el = h('div', { class: 'home' }, h('h1', { class: 'sr' }, 'Blazin\u2019 Blackjack'),
    circle('Single player', 'You and five CPUs', onSolo), hero, circle('Multiplayer', 'Up to six players', onMulti));
  // Deal the two cards once, as the only flourish on this screen.
  cards.forEach((c, i) => {
    c.classList.add('waiting');
    c.classList.remove('up');
    skins.dress(c, { near: true });
    setTimeout(() => { if (c.isConnected) sound.play('card'); c.classList.remove('waiting'); }, 260 + i * 260);
    setTimeout(() => { if (c.isConnected) sound.play('card-turn', { after: 60 }); c.classList.add('up'); skins.wake(); }, 330 + i * 260);
  });
  return { el, felt: 'home', rail: rail([button('plain', 'Sound', onSound), button('plain', 'Card styles', onStyles), button('plain', 'Player icon', onIcon)], button('plain', 'Rules and payouts', onRules)) };
}

export function soloScreen({ options, onChange, onBack, onStart }) {
  const o = gameOptions(options, onChange, false);
  const el = h('div', { class: 'page' }, h('h1', {}, 'Single player'),
    h('div', { class: 'cols' }, h('div', { class: 'col' }, o.money, o.blazing, o.chart), h('div', { class: 'col' }, o.time)));
  return { el, felt: 'plain', back: onBack, rail: rail(button('plain', 'Back', onBack), button('deal on', 'Start', onStart)) };
}

/** A game this player left or fell out of, where a CPU is keeping the seat warm. */
function comeback(seat) {
  if (!seat) return null;
  const el = h('div', { class: 'comeback' }, h('span', {}, h('strong', {}, seat.name), 'Your seat is still there'),
    button('act main', 'Go back', seat.onBack), button('act', 'Forget it', () => { el.remove(); seat.onForget(); }));
  return el;
}

/** Where the two kinds of multiplayer part ways. Each has a menu of its own from here on. */
export function multiScreen({ name, onName, icon, onIcon, seat, onBack, onBluetooth, onOnline }) {
  const input = h('input', { type: 'text', maxLength: 12, value: name, placeholder: 'Player', autocomplete: 'off', autocapitalize: 'words', spellcheck: false, enterkeyhint: 'done', 'aria-label': 'Your name' });
  input.addEventListener('input', () => onName(input.value));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') input.blur(); });
  const face = iconButton(icon, onIcon);
  const el = h('div', { class: 'multi' },
    h('div', { class: 'multi-head' }, h('h1', {}, 'Multiplayer'), h('div', { class: 'who-am-i' }, face.el, h('label', { class: 'name-field' }, h('span', {}, 'Your name'), input))),
    comeback(seat),
    h('div', { class: 'multi-choices named' },
      h('div', {}, circle('Bluetooth', 'Phones nearby', onBluetooth), h('p', {}, 'Same room, no internet needed')),
      h('div', {}, circle('Online', 'Any distance', onOnline), h('p', {}, 'Over Wi-Fi or mobile data'))));
  return { el, felt: 'plain', back: onBack, rail: rail(button('plain', 'Back', onBack)), icon: face.set };
}

export function connectScreen({ online, seat, onBack, onHost, onJoin }) {
  const el = h('div', { class: 'multi' },
    h('div', { class: 'multi-head' }, h('h1', {}, online ? 'Online' : 'Bluetooth')),
    comeback(seat),
    h('div', { class: 'multi-choices' }, circle('Host', 'Open a room', onHost), circle('Join', 'Find a room', onJoin)),
    h('p', { class: 'hint' }, online ? 'Everyone needs this game and an internet connection. Android and iPhone can play together.'
      : 'Everyone needs this app and Bluetooth on, in the same room.'));
  return { el, felt: 'plain', back: onBack, rail: rail(button('plain', 'Back', onBack)) };
}

/** One row for every seat, always: people first, then open seats, then CPUs for anything above the player limit. */
function playerList(onRemove) {
  const el = h('ol', { class: 'players' });
  let people = 0;
  let last = null;
  let faces = [];
  const show = (urls) => { faces = urls; if (last) draw(...last); };
  const draw = (lobby, me) => {
    last = [lobby, me];
    const rows = [];
    for (let i = 0; i < RULES.seats; i++) {
      const p = lobby.players[i];
      if (p) {
        rows.push(h('li', { class: `person${i === me ? ' me' : ''}` }, faces[i] ? h('img', { class: 'face-dot', src: faces[i], alt: '' }) : use('chip-' + [500, 2500, 10000, 50000, 100000, 250][i], 'chip-art'),
          h('span', { class: 'pname' }, p.name), h('span', { class: 'pstate' }, p.host ? 'Host' : p.ready ? 'Ready' : 'Not ready'),
          onRemove && !p.host ? button('remove', 'Remove', () => onRemove(i, p.name)) : ''));
      } else if (i < lobby.max) {
        rows.push(h('li', { class: 'open' }, h('i', { class: 'spot' }), h('span', { class: 'pname' }, 'Open seat'), h('span', { class: 'pstate' }, 'Waiting for a player')));
      } else {
        rows.push(h('li', { class: 'cpu' }, h('i', { class: 'spot' }), h('span', { class: 'pname' }, 'CPU'), h('span', { class: 'pstate' }, 'Computer player')));
      }
    }
    el.replaceChildren(...rows);
    if (people && lobby.players.length > people) sound.play('ding'); // somebody came in
    people = lobby.players.length;
  };
  return { el, draw, show };
}

export function hostScreen({ online, code, listed, onListed, room, options, onRoom, onOptions, onRemove, onBack, onStart, onInvite }) {
  const nameInput = h('input', { type: 'text', maxLength: 16, value: room.name, autocomplete: 'off', spellcheck: false, enterkeyhint: 'done', 'aria-label': 'Room name' });
  nameInput.addEventListener('input', () => onRoom({ name: nameInput.value }));
  const passInput = h('input', { type: 'text', maxLength: 20, value: room.password, placeholder: 'Type a password', autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, enterkeyhint: 'done', 'aria-label': 'Room password' });
  const passRow = h('div', { class: 'pass-row' }, passInput);
  const passwordNow = () => (locked.el.on ? passInput.value : '');
  passInput.addEventListener('input', () => { onRoom({ password: passwordNow() }); check(); });
  for (const i of [nameInput, passInput]) i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); });
  const locked = checkbox('Password required', null, Boolean(room.password), (on) => {
    toggle(passRow, 'on', on);
    onRoom({ password: passwordNow() });
    check();
    if (on) passInput.focus();
  });
  toggle(passRow, 'on', Boolean(room.password));
  const count = choice('Players allowed', Array.from({ length: RULES.seats - 1 }, (_, i) => i + 2).map((n) => ({ value: n, label: String(n) })), room.max, (v) => onRoom({ max: v }));
  const o = gameOptions(options, onOptions, true);
  const list = playerList(onRemove);
  const status = h('p', { class: 'searching' });
  const problem = h('div', { class: 'problem' });
  // Only shown once the web copy has answered, so the link always leads somewhere.
  const invite = online ? h('div', { class: 'invite gone' }, button('act', 'Copy invite link', onInvite), h('span', {}, 'No app needed: it opens in a browser')) : null;
  const start = button('deal on', 'Start', onStart);
  const check = () => { start.disabled = locked.el.on && !passInput.value; };
  const el = h('div', { class: 'page split' },
    h('div', { class: 'pane scroll' }, h('h1', {}, online ? 'Host online' : 'Host a room'),
      online ? h('div', { class: 'code-card' }, h('span', {}, 'Room code'), h('strong', { class: 'code' }, spokenCode(code)), h('span', {}, 'Friends type this under Join')) : null,
      invite,
      h('div', { class: 'field' }, h('div', { class: 'label' }, 'Room name'), nameInput),
      online ? h('div', { class: 'field' }, checkbox('Show in the list of open rooms', 'Off means only people with the code can find it', listed, onListed).el) : null,
      h('div', { class: 'field' }, locked.el, passRow), count.el, h('p', { class: 'hint' }, 'CPUs take any seat that nobody fills.'),
      o.blazing, o.chart, o.money, o.time),
    h('div', { class: 'pane' }, h('div', { class: 'list-head' }, h('h2', {}, 'Players'), status), problem, list.el));
  check();
  return {
    el,
    felt: 'plain',
    back: onBack,
    rail: rail(button('plain', 'Close room', onBack), start),
    lobby(state) {
      list.draw(state, 0);
      count.set(state.max);
      count.buttons.forEach((b, i) => { b.disabled = i + 2 < state.players.length; });
      const open = state.max - state.players.length;
      this.words = open > 0 ? (online ? 'Waiting for players' : 'Looking for nearby players') : 'The room is full';
      this.busy = open > 0;
      this.refresh();
    },
    faces: list.show,
    hosting(ok) { this.live = ok; this.refresh(); },
    canInvite() { if (invite) toggle(invite, 'gone', false); },
    refresh() {
      toggle(status, 'live', this.live && this.busy);
      text(status, this.live ? this.words || '' : online ? 'Connecting' : 'Turning on Bluetooth');
    },
    problem(node) {
      problem.replaceChildren(...(node ? [node] : []));
      toggle(status, 'gone', Boolean(node));
    },
  };
}

export function joinScreen({ online, seat, onBack, onPick, onCode }) {
  const status = h('p', { class: 'searching live' }, 'Searching, refreshes every 2 seconds');
  const list = h('ul', { class: 'rooms' });
  const problem = h('div', { class: 'problem' });
  const empty = h('div', { class: 'empty' }, h('strong', {}, 'No rooms yet'),
    h('p', {}, online ? 'Ask a friend to open Multiplayer, then Online, and tap Host. The room shows up here, or you can type its code.'
      : 'On the other phone, open Multiplayer, then Bluetooth, and tap Host. Keep the phones within a few steps of each other.'));
  const typed = h('input', { type: 'text', maxLength: CODE_LENGTH + 2, placeholder: 'ABC 234', autocomplete: 'off', autocapitalize: 'characters', autocorrect: 'off', spellcheck: false, enterkeyhint: 'go', 'aria-label': 'Room code' });
  const enter = button('act main', 'Join', () => { const c = tidyCode(typed.value); if (c.length === CODE_LENGTH) { typed.blur(); onCode(c); } });
  const ready = () => { enter.disabled = tidyCode(typed.value).length !== CODE_LENGTH; };
  typed.addEventListener('input', ready);
  typed.addEventListener('keydown', (e) => { if (e.key === 'Enter') enter.click(); });
  ready();
  const byCode = online ? h('div', { class: 'by-code' }, h('span', {}, 'Have a code?'), typed, enter) : null;
  const el = h('div', { class: 'page join' }, h('div', { class: 'join-head' }, h('h1', {}, online ? 'Rooms online' : 'Rooms nearby'), status), byCode, problem, empty, list);
  const rows = new Map();
  return {
    el,
    felt: 'plain',
    back: onBack,
    rail: rail(button('plain', 'Back', onBack)),
    rooms(found) {
      toggle(empty, 'gone', found.length > 0);
      const keep = new Set(found.map((r) => r.id));
      for (const [id, row] of rows) if (!keep.has(id)) { row.el.remove(); rows.delete(id); }
      found.forEach((room) => {
        let row = rows.get(room.id);
        if (!row) {
          const name = h('span', { class: 'rname' });
          const lock = use('i-lock', 'rlock');
          const info = h('span', { class: 'rinfo' });
          const b = button('room', null, () => onPick(row.room));
          b.append(h('span', { class: 'rtitle' }, name, lock), info);
          row = { el: h('li', {}, b), name, lock, info, b };
          rows.set(room.id, row);
          list.append(row.el);
        }
        row.room = room;
        const full = room.players >= room.max;
        const other = !sameVersion(room); // a phone with an older or newer version of the app
        const mine = Boolean(seat && seat(room)); // the game this player fell out of
        text(row.name, room.name);
        row.lock.style.display = room.locked ? '' : 'none';
        text(row.info, other ? 'Needs the same app version' : mine ? 'Your seat is still there' : room.playing ? 'Game in progress' : full ? 'Full' : `${room.players} of ${room.max} players`);
        row.b.disabled = other || (!mine && (room.playing || full));
        row.b.setAttribute('aria-label', `${room.name}, ${row.info.textContent}${room.locked ? ', password required' : ''}`);
      });
    },
    problem(node) {
      problem.replaceChildren(...(node ? [node] : []));
      if (byCode) toggle(byCode, 'gone', Boolean(node));
      toggle(status, 'gone', Boolean(node));
      toggle(empty, 'blocked', Boolean(node));
      toggle(list, 'gone', Boolean(node));
    },
  };
}

export function lobbyScreen({ onBack, onReady }) {
  const title = h('h1', {});
  const list = playerList(null);
  const facts = h('dl', { class: 'facts' });
  const ready = button('deal on', 'Ready', () => { onReady(!ready.on); });
  const note = h('p', { class: 'hint' });
  const el = h('div', { class: 'page split' },
    h('div', { class: 'pane' }, h('div', { class: 'list-head lobby-head' }, title, note), list.el),
    h('div', { class: 'pane scroll' }, h('h2', {}, 'This table'), facts));
  return {
    el,
    felt: 'plain',
    back: onBack,
    rail: rail(button('plain', 'Leave room', onBack), ready),
    faces: list.show,
    lobby(state, me) {
      text(title, state.name);
      const mine = state.players[me];
      ready.on = Boolean(mine && mine.ready);
      text(ready, ready.on ? 'Not ready' : 'Ready');
      toggle(ready, 'quiet', ready.on);
      text(note, ready.on ? 'Waiting for the host' : 'Tap Ready to play');
      list.draw(state, me);
      facts.replaceChildren(...describeOptions(state.options).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v))));
    },
  };
}

/** Rules, payouts and house odds. Main bet and Tie: measured over 120 million hands played by this
    app's own code. Match, 7s and insurance: exact, from a full six-deck shoe. */
export function rulesBody() {
  const table = (rows, head) => h('table', { class: 'pays' }, head ? h('thead', {}, h('tr', {}, head.map((t) => h('th', { scope: 'col' }, t)))) : null,
    h('tbody', {}, rows.map(([a, ...rest]) => h('tr', {}, h('th', { scope: 'row' }, a), rest.map((t) => h('td', {}, t))))));
  return h('div', { class: 'rules' },
    h('section', {}, h('h3', {}, 'How it\u2019s played'),
      h('ul', {},
        h('li', {}, 'Get closer to 21 than the house without going over.'),
        h('li', {}, 'The house draws to 16 and stands on every 17.'),
        h('li', {}, 'Six decks, shuffled when the yellow card comes up. Players take turns to cut.'),
        h('li', {}, 'Double any first two cards for one more card, also after a split.'),
        h('li', {}, 'Split a pair, up to four hands. Split aces get one card each.'),
        h('li', {}, 'Bet $1 to $10,000 on your hand, and up to $1,000 on each side bet.'),
        h('li', {}, 'Play money only.'))),
    h('section', {}, h('h3', {}, 'Match'),
      h('p', {}, 'Your first two cards against the house\u2019s face-up card.'),
      table(MATCHES.map((x) => [x.name, odds(x.pays), chanceOf(x.once)]), ['', 'Pays', 'Comes up']),
      h('h3', {}, 'Tie'),
      h('p', {}, `Your hand finishes level with the house: ${odds(TIE_PAYS)}, about 1 hand in 12. Going over 21 loses it at once. If you split, it rides on your first hand.`)),
    h('section', {}, h('h3', {}, 'Payouts'),
      table([['Winning hand', '1 to 1', '0.4%'], ['Blackjack', '3 to 2', ''], ['Tie', `${TIE_PAYS} to 1`, '5.3%'], ['Match', 'see left', '4.1%'], ['7s', 'see below', '8.2%'], ['Insurance', '2 to 1', '7.4%']], ['Bet', 'Pays', 'House edge']),
      h('p', { class: 'small' }, 'House edge is what the house keeps from each bet on average, for a player who follows the strategy chart.')),
    h('section', { class: 'sevens' },
      h('div', {}, h('h3', {}, use('i-flame'), '7s, in Blazing Blackjack'),
        h('p', {}, 'Tick Blazing Blackjack before a game to add this bet. It needs a 7 in your first two cards. If both are 7s, the house\u2019s face-up card can make it three. Only the best line pays, right after the deal.')),
      table(SEVENS.map((l) => [l.name, odds(l.pays), chanceOf(l.once)]), ['', 'Pays', 'Comes up'])));
}
