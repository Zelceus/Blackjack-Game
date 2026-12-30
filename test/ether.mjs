// A pretend room full of phones: the same commands and events as the real Bluetooth layers,
// with delays, small packets, changing addresses and connections that can be cut at any time.
import { Radio } from '../web/src/net/radio.js';

export class Ether {
  constructor({ clock, random, sizes = [20, 182, 244, 509] }) {
    this.clock = clock;
    this.random = random;
    this.sizes = sizes;
    this.phones = [];
    this.links = new Set();
    this.serial = 0;
    this.loseNext = 0; // drop this many data packets silently
    this.packets = 0;
    this.outOfRangeUntil = 0;
  }

  address() {
    this.serial++;
    return 'AA:BB:' + this.serial.toString(16).padStart(4, '0').toUpperCase();
  }

  delay(a, b) {
    return a + this.random() * (b - a);
  }

  phone(name) {
    const phone = { name, oldAndroid: name.startsWith('old'), advert: null, scanning: null, out: [], alive: true, hostOk: true };
    phone.emit = (event, ms = 0) => this.clock.setTimeout(() => {
      if (!phone.alive) return;
      phone.receive(event);
    }, ms);
    phone.receive = (event) => { if (phone.asleep) phone.missed.push(event); else phone.radio.receive(event); };
    phone.radio = new Radio((cmd) => {
      phone.out.push(cmd.c);
      // Commands cross into native code, so nothing happens synchronously.
      this.clock.setTimeout(() => this._command(phone, JSON.parse(JSON.stringify(cmd))), 1);
    });
    this.phones.push(phone);
    return phone;
  }

  /**
   * The app goes out of sight and the phone freezes it: no timers, no events. Connections stay up.
   * `clock` is the phone's own NappingClock.
   */
  sleep(phone, clock) {
    phone.asleep = true;
    phone.missed = [];
    clock.asleep = true;
  }

  /** Everything that piled up arrives at once; which of the two comes first is up to chance. */
  wake(phone, clock) {
    phone.asleep = false;
    const events = () => { for (const e of phone.missed.splice(0)) phone.radio.receive(e); };
    if (this.random() < 0.5) { events(); clock.wake(); } else { clock.wake(); events(); }
  }

  _command(phone, cmd) {
    if (!phone.alive) return;
    switch (cmd.c) {
      case 'host':
        if (!phone.hostOk) { phone.advert = null; phone.emit({ e: 'hosting', ok: false, why: 'off' }, 5); return; }
        // Older Android restarts the broadcast, and gets a new address, for every change; newer
        // Android and iPhones keep the address and only swap the contents.
        phone.advert = { uuid: cmd.uuid, tail: cmd.tail, address: phone.advert && !phone.oldAndroid ? phone.advert.address : this.address() };
        phone.emit({ e: 'hosting', ok: true }, 20);
        break;
      case 'unhost':
        phone.advert = null;
        for (const l of [...this.links]) if (l.host === phone) this.cut(l);
        break;
      case 'scan':
        if (cmd.on && !phone.scanning) {
          const look = () => {
            if (!phone.scanning || !phone.alive) return;
            for (const p of this.phones) {
              if (p === phone || !p.advert || !p.alive) continue;
              const ios = p.name.startsWith('i');
              phone.receive({
                e: 'found', id: p.advert.address, u: [p.advert.uuid], r: -50,
                n: ios ? p.advert.tail || null : null, m: ios ? null : p.advert.tail || null,
              });
            }
            phone.scanning = this.clock.setTimeout(look, this.delay(100, 400));
          };
          phone.scanning = this.clock.setTimeout(look, this.delay(20, 200));
        } else if (!cmd.on && phone.scanning) {
          this.clock.clearTimeout(phone.scanning);
          phone.scanning = null;
        }
        break;
      case 'connect': {
        this.clock.setTimeout(() => {
          const host = this.phones.find((p) => p.alive && p.advert && p.advert.address === cmd.id);
          if (!host || !phone.alive || this.clock.now() < this.outOfRangeUntil || this.random() < 0.03) { phone.emit({ e: 'down', id: cmd.id, k: cmd.k, why: 'connect' }); return; }
          const link = {
            host, guest: phone, k: cmd.k, hostId: cmd.id, guestId: this.address(), open: true,
            size: this.sizes[Math.floor(this.random() * this.sizes.length)], clear: { host: 0, guest: 0 },
          };
          this.links.add(link);
          host.emit({ e: 'up', id: link.guestId, size: link.size }, this.delay(1, 30));
          phone.emit({ e: 'up', id: link.hostId, k: link.k, size: link.size }, this.delay(5, 40));
        }, this.delay(80, 700));
        break;
      }
      case 'drop': {
        const l = [...this.links].find((x) => (x.host === phone && x.guestId === cmd.id) || (x.guest === phone && x.hostId === cmd.id));
        if (l && l.host === phone && phone.name.startsWith('i')) l.forgotten = true;
        else if (l) this.cut(l);
        break;
      }
      case 'send': {
        const l = [...this.links].find((x) => (x.host === phone && x.guestId === cmd.id) || (x.guest === phone && x.hostId === cmd.id));
        if (!l || (l.forgotten && l.host === phone)) { phone.emit({ e: 'sent', id: cmd.id, ok: false }, 2); return; }
        const fromHost = l.host === phone;
        const bytes = Buffer.from(cmd.d, 'base64').length;
        if (bytes > l.size) throw new Error(`packet of ${bytes} bytes on a ${l.size}-byte link`);
        this.packets++;
        const side = fromHost ? 'host' : 'guest';
        const at = Math.max(l.clear[side], this.clock.now()) + this.delay(6, 32);
        l.clear[side] = at;
        const to = fromHost ? l.guest : l.host;
        const id = fromHost ? l.hostId : l.guestId;
        if (this.loseNext > 0) this.loseNext--;
        else this.clock.setTimeout(() => { if (l.open && to.alive && !(l.forgotten && to === l.host)) to.receive({ e: 'data', id, d: cmd.d }); }, at - this.clock.now());
        phone.emit({ e: 'sent', id: cmd.id, ok: true }, at - this.clock.now() + this.delay(0, 8));
        break;
      }
      default:
        throw new Error('unknown command ' + cmd.c);
    }
  }

  cut(l) {
    if (!l.open) return;
    l.open = false;
    this.links.delete(l);
    if (!l.forgotten) l.host.emit({ e: 'down', id: l.guestId, why: 'lost' }, this.delay(5, 900));
    l.guest.emit({ e: 'down', id: l.hostId, k: l.k, why: 'lost' }, this.delay(5, 900));
  }
}

/** A phone's clock while its app may be frozen: overdue timers fire late, all together, on waking. */
export class NappingClock {
  constructor(clock) {
    this.clock = clock;
    this.asleep = false;
    this.late = [];
  }

  now() {
    return this.clock.now();
  }

  setTimeout(fn, ms) {
    const t = { fn, off: false };
    t.id = this.clock.setTimeout(() => {
      if (t.off) return;
      if (this.asleep) this.late.push(t); else fn();
    }, ms);
    return t;
  }

  clearTimeout(t) {
    if (!t) return;
    t.off = true;
    this.clock.clearTimeout(t.id);
  }

  wake() {
    this.asleep = false;
    for (const t of this.late.splice(0)) if (!t.off) t.fn();
  }
}
