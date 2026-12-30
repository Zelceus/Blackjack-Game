import { EFFECTS, LOUNGE, MENU, OPENING } from '../../sounds/index.js';

// Everything you hear. All of it was made with Mirelo; tools/sounds.py cuts the recordings into one
// small file for each sound, and the build packs those into the page.
//
// How loud each effect is with the slider all the way up. The files are all equally loud to begin with.
const LEVEL = {
  'button-pop': 0.42, chip: 0.5, chips: 0.5, flames: 0.5, card: 0.55, 'card-turn': 0.48, shuffle: 0.8, cut: 0.8, 'cut-down': 0.7,
  whoosh: 0.3, tick: 0.34, ding: 0.34, win: 0.42, lose: 0.4, shimmer: 0.36,
  blackjack: 0.55, 'no-way': 0.62, 'whoa-1': 0.34, 'whoa-2': 0.52, 'whoa-3': 0.78, fanfare: 0.5, cheer: 0.42, count: 0.36,
};
// These have a tune or a voice in them, so they always play at their own pitch.
const STEADY = new Set(['win', 'lose', 'ding', 'blackjack', 'no-way', 'whoa-1', 'whoa-2', 'whoa-3', 'fanfare', 'cheer', 'count']);
const MUSIC = { menu: 0.3, opening: 0.45, lounge: 0.2 };
const TUNES = { menu: MENU, opening: OPENING, lounge: LOUNGE };
const MOST = 18; // effects at once

/** Where the sliders start: a good way below as loud as it gets. */
export const VOLUME = Object.freeze({ music: 0.5, effects: 0.6, muted: false });
/** Ears hear steps in volume, not amounts, so the slider follows a curve. */
const curve = (v) => Math.max(0, Math.min(1, v)) ** 1.5;

export class Sound {
  constructor() {
    this.volume = { ...VOLUME };
    this.ctx = null;
    this.takes = {}; // the effects that are ready: name -> [{ buffer, start, long }]
    this.tunes = {}; // and the music, as far as it is needed at the moment
    this.loading = {};
    this.asleep = false;
    this.wanted = null; // which music should be playing: null, 'menu', 'opening' or 'lounge'
    this.track = null; // what is: { name, source, volume }
    this.live = new Set();
    this.last = {}; // the take played last time, so the same one never comes twice running
  }

  /**
   * Phones only let a page make sound after a tap, so this is called from every tap until it works.
   * Only the first one has anything to load.
   */
  wake() {
    if (!this.ctx) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      // Follow the iPhone's silent switch, and leave the player's own music playing.
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch (e) { /* an older iPhone */ }
      try { this.ctx = new Context(); } catch (e) { return; }
      this._wire();
      for (const [name, files] of Object.entries(EFFECTS)) {
        this.takes[name] = [];
        files.forEach((file) => this._load(file, (take) => this.takes[name].push(take)));
      }
      // The music is bigger, so it must not hold up this tap.
      setTimeout(() => { this.awake = true; this._follow(); }, 250);
    }
    this._resume();
  }

  /** Two volumes, one for the music and one for the effects, and one more on top to mute it all. */
  _wire() {
    const { ctx } = this;
    const node = (to, value) => { const g = ctx.createGain(); g.gain.value = value; g.connect(to); return g; };
    this.master = node(ctx.destination, this.volume.muted ? 0 : 1);
    this.bus = { music: node(this.master, curve(this.volume.music)), effects: node(this.master, curve(this.volume.effects)) };
    this.duck = node(this.bus.music, 1); // the music steps back for a moment when something big happens
  }

  /** Can anything be heard on this slider? `kind` is 'music' or 'effects'. */
  heard(kind) {
    return !this.volume.muted && this.volume[kind] > 0;
  }

  _resume() {
    const { ctx } = this;
    if (!ctx || this.asleep || ctx.state === 'running' || ctx.state === 'closed') return;
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }

  /** `packed` is the file as base64 text, the way it sits in the page; `long` is its true length. */
  _load([packed, long], then, failed = () => {}) {
    const text = atob(packed);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    // MP3 files begin with a sliver of silence. Most decoders leave it out; one that doesn't gives
    // itself away by returning more than there should be.
    const done = (buffer) => then({ buffer, start: buffer.duration > long + 0.02 ? 0.025 : 0, long });
    const p = this.ctx.decodeAudioData(bytes.buffer, done, failed);
    if (p && p.catch) p.catch(() => {});
  }

  // ---------------------------------------------------------------- effects

  /** `after` and `length` are in milliseconds; an effect that is told its length fills it exactly. */
  play(name, { after = 0, length = 0, gain = 1 } = {}) {
    const { ctx } = this;
    const takes = this.takes[name];
    if (!this.heard('effects') || this.asleep || !ctx || ctx.state !== 'running' || !takes || !takes.length) return;
    if (this.live.size >= MOST && !STEADY.has(name)) return;
    let n = Math.floor(Math.random() * takes.length);
    if (n === this.last[name]) n = (n + 1) % takes.length;
    this.last[name] = n;
    const { buffer, start: at, long } = takes[n];
    const rate = length ? Math.max(0.7, Math.min(1.6, long / (length / 1000))) : STEADY.has(name) ? 1 : 0.97 + Math.random() * 0.06;
    const seconds = length ? Math.min(long / rate, length / 1000) : long / rate;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const volume = ctx.createGain();
    const loud = (LEVEL[name] || 0.4) * gain;
    const start = ctx.currentTime + after / 1000;
    volume.gain.setValueAtTime(loud, start);
    volume.gain.setValueAtTime(loud, start + Math.max(0, seconds - 0.03));
    volume.gain.linearRampToValueAtTime(0, start + seconds);
    source.connect(volume);
    volume.connect(this.bus.effects);
    const one = { name, source, volume };
    if (name === 'flames') for (const x of this.live) if (x.name === 'flames') this._fade(x, 0.15); // one flame at a time
    this.live.add(one);
    source.onended = () => { this.live.delete(one); volume.disconnect(); };
    source.start(start, at, seconds * rate + 0.01);
  }

  _fade({ source, volume }, seconds) {
    const now = this.ctx.currentTime;
    volume.gain.cancelScheduledValues(now);
    volume.gain.setValueAtTime(volume.gain.value, now);
    volume.gain.linearRampToValueAtTime(0, now + seconds);
    try { source.stop(now + seconds + 0.02); } catch (e) { /* it was over already */ }
  }

  /** Stop these effects, if they are playing. */
  hush(...names) {
    for (const x of this.live) if (names.includes(x.name)) this._fade(x, 0.25);
  }

  // ---------------------------------------------------------------- music

  /** Every screen that isn't a table has the same music, and it plays on from one to the next. */
  menuMusic() {
    if (this.wanted === 'menu') return;
    this.wanted = 'menu';
    this._follow();
    // Cards and chips still on their way are for a table nobody is at any more.
    for (const x of this.live) if (x.name !== 'button-pop') this._fade(x, 0.12);
  }

  /** The opening tune for a new game, then the lounge music; or straight to the lounge music. */
  startMusic(fresh) {
    if (!fresh && this.wanted === 'opening') return; // let the tune finish
    this.wanted = fresh && this.heard('music') ? 'opening' : 'lounge';
    this._follow();
  }

  /** Let the music step back for a while, in seconds. */
  quieter(seconds) {
    if (!this.ctx) return;
    const { gain } = this.duck;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0.12, now + 0.25);
    gain.setValueAtTime(0.12, now + seconds);
    gain.linearRampToValueAtTime(1, now + seconds + 1.6);
  }

  /** Is this piece wanted now, or right after what is playing? */
  _soon(name) {
    return name === this.wanted || name === 'opening' || (name === 'lounge' && this.wanted === 'opening');
  }

  /** Unpacked music takes a lot of memory, so only what is about to be heard is kept ready. */
  _fetch() {
    for (const name of Object.keys(this.tunes)) if (!this._soon(name)) delete this.tunes[name];
    if (!this.awake || !this.heard('music')) return;
    const next = [this.wanted, 'opening', 'lounge'].find((name) => TUNES[name] && this._soon(name) && !this.tunes[name]);
    if (!next || this.loading.name) return;
    this.loading.name = next;
    this._load(TUNES[next], (take) => {
      this.loading.name = null;
      if (this._soon(next)) this.tunes[next] = take;
      this._follow();
    }, () => { this.loading.name = null; });
  }

  /** Bring what is playing in line with what should be. */
  _follow() {
    if (!this.ctx) return;
    this._fetch();
    const name = this.heard('music') ? this.wanted : null;
    if (this.track && this.track.name === name) return;
    if (this.track) { this._fade(this.track, 0.5); this.track = null; }
    const tune = this.tunes[name];
    if (!name || !tune) return; // not loaded yet: comes back here once it is
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = tune.buffer;
    const volume = ctx.createGain();
    const now = ctx.currentTime;
    const track = { name, source, volume };
    this.track = track;
    source.connect(volume);
    volume.connect(this.duck);
    if (name === 'opening') {
      volume.gain.setValueAtTime(MUSIC[name], now);
      source.start(now + 0.02);
      source.onended = () => {
        if (this.track !== track) return;
        this.track = null;
        if (this.wanted === 'opening') this.wanted = 'lounge';
        this._follow();
      };
    } else {
      volume.gain.setValueAtTime(0, now);
      volume.gain.linearRampToValueAtTime(MUSIC[name], now + (name === 'menu' ? 0.8 : 1.6));
      source.loop = true; // the file ends with a moment of rest
      source.start(now + 0.02);
    }
  }

  // ---------------------------------------------------------------- volume

  /** Change any of { music, effects, muted }. The sliders go from 0 to 1. */
  set(change) {
    Object.assign(this.volume, change);
    const { volume, ctx } = this;
    if (!this.heard('music') && this.wanted === 'opening') this.wanted = 'lounge'; // no late fanfare
    if (!ctx) return;
    const glide = (node, value) => { node.gain.cancelScheduledValues(ctx.currentTime); node.gain.setTargetAtTime(value, ctx.currentTime, 0.03); };
    glide(this.master, volume.muted ? 0 : 1);
    glide(this.bus.music, curve(volume.music));
    glide(this.bus.effects, curve(volume.effects));
    if (!this.heard('effects')) for (const x of this.live) this._fade(x, 0.05);
    this._follow();
  }

  /** Nothing plays while the app is out of sight. */
  sleep(on) {
    this.asleep = on;
    const { ctx } = this;
    if (!ctx) return;
    if (!on) this._resume();
    else if (ctx.state === 'running') { const p = ctx.suspend(); if (p && p.catch) p.catch(() => {}); }
  }
}

export const sound = new Sound();
