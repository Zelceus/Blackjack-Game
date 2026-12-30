import { EFFECTS, LOUNGE, OPENING } from '../../sounds/index.js';

// Everything you hear. All of it was made with Mirelo; tools/sounds.py cuts the recording into one
// small file for each sound, and the build packs those into the page.
//
// How loud each effect is. The files are all equally loud to begin with.
const LEVEL = { 'button-pop': 0.42, chip: 0.5, chips: 0.5, flames: 0.5, card: 0.55, 'card-turn': 0.48, shuffle: 0.8, cut: 0.8, 'cut-down': 0.7 };
const MUSIC = { opening: 0.45, lounge: 0.17 };
const MOST = 14; // effects at once

export class Sound {
  constructor() {
    this.on = { music: true, effects: true };
    this.ctx = null;
    this.takes = {}; // the effects that are ready: name -> [{ buffer, start, long }]
    this.tunes = {}; // and the music
    this.asleep = false;
    this.wanted = null; // which music should be playing: null, 'opening' or 'lounge'
    this.track = null; // what is: { name, source, gain }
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
      for (const [name, files] of Object.entries(EFFECTS)) {
        this.takes[name] = [];
        files.forEach((file) => this._load(file, (take) => this.takes[name].push(take)));
      }
      // The music is bigger and isn't needed for a while, so it must not hold up this tap.
      const tune = (name, file, after) => setTimeout(() => this._load(file, (take) => { this.tunes[name] = take; this._follow(); }), after);
      tune('opening', OPENING, 300);
      tune('lounge', LOUNGE, 900);
    }
    this._resume();
  }

  _resume() {
    const { ctx } = this;
    if (!ctx || this.asleep || ctx.state === 'running' || ctx.state === 'closed') return;
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }

  /** `packed` is the file as base64 text, the way it sits in the page; `long` is its true length. */
  _load([packed, long], then) {
    const text = atob(packed);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    // MP3 files begin with a sliver of silence. Most decoders leave it out; one that doesn't gives
    // itself away by returning more than there should be.
    const done = (buffer) => then({ buffer, start: buffer.duration > long + 0.02 ? 0.025 : 0, long });
    const p = this.ctx.decodeAudioData(bytes.buffer, done, () => {});
    if (p && p.catch) p.catch(() => {});
  }

  // ---------------------------------------------------------------- effects

  /** `after` and `length` are in milliseconds; an effect that is told its length fills it exactly. */
  play(name, { after = 0, length = 0, gain = 1 } = {}) {
    const { ctx } = this;
    const takes = this.takes[name];
    if (!this.on.effects || this.asleep || !ctx || ctx.state !== 'running' || !takes || !takes.length) return;
    if (this.live.size >= MOST) return;
    let n = Math.floor(Math.random() * takes.length);
    if (n === this.last[name]) n = (n + 1) % takes.length;
    this.last[name] = n;
    const { buffer, start: at, long } = takes[n];
    const rate = length ? Math.max(0.7, Math.min(1.6, long / (length / 1000))) : 0.97 + Math.random() * 0.06;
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
    volume.connect(ctx.destination);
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

  // ---------------------------------------------------------------- music

  /** The opening tune for a new game, then the lounge music; or straight to the lounge music. */
  startMusic(fresh) {
    if (!fresh && this.wanted === 'opening') return; // let the tune finish
    this.wanted = fresh && this.on.music ? 'opening' : 'lounge';
    this._follow();
  }

  stopMusic() {
    this.wanted = null;
    this._follow();
    // Cards and chips still on their way are for a table nobody is at any more.
    for (const x of this.live) if (x.name !== 'button-pop') this._fade(x, 0.12);
  }

  /** Bring what is playing in line with what should be. */
  _follow() {
    const name = this.on.music ? this.wanted : null;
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
    volume.connect(ctx.destination);
    if (name === 'lounge') {
      volume.gain.setValueAtTime(0, now);
      volume.gain.linearRampToValueAtTime(MUSIC.lounge, now + 1.6);
      source.loop = true; // the file ends with a moment of rest
      source.start(now + 0.02);
    } else {
      volume.gain.setValueAtTime(MUSIC[name], now);
      source.start(now + 0.02);
      source.onended = () => {
        if (this.track !== track) return;
        this.track = null;
        if (this.wanted === 'opening') this.wanted = 'lounge';
        this._follow();
      };
    }
  }

  // ---------------------------------------------------------------- switches

  set(on) {
    Object.assign(this.on, on);
    if (!this.on.effects) for (const x of this.live) this._fade(x, 0.05);
    if (!this.on.music && this.wanted === 'opening') this.wanted = 'lounge'; // no late fanfare
    if (this.ctx) this._follow();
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
