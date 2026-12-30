// The card styles. Every one is painted by code, at whatever size and moment is asked for, so the
// moving ones stay sharp and none of them adds a picture to the app.
//
// A painter gets { pen, w, h, t }: a canvas set up in table units (a card is 46 by 64), how wide and
// high the piece to paint is, and the time in seconds. The same moment always looks the same, so a
// still picture of a style is simply one moment of it. Painters work across, so that several cards
// next to each other can each show a piece of their own.
import { CARD_H, CARD_W } from './layout.js';

const TAU = Math.PI * 2;
/** A number between 0 and 1 that is always the same for the same `n`. */
const chance = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const wrap = (v, size) => ((v % size) + size) % size;
const many = (n, fn) => { for (let i = 0; i < n; i++) fn(i, (k) => chance(i * 7.713 + k * 91.37)); };

function fill(pen, w, h, stops, slant = 0) {
  const g = pen.createLinearGradient(0, 0, slant, h);
  stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
  pen.fillStyle = g;
  pen.fillRect(0, 0, w, h);
}

function dot(pen, x, y, r) {
  pen.beginPath();
  pen.arc(x, y, r, 0, TAU);
  pen.fill();
}

/** A band of light that sweeps over the cards now and then. */
function sheen(pen, w, h, t, every, colour, strength) {
  const p = wrap(t, every) / every;
  const x = -30 + p * (w + 60) * 1.4;
  const g = pen.createLinearGradient(x, 0, x + 20, 7);
  g.addColorStop(0, `rgba(${colour},0)`);
  g.addColorStop(0.5, `rgba(${colour},${strength})`);
  g.addColorStop(1, `rgba(${colour},0)`);
  pen.fillStyle = g;
  pen.fillRect(0, 0, w, h);
}

/** A little four-pointed star, for glints. */
function glint(pen, x, y, r) {
  pen.beginPath();
  pen.moveTo(x, y - r);
  pen.quadraticCurveTo(x, y, x + r, y);
  pen.quadraticCurveTo(x, y, x, y + r);
  pen.quadraticCurveTo(x, y, x - r, y);
  pen.quadraticCurveTo(x, y, x, y - r);
  pen.fill();
}

// ---------------------------------------------------------------- gold: a rain of gold dust

function gold(deep) {
  return ({ pen, w, h, t }) => {
    for (let x = 0; x < w; x += CARD_W) {
      pen.save();
      pen.translate(x, 0);
      fill(pen, CARD_W + 0.5, h, deep ? ['#a8741a', '#e0ab3c', '#8c5c12', '#c58d28', '#7a4d0e'] : ['#fff0b8', '#f6d778', '#fbe7a4', '#edc65c', '#f8dd8c'], 30);
      pen.restore();
    }
    // Long drops of light, some near and some far.
    many(Math.round(w * 0.42), (i, r) => {
      const near = r(1);
      const x = r(2) * w;
      const y = wrap(r(3) * 90 + t * (15 + near * 26), h + 26) - 13;
      const long = 4 + near * 9;
      const g = pen.createLinearGradient(0, y - long, 0, y);
      const ink = deep ? '255,240,180' : '255,255,240';
      g.addColorStop(0, `rgba(${ink},0)`);
      g.addColorStop(1, `rgba(${ink},${(0.45 + near * 0.5).toFixed(2)})`);
      pen.fillStyle = g;
      const wide = 0.45 + near * 0.6;
      pen.fillRect(x - wide / 2, y - long, wide, long);
      pen.fillStyle = `rgba(${ink},${(0.6 + 0.4 * Math.sin(t * 7 + i)).toFixed(2)})`;
      dot(pen, x, y, wide * 0.85);
    });
    sheen(pen, w, h, t, 4.6, '255,255,255', deep ? 0.32 : 0.6);
  };
}

// ---------------------------------------------------------------- diamond: cut facets that catch the light

function diamond(deep) {
  const cell = 13;
  return ({ pen, w, h, t }) => {
    const across = Math.ceil(w / cell) + 2;
    const down = Math.ceil(h / cell) + 2;
    const at = (i, j) => [(i - 1 + chance(i * 31 + j * 7) * 0.8) * cell, (j - 1 + chance(i * 13 + j * 57) * 0.8) * cell];
    const facet = (a, b, c, seed) => {
      const beat = 0.5 + 0.5 * Math.sin(t * (0.7 + chance(seed) * 1.5) + chance(seed + 9) * TAU);
      const shine = beat ** 3;
      const tone = chance(seed + 3);
      const [hue, sat, dark, light] = deep ? [204 + tone * 16, 72, 30 + tone * 16, 38] : [196 + tone * 18, 74, 80 + tone * 9, 13];
      pen.fillStyle = `hsl(${hue.toFixed(0)},${sat}%,${(dark + shine * light).toFixed(1)}%)`;
      pen.strokeStyle = pen.fillStyle;
      pen.beginPath();
      pen.moveTo(...a);
      pen.lineTo(...b);
      pen.lineTo(...c);
      pen.closePath();
      pen.fill();
      pen.stroke();
    };
    pen.lineWidth = 0.3;
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < down; j++) {
        const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
        facet(a, b, c, i * 97 + j * 11);
        facet(b, d, c, i * 97 + j * 11 + 5);
      }
    }
    pen.strokeStyle = deep ? 'rgba(220,244,255,.35)' : 'rgba(255,255,255,.75)';
    pen.lineWidth = 0.35;
    pen.beginPath();
    for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) { pen.moveTo(...at(i, j)); pen.lineTo(...at(i + 1, j)); pen.moveTo(...at(i, j)); pen.lineTo(...at(i, j + 1)); }
    pen.stroke();
    pen.fillStyle = '#ffffff';
    many(Math.round(w / 11), (i, r) => {
      const life = wrap(t * 0.55 + r(1) * 3, 3);
      if (life > 1) return;
      const turn = Math.floor((t * 0.55 + r(1) * 3) / 3); // a new place every time
      glint(pen, chance(i * 3.7 + turn * 1.9) * w, chance(i * 9.1 + turn * 4.3) * h, Math.sin(life * Math.PI) * (2.4 + r(2) * 3.4));
    });
  };
}

// ---------------------------------------------------------------- obsidian: a lava lamp behind black glass

const RAMPS = {
  // How the lava's warmth turns into colour. On the front it stays deep, so the numbers stand out.
  front: [[0, 13, 11, 16], [0.5, 24, 12, 17], [0.62, 74, 16, 12], [0.68, 118, 28, 10], [1.1, 146, 44, 12]],
  back: [[0, 12, 9, 13], [0.42, 30, 9, 12], [0.58, 130, 20, 8], [0.66, 226, 66, 14], [0.8, 250, 120, 30], [1.1, 255, 206, 92]],
};
function ramp(list) {
  const out = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = (i / 255) * 1.1;
    let k = 1;
    while (k < list.length - 1 && list[k][0] < v) k++;
    const [a, b] = [list[k - 1], list[k]];
    const p = Math.max(0, Math.min(1, (v - a[0]) / (b[0] - a[0])));
    for (let c = 0; c < 3; c++) out[i * 3 + c] = a[c + 1] + (b[c + 1] - a[c + 1]) * p;
  }
  return out;
}
function obsidian(deep) {
  const colours = ramp(deep ? RAMPS.back : RAMPS.front);
  const sizes = new Map();
  return ({ pen, w, h, t }) => {
    // The blobs flow into each other, which takes a sum for every dot; so it is done small and stretched.
    const W = Math.round(w * 0.75);
    const H = Math.round(h * 0.75);
    let small = sizes.get(W);
    if (!small) {
      small = document.createElement('canvas');
      small.width = W;
      small.height = H;
      small.pen = small.getContext('2d');
      small.dots = small.pen.createImageData(W, H);
      sizes.set(W, small);
    }
    const blobs = [];
    many(Math.round(w / 9.5), (i, r) => {
      const speed = 0.16 + r(1) * 0.2;
      const rise = Math.sin(t * speed + r(2) * TAU); // up, a rest, and down again, like warm wax
      const size = 4.6 + r(3) * 5;
      blobs.push([((i + 0.5) / Math.round(w / 9.5)) * W + Math.sin(t * 0.3 + r(4) * TAU) * 4, H * (0.5 + rise * 0.56), (size * 0.75) ** 2]);
    });
    const { data } = small.dots;
    for (let y = 0, k = 0; y < H; y++) {
      const pool = Math.max(0, (y / H - 0.86) * 3); // the wax waiting at the bottom
      for (let x = 0; x < W; x++, k += 4) {
        let v = pool;
        for (const b of blobs) { const dx = x - b[0]; const dy = (y - b[1]) * 0.86; const d = dx * dx + dy * dy; if (d < 900) v += b[2] / (d + 6); }
        const c = Math.min(255, (v * 0.72 * 255) | 0) * 3;
        data[k] = colours[c]; data[k + 1] = colours[c + 1]; data[k + 2] = colours[c + 2]; data[k + 3] = 255;
      }
    }
    small.pen.putImageData(small.dots, 0, 0);
    pen.imageSmoothingEnabled = true;
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(small, 0, 0, w, h);
    // The polish on the glass.
    const g = pen.createLinearGradient(0, 0, 26, 60);
    g.addColorStop(0, `rgba(255,255,255,${deep ? 0.2 : 0.13})`);
    g.addColorStop(0.42, 'rgba(255,255,255,.03)');
    g.addColorStop(0.43, 'rgba(255,255,255,0)');
    pen.fillStyle = g;
    for (let x = 0; x < w; x += CARD_W) { pen.save(); pen.translate(x, 0); pen.fillRect(0, 0, CARD_W, h); pen.restore(); }
  };
}

// ---------------------------------------------------------------- rainbow: ribbons of colour rolling past

function rainbow(deep) {
  const bands = 9;
  return ({ pen, w, h, t }) => {
    const step = (h + 24) / bands;
    const roll = wrap(t * 7, step);
    const first = Math.floor((t * 7) / step);
    for (let b = -2; b <= bands; b++) {
      const hue = wrap((b - first) * (360 / bands), 360);
      pen.fillStyle = deep ? `hsl(${hue.toFixed(0)},86%,56%)` : `hsl(${hue.toFixed(0)},96%,85%)`;
      pen.beginPath();
      const top = -12 + b * step + roll;
      for (let x = 0; x <= w + 3; x += 3) {
        const y = top + Math.sin(x * 0.085 + t * 1.3 + b * 0.12) * 5 + Math.sin(x * 0.037 - t * 0.7) * 5;
        if (x) pen.lineTo(x, y); else pen.moveTo(x, y);
      }
      pen.lineTo(w + 3, h + 40);
      pen.lineTo(0, h + 40);
      pen.closePath();
      pen.fill();
    }
    sheen(pen, w, h, t, 5.5, '255,255,255', deep ? 0.35 : 0.5);
  };
}

// ---------------------------------------------------------------- midnight: twinkling stars, and one that falls

function midnight(deep) {
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#0a0f2b', '#1c2660', '#3a2c74'] : ['#111a40', '#1a2453', '#2c2a66']);
    many(Math.round(w * 0.62), (i, r) => {
      const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(t * (0.5 + r(1) * 1.6) + r(2) * TAU));
      pen.fillStyle = `rgba(${r(3) > 0.7 ? '255,226,170' : '226,234,255'},${(twinkle * (deep ? 1 : 0.72)).toFixed(2)})`;
      const size = r(4) > 0.9 ? 1 : 0.28 + r(5) * 0.35;
      if (size === 1) glint(pen, r(6) * w, r(7) * h, 1.4 + twinkle * 1.3);
      else dot(pen, r(6) * w, r(7) * h, size);
    });
    const every = 3.4;
    const p = wrap(t, every) / 0.75;
    if (p < 1) {
      const n = Math.floor(t / every);
      const x = chance(n * 3.3) * w * 0.8 + p * 34;
      const y = chance(n * 7.7) * h * 0.4 + p * 22;
      const g = pen.createLinearGradient(x, y, x - 17, y - 11);
      g.addColorStop(0, `rgba(255,255,255,${(Math.sin(p * Math.PI) * 0.95).toFixed(2)})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      pen.strokeStyle = g;
      pen.lineWidth = 0.8;
      pen.beginPath();
      pen.moveTo(x, y);
      pen.lineTo(x - 17, y - 11);
      pen.stroke();
    }
  };
}

// ---------------------------------------------------------------- ocean: waves, one behind the other

function ocean(deep) {
  const waves = deep ? ['#0f6d8f', '#0b5678', '#083f5f'] : ['rgba(152,224,232,.75)', 'rgba(126,212,223,.7)', 'rgba(108,202,217,.7)'];
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#0c7ea0', '#1398b4', '#0a4c6e'] : ['#f2fdff', '#d5f5f8', '#a5e6ec']);
    waves.forEach((ink, i) => {
      const y0 = h * (deep ? 0.34 + i * 0.2 : 0.6 + i * 0.13);
      const crest = (x) => y0 + Math.sin(x * 0.12 + t * (1.1 + i * 0.35) * (i % 2 ? -1 : 1) + i * 2) * 2.6 + Math.sin(x * 0.05 + t * 0.6 + i) * 2.2;
      pen.fillStyle = ink;
      pen.beginPath();
      pen.moveTo(0, h);
      for (let x = 0; x <= w + 2.5; x += 2.5) pen.lineTo(x, crest(x));
      pen.lineTo(w + 2.5, h);
      pen.closePath();
      pen.fill();
      pen.strokeStyle = 'rgba(255,255,255,.75)';
      pen.lineWidth = 0.55;
      pen.beginPath();
      for (let x = 0; x <= w + 2.5; x += 2.5) { if (x) pen.lineTo(x, crest(x)); else pen.moveTo(x, crest(x)); }
      pen.stroke();
    });
  };
}

// ---------------------------------------------------------------- fizz: bubbles on their way up

function fizz(deep) {
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#b6e23c', '#6fbf2b', '#2f8a2c'] : ['#fbffe6', '#eefbbb', '#d3f07e']);
    many(Math.round(w * 0.3), (i, r) => {
      const size = 0.7 + r(1) ** 2 * 3.4;
      const y = h + 6 - wrap(r(2) * 90 + t * (6 + r(3) * 9), h + 12);
      const x = r(4) * w + Math.sin(t * (1 + r(5) * 2) + r(6) * TAU) * 1.5;
      pen.fillStyle = deep ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.55)';
      dot(pen, x, y, size);
      pen.strokeStyle = deep ? 'rgba(255,255,255,.7)' : 'rgba(132,178,36,.6)';
      pen.lineWidth = 0.35;
      pen.stroke();
      pen.fillStyle = 'rgba(255,255,255,.95)';
      dot(pen, x - size * 0.35, y - size * 0.4, size * 0.22);
    });
  };
}

// ---------------------------------------------------------------- rose: petals coming down

function rose(deep) {
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#c22f63', '#e65a88', '#a31f50'] : ['#fff6f7', '#ffe6eb', '#ffd3dd']);
    many(Math.round(w * 0.16), (i, r) => {
      const y = wrap(r(1) * 90 + t * (4.5 + r(2) * 5), h + 14) - 7;
      const x = r(3) * w + Math.sin(t * (0.6 + r(4)) + r(5) * TAU) * 5;
      const size = 2.2 + r(6) * 2.4;
      pen.save();
      pen.translate(x, y);
      pen.rotate(t * (0.4 + r(7)) * (i % 2 ? 1 : -1) + r(8) * TAU);
      pen.scale(1, 0.55 + 0.4 * Math.abs(Math.sin(t * 1.3 + r(9) * TAU))); // it tumbles
      pen.fillStyle = deep ? (i % 3 ? '#ffb3c8' : '#ffd9e3') : (i % 3 ? '#fbb8c8' : '#ffccd7');
      pen.beginPath();
      pen.moveTo(0, size);
      pen.bezierCurveTo(-size * 1.3, size * 0.2, -size * 0.8, -size * 1.1, 0, -size * 0.6);
      pen.bezierCurveTo(size * 0.8, -size * 1.1, size * 1.3, size * 0.2, 0, size);
      pen.fill();
      pen.restore();
    });
  };
}

// ---------------------------------------------------------------- sunset: a low sun behind drifting clouds

function sunset(deep) {
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#4a1d63', '#b23368', '#f0703a', '#ffb347'] : ['#ffe9cf', '#ffd2ac', '#ffbfa6', '#ffb3b3']);
    for (let x = CARD_W / 2; x < w; x += CARD_W) {
      const y = h * 0.64 + Math.sin(t * 0.35) * 2.5;
      const glow = pen.createRadialGradient(x, y, 4, x, y, 21 + Math.sin(t * 1.2) * 2);
      glow.addColorStop(0, deep ? 'rgba(255,236,150,.95)' : 'rgba(255,250,220,.9)');
      glow.addColorStop(1, 'rgba(255,220,150,0)');
      pen.fillStyle = glow;
      pen.fillRect(x - CARD_W / 2, 0, CARD_W, h);
      pen.fillStyle = deep ? '#ffe27a' : '#fff4c4';
      dot(pen, x, y, 9);
    }
    many(Math.round(w * 0.11), (i, r) => {
      const long = 14 + r(1) * 20;
      const x = wrap(r(2) * (w + 60) + t * (1.6 + r(3) * 3.4), w + 60) - 46;
      const y = h * (0.46 + r(4) * 0.5);
      const thick = 1.2 + r(5) * 1.6;
      pen.fillStyle = deep ? `rgba(${r(6) > 0.5 ? '122,34,92' : '214,74,86'},.72)` : `rgba(${r(6) > 0.5 ? '255,236,222' : '250,166,160'},.72)`;
      pen.beginPath();
      pen.moveTo(x + thick, y - thick);
      pen.arcTo(x + long, y - thick, x + long, y, thick);
      pen.arcTo(x + long, y + thick, x, y + thick, thick);
      pen.arcTo(x, y + thick, x, y, thick);
      pen.arcTo(x, y - thick, x + thick, y - thick, thick);
      pen.fill();
    });
  };
}

// ---------------------------------------------------------------- royal: a quilted pattern with light running through it

function royal(deep) {
  const cell = 8.6;
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#4b2391', '#371873', '#26104f'] : ['#fbf7ff', '#f0e6ff', '#e2d2fb']);
    // The pattern itself in one go, then only the part the light is on.
    const each = (fn) => { for (let j = -1; j * cell * 0.5 < h + cell; j++) for (let i = -1; i * cell < w + cell; i++) fn(i * cell + (j % 2 ? cell / 2 : 0), j * cell * 0.5); };
    const lozenge = (x, y) => { pen.moveTo(x, y - cell / 2); pen.lineTo(x + cell / 2, y); pen.lineTo(x, y + cell / 2); pen.lineTo(x - cell / 2, y); pen.closePath(); };
    pen.strokeStyle = deep ? 'rgba(240,207,99,.28)' : 'rgba(146,104,214,.2)';
    pen.lineWidth = 0.4;
    pen.beginPath();
    for (let c = -h; c < w + h; c += cell) { pen.moveTo(c, -cell / 2); pen.lineTo(c + h + cell, h + cell / 2); pen.moveTo(c + h + cell, -cell / 2); pen.lineTo(c, h + cell / 2); }
    pen.stroke();
    pen.fillStyle = deep ? 'rgba(255,232,160,.4)' : 'rgba(130,86,204,.25)';
    pen.beginPath();
    each((x, y) => { pen.moveTo(x + 0.55, y); pen.arc(x, y, 0.55, 0, TAU); });
    pen.fill();
    each((x, y) => {
      const lit = Math.max(0, Math.sin(x * 0.1 + y * 0.13 - t * 2.1)) ** 6;
      if (lit < 0.04) return;
      pen.strokeStyle = deep ? `rgba(250,216,116,${(lit * 0.85).toFixed(2)})` : `rgba(146,104,214,${(lit * 0.6).toFixed(2)})`;
      pen.lineWidth = 0.4 + lit * 0.4;
      pen.beginPath();
      lozenge(x, y);
      pen.stroke();
      pen.fillStyle = deep ? `rgba(255,232,160,${lit.toFixed(2)})` : `rgba(130,86,204,${(lit * 0.75).toFixed(2)})`;
      dot(pen, x, y, 0.55 + lit * 0.75);
    });
  };
}

// ---------------------------------------------------------------- neon: a glowing road that never ends

function neon(deep) {
  return ({ pen, w, h, t }) => {
    fill(pen, w, h, deep ? ['#0c0522', '#2a0b4a', '#120427'] : ['#10081f', '#1b0d35', '#0d0619']);
    const horizon = h * (deep ? 0.42 : 0.56);
    const strong = deep ? 1 : 0.62;
    const line = (a, b, wide, alpha) => {
      for (const [k, o] of [[3.2, 0.16], [1, 1]]) {
        pen.strokeStyle = `rgba(255,64,200,${(alpha * o * strong).toFixed(3)})`;
        pen.lineWidth = wide * k;
        pen.beginPath();
        pen.moveTo(...a);
        pen.lineTo(...b);
        pen.stroke();
      }
    };
    for (let x0 = 0; x0 < w; x0 += CARD_W) {
      const cx = x0 + CARD_W / 2;
      pen.save();
      pen.beginPath();
      pen.rect(x0, 0, CARD_W, h);
      pen.clip();
      const pulse = 0.72 + 0.28 * Math.sin(t * 2.4);
      const g = pen.createLinearGradient(0, horizon - 15, 0, horizon);
      g.addColorStop(0, `rgba(80,220,255,${(0.5 * pulse * strong).toFixed(3)})`);
      g.addColorStop(1, `rgba(255,80,200,${(0.75 * pulse * strong).toFixed(3)})`);
      pen.fillStyle = g;
      pen.beginPath();
      pen.arc(cx, horizon, 12, Math.PI, 0);
      pen.fill();
      pen.fillStyle = deep ? '#1a0834' : '#140a28';
      for (let k = 1; k < 4; k++) pen.fillRect(cx - 13, horizon - k * 3.1, 26, 0.5 + (4 - k) * 0.25);
      for (let k = -6; k <= 6; k++) line([cx + k * 3, horizon], [cx + k * 17, h], 0.32, 0.8);
      for (let k = 0; k < 7; k++) {
        const p = (k + wrap(t * 1.1, 1)) / 7;
        line([x0, horizon + (h - horizon) * p * p], [x0 + CARD_W, horizon + (h - horizon) * p * p], 0.22 + p * 0.4, 0.25 + p * 0.75);
      }
      line([x0, horizon], [x0 + CARD_W, horizon], 0.5, 1);
      pen.restore();
    }
  };
}

// ---------------------------------------------------------------- classic: the plain card this game began with

function classic(deep) {
  return ({ pen, w, h }) => {
    pen.fillStyle = deep ? '#a92a2c' : '#faf7ee';
    pen.fillRect(0, 0, w, h);
    if (!deep) return;
    pen.strokeStyle = 'rgba(255,236,214,.5)';
    pen.lineWidth = 0.75;
    pen.beginPath();
    for (let x = -h; x < w + h; x += 5) { pen.moveTo(x, 0); pen.lineTo(x + h, h); pen.moveTo(x, h); pen.lineTo(x + h, 0); }
    pen.stroke();
  };
}

/**
 * `black` and `red` are the inks for the two kinds of suit, `edge` the line around the front, `trim`
 * the frame and the emblem on the back, `end` the back seen from the side in the long row at the cut.
 */
export const THEMES = [
  { id: 'classic', name: 'Classic', about: 'Plain, no movement', paint: classic, still: true, black: '#1a1d22', red: '#bf2630', edge: '#c9c2af', trim: '#faf7ee', end: '#8d2023' },
  { id: 'gold', name: 'Gold', about: 'A rain of gold dust', paint: gold, black: '#33200a', red: '#a50f14', edge: '#a87a1c', trim: '#fff1bd', end: '#a8741a' },
  { id: 'diamond', name: 'Diamond', about: 'Facets that catch the light', paint: diamond, black: '#0b2442', red: '#c1123f', edge: '#8fc6e4', trim: '#ffffff', end: '#2f78b4' },
  { id: 'obsidian', name: 'Obsidian', about: 'A lava lamp in black glass', paint: obsidian, black: '#f3f1f4', red: '#ffa48b', edge: '#8a4a34', trim: '#ffb35c', end: '#2a0d0c' },
  { id: 'rainbow', name: 'Rainbow', about: 'Ribbons of color', paint: rainbow, black: '#1b1a2b', red: '#c00f35', edge: '#ffffff', trim: '#ffffff', end: '#7a4fd0' },
  { id: 'midnight', name: 'Midnight', about: 'Stars, and one that falls', paint: midnight, black: '#f2f0e4', red: '#ff9aa6', edge: '#7f8ed6', trim: '#ffe6ad', end: '#1c2660' },
  { id: 'ocean', name: 'Ocean', about: 'Rolling waves', paint: ocean, black: '#06303f', red: '#b90f30', edge: '#5fb9c9', trim: '#e9fdff', end: '#0a4c6e' },
  { id: 'fizz', name: 'Fizz', about: 'Rising bubbles', paint: fizz, black: '#22400a', red: '#c20f38', edge: '#9cc43a', trim: '#ffffff', end: '#4a9a2a' },
  { id: 'rose', name: 'Rose', about: 'Falling petals', paint: rose, black: '#3d1230', red: '#cf0f42', edge: '#ee9db2', trim: '#fff1f4', end: '#a31f50' },
  { id: 'sunset', name: 'Sunset', about: 'Clouds past a low sun', paint: sunset, black: '#38143f', red: '#b10d22', edge: '#ee8f77', trim: '#fff0c9', end: '#b23368' },
  { id: 'royal', name: 'Royal', about: 'Light running through quilting', paint: royal, black: '#2a1055', red: '#bb1040', edge: '#a784dd', trim: '#f6d877', end: '#371873' },
  { id: 'neon', name: 'Neon', about: 'An endless glowing road', paint: neon, black: '#86f7ff', red: '#ff86dc', edge: '#ff4fc6', trim: '#7df3ff', end: '#2a0b4a' },
].map((x) => ({ ...x, front: x.paint(false), back: x.paint(true) }));

export const themeOf = (id) => THEMES.find((x) => x.id === id) || THEMES[0];

export const CARD = { w: CARD_W, h: CARD_H };
