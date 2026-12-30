// What a host broadcasts so nearby phones can list its room without connecting first.
//
// Android and iPhone allow different things in a Bluetooth advertisement; the parts both can send
// and read are one 128-bit identifier and a short piece of text. So the room is packed into them:
//   identifier (16 bytes): 4 marker, 2 room number, 1 state, 9 start of the name
//   text (up to 8 bytes):  "~" + the rest of the name
import { fitUtf8, fromUtf8, utf8 } from './bytes.js';

const MARK = [0xb1, 0x4c, 0x4a, 0x21];
const HEAD = 9;
const TAIL = 7;
export const ROOM_NAME_MAX = HEAD + TAIL;
export const PROTOCOL = 4; // 2 added the 7s bet, 3 the six-player table, 4 the shuffle and the cut
const VERSION = PROTOCOL & 3; // only two bits of it fit

// One byte tells the rest: 1 bit for the password, 5 for how full the room is, 2 for the version.
// "3 of 5 players" is a number from 0 to 19 (1 of 2, 2 of 2, 1 of 3, ...); 20 means a game is on.
const GAME_ON = 20;
const fullness = (players, max) => (max * (max - 1)) / 2 - 1 + players - 1;
function readFullness(n) {
  let max = 2;
  while (fullness(1, max + 1) <= n) max++;
  return { players: n - fullness(1, max) + 1, max };
}

/** True for a room run by a version of the app that can share a table with this one. */
export const sameVersion = (room) => room.protocol === VERSION;

export function encodeAdvert({ id, locked, playing, players, max, name }) {
  const head = fitUtf8(name, HEAD);
  const tail = fitUtf8(name.slice(head.length), TAIL);
  const b = new Uint8Array(16);
  b.set(MARK, 0);
  b[4] = (id >> 8) & 0xff;
  b[5] = id & 0xff;
  b[6] = (locked ? 1 : 0) | ((playing ? GAME_ON : fullness(Math.min(players, max), max)) << 1) | (VERSION << 6);
  b.set(utf8(head), 7);
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  const uuid = `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  return { uuid, tail: tail ? '~' + tail : '' };
}

/** Reads a nearby device's broadcast. Returns null for anything that isn't one of our rooms. */
export function decodeAdvert(uuids, texts) {
  for (const u of uuids || []) {
    const hex = String(u).replace(/-/g, '').toLowerCase();
    if (hex.length !== 32) continue;
    const b = new Uint8Array(16);
    for (let i = 0; i < 16; i++) b[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    if (MARK.some((m, i) => b[i] !== m)) continue;
    const flags = b[6];
    let end = 7;
    while (end < 16 && b[end] !== 0) end++;
    const tail = (texts || []).find((t) => typeof t === 'string' && t[0] === '~');
    const state = (flags >> 1) & 31;
    const playing = state >= GAME_ON;
    return {
      id: (b[4] << 8) | b[5],
      locked: Boolean(flags & 1),
      playing,
      ...(playing ? { players: 0, max: 0 } : readFullness(state)),
      protocol: (flags >> 6) & 3,
      name: (fromUtf8(b.slice(7, end)) + (tail ? tail.slice(1) : '')).trim() || 'Blackjack room',
    };
  }
  return null;
}
