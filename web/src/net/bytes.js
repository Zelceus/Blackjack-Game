const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

export const utf8 = (s) => encoder.encode(s);
export const fromUtf8 = (b) => decoder.decode(b);

export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The longest prefix of `s` that fits in `max` UTF-8 bytes without cutting a character in half. */
export function fitUtf8(s, max) {
  let out = '';
  let used = 0;
  for (const ch of s) {
    const n = utf8(ch).length;
    if (used + n > max) break;
    out += ch;
    used += n;
  }
  return out;
}

/** Names travel in a comma-separated format and go on small labels, so keep them short and plain. */
export function cleanName(s, max, fallback) {
  const t = Array.from(String(s === undefined || s === null ? '' : s)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff,;/|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim())
    .slice(0, max)
    .join('')
    .trim();
  return t || fallback;
}
