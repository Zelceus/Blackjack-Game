// Public relays show every message to anyone who listens, so everything online is locked with a key
// made from the room code. Encrypt with a SHA-256 keystream, then sign with HMAC-SHA-256.
import { sha256 } from './sha256.js';
import { utf8 } from './bytes.js';

const NONCE = 12;
const TAG = 12;

function join(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

function hmac(key, message) {
  const inner = new Uint8Array(64).fill(0x36);
  const outer = new Uint8Array(64).fill(0x5c);
  for (let i = 0; i < key.length; i++) { inner[i] ^= key[i]; outer[i] ^= key[i]; }
  return sha256(join(outer, sha256(join(inner, message))));
}

function scramble(key, nonce, bytes) {
  const out = new Uint8Array(bytes.length);
  const block = new Uint8Array(key.length + NONCE + 4);
  block.set(key, 0);
  block.set(nonce, key.length);
  const count = new DataView(block.buffer);
  for (let at = 0, n = 0; at < bytes.length; at += 32, n++) {
    count.setUint32(key.length + NONCE, n);
    const pad = sha256(block);
    for (let i = 0; i < 32 && at + i < bytes.length; i++) out[at + i] = bytes[at + i] ^ pad[i];
  }
  return out;
}

/** The two keys that belong to a secret, such as a room code. */
export const keysFor = (secret) => ({ lock: sha256(utf8(`lock:${secret}`)), sign: sha256(utf8(`sign:${secret}`)) });

export function seal(keys, bytes, randomBytes) {
  const nonce = randomBytes(NONCE);
  const body = join(nonce, scramble(keys.lock, nonce, bytes));
  return join(body, hmac(keys.sign, body).subarray(0, TAG));
}

/** The message inside, or null for anything that wasn't sealed with the same keys. */
export function unseal(keys, sealed) {
  if (sealed.length < NONCE + TAG) return null;
  const body = sealed.subarray(0, sealed.length - TAG);
  const tag = hmac(keys.sign, body);
  let wrong = 0;
  for (let i = 0; i < TAG; i++) wrong |= tag[i] ^ sealed[body.length + i];
  if (wrong) return null;
  return scramble(keys.lock, body.subarray(0, NONCE), body.subarray(NONCE));
}
