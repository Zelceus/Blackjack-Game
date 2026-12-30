/** Real time, with the ability to freeze every running timer (used when a solo game is in the background). */
export class RealClock {
  constructor() {
    this.offset = 0; // total time spent frozen
    this.frozenAt = null;
    this.timers = new Map();
    this.nextId = 1;
  }

  _raw() {
    return globalThis.performance ? globalThis.performance.now() : Date.now();
  }

  now() {
    return (this.frozenAt === null ? this._raw() : this.frozenAt) - this.offset;
  }

  setTimeout(fn, ms) {
    const id = this.nextId++;
    const t = { fn, due: this.now() + Math.max(0, ms), handle: null };
    this.timers.set(id, t);
    if (this.frozenAt === null) this._arm(id, t);
    return id;
  }

  _arm(id, t) {
    t.handle = globalThis.setTimeout(() => {
      this.timers.delete(id);
      t.fn();
    }, Math.max(0, t.due - this.now()));
  }

  clearTimeout(id) {
    const t = this.timers.get(id);
    if (!t) return;
    if (t.handle !== null) globalThis.clearTimeout(t.handle);
    this.timers.delete(id);
  }

  freeze() {
    if (this.frozenAt !== null) return;
    this.frozenAt = this._raw();
    for (const t of this.timers.values()) {
      if (t.handle !== null) globalThis.clearTimeout(t.handle);
      t.handle = null;
    }
  }

  unfreeze() {
    if (this.frozenAt === null) return;
    this.offset += this._raw() - this.frozenAt;
    this.frozenAt = null;
    for (const [id, t] of this.timers) this._arm(id, t);
  }
}

/**
 * A clock inside another one that can be stopped on its own. The host's table runs on it: while a
 * phone gets its connection back the cards wait, but the search for that phone goes on.
 */
export class PausableClock {
  constructor(base) {
    this.base = base;
    this.offset = 0; // total time spent stopped
    this.reached = -Infinity; // never earlier than the last timer that went off, whatever the rounding does
    this.stoppedAt = null;
    this.timers = new Map();
    this.nextId = 1;
  }

  get stopped() {
    return this.stoppedAt !== null;
  }

  now() {
    return Math.max(this.reached, (this.stopped ? this.stoppedAt : this.base.now()) - this.offset);
  }

  setTimeout(fn, ms) {
    const id = this.nextId++;
    const t = { fn, due: this.now() + Math.max(0, ms), handle: null };
    this.timers.set(id, t);
    if (!this.stopped) this._arm(id, t);
    return id;
  }

  _arm(id, t) {
    t.handle = this.base.setTimeout(() => {
      this.timers.delete(id);
      this.reached = Math.max(this.reached, t.due);
      t.fn();
    }, Math.max(0, t.due - this.now()));
  }

  clearTimeout(id) {
    const t = this.timers.get(id);
    if (!t) return;
    if (t.handle !== null) this.base.clearTimeout(t.handle);
    this.timers.delete(id);
  }

  stop() {
    if (this.stopped) return;
    this.stoppedAt = this.base.now();
    for (const t of this.timers.values()) {
      if (t.handle !== null) this.base.clearTimeout(t.handle);
      t.handle = null;
    }
  }

  go() {
    if (!this.stopped) return;
    this.offset += this.base.now() - this.stoppedAt;
    this.stoppedAt = null;
    for (const [id, t] of this.timers) this._arm(id, t);
  }
}

/** Simulated time for tests: timers fire in order, as fast as the machine allows. */
export class VirtualClock {
  constructor() {
    this.time = 0;
    this.timers = [];
    this.nextId = 1;
  }

  now() {
    return this.time;
  }

  setTimeout(fn, ms) {
    const id = this.nextId++;
    this.timers.push({ id, due: this.time + Math.max(0, ms), fn });
    return id;
  }

  clearTimeout(id) {
    const i = this.timers.findIndex((t) => t.id === id);
    if (i >= 0) this.timers.splice(i, 1);
  }

  /** Fire the next timer. Returns false when nothing is scheduled. */
  step() {
    if (this.timers.length === 0) return false;
    let best = 0;
    for (let i = 1; i < this.timers.length; i++) {
      const a = this.timers[i];
      const b = this.timers[best];
      if (a.due < b.due || (a.due === b.due && a.id < b.id)) best = i;
    }
    const [t] = this.timers.splice(best, 1);
    this.time = Math.max(this.time, t.due);
    t.fn();
    return true;
  }
}
