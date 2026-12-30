import { CHIPS } from '../core/rules.js';

// Shared drawings, referenced with <use>. Suits and symbols are drawn rather than typed because
// phones replace the text versions with emoji.
export const SUIT_SHAPES = {
  spade: 'M50 4C38 24 8 40 8 64c0 14 10 22 21 22 7 0 13-3 17-8-1 8-5 14-12 18h32c-7-4-11-10-12-18 4 5 10 8 17 8 11 0 21-8 21-22C92 40 62 24 50 4z',
  heart: 'M50 94C44 82 6 60 6 32 6 16 17 7 29 7c9 0 17 5 21 14C54 12 62 7 71 7c12 0 23 9 23 25 0 28-38 50-44 62z',
  diamond: 'M50 3C60 22 72 38 87 50 72 62 60 78 50 97 40 78 28 62 13 50 28 38 40 22 50 3z',
  club: 'M50 5c12 0 21 9 21 20 0 7-3 12-8 16 3-1 6-2 9-2 12 0 21 9 21 21s-9 21-21 21c-7 0-13-3-17-8 1 9 5 17 12 22H33c7-5 11-13 12-22-4 5-10 8-17 8C16 81 7 72 7 60s9-21 21-21c3 0 6 1 9 2-5-4-8-9-8-16C29 14 38 5 50 5z',
};

// Everyday US chip colours: white $1, pink $2.50, red $5, green $25, black $100, purple $500, yellow $1,000.
const CHIP_LOOK = {
  100: { base: '#e8ecee', edge: '#3f6fb3', ink: '#24384f', label: '1' },
  250: { base: '#e48ba6', edge: '#fff3f6', ink: '#5b1730', label: '2.50' },
  500: { base: '#bf2f33', edge: '#fbeee6', ink: '#ffffff', label: '5' },
  2500: { base: '#1c8450', edge: '#eef7ef', ink: '#ffffff', label: '25' },
  10000: { base: '#23272d', edge: '#e9ebee', ink: '#ffffff', label: '100' },
  50000: { base: '#66409c', edge: '#f0e7fb', ink: '#ffffff', label: '500' },
  100000: { base: '#e7b02c', edge: '#6b3410', ink: '#3b1c06', label: '1K' },
};

const EDGES = [0, 60, 120, 180, 240, 300]
  .map((a) => `<path d="M42 3.8A47 47 0 0 1 58 3.8L56 15.5A35 35 0 0 0 44 15.5Z" transform="rotate(${a} 50 50)"/>`)
  .join('');

function chip(value) {
  const c = CHIP_LOOK[value];
  const size = c.label.length > 3 ? 23 : c.label.length === 3 ? 27 : 34;
  return `<symbol id="chip-${value}" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="48" fill="${c.base}"/>
    <g fill="${c.edge}">${EDGES}</g>
    <circle cx="50" cy="50" r="47" fill="none" stroke="#000" stroke-opacity=".28" stroke-width="2"/>
    <circle cx="50" cy="50" r="33" fill="${c.base}" stroke="${c.edge}" stroke-width="2.4"/>
    <text x="50" y="${50 + size * 0.35}" text-anchor="middle" font-family="Barlow, sans-serif" font-weight="700" font-size="${size}" fill="${c.ink}">${c.label}</text>
  </symbol>`;
}

const ICONS = `
  <symbol id="i-lock" viewBox="0 0 24 24"><path fill="currentColor" d="M7 10V8a5 5 0 0 1 10 0v2h1.5A1.5 1.5 0 0 1 20 11.5v8a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19.5v-8A1.5 1.5 0 0 1 5.500 10H7zm2.200 0h5.600V8a2.800 2.800 0 0 0-5.600 0v2z"/></symbol>
  <symbol id="i-menu" viewBox="0 0 24 24"><path fill="currentColor" d="M4 6h16v2.400H4zM4 10.800h16v2.400H4zM4 15.600h16V18H4z"/></symbol>
  <symbol id="i-sound" viewBox="0 0 24 24"><path fill="currentColor" d="M3 9v6h4l5.500 4.500v-15L7 9z"/><path fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" d="M15.500 9a4.200 4.200 0 0 1 0 6M18.200 6.200a8.200 8.200 0 0 1 0 11.600"/></symbol>
  <symbol id="i-mute" viewBox="0 0 24 24"><path fill="currentColor" d="M3 9v6h4l5.500 4.500v-15L7 9z"/><path fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round" d="M16 9.500l5 5M21 9.500l-5 5"/></symbol>
  <symbol id="i-person" viewBox="0 0 24 24"><path fill="currentColor" d="M12 3.200a4.600 4.600 0 1 1 0 9.200 4.600 4.600 0 0 1 0-9.200zM3.600 20.600c.300-4.300 3.800-6.700 8.400-6.700s8.100 2.400 8.400 6.700z"/></symbol>
  <symbol id="i-check" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" d="M5 12.500l4.500 4.500L19 7.500"/></symbol>
  <symbol id="i-inf" viewBox="0 0 40 20"><path fill="none" stroke="currentColor" stroke-width="3.400" d="M20 10C16 4.500 13 3 9.800 3a7 7 0 0 0 0 14c3.200 0 6.200-1.500 10.200-7zm0 0c4 5.500 7 7 10.200 7a7 7 0 0 0 0-14C27 3 24 4.500 20 10z"/></symbol>
  <symbol id="i-flame" viewBox="0 0 48 64"><path fill="currentColor" d="M25 2c3 11-4 16-9 23C10 33 6 38 6 45c0 10 8 17 18 17s18-7 18-18c0-8-4-13-7-19-1 5-3 8-6 10 2-12 1-24-4-33zM24 58c-5 0-9-4-9-9 0-6 6-9 8-16 5 4 10 10 10 16 0 5-4 9-9 9z"/></symbol>`;

export function installArt() {
  const holder = document.createElement('div');
  holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  holder.setAttribute('aria-hidden', 'true');
  holder.innerHTML = `<svg width="0" height="0">
    ${Object.keys(SUIT_SHAPES).map((k) => `<symbol id="s-${k}" viewBox="0 0 100 100"><path fill="currentColor" d="${SUIT_SHAPES[k]}"/></symbol>`).join('')}
    ${CHIPS.map(chip).join('')}
    ${ICONS}
  </svg>`;
  document.body.insertBefore(holder, document.body.firstChild);
}

/** The chips a dealer would use for an amount, biggest first. */
export function chipsFor(cents, most) {
  const out = [];
  let left = cents;
  for (let i = CHIPS.length - 1; i >= 0; i--) {
    while (left >= CHIPS[i]) {
      out.push(CHIPS[i]);
      left -= CHIPS[i];
      if (out.length === most) return out;
    }
  }
  if (!out.length && cents > 0) out.push(CHIPS[0]);
  return out;
}
