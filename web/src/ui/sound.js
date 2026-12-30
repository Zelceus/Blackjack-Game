import effects from '../../sounds/effects.mp3';
import opening from '../../sounds/opening.mp3';
import lounge from '../../sounds/lounge.mp3';
import map from '../../sounds/sounds.json';

// Everything you hear. All of it was made with Mirelo; tools/sounds.py cuts it into the three files
// packed in here: every short effect in one, the opening tune, and the lounge music.
//
// How loud each effect is on its own. They are all brought to the same loudness first.
const LEVEL = { pop: 0.34, chip: 0.4, stack: 0.36, fire: 0.42, card: 0.42, flip: 0.36, riffle: 0.7, cut: 0.62, place: 0.5 };
const MUSIC = { opening: 0.55, lounge: 0.2 };
const MOST = 14; // effects at once

export class Sound {
  constructor() {
    this.on = { music: true, effects: true };
    this.ctx = null;
    this.buffers = {};
    this.asleep = false;
    this.wanted = null; // which music should be playing: null, 'opening' or 'lounge'
    this.track = null; // what is: { name, source, gain }
    this.live = new Set();
    this.last = {}; // the take played last time, so the same one never comes twice running
    this.shift = 0;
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
      this._load('effects', effects, (b) => { this.shift = this._lateness(b); });
      // The music is bigger and isn't needed for a while, so it must not hold up this tap.
      setTimeout(() => this._load('opening', opening), 300);
      setTimeout(() => this._load('lounge', lounge), 900);
    }
    this._resume();
  }

  _resume() {
    const { ctx } = this;
    if (!ctx || this.asleep || ctx.state === 'running' || ctx.state === 'closed') return;
    const p = ctx.resume();
    if (p && p.catch) p.catch(() => {});
  }

  /** `packed` is the file as base64 text, the way it sits in the page. */
  _load(name, packed, then) {
    const text = atob(packed);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const done = (b) => {
      this.buffers[name] = b;
      if (then) then(b);
      this._follow();
    };
    const p = this.ctx.decodeAudioData(bytes.buffer, done, () => {});
    if (p && p.catch) p.catch(() => {});
  }

  /** MP3 decoders differ in how much silence they put in front. The first effect's start gives it away. */
  _lateness(buffer) {
    const data = buffer.getChannelData(0);
    const end = Math.min(data.length, Math.round(buffer.sampleRate * (map.mark + 0.2)));
    let top = 0;
    for (let i = 0; i < end; i++) top = Math.max(top, Math.abs(data[i]));
    let i = 0;
    while (i < end && Math.abs(data[i]) < top * 0.5) i++;
    const late = i / buffer.sampleRate - map.mark;
    return top > 0.01 && Math.abs(late) < 0.12 ? late : 0;
  }

  // ---------------------------------------------------------------- effects

  /** `after` and `length` are in milliseconds; an effect that is told its length fills it exactly. */
  play(name, { after = 0, length = 0, gain = 1 } = {}) {
    const { ctx } = this;
    const takes = map.effects[name];
    if (!this.on.effects || this.asleep || !ctx || ctx.state !== 'running' || !this.buffers.effects || !takes) return;
    if (this.live.size >= MOST) return;
    let n = Math.floor(Math.random() * takes.length);
    if (n === this.last[name]) n = (n + 1) % takes.length;
    this.last[name] = n;
    const [at, long] = takes[n];
    const rate = length ? Math.max(0.7, Math.min(1.6, long / (length / 1000))) : 0.97 + Math.random() * 0.06;
    const seconds = length ? Math.min(long / rate, length / 1000) : long / rate;
    const source = ctx.createBufferSource();
    source.buffer = this.buffers.effects;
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
    if (name === 'fire') for (const x of this.live) if (x.name === 'fire') this._fade(x, 0.15); // one flame at a time
    this.live.add(one);
    source.onended = () => { this.live.delete(one); volume.disconnect(); };
    source.start(start, Math.max(0, at + this.shift), seconds * rate + 0.01);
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
    for (const x of this.live) if (x.name !== 'pop') this._fade(x, 0.12);
  }

  /** Bring what is playing in line with what should be. */
  _follow() {
    const name = this.on.music ? this.wanted : null;
    if (this.track && this.track.name === name) return;
    if (this.track) { this._fade(this.track, 0.5); this.track = null; }
    const buffer = this.buffers[name];
    if (!name || !buffer) return; // not loaded yet: comes back here once it is
    const { ctx } = this;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const volume = ctx.createGain();
    const now = ctx.currentTime;
    const track = { name, source, volume };
    this.track = track;
    source.connect(volume);
    volume.connect(ctx.destination);
    if (name === 'lounge') {
      volume.gain.setValueAtTime(0, now);
      volume.gain.linearRampToValueAtTime(MUSIC.lounge, now + 1.6);
      source.loop = true;
      [source.loopStart, source.loopEnd] = map.loop;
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
