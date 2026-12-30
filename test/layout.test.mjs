import test from 'node:test';
import assert from 'node:assert/strict';
import { CARD_H, CARD_W, atSeat, closeUpBet, closeUpPlay, computeLayout, openArea, planHands, planHouse } from '../web/src/ui/layout.js';

const SCREENS = [[568, 320], [640, 360], [667, 375], [780, 360], [800, 360], [844, 390, 47], [915, 412, 30], [932, 430, 59], [1024, 768], [1180, 820], [1280, 800], [1366, 1024]];
const none = { t: 0, r: 0, b: 0, l: 0 };
const chartBox = (l, side) => { const w = Math.min(l.width * 0.5, 372 * l.u); return { width: w, left: side === 'left' ? l.safe.l + 6 * l.u : l.width - l.safe.r - 6 * l.u - w }; };

/** Every way one to four hands can be made of two to seven cards, near enough. */
function* handSets() {
  for (let n = 1; n <= 4; n++) for (let a = 2; a <= 7; a++) for (let b = 1; b <= 7; b++) yield Array.from({ length: n }, (_, i) => Array(i % 2 ? b : a).fill(0));
}

test('up close, nothing ever covers anything else, whatever the hands and the screen', () => {
  let smallest = 9;
  let checked = 0;
  for (const [w, h, notch = 0] of SCREENS) for (const blazing of [false, true]) for (const side of [null, 'left', 'right']) {
    const l = computeLayout(w, h, { ...none, l: notch, r: notch });
    const area = openArea(l, side && chartBox(l, side));
    const where = `${w} x ${h}, blazing ${blazing}, chart ${side}`;
    for (const hands of handSets()) {
      const p = closeUpPlay(l, area, blazing, hands);
      const plan = planHands(hands, p.seatW);
      const house = planHouse(2);
      const bottomOfHouse = p.house.y + (CARD_H / 2) * p.house.k;
      const bottomOfSpots = p.spots.y + 20 * p.spots.k;
      const top = Math.min(...plan.map((x) => x.top.y - 8)) * p.hand.k + p.hand.y;
      assert.ok(top >= Math.max(bottomOfHouse, bottomOfSpots) - 0.5, `${where}: ${hands.map((x) => x.length)} reaches ${top.toFixed(0)}, over ${bottomOfHouse.toFixed(0)} / ${bottomOfSpots.toFixed(0)}`);
      const cards = plan.flatMap((x) => x.cards);
      const left = Math.min(...cards.map((c) => c.x - (CARD_W * c.scale) / 2)) * p.hand.k + p.hand.x;
      const right = Math.max(...cards.map((c) => c.x + (CARD_W * c.scale) / 2)) * p.hand.k + p.hand.x;
      const bottom = Math.max(...cards.map((c) => c.y + (CARD_H * c.scale) / 2)) * p.hand.k + p.hand.y;
      assert.ok(left > area.left - 6 * l.u && right < area.right + 6 * l.u, `${where}: ${hands.map((x) => x.length)} from ${left.toFixed(0)} to ${right.toFixed(0)}`);
      assert.ok(bottom <= area.bottom + 1, `${where}: under the buttons`);
      const spotsLeft = p.spots.x - (blazing ? 82 : 56) * p.spots.k;
      const spotsRight = p.spots.x + 56 * p.spots.k;
      assert.ok(spotsLeft >= area.left + area.menu - 1, `${where}: circles under the menu button`);
      assert.ok(spotsRight < p.house.x - (house.side - 6) * p.house.k, `${where}: circles against the house's cards`);
      assert.ok(p.spots.y - (blazing ? 50 : 20) * p.spots.k > 0 && p.spots.k > 0.6 * l.u, where);
      assert.ok(p.house.x + (house.side + 24) * p.house.k <= l.width - l.safe.r + 1, where);
      if (hands.length === 1 && hands[0].length < 5) smallest = Math.min(smallest, p.hand.k / l.sk);
      checked++;
    }
    const b = closeUpBet(l, area, blazing);
    assert.ok(b.spots.x - (blazing ? 82 : 56) * b.spots.k > area.left - 1 && b.spots.x + 56 * b.spots.k < area.right + 1, where);
    assert.ok(b.spots.y + 21 * b.spots.k < b.strip && b.spots.k > 1.7 * l.sk, `${where}: ${(b.spots.k / l.sk).toFixed(2)}`);
  }
  console.log(`checked ${checked} arrangements; an ordinary hand is always at least ${smallest.toFixed(2)} times bigger up close`);
  assert.ok(smallest > 1.6);
});

test('six seats fit side by side on every screen', () => {
  for (const [w, h, notch = 0] of SCREENS) {
    const l = computeLayout(w, h, { ...none, l: notch, r: notch });
    assert.equal(l.seats.length, 6);
    for (let i = 0; i < 6; i++) {
      const s = l.seats[i];
      assert.ok(s.plateX - 53 * l.pk > l.safe.l - 1 && s.plateX + 53 * l.pk < w - l.safe.r + 1);
      assert.ok(atSeat(l, i, -82, -32).x > l.safe.l - 1, `${w}: the leftmost 7s ring`);
      assert.ok(atSeat(l, i, 56, 3).x < w - l.safe.r + 1);
      if (i) assert.ok(l.seats[i - 1].plateX - s.plateX > 106 * l.pk, 'name plates apart');
      assert.ok(atSeat(l, i, 0, -101).y > l.house.y + 32 * l.k, 'hands stay below the house');
    }
  }
});
