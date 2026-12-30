import { ICON_PIXELS, isIcon } from '../net/icons.js';
import { button, h, text, toggle, use as icon } from './dom.js';
import { sound } from './sound.js';

const WORK = 640; // the picture is shrunk to this before anyone drags it about; phones take huge photos
const MOST = 5; // how far you can zoom in
const PAPER = '#f4eedd'; // behind pictures that are see-through

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const canvas = (w, height) => Object.assign(document.createElement('canvas'), { width: w, height });

/** Read a picture from the phone and shrink it to something handy. Throws if this phone can't read it. */
async function openPicture(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('unreadable')); img.src = url; });
    const [w, height] = [img.naturalWidth, img.naturalHeight];
    if (!w || !height) throw new Error('unreadable');
    const f = Math.min(1, WORK / Math.min(w, height), (WORK * 4) / Math.max(w, height));
    const c = canvas(Math.max(1, Math.round(w * f)), Math.max(1, Math.round(height * f)));
    const g = c.getContext('2d');
    g.fillStyle = PAPER;
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The square `cut` = { x, y, side } of a picture as a small JPEG, light enough to send over Bluetooth. */
export function makeIcon(picture, cut) {
  // Halving a few times keeps it crisp; in one go phones leave out most of the pixels.
  let from = picture;
  let { x, y, side } = cut;
  let size = ICON_PIXELS;
  while (size * 2 < side) size *= 2;
  for (; size >= ICON_PIXELS; size /= 2) {
    const c = canvas(size, size);
    const g = c.getContext('2d');
    g.fillStyle = PAPER;
    g.fillRect(0, 0, size, size);
    g.imageSmoothingQuality = 'high';
    g.drawImage(from, x, y, side, side, 0, 0, size, size);
    [from, x, y, side] = [c, 0, 0, size];
  }
  for (let q = 0.88; q > 0.1; q -= 0.07) {
    const data = from.toDataURL('image/jpeg', q).split(',')[1] || '';
    if (isIcon(data)) return data;
  }
  return '';
}

/**
 * The contents of the "Player icon" dialog. `onSave(data)` gets the picture, or '' for none.
 * `finish()` is for closing it: a picture that is still being placed counts as chosen.
 */
export function iconPicker({ url, onSave }) {
  const view = h('canvas', { class: 'icon-view', 'aria-label': 'Your icon' });
  const old = h('img', { class: 'icon-view', alt: 'Your icon' });
  const empty = h('div', { class: 'icon-view none' }, icon('i-person'));
  const frame = h('div', { class: 'icon-frame' }, empty, old, view);
  const say = h('p', { class: 'icon-say' });
  const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Choose a picture' });
  const pickWords = h('span', {});
  const pick = h('label', { class: 'act main pick-file' }, pickWords, file);
  const zoom = h('input', { type: 'range', min: '0', max: '100', step: '1', value: '0', 'aria-label': 'Zoom' });
  const zoomRow = h('label', { class: 'slider icon-zoom' }, h('span', {}, 'Zoom'), zoom);
  const use = () => {
    if (!picture) return;
    const data = makeIcon(picture, cutOut());
    if (!data) { text(say, 'That picture doesn\u2019t work as an icon. Try another one.'); return; }
    sound.play('ding');
    current = `data:image/jpeg;base64,${data}`;
    picture = null;
    onSave(data);
    show();
  };
  const save = button('act main', 'Use this picture', use);
  const remove = button('act', 'Remove my icon', () => { current = null; picture = null; onSave(''); show(); });

  let current = url || null; // the icon in use
  let picture = null; // a new one, being placed
  let at = { x: 0, y: 0, z: 1 }; // its middle, and how far it is zoomed in

  const cutOut = () => {
    const side = Math.min(picture.width, picture.height) / at.z;
    at.x = clamp(at.x, side / 2, picture.width - side / 2);
    at.y = clamp(at.y, side / 2, picture.height - side / 2);
    return { x: at.x - side / 2, y: at.y - side / 2, side };
  };
  const draw = () => {
    if (!picture) return;
    const px = Math.max(96, Math.round((view.clientWidth || 160) * Math.min(3, window.devicePixelRatio || 1)));
    if (view.width !== px) { view.width = px; view.height = px; }
    const c = cutOut();
    const g = view.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(picture, c.x, c.y, c.side, c.side, 0, 0, px, px);
    zoom.value = String(Math.round((Math.log(at.z) / Math.log(MOST)) * 100));
    zoom.style.setProperty('--full', `${zoom.value}%`);
  };
  const show = () => {
    toggle(view, 'gone', !picture);
    toggle(old, 'gone', Boolean(picture) || !current);
    toggle(empty, 'gone', Boolean(picture || current));
    if (current && !picture && old.getAttribute('src') !== current) old.src = current;
    toggle(zoomRow, 'gone', !picture);
    toggle(save, 'gone', !picture);
    toggle(remove, 'gone', Boolean(picture) || !current);
    toggle(pick, 'main', !picture);
    text(pickWords, picture || current ? 'Choose another' : 'Choose a picture');
    text(say, picture ? 'Drag the picture to place it.' : 'Everyone at your table sees it next to your name. It stays on this phone and is only sent to the people you play with.');
    draw();
  };

  file.addEventListener('click', () => sound.play('button-pop'));
  file.addEventListener('change', async () => {
    const chosen = file.files && file.files[0];
    file.value = ''; // so the same picture can be chosen again
    if (!chosen) return;
    text(say, 'Opening the picture\u2026');
    try {
      picture = await openPicture(chosen);
      at = { x: picture.width / 2, y: picture.height / 2, z: 1 };
      show();
    } catch (e) {
      show();
      text(say, 'This phone can\u2019t open that picture. Try another one, or a screenshot of it.');
    }
  });
  zoom.addEventListener('input', () => { at.z = MOST ** (Number(zoom.value) / 100); draw(); });

  // One finger moves the picture, two make it bigger or smaller.
  const fingers = new Map();
  const spread = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  view.addEventListener('pointerdown', (e) => {
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { view.setPointerCapture(e.pointerId); } catch (err) { /* already lifted */ }
  });
  view.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId);
    if (!was || !picture || fingers.size > 2) return;
    const before = fingers.size === 2 ? spread() : 0;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const perPixel = Math.min(picture.width, picture.height) / at.z / (view.clientWidth || 1);
    at.x -= ((e.clientX - was.x) * perPixel) / fingers.size;
    at.y -= ((e.clientY - was.y) * perPixel) / fingers.size;
    if (before > 10) at.z = clamp((at.z * spread()) / before, 1, MOST);
    draw();
  });
  for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) view.addEventListener(end, (e) => fingers.delete(e.pointerId));

  show();
  requestAnimationFrame(draw); // once it has a size
  return { el: h('div', { class: 'icon-picker' }, frame, h('div', { class: 'icon-side' }, say, zoomRow, h('div', { class: 'icon-acts' }, save, pick, remove))), finish: use };
}

/** The round button that shows the player's icon, or invites them to choose one. */
export function iconButton(url, onTap) {
  const b = button('icon-button', null, onTap, { 'aria-label': 'Player icon' });
  const set = (u) => b.replaceChildren(u ? h('img', { src: u, alt: '' }) : icon('i-person'));
  set(url);
  return { el: b, set };
}
