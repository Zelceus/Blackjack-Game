import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex } from '../web/src/net/sha256.js';
import { cleanName, fitUtf8, fromBase64, toBase64, utf8 } from '../web/src/net/bytes.js';
import { decodeAdvert, encodeAdvert, PROTOCOL, sameVersion } from '../web/src/net/advert.js';
import { Reassembler, toPackets } from '../web/src/net/framing.js';
import { packView, readView } from '../web/src/net/codec.js';
import { Table } from '../web/src/core/table.js';
import { rng, VirtualClock } from './helpers.mjs';

test('sha-256 matches a reference implementation', () => {
  const ref = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
  for (const s of ['', 'abc', 'pässwörd ♠', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(63), 'a'.repeat(64), 'a'.repeat(65), 'x'.repeat(1000)]) {
    assert.equal(sha256Hex(s), ref(s));
  }
  const r = rng(5);
  for (let i = 0; i < 300; i++) {
    const s = Array.from({ length: Math.floor(r() * 200) }, () => String.fromCharCode(32 + Math.floor(r() * 900))).join('');
    assert.equal(sha256Hex(s), ref(s));
  }
});

test('base64 and packets survive a round trip at any packet size', () => {
  const r = rng(9);
  for (let i = 0; i < 400; i++) {
    const b = Uint8Array.from({ length: Math.floor(r() * 900) }, () => Math.floor(r() * 256));
    assert.deepEqual(fromBase64(toBase64(b)), b);
    const size = 20 + Math.floor(r() * 500);
    const packets = toPackets(b, size, i * 7);
    assert.ok(packets.every((p) => p.length <= size));
    const re = new Reassembler();
    let got = null;
    packets.forEach((p, k) => {
      got = re.push(p);
      assert.equal(got !== null, k === packets.length - 1);
    });
    assert.deepEqual(got, b);
    assert.equal(re.lost, 0);
  }
});

test('a lost packet spoils only its own message', () => {
  const re = new Reassembler();
  const a = toPackets(utf8('x'.repeat(100)), 20);
  a.splice(2, 1);
  assert.ok(a.every((p) => re.push(p) === null));
  assert.ok(re.lost >= 1);
  const lost = re.lost;
  let out = null;
  for (const p of toPackets(utf8('hello there, this is fine'), 20)) out = re.push(p);
  assert.equal(new TextDecoder().decode(out), 'hello there, this is fine');
  assert.equal(re.lost, lost);
  assert.equal(re.push(new Uint8Array(0)), null);
});

test('pieces of two messages are never mixed, even if packets swapped places', () => {
  const re = new Reassembler();
  const a = toPackets(utf8('a'.repeat(30)), 20, 5);
  const b = toPackets(utf8('b'.repeat(30)), 20, 7);
  assert.equal(a.length, 2);
  for (const p of [a[0], b[0], a[1], b[1]]) assert.equal(re.push(p), null);
  assert.ok(re.lost > 0);
});

test('room broadcasts fit both platforms and read back correctly', () => {
  for (const name of ["Pablo's table", 'A', 'Sixteen letters!', 'Mesa de José', '♠♥ Royale ♦♣', 'Ünïcödé Rööm Näme', '']) {
    for (const locked of [true, false]) for (const playing of [true, false]) for (let max = 2; max <= 6; max++) for (let players = 1; players <= max; players++) {
      const { uuid, tail } = encodeAdvert({ id: 54321, locked, playing, players, max, name });
      assert.match(uuid, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
      assert.ok(utf8(tail).length <= 8, 'iPhone allows about 8 bytes of text');
      const room = decodeAdvert(['0000180f-0000-1000-8000-00805f9b34fb', uuid.toUpperCase()], ['Some phone', tail]);
      assert.equal(room.id, 54321);
      assert.equal(room.locked, locked);
      assert.equal(room.playing, playing);
      if (!playing) assert.deepEqual([room.players, room.max], [players, max]);
      assert.equal(room.protocol, PROTOCOL & 3);
      assert.ok(sameVersion(room));
      if (utf8(name).length <= 14) assert.equal(room.name, name || 'Blackjack room');
      else assert.ok(name.startsWith(room.name) && room.name.length >= 5, `${name} -> ${room.name}`);
    }
  }
  assert.equal(decodeAdvert(['0000180f-0000-1000-8000-00805f9b34fb'], ['~hi']), null);
  assert.equal(decodeAdvert([], []), null);
  assert.equal(decodeAdvert(undefined, undefined), null);
});

test('names are made safe', () => {
  assert.equal(cleanName('  Pablo  ', 12, 'Player'), 'Pablo');
  assert.equal(cleanName('a,b;c|d/e<f>', 12, 'Player'), 'a b c d e f');
  assert.equal(cleanName('\u0000\u202e  ', 12, 'Player'), 'Player');
  assert.equal(cleanName(null, 12, 'Player'), 'Player');
  assert.equal(cleanName('A name that is far too long', 12, 'Player'), 'A name that');
  assert.equal(cleanName('😀😀😀', 2, 'x'), '😀😀');
  assert.equal(fitUtf8('éé', 3), 'é');
});

test('every table snapshot survives packing, and packs small', async () => {
  const r = rng(77);
  const clock = new VirtualClock();
  let n = 0;
  let biggest = 0;
  let bytes = 0;
  let cuts = 0;
  const table = new Table({
    seats: [{ name: 'Pablo', kind: 'human' }, { name: 'José ♠', kind: 'human' }, { kind: 'cpu' }, { kind: 'cpu' }, { kind: 'cpu' }, { kind: 'cpu' }],
    options: { betSeconds: 20, turnSeconds: 10, startBank: 500000, cpuInfinite: true, blazing: true },
    clock, random: r, randomInt: (k) => Math.floor(r() * k),
    onChange: (t) => {
      const v = t.view();
      if (v.timer) v.timer.left = Math.round(v.timer.left);
      const s = packView(v);
      assert.deepEqual(readView(s), v);
      n++;
      bytes += utf8(s).length;
      biggest = Math.max(biggest, utf8(s).length);
    },
  });
  table.start();
  while (n < 20000) {
    for (let k = 0; k < 8; k++) await null;
    for (const i of [0, 1]) {
      if (table.phase === 'bet') { table.buyIn(i); table.ready(i, { bet: 100 + 50 * Math.floor(r() * 400), match: 250, tie: 100, sevens: 50 * Math.floor(r() * 9) }); }
      if (table.phase === 'cut') { cuts++; table.cut(i, r() < 0.3 ? 0 : 10 + Math.floor(r() * 80), table.turn); }
      if (table.phase === 'insurance') table.insure(i, r() < 0.5);
      if (table.asking && r() < 0.8) table.act(i, ['hit', 'stand', 'double', 'split', 'split'][Math.floor(r() * 5)], table.turn);
    }
    clock.step();
  }
  table.stop();
  console.log(`snapshots: average ${Math.round(bytes / n)} bytes, biggest ${biggest}`);
  assert.ok(biggest < 1300 && cuts > 3);
  assert.throws(() => readView('nonsense'));
  // A snapshot from an older version of the app has fewer fields; it must be refused, not misread.
  const [head, ...rest] = packView(table.view()).split(';');
  assert.throws(() => readView([head.split(',').slice(0, -2).join(','), ...rest].join(';')));
  const old = packView(table.view()).split(';').map((x, i) => (i ? x.split(',').slice(0, -2).join(',') : x)).join(';');
  assert.throws(() => readView(old));
  assert.throws(() => readView(''));
});
