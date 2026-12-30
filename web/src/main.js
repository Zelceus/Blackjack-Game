import './polyfills.js';
import { RealClock } from './core/clock.js';
import { RULES } from './core/rules.js';
import { DEFAULT_OPTIONS, Table } from './core/table.js';
import { ClientSession, RoomFinder } from './net/client.js';
import { HOLD, HostSession, cleanPlayerName, cleanRoomName } from './net/host.js';
import { sameVersion } from './net/advert.js';
import { IconBook } from './net/icons.js';
import { Native } from './native.js';
import { OnlineRadio, spokenCode } from './net/online.js';
import { canInvite, copyText, inviteLink, invitedTo } from './net/site.js';
import { installArt } from './ui/art.js';
import { Dialogs, Toasts } from './ui/dialogs.js';
import { button, h, toggle, use } from './ui/dom.js';
import { drawFelt } from './ui/felt.js';
import { iconPicker } from './ui/icon.js';
import { computeLayout } from './ui/layout.js';
import { connectScreen, homeScreen, hostScreen, joinScreen, lobbyScreen, multiScreen, rulesBody, soloScreen, styleButton, stylePicker } from './ui/screens.js';
import { slider } from './ui/options.js';
import { skins } from './ui/skins.js';
import { VOLUME, sound } from './ui/sound.js';
import { TableScreen } from './ui/table.js';

const STORE = 'blazin-blackjack';

/** In a solo game the person sits near the middle, with CPUs on both sides. */
const SOLO_SEAT = 2;

/** For how long to offer the way back to a game someone left or fell out of. */
const SEAT_KEPT = 3 * 3600 * 1000;

const BLUETOOTH = {
  off: ['Bluetooth is off', 'Turn it on to play with phones nearby.', 'Turn on Bluetooth'],
  denied: ['Allow nearby devices', 'The app needs this permission to find other phones over Bluetooth. It is used for nothing else.', 'Allow'],
  blocked: ['Bluetooth permission is off', 'Allow it for Blazin\u2019 Blackjack in your phone\u2019s settings, then come back here.', 'Open settings'],
  location: ['Location is off', 'This version of Android only searches for Bluetooth phones while Location is on. Your location is never read or stored.', 'Open location settings'],
  noadvert: ['This phone can\u2019t host', 'Its Bluetooth can\u2019t announce a room. It can still join a room on another phone.', null],
  unsupported: ['No Bluetooth here', 'This needs the app on a phone with Bluetooth. You can still play with friends under Online.', null],
};

const INTERNET = {
  offline: ['Can\u2019t get online', 'Check that Wi-Fi or mobile data is on. The game keeps trying by itself.', 'Try again'],
};

const GOODBYE = {
  closed: ['The room was closed', 'The host ended the room.'],
  kicked: ['You were removed', 'The host took you out of the room.'],
  full: ['The room is full', 'Every player seat is taken.'],
  playing: ['The game has already started', 'Ask the host to go back to the lobby so you can join.'],
  tries: ['Too many wrong passwords', 'Ask the host for the password, then try again.'],
  version: ['Different app versions', 'Both phones need the same version of Blazin\u2019 Blackjack.'],
  connect: ['Couldn\u2019t connect', 'Move the phones closer together and try again.'],
  timeout: ['The room didn\u2019t answer', 'Move the phones closer together and try again.'],
  lost: ['Connection lost', 'The host\u2019s phone is out of range or the app was closed.'],
};
// The same endings, where distance has nothing to do with it.
const GOODBYE_ONLINE = {
  connect: ['Couldn\u2019t connect', 'The room didn\u2019t answer. It may have just closed. Check your internet connection and try again.'],
  timeout: ['The room didn\u2019t answer', 'Check your internet connection and try again.'],
  lost: ['Connection lost', 'The host went offline, or your internet connection dropped for too long.'],
};

/** For a player who had a seat, and finds it gone. */
const SEAT_GONE = ['Your seat is gone', 'The host has started another game since. Ask them to go back to the lobby so you can join.'];

class App {
  constructor() {
    this.root = document.getElementById('app');
    const outdated = document.getElementById('outdated'); // only for phones that can't get this far
    if (outdated) outdated.remove();
    installArt();
    this.feltEl = h('div', { id: 'felt' });
    this.stage = h('div', { id: 'stage' });
    this.railHolder = h('div', { id: 'rails' });
    const dialogs = h('div', { id: 'dialogs' });
    this.root.append(this.feltEl, this.stage, this.railHolder, dialogs, h('div', { class: 'turn-phone' }, 'Turn your phone sideways to play.'));
    this.dialogs = new Dialogs(dialogs);
    this.toasts = new Toasts(this.root);
    this.native = new Native();
    this.internet = new OnlineRadio({ clock: new RealClock() });
    this.online = false; // which of the two multiplayer menus we are in
    this.saved = this._load();
    this.sound = sound;
    sound.set(this.saved.sound);
    this.skins = skins;
    skins.use(this.saved.style);
    this.icons = new IconBook(); // pictures of the player icons, by id
    this.icon = this.saved.icon ? this.icons.add(this.saved.icon) : '';
    this.faces = []; // the pictures at the current table, by seat
    this.screen = null;
    this.session = null; // the host or client session, if there is one
    this.solo = null; // { table, clock }
    this.settling = Promise.resolve(); // the last Bluetooth session finishing up
    this.nativeSafe = null;
    this.edge = h('div', { style: 'position:absolute;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' });
    this.root.append(this.edge);

    this.native.on('insets', (e) => { this.nativeSafe = { t: e.t || 0, r: e.r || 0, b: e.b || 0, l: e.l || 0 }; this.fit(); });
    this.native.on('back', () => this.back());
    this.native.on('hide', () => this._visible(false));
    this.native.on('show', () => this._visible(true));
    document.addEventListener('visibilitychange', () => this._visible(!document.hidden));
    window.addEventListener('resize', () => this.fit());
    this.root.addEventListener('click', (e) => this._tapped(e), true);
    window.addEventListener('online', () => this.internet.wake());
    window.addEventListener('hashchange', () => this._invited());
    // The apps may make sound from the start; a web page has to wait for the first tap.
    if (this.native.available) sound.wake();
    this.home();
    this.native.post({ c: 'hello' });
    if (!this._invited()) this._offerSeat();
  }

  // ---------------------------------------------------------------- saved choices

  _load() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(STORE)) || {}; } catch (e) { /* first run, or storage is off */ }
    const options = (o) => {
      const out = { ...DEFAULT_OPTIONS };
      for (const k of Object.keys(out)) if (o && typeof o[k] === typeof out[k]) out[k] = o[k];
      return out;
    };
    // Until version 1.3 the music and the effects could only be on or off.
    const volume = (key) => { const v = s.sound && s.sound[key]; return typeof v === 'number' && v >= 0 && v <= 1 ? v : v === false ? 0 : VOLUME[key]; };
    return {
      slid: Boolean(s.slid), // has found out that a bet can be slid off the table
      name: typeof s.name === 'string' ? s.name.slice(0, 12) : '',
      solo: options(s.solo),
      host: options(s.host || { betSeconds: 30, turnSeconds: 30 }),
      // Before version 1.2 a table had four seats, so a saved 4 was only the most there was.
      room: { name: (s.room && String(s.room.name || '').slice(0, 16)) || '', max: (s.six && s.room && Number(s.room.max)) || RULES.seats, listed: !(s.room && s.room.listed === false) },
      six: true,
      sound: { music: volume('music'), effects: volume('effects'), muted: Boolean(s.sound && s.sound.muted) },
      style: String(s.style || 'classic'), // of the cards, and only on this phone
      icon: typeof s.icon === 'string' ? s.icon : '', // the player's picture, as a small JPEG
      seat: s.seat && typeof s.seat.token === 'string' ? s.seat : null, // the last shared game, see _keepSeat()
    };
  }

  _save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.saved)); } catch (e) { /* not important */ }
  }

  // ---------------------------------------------------------------- sound

  /** Every button pops, except those that make a sound of their own. */
  _tapped(e) {
    sound.wake();
    const b = e.target.closest && e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('chip') || b.classList.contains('cut-it') || b.classList.contains('style') || b.slid) return;
    sound.play('button-pop');
  }

  /** The two volume sliders and the button that mutes everything, for the menus. */
  _volume() {
    const { saved } = this;
    const el = h('div', { class: 'volume' });
    const change = (patch) => {
      Object.assign(saved.sound, patch);
      sound.set(patch);
      show();
    };
    // Whoever moves a slider wants to hear something, so that ends the mute.
    const row = (label, key, done) => slider(label, saved.sound[key], (v) => change({ [key]: v, muted: false }), () => { this._save(); if (done) done(); });
    const mute = button('act mute', null, () => {
      const was = saved.sound.muted;
      change({ muted: !was });
      this._save();
      if (was) sound.play('button-pop');
    });
    const show = () => {
      const { muted } = saved.sound;
      toggle(el, 'muted', muted);
      toggle(mute, 'on', muted);
      mute.setAttribute('aria-pressed', String(muted));
      mute.replaceChildren(use(muted ? 'i-mute' : 'i-sound'), muted ? 'Unmute' : 'Mute all');
    };
    el.append(row('Music', 'music').el, row('Effects', 'effects', () => sound.play('chips')).el, mute);
    show();
    return el;
  }

  soundMenu() {
    this.dialogs.open({ title: 'Sound', body: this._volume(), onDismiss: () => {}, actions: [{ label: 'Done', look: 'main' }] });
  }

  /** Card styles can be changed at any moment, also in the middle of a hand. Nobody else sees it. */
  styles() {
    const { body, about } = stylePicker((id) => {
      if (id === this.saved.style) return;
      this.saved.style = id;
      this._save();
      skins.use(id);
      sound.play('shimmer');
    });
    this.dialogs.open({ title: 'Card style', body, aside: about, wide: true, onDismiss: () => {}, actions: [{ label: 'Done', look: 'main' }] });
  }

  // ---------------------------------------------------------------- the player's icon

  playerIcon() {
    const { el, finish } = iconPicker({ url: this.icons.url(this.icon), onSave: (data) => this._setIcon(data) });
    this.dialogs.open({ title: 'Player icon', body: el, onDismiss: () => {}, actions: [{ label: 'Done', run: finish }] });
  }

  _setIcon(data) {
    this.icon = data ? this.icons.add(data) : '';
    this.saved.icon = this.icon ? data : '';
    this._save();
    if (this.session) this.session.setIcon(this.icon);
    if (this.solo) this._facesFor(Array.from({ length: RULES.seats }, (_, i) => (i === SOLO_SEAT ? this.icon : '')));
    if (this.screen.icon) this.screen.icon(this.icons.url(this.icon));
  }

  /** Show whose icon is whose: `ids` in the order of the seats, or of the list in the lobby. */
  _facesFor(ids) {
    if (this.icon && !this.icons.has(this.icon)) this.icons.add(this.saved.icon); // the book only holds so many
    this.faces = ids.map((id) => (id ? this.icons.url(id) : null));
    if (this.screen instanceof TableScreen) this.screen.showFaces(this.faces);
    else if (this.screen.faces) this.screen.faces(this.faces);
  }

  // ---------------------------------------------------------------- frame

  show(screen) {
    if (this.screen && this.screen.destroy) this.screen.destroy();
    this.dialogs.close();
    this.screen = screen;
    if (!(screen instanceof TableScreen)) sound.menuMusic();
    this.stage.replaceChildren(screen.el);
    this.railHolder.replaceChildren(...(screen.rail ? [screen.rail] : []));
    // The sound and the card styles are within reach on every screen; at the table they are in its menu.
    const middle = screen.rail && !(screen instanceof TableScreen) && screen.felt !== 'home' && screen.rail.querySelector('.centre');
    if (middle) middle.replaceChildren(button('plain', 'Sound', () => this.soundMenu()), button('plain', 'Card styles', () => this.styles()), button('plain', 'Player icon', () => this.playerIcon()));
    this.feltKey = '';
    this.fit();
  }

  fit() {
    const width = this.root.clientWidth;
    const height = this.root.clientHeight;
    if (!width || !height) return;
    const css = getComputedStyle(this.edge);
    const n = this.nativeSafe || { t: 0, r: 0, b: 0, l: 0 };
    const safe = {
      t: Math.max(n.t, parseFloat(css.paddingTop) || 0),
      r: Math.max(n.r, parseFloat(css.paddingRight) || 0),
      b: Math.max(n.b, parseFloat(css.paddingBottom) || 0),
      l: Math.max(n.l, parseFloat(css.paddingLeft) || 0),
    };
    const typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    const short = Boolean(typing) && height < 250; // the keyboard is up on a phone held sideways
    this.root.classList.toggle('short', short);
    this.root.classList.toggle('upright', height > width * 1.05 && !typing);
    const table = this.screen instanceof TableScreen;
    this.root.classList.toggle('at-table', table);
    const l = computeLayout(width, height, safe);
    // Menus keep a comfortable reading size even on the smallest phones, and while the keyboard is up.
    const u = table ? l.u : Math.max(0.94, Math.min(2.2, Math.min((width - safe.l - safe.r) / 760, Math.max(height, typing ? 360 : 0) / 360)));
    this.root.style.setProperty('--u', `${u}px`);
    this.root.style.setProperty('--spare', String(Math.max(0, height / u - 360)));
    for (const el of [this.stage, this.railHolder]) {
      if (table && el === this.stage) { el.style.left = el.style.right = el.style.top = '0'; el.style.bottom = '0'; continue; }
      if (el === this.stage) Object.assign(el.style, { left: `${safe.l}px`, right: `${safe.r}px`, top: `${safe.t}px`, bottom: `${safe.b}px` });
    }
    const rail = this.railHolder.firstElementChild;
    if (rail) Object.assign(rail.style, { left: `${safe.l}px`, right: `${safe.r}px`, bottom: `${safe.b}px` });
    if (table) {
      this.feltEl.style.display = 'none';
      this.screen.resize(width, height, safe);
    } else {
      this.feltEl.style.display = '';
      const kind = this.screen.felt || 'plain';
      const key = [width, height, u, kind, short, safe.t, safe.r, safe.b, safe.l].join();
      if (key !== this.feltKey) {
        this.feltKey = key;
        // On menus the rail lies almost flat, so the page above it has room.
        const flat = kind === 'home' ? l : { ...l, u, rail: 63 * u, base: short ? height + 40 * u : height - safe.b - 63 * u, R: 26000 * u };
        flat.rise = (d) => flat.R - Math.sqrt(flat.R * flat.R - d * d);
        this.feltEl.replaceChildren(drawFelt(flat, kind));
      }
    }
    if (typing) {
      const input = document.activeElement;
      setTimeout(() => { if (document.activeElement === input && input.scrollIntoView) input.scrollIntoView({ block: 'center' }); }, 60);
    }
  }

  back() {
    if (this.dialogs.back()) return;
    if (this.screen instanceof TableScreen) {
      if (this.screen.chart && this.screen.chart.open) this.screen.toggleChart(false);
      else this.tableMenu();
      return;
    }
    if (this.screen.back) this.screen.back();
    else this.native.post({ c: 'quit' });
  }

  _visible(on) {
    // A game nobody else is waiting on simply stops while the app is out of sight.
    sound.sleep(!on);
    if (this.solo) {
      if (!on) this.solo.clock.freeze();
      else if (this.solo.clock.frozenAt !== null) {
        this.solo.clock.unfreeze();
        this.solo.table.refresh(); // so the clock on the screen starts from where it stopped
      }
    }
    // iPhones stop announcing a room while the app is hidden, so announce it again on the way back.
    if (on && this.session instanceof HostSession) this.session.announceAgain();
    if (on) this.internet.wake();
    if (on && this.stayOn) this.awake(true);
    if (on && this.session instanceof ClientSession) this.session.wake();
    if (this.session instanceof HostSession && this.session.phase === 'playing') {
      if (on) this.sessionClock.unfreeze();
      else if (this.session.others === 0 && !this.session.waiting) this.sessionClock.freeze();
    }
    if (on) this.fit();
  }

  awake(on) {
    this.native.post({ c: 'awake', on });
    // In a browser the page has to keep the screen on itself, and ask again after every absence.
    this.stayOn = on;
    if (!this.native.available && navigator.wakeLock) this._keepScreenOn();
  }

  async _keepScreenOn() {
    try {
      if (this.stayOn && !document.hidden && !this.lock) {
        const lock = await navigator.wakeLock.request('screen');
        this.lock = lock;
        lock.addEventListener('release', () => { if (this.lock === lock) this.lock = null; });
      }
      if (!this.stayOn && this.lock) { const { lock } = this; this.lock = null; await lock.release(); }
    } catch (e) { /* low battery, or not allowed: the phone's own setting decides */ }
  }

  // ---------------------------------------------------------------- menus

  home() {
    if (this.unprepare) this.unprepare();
    this.awake(false);
    this.show(homeScreen({ onSolo: () => this.soloSetup(), onMulti: () => this.multi(), onRules: () => this.rules(), onSound: () => this.soundMenu(), onStyles: () => this.styles(), onIcon: () => this.playerIcon() }));
  }

  rules() {
    this.dialogs.open({ title: 'Rules and payouts', body: rulesBody(), wide: true, onDismiss: () => {}, actions: [{ label: 'Close', look: 'main' }] });
  }

  soloSetup() {
    this.show(soloScreen({
      options: this.saved.solo,
      onChange: () => this._save(),
      onBack: () => this.home(),
      onStart: () => this.playSolo(),
    }));
  }

  multi() {
    this.show(multiScreen({
      name: this.saved.name,
      onName: (n) => { this.saved.name = n; this._save(); },
      icon: this.icons.url(this.icon),
      onIcon: () => this.playerIcon(),
      seat: this._comeback(),
      onBack: () => this.home(),
      onBluetooth: () => this.connect(false),
      onOnline: () => this.connect(true),
    }));
  }

  /** Host or Join, for one kind of multiplayer. */
  connect(online) {
    if (this.unprepare) this.unprepare();
    this.online = online;
    this.show(connectScreen({ online, seat: this._comeback(online), onBack: () => this.multi(), onHost: () => this.host(), onJoin: () => this.join() }));
  }

  /** What carries multiplayer at the moment: this phone's Bluetooth, or the internet. */
  get radio() {
    return this.online ? this.internet : this.native.radio;
  }

  // ---------------------------------------------------------------- the table

  /** `fresh` is false for a player coming back to a game that is already going. */
  _openTable(session, seat, options, fresh = true) {
    const screen = new TableScreen({ session, seat, options, safe: { t: 0, r: 0, b: 0, l: 0 }, onMenu: () => this.tableMenu(), hint: !this.saved.slid, onHintUsed: () => { this.saved.slid = true; this._save(); } });
    screen.onNotice = (t) => this.toasts.say(t);
    this.toasts.clear();
    this.show(screen);
    screen.showFaces(this.faces);
    this.awake(true);
    sound.startMusic(fresh);
    return screen;
  }

  _update(view) {
    if (!(this.screen instanceof TableScreen)) return;
    try {
      this.screen.update(view);
    } catch (e) {
      // A drawing slip must never stop the cards from being dealt.
      setTimeout(() => { throw e; });
    }
  }

  playSolo() {
    const options = { ...this.saved.solo };
    const clock = new RealClock();
    const seats = Array.from({ length: RULES.seats }, (_, i) => (i === SOLO_SEAT ? { kind: 'human', name: 'You' } : { kind: 'cpu' }));
    const table = new Table({ seats, options, clock, onChange: (t) => { if (this.solo && this.solo.table === t) this._update(t.view()); } });
    this.solo = { table, clock };
    const seat = SOLO_SEAT;
    this.faces = [];
    this.faces[seat] = this.icons.url(this.icon);
    this._openTable({
      placeBets: (b) => table.placeBets(seat, b),
      ready: (b) => table.ready(seat, b),
      insure: (y) => table.insure(seat, y),
      act: (m, turn) => table.act(seat, m, turn),
      cut: (at, turn) => table.cut(seat, at, turn),
      buyIn: () => table.buyIn(seat),
    }, seat, options);
    if (document.hidden) clock.freeze();
    table.start();
  }

  tableMenu() {
    const { session } = this;
    const actions = [
      { label: 'Keep playing', look: 'main' },
      { label: 'Rules and payouts', run: () => this.rules() },
    ];
    if (session instanceof HostSession) {
      actions.push({ label: 'End the game, back to the lobby', run: () => session.backToLobby() });
      actions.push({ label: 'Close the room', look: 'stop', run: () => this.leaveSession() });
    } else if (session) {
      actions.push({ label: 'Leave, and let a CPU take my seat', look: 'stop', run: () => this.leaveSession() });
    } else {
      actions.push({ label: 'Leave the table', look: 'stop', run: () => this.leaveSolo() });
    }
    const go = (run) => () => { d.close(); if (run) run(); };
    const d = this.dialogs.open({
      title: 'Menu',
      onDismiss: () => {},
      body: h('div', { class: 'menu-cols' },
        h('div', {}, this._volume(), styleButton(go(() => this.styles())), this._iconButton(go(() => this.playerIcon()))),
        h('div', {}, actions.map((a) => button(`act ${a.look || ''}`, a.label, go(a.run))))),
    });
    d.box.classList.add('table-menu');
  }

  _iconButton(onTap) {
    const b = button('act icon-now', null, onTap);
    const url = this.icons.url(this.icon);
    b.append(url ? h('img', { src: url, alt: '' }) : use('i-person'), 'Player icon');
    return b;
  }

  leaveSolo() {
    if (this.solo) this.solo.table.stop();
    this.solo = null;
    this.home();
  }

  // ---------------------------------------------------------------- multiplayer

  /** Gets Bluetooth or the internet ready, explaining anything the player has to do. */
  _prepare(role, screen, onReady) {
    if (this.unprepare) this.unprepare();
    const { online, radio } = this;
    let ready = false;
    let last = null;
    const gone = () => this.screen !== screen;
    const apply = (state) => {
      if (gone() || (state === last && state !== 'ready')) return;
      last = state;
      if (state === 'ready') {
        screen.problem(null);
        if (!ready) { ready = true; onReady(); }
        return;
      }
      const [title, words, label] = online ? INTERNET.offline : BLUETOOTH[state] || BLUETOOTH.unsupported;
      const act = () => {
        if (state === 'blocked') this.native.post({ c: 'settings', page: 'app' });
        else if (state === 'location') this.native.post({ c: 'settings', page: 'location' });
        else { last = null; if (online) screen.problem(null); radio.command({ c: 'prepare', role, ask: true }); }
      };
      screen.problem(h('div', { class: 'trouble' }, h('strong', {}, title), h('p', {}, words), label ? button('act main', label, act) : null));
    };
    if (!online && !this.native.available) { apply('unsupported'); return; }
    const offs = [
      radio.on('radio', (e) => { if (e.role === role) apply(e.s); }),
      // Coming back from the settings screen: look again without asking.
      this.native.on('show', () => { if (!gone() && last !== 'ready') { last = null; radio.command({ c: 'prepare', role, ask: false }); } }),
      () => { if (online) this.internet.unprepare(); },
    ];
    this.unprepare = () => { for (const off of offs) off(); this.unprepare = null; };
    radio.command({ c: 'prepare', role, ask: true });
  }

  async host() {
    this.saved.room.name = this.saved.room.name || cleanRoomName(`${cleanPlayerName(this.saved.name)}\u2019s room`.replace('\u2019', "'"));
    const room = { ...this.saved.room, password: '' };
    const { online } = this;
    const code = online ? this.internet.newCode() : null;
    const screen = hostScreen({
      online,
      code,
      listed: room.listed,
      onListed: (on) => {
        room.listed = this.saved.room.listed = on;
        this._save();
        if (session) this.internet.setListed(on);
      },
      room,
      options: this.saved.host,
      onRoom: (patch) => {
        Object.assign(room, patch);
        this.saved.room = { name: room.name, max: room.max, listed: room.listed };
        this._save();
        if (session) { session.setRoom(patch); }
      },
      onOptions: (o) => { this._save(); if (session) session.setOptions(o); },
      onRemove: (i, name) => this.dialogs.open({
        title: `Remove ${name}?`, body: null, onDismiss: () => {},
        actions: [{ label: 'Cancel' }, { label: 'Remove', look: 'stop', run: () => session && session.players[i] && session.players[i].name === name && session.kick(i) }],
      }),
      onBack: () => (session ? this.leaveSession() : this.connect(online)),
      onStart: () => session && session.start(),
      onInvite: () => this._invite(code),
    });
    let session = null;
    screen.lobby({ players: [{ name: cleanPlayerName(this.saved.name), host: true, ready: true }], max: room.max });
    this.show(screen);
    this.awake(true);
    await this.settling;
    if (this.screen !== screen) return;
    this._prepare('host', screen, () => {
      const clock = new RealClock();
      this.sessionClock = clock;
      if (online) this.internet.setRoom({ code, listed: room.listed });
      session = new HostSession({
        radio: this.radio,
        clock,
        name: this.saved.name,
        icon: this.icon,
        icons: this.icons,
        room,
        options: this.saved.host,
        ui: {
          lobby: (state) => {
            if (this.session !== session) return;
            if (this.screen !== screen) { this.show(screen); this.awake(true); }
            screen.lobby(state);
          },
          started: (seat, options) => { this._openTable(session, seat, options).onHold = () => session.stopWaiting(); },
          view: (v) => { if (this.session === session) this._update(v); },
          notice: (t, shown) => { if (!shown) this.toasts.say(t); },
          away: (state) => { if (this.session === session) this._away(state); },
          faces: (ids) => { if (!this.session || this.session === session) this._facesFor(ids); },
          hosting: (ok) => screen.hosting(ok),
        },
      });
      this.session = session;
      session.open();
      if (online) canInvite().then((yes) => { if (yes) screen.canInvite(); });
    });
  }

  async _invite(code) {
    const link = inviteLink(code);
    if (await copyText(link)) this.toasts.say('Link copied. Paste it in a message to your friends.');
    else this._say(['Send your friends this link', h('p', { class: 'link' }, link)]);
  }

  /** The page was opened from an invite link: straight to that room, once they've said who they are. */
  _invited() {
    const code = invitedTo(location.hash);
    if (!code) return false;
    history.replaceState(null, '', location.pathname + location.search); // so a refresh doesn't ask again
    if (this.session || this.solo) { this.toasts.say(`Leave this game first, then join room ${spokenCode(code)}.`); return true; }
    const name = h('input', { type: 'text', maxLength: 12, value: this.saved.name, placeholder: 'Your name', autocomplete: 'off', spellcheck: false, enterkeyhint: 'go', 'aria-label': 'Your name' });
    const go = () => {
      dialog.close();
      this.saved.name = name.value;
      this._save();
      this.online = true;
      this.join(code);
    };
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { name.blur(); go(); } });
    const dialog = this.dialogs.open({
      title: `You\u2019re invited to room ${spokenCode(code)}`,
      body: h('div', { class: 'veri' }, name, button('act main', 'Join', go), button('act', 'Not now', () => dialog.dismiss())),
      onDismiss: () => {},
    });
    return true;
  }

  // ---------------------------------------------------------------- back to a game after leaving it

  /** Remember the way back to this game. The host knows the player by the token. */
  _keepSeat(session, online) {
    const { room, token } = session;
    this.saved.seat = { online, id: room.id, code: online ? room.address : null, name: room.name, token, at: Date.now() };
    this._save();
  }

  _dropSeat() {
    this.saved.seat = null;
    this._save();
  }

  /** The seat to go back to, if there is one that may still be there. */
  _seat() {
    const { seat } = this.saved;
    return seat && !this.session && Date.now() - seat.at < SEAT_KEPT ? seat : null;
  }

  /** The same for the menus, or only for one kind of multiplayer. */
  _comeback(online) {
    const seat = this._seat();
    if (!seat || (online !== undefined && seat.online !== online)) return null;
    return { name: seat.name, onBack: () => this.rejoin(), onForget: () => this._dropSeat() };
  }

  /** The app was closed, or crashed, in the middle of a shared game. Asked once; the menus keep offering it. */
  _offerSeat() {
    const seat = this._seat();
    if (!seat || seat.asked) return;
    seat.asked = true;
    this._save();
    this.dialogs.open({
      title: 'Go back to your game?',
      body: `You were playing at \u201c${seat.name}\u201d. A CPU is keeping your seat.`,
      onDismiss: () => {},
      actions: [{ label: 'Not now' }, { label: 'Go back', look: 'main', run: () => this.rejoin() }],
    });
  }

  rejoin() {
    const seat = this._seat();
    if (!seat) return;
    this.online = seat.online;
    this.join(null, seat);
  }

  /** Who is missing from the table, and whether the game waits for them. */
  _away(state) {
    if (this.screen instanceof TableScreen) this.screen.away(state);
  }

  /** The list of rooms; with a `code`, or a `seat` in a game, on to that room as soon as it answers. */
  async join(code, seat) {
    const finderClock = new RealClock();
    let finder = null;
    const { online } = this;
    const screen = joinScreen({
      online,
      seat: (room) => { const kept = this._seat(); return kept && kept.online === online && this._isAt(room, kept); },
      onBack: () => this.connect(online),
      onPick: (room) => this._joinRoom(room, finder),
      onCode: (code) => this._joinCode(code, () => finder, screen),
    });
    this.show(screen);
    this.awake(true);
    screen.destroy = () => { if (finder) finder.stop(); };
    await this.settling;
    if (this.screen !== screen) return;
    this._prepare('join', screen, () => {
      finder = new RoomFinder({ radio: this.radio, clock: finderClock, onList: (rooms) => { screen.found = rooms; screen.rooms(rooms); if (screen.onFound) screen.onFound(rooms); } });
      finder.start();
      if (code) this._joinCode(code, () => finder, screen);
      else if (seat) this._findSeat(seat, () => finder, screen);
    });
  }

  /** Is this the room with that seat in it? */
  _isAt(room, seat) {
    return seat.online ? room.address === seat.code : room.id === seat.id;
  }

  /** Someone typed a room code: wait for that room to answer, then join it like any other. */
  _joinCode(code, finder, screen) {
    this.internet.seek(code);
    this._await({
      screen,
      finder,
      title: `Looking for room ${spokenCode(code)}`,
      words: 'This takes a few seconds.',
      match: (r) => r.address === code,
      within: 12000,
      onFound: (room) => {
        const kept = this._seat();
        if (!sameVersion(room)) this._say(GOODBYE.version);
        else if (kept && kept.online && this._isAt(room, kept)) this._joinRoom(room, finder());
        else if (room.playing) this._say(GOODBYE.playing);
        else if (room.players >= room.max) this._say(GOODBYE.full);
        else this._joinRoom(room, finder());
      },
      onNothing: () => this._say(['No room with that code', `Nothing answered to ${spokenCode(code)}. Check the code, and that the host still has the room open.`]),
    });
  }

  /** Look for the game with this player's seat, and sit back down. */
  _findSeat(seat, finder, screen) {
    if (seat.online) this.internet.seek(seat.code);
    this._await({
      screen,
      finder,
      title: `Going back to ${seat.name}`,
      words: seat.online ? 'Looking for the game\u2026' : 'Looking for the host\u2019s phone\u2026',
      match: (r) => this._isAt(r, seat),
      within: 25000,
      onFound: (room) => { if (sameVersion(room)) this._joinRoom(room, finder()); else this._say(GOODBYE.version); },
      onNothing: () => this.dialogs.open({
        title: `Couldn\u2019t find ${seat.name}`,
        body: seat.online ? 'The host may have closed the room, or lost their internet connection.' : 'The host may have closed the room, or the phones are too far apart.',
        onDismiss: () => {},
        actions: [{ label: 'Give up my seat', run: () => { this._dropSeat(); } }, { label: 'Try again', look: 'main', run: () => this.rejoin() }],
      }),
    });
  }

  /** Wait for one particular room to show up in the list. */
  _await({ screen, finder, title, words, match, within, onFound, onNothing }) {
    const done = () => { screen.onFound = null; clearTimeout(timer); };
    const look = (rooms) => {
      const room = rooms.find(match);
      if (!room || !finder()) return;
      done();
      dialog.close();
      onFound(room);
    };
    const timer = setTimeout(() => {
      if (this.dialogs.current !== dialog) return;
      done();
      onNothing();
    }, within);
    const dialog = this.dialogs.open({ title, body: words, actions: [{ label: 'Cancel', run: done }], onDismiss: done });
    screen.onFound = look;
    look(screen.found || []);
  }

  _say([title, words]) {
    this.dialogs.open({ title, body: words, onDismiss: () => {}, actions: [{ label: 'OK', look: 'main' }] });
  }

  _joinRoom(room, finder) {
    if (this.session) return;
    if (finder) finder.stop();
    const clock = new RealClock();
    this.sessionClock = clock;
    let lobby = null;
    let passwordBox = null;
    let started = false; // the opening tune is for the start of a game, not for coming back to it
    const cancel = () => this.leaveSession(() => this.join());

    const askPassword = (info) => {
      if (passwordBox && this.dialogs.current === passwordBox.dialog) {
        passwordBox.wrong(info);
        return;
      }
      const input = h('input', { type: 'text', maxLength: 20, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: false, enterkeyhint: 'go', 'aria-label': 'Password' });
      const wrong = h('p', { class: 'wrong', role: 'alert' });
      const verify = button('act main', 'Verify', () => {
        if (!input.value || verify.disabled) return;
        verify.disabled = true;
        wrong.textContent = 'Checking\u2026';
        session.tryPassword(input.value);
      });
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') verify.click(); });
      const dialog = this.dialogs.open({
        title: `${info.room.name} needs a password`,
        // Everything on one line, so it all stays in sight above the keyboard.
        body: [h('div', { class: 'veri' }, input, verify, button('act', 'Cancel', () => dialog.dismiss())), wrong],
        onDismiss: cancel,
      });
      passwordBox = {
        dialog,
        wrong: (i) => {
          verify.disabled = false;
          if (!i.wrong) return;
          wrong.textContent = `That password isn\u2019t right. ${i.left} ${i.left === 1 ? 'try' : 'tries'} left.`;
          input.value = '';
          input.focus();
        },
      };
      if (info.wrong) passwordBox.wrong(info);
      input.focus();
    };

    const { online } = this;
    const kept = this._seat();
    const mine = kept && kept.online === online && this._isAt(room, kept) ? kept : null; // coming back to a game
    const session = new ClientSession({
      radio: this.radio,
      clock,
      name: this.saved.name,
      icon: this.icon,
      icons: this.icons,
      room,
      token: mine ? mine.token : null,
      ui: {
        status: (state, info) => {
          if (this.session !== session) return;
          if (state === 'connecting') this.dialogs.open({ title: mine ? `Going back to ${room.name}` : `Joining ${room.name}`, body: online ? 'Connecting\u2026' : 'Connecting over Bluetooth\u2026', actions: [{ label: 'Cancel', run: cancel }], onDismiss: cancel });
          else if (state === 'password') askPassword(info);
          else if (state === 'reconnecting' && session.inGame && this.screen instanceof TableScreen) {
            // The table stays in sight, with a light on this player's own seat.
            this.dialogs.close();
            this.screen.away({ paused: true, seats: [{ seat: session.seat, left: session.waits ? HOLD : 0 }] });
          } else if (state === 'reconnecting') {
            this.dialogs.open({ title: 'Connection lost', body: 'Getting you back into the room.', actions: [{ label: 'Leave the room', look: 'stop', run: () => this.leaveSession() }] });
          } else if (state === 'lobby' || state === 'playing') this.dialogs.close();
          else if (state === 'closed') this._sessionOver(session, info.why);
        },
        lobby: (state, me) => {
          if (this.session !== session) return;
          started = false;
          if (this.saved.seat) this._dropSeat(); // that game has ended
          if (!lobby) lobby = lobbyScreen({ onBack: () => this.leaveSession(), onReady: (r) => session.setReady(r) });
          if (this.screen !== lobby) { this.show(lobby); this.awake(true); }
          lobby.lobby(state, me);
        },
        started: (seat, options) => {
          if (this.session !== session) return;
          this._openTable(session, seat, options, !started && !mine).onLeave = () => this.leaveSession();
          started = true;
          this._keepSeat(session, online);
        },
        view: (v) => {
          if (this.session !== session) return;
          this._update(v);
          if (this.saved.seat && Date.now() - this.saved.seat.at > 60000) this._keepSeat(session, online); // still here
        },
        notice: (t, shown) => { if (!shown) this.toasts.say(t); },
        away: (state) => { if (this.session === session) this._away(state); },
        faces: (ids) => { if (this.session === session) this._facesFor(ids); },
        quiet: (q) => { if (q) this.toasts.say('Waiting for the host\u2019s phone\u2026'); },
      },
    });
    this.session = session;
    session.join();
  }

  _sessionOver(session, why) {
    if (this.session !== session) return;
    this.session = null;
    this.settling = session.leave();
    if (why === 'left') return;
    if (['closed', 'kicked', 'playing', 'full', 'version', 'tries'].includes(why)) {
      const had = session.token !== null && !session.joined; // came for the old seat, and was turned away
      this._dropSeat();
      if (had && why === 'playing') {
        this.join();
        this._say(SEAT_GONE);
        return;
      }
    }
    const words = (this.online && GOODBYE_ONLINE[why]) || GOODBYE[why] || (this.online ? GOODBYE_ONLINE.lost : GOODBYE.lost);
    const wasAtTable = this.screen instanceof TableScreen || this.screen.lobby;
    if (wasAtTable) this.home();
    else this.join();
    if (this._seat() && (wasAtTable || session.inGame)) {
      this.dialogs.open({
        title: words[0],
        body: `${words[1]} Your seat is kept for as long as the game goes on.`,
        onDismiss: () => {},
        actions: [{ label: 'Not now' }, { label: 'Try to get back', look: 'main', run: () => this.rejoin() }],
      });
    } else this._say(words);
  }

  /** Leave whatever room we are in; `next` says where to go (back to Host and Join by default). */
  leaveSession(next) {
    const { session } = this;
    this.session = null;
    this.faces = [];
    // Hosts with a version before 1.5 don't keep a seat for someone who left on purpose.
    if (session instanceof ClientSession && !session.waits && this.saved.seat) this._dropSeat();
    if (session) this.settling = session.leave();
    this.dialogs.close();
    if (next) next();
    else this.connect(this.online);
  }
}

window.addEventListener('error', (e) => { window.__lastError = String((e.error && e.error.stack) || e.message); });
window.__app = new App();
