import { RULES } from '../core/rules.js';

// Where everything sits on the table. One unit `u` is a pixel on a 760 x 360 phone screen;
// everything else scales from it. Seats, lettering and the padded rail all follow one big circle
// centred above the screen, the way they do on a half-moon blackjack table.
const RADIUS = 1720;
// Seat 0 is first base: the first seat to the house's left, so on our right as we face the house.
const PITCH = 0.159; // from one seat to the next, as a share of the screen's width
const ACROSS = Array.from({ length: RULES.seats }, (_, i) => ((RULES.seats - 1) / 2 - i) * PITCH);
const SEAT_SCALE = 0.86; // six seats side by side are a little smaller than the house's cards

export const CARD_W = 46;
export const CARD_H = 64;

export function computeLayout(width, height, safe) {
  const inner = width - safe.l - safe.r;
  const tall = height - safe.t - safe.b;
  const u = Math.max(0.55, Math.min(2.6, Math.min(inner / 760, tall / 360)));
  const extra = Math.max(0, tall / u - 360); // spare height on tablets, in units
  const k = u * Math.min(1.3, 1 + extra * 0.0024); // the house's cards grow into it
  const sk = Math.min(u * 1.1, (SEAT_SCALE * inner) / 760); // everything at a seat; its limit is the neighbours
  const pk = Math.min(u * 1.2, (inner * PITCH) / 116); // name plates can be a little bigger, to read easily
  const cx = safe.l + inner / 2;
  const R = Math.max(RADIUS * u, inner * 1.6);
  const rail = 63 * u;
  const base = height - safe.b - rail;
  const rise = (d) => R - Math.sqrt(Math.max(0, R * R - d * d));
  const tilt = (d) => (-Math.asin(Math.max(-1, Math.min(1, d / R))) * 180) / Math.PI;

  const seats = ACROSS.map((f) => {
    const d = f * inner;
    const plateY = base - rise(d) + 11.5 * u - 15.5 * pk; // clear of the buttons, whatever the size
    const rot = tilt(d);
    // The betting circle sits straight "up the table" from the name plate.
    const a = (rot * Math.PI) / 180;
    const up = 15.5 * pk + 23.5 * sk;
    return { x: cx + d + Math.sin(a) * up, y: plateY - Math.cos(a) * up, plateX: cx + d, plateY, rot };
  });

  const houseY = safe.t + (52 + extra * 0.1) * u;
  const cardsTop = Math.min(...seats.map((s) => s.y)) - 94 * sk;
  return {
    width, height, safe, u, k, sk, pk, extra, cx, R, rail, base, rise, tilt, seats,
    seatWidth: (inner * PITCH) / sk, // in table units
    house: { x: cx, y: houseY },
    tray: { x: cx, y: safe.t + 4 * u },
    shoe: { x: width - safe.r - 52 * k, y: safe.t + 38 * k, rot: -16 },
    discard: { x: safe.l + 58 * u + 34 * k, y: safe.t + 37 * k, rot: 10 },
    lettering: { top: houseY + 40 * k, bottom: Math.max(cardsTop + 62 * sk, houseY + 96 * k) },
  };
}

/** Turn an offset from a seat's betting circle into screen coordinates. */
export function atSeat(layout, i, dx, dy) {
  const s = layout.seats[i];
  const a = (s.rot * Math.PI) / 180;
  const x = dx * layout.sk;
  const y = dy * layout.sk;
  return { x: s.x + x * Math.cos(a) - y * Math.sin(a), y: s.y + x * Math.sin(a) + y * Math.cos(a), rot: s.rot };
}

/** Spots printed in front of each seat, as offsets from the main betting circle. */
export const SPOTS = {
  bet: { dx: 0, dy: 0, r: 20 },
  tie: { dx: -41, dy: 3, r: 15 },
  match: { dx: 41, dy: 3, r: 15 },
  // Only printed when Blazing Blackjack is on. It sits at the shoulder of the first two cards, the
  // one place that stays clear on every screen shape, with room above it for the flames.
  sevens: { dx: -64, dy: -32, r: 18 },
};

/**
 * Card positions for one seat, in table units from its betting circle. `seatW` is the width there is.
 * Hands sit side by side; the cards in a hand overlap so that the corner of each one always shows.
 * When there is no width for that they step downwards instead.
 */
export function planHands(hands, seatW) {
  const n = hands.length;
  const scale = n <= 1 ? 1 : n === 2 ? 0.92 : n === 3 ? 0.8 : 0.72;
  const w = CARD_W * scale;
  const gap = n > 1 ? 7 : 0;
  const room = n > 1 ? Math.min(140, (seatW - gap * (n - 1)) / n) : Math.min(seatW, 220);
  return hands.map((cards, h) => {
    const count = cards.length;
    const cornerMin = 13 * scale;
    let step = count > 1 ? Math.min(19 * scale, (room - w) / (count - 1)) : 0;
    let drop = 0;
    if (count > 1 && step < cornerMin) {
      drop = 15 * scale;
      step = Math.max(0, Math.min(step, 6 * scale));
    }
    const mid = (h - (n - 1) / 2) * (room + gap);
    const spread = step * (count - 1);
    return {
      cards: cards.map((_, i) => ({ x: mid - spread / 2 + i * step, y: -61 - (count - 1 - i) * drop, scale })),
      top: { x: mid, y: -61 - (count - 1) * drop - (CARD_H * scale) / 2 - 8 },
      middle: { x: mid, y: -61 + CARD_H * scale * 0.24 },
      scale,
    };
  });
}

/** The house's cards in a row, in table units from the middle of it. */
export function planHouse(count) {
  const step = count <= 2 ? CARD_W + 4 : Math.min(CARD_W + 4, (230 - CARD_W) / (count - 1));
  const spread = step * (Math.max(2, count) - 1);
  const cards = [];
  for (let i = 0; i < count; i++) cards.push({ x: i * step - spread / 2, y: 0, scale: 1 });
  return { cards, side: spread / 2 + CARD_W / 2 + 6 };
}

/** The little lit mirror in the felt, under the house's face-up card, where it looks for a blackjack. */
export const MIRROR = { x: CARD_W / 2 + 2, w: 42, h: 54 };

/**
 * Where the house's two cards are while it takes that look: 1 the face-up card has slid over the other
 * one, 2 the pair lies with its edge on the mirror, 3 a corner is lifted to see.
 */
export function planPeek(step) {
  const x = step === 1 ? -(CARD_W / 2 + 2) : -9;
  const rot = step === 3 ? -3.5 : 0;
  return { cards: [{ x, y: 0, scale: 1, rot }, { x: x + 3, y: 2.2, scale: 1, rot }], side: CARD_W + 8 };
}

/** A blackjack for the house: both cards tossed onto the felt, any old way. */
export function planThrown() {
  return { cards: [{ x: -22, y: 4.5, scale: 1, rot: -17 }, { x: 25, y: -1, scale: 1, rot: 12 }], side: CARD_W + 11 };
}

// ---------------------------------------------------------------- up close

// On your own turn the house's hand, your hand and your betting circles come to the front of the
// screen. Each of the three moves as one piece; these are the places they move to.
const LEFT = 90; // how far the circles (and flames) reach to either side of the main one, in table units
const RIGHT = 56;

/** The part of the screen above the buttons that the strategy chart, if open, leaves free. */
export function openArea(l, chart) {
  const { u, safe } = l;
  let left = safe.l + 8 * u;
  let right = l.width - safe.r - 8 * u;
  let menu = 46 * u; // the menu button sits in the top left corner
  if (chart) {
    if (chart.left < l.cx * 0.5) { left = chart.left + chart.width + 8 * u; menu = 0; } else right = chart.left - 8 * u;
  }
  const top = safe.t + 5 * u;
  const bottom = l.height - safe.b - 70 * u;
  return { left, right, top, bottom, menu, w: right - left, h: bottom - top, cx: (left + right) / 2, wide: right - left > 560 * u };
}

/** While betting: the circles, big enough to tap without aiming, and what the side bets pay beside them. */
export function closeUpBet(l, area, blazing) {
  const { u } = l;
  const strip = 21 * u; // a line of text above the chips
  const h = area.h - strip;
  const up = blazing ? 66 : 21; // flames need headroom
  const down = 22;
  const left = blazing ? LEFT : RIGHT;
  const wide = left + RIGHT;
  if (area.wide) {
    const w = 318 * u; // of the card with the payouts
    const gap = 18 * u;
    const corner = blazing ? area.menu * 0.55 : 0; // the flames stay clear of the menu button
    const k = Math.min((area.w - corner - w - gap) / wide, (h * (blazing ? 0.98 : 0.86)) / (up + down), (blazing ? 3.7 : 3.2) * u);
    const x0 = area.cx + corner / 2 - (wide * k + gap + w) / 2;
    const y = blazing ? area.top + h - (h - (up + down) * k) / 2 - down * k : area.top + h * 0.52;
    return { spots: { x: x0 + left * k, y, k, rot: 0 }, card: { x: x0 + wide * k + gap + w / 2, y: area.top + h / 2, k: u }, strip: area.bottom - strip / 2 };
  }
  // With the strategy chart open there is only room for the payouts of one bet at a time, on top.
  const cardH = 82 * u;
  const k = Math.min((area.w * 0.94) / wide, (h - cardH) / (up + down), 3.7 * u);
  return { spots: { x: area.cx + ((left - RIGHT) / 2) * k, y: area.bottom - strip - down * k, k, rot: 0 }, card: { x: area.cx, y: area.top + cardH / 2, k: Math.min(u * 0.92, area.w / 326), one: true }, strip: area.bottom - strip / 2 };
}

/** While playing: circles and house on top, your cards below, as large as `hands` leaves room for. */
export function closeUpPlay(l, area, blazing, hands = [[0, 0]]) {
  const { u } = l;
  const g = Math.min(1.7, area.h / (285 * u)); // tablets have height to spare
  const left = blazing ? LEFT : RIGHT;
  const wide = left + RIGHT;
  const up = blazing ? 51 : 21;
  const from = area.left + area.menu + 6 * u;
  let hk = (area.wide ? 1.55 : 1.2) * g * u;
  const total = 34; // the house's number sits to the right of its cards, in table units
  let houseX = area.cx;
  let sk;
  let spotsX;
  if (area.wide) {
    // On tall screens the house could grow until the circles have no room; meet in the middle.
    hk = Math.min(hk, (houseX - from - wide * 1.25 * u) / (CARD_W + 46));
    const free = houseX - (CARD_W + 2 + 44) * hk - from; // up to the word "House"
    sk = Math.min(1.5 * g * u, free / wide);
    spotsX = from + (free - wide * sk) / 2 + left * sk;
  } else {
    const all = area.right - from;
    const need = (k) => (CARD_W * 2 + 4 + total) * k;
    hk = Math.min(hk, all * 0.46 / (CARD_W * 2 + 4 + total));
    sk = Math.min(1.2 * g * u, (all - need(hk) - 10 * u) / wide);
    spotsX = from + left * sk;
    houseX = area.right - total * hk - (CARD_W + 2) * hk;
  }
  const house = { x: houseX, y: area.top + (CARD_H / 2) * hk, k: hk, rot: 0 };
  const spots = { x: spotsX, y: Math.max(house.y + ((up - 21) / 2) * sk, area.top + (blazing ? 63 : 22) * sk), k: sk, rot: 0 };
  const under = Math.max(house.y + (CARD_H / 2) * hk, spots.y + 22 * sk);
  const room = area.bottom - under - 5 * u;
  let k = Math.min(3.1 * u, room / 85);
  // Several long hands on a narrow screen stack upwards. Smaller cards also need fewer steps up.
  for (let i = 0; i < 40; i++) {
    const plan = planHands(hands, area.w / k);
    const highest = Math.min(...plan.map((h) => h.top.y)) - 10;
    const widest = Math.max(...plan.map((h) => Math.max(...h.cards.map((c) => Math.abs(c.x) + (CARD_W * h.scale) / 2))));
    if ((-27 - highest) * k <= room && widest * 2 * k <= area.w + 4 * u) break;
    k *= 0.97;
  }
  const hand = { x: area.cx, y: area.bottom + 27 * k, k, rot: 0 };
  return { house, spots, hand, seatW: area.w / k };
}

// ---------------------------------------------------------------- the pile of cards

// How far the row of cards reaches from its middle, with the yellow card standing up out of it.
const PILE = { side: 100, up: 54, down: 27 };

/** Where the pile is shuffled and cut: on the open felt between the house and the players. */
export function pilePlace(l) {
  const top = l.safe.t + 16 * l.u;
  const bottom = Math.min(...l.seats.map((s) => s.y)) - 54 * l.sk;
  const k = Math.min(1.5 * l.k, (bottom - top) / (PILE.up + PILE.down + 8), (l.width * 0.4) / (PILE.side * 2));
  return { x: l.cx, y: top + (bottom - top - (PILE.up + PILE.down) * k) / 2 + PILE.up * k, k, rot: 0 };
}

/** The same row up close, for the player who gets to cut it. */
export function closeUpCut(l, area) {
  const k = Math.min((area.w * 0.94) / (PILE.side * 2), (area.h * 0.86) / (PILE.up + PILE.down), 3.6 * l.u);
  return { pile: { x: area.cx, y: area.top + (area.h - (PILE.up + PILE.down) * k) / 2 + PILE.up * k, k, rot: 0 } };
}
