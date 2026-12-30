import { handTotal, valueOf } from './cards.js';

// Basic strategy for this table: 6 decks, house stands on all 17s, double any first two cards,
// double after a split allowed, house checks for blackjack, no surrender.
//
// Columns are the house's face-up card: 2 3 4 5 6 7 8 9 10 A
//   H hit   S hold (stand)   D double, or hit if you can't   T double, or hold if you can't   P split
export const HOUSE_COLUMNS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

export const CHART = Object.freeze({
  hard: [
    { key: 'h8', label: '5 to 8', totals: [4, 5, 6, 7, 8], moves: 'HHHHHHHHHH' },
    { key: 'h9', label: '9', totals: [9], moves: 'HDDDDHHHHH' },
    { key: 'h10', label: '10', totals: [10], moves: 'DDDDDDDDHH' },
    { key: 'h11', label: '11', totals: [11], moves: 'DDDDDDDDDH' },
    { key: 'h12', label: '12', totals: [12], moves: 'HHSSSHHHHH' },
    { key: 'h13', label: '13', totals: [13], moves: 'SSSSSHHHHH' },
    { key: 'h14', label: '14', totals: [14], moves: 'SSSSSHHHHH' },
    { key: 'h15', label: '15', totals: [15], moves: 'SSSSSHHHHH' },
    { key: 'h16', label: '16', totals: [16], moves: 'SSSSSHHHHH' },
    { key: 'h17', label: '17 up', totals: [17, 18, 19, 20, 21], moves: 'SSSSSSSSSS' },
  ],
  soft: [
    { key: 's13', label: 'A,2', totals: [13], moves: 'HHHDDHHHHH' },
    { key: 's14', label: 'A,3', totals: [14], moves: 'HHHDDHHHHH' },
    { key: 's15', label: 'A,4', totals: [15], moves: 'HHDDDHHHHH' },
    { key: 's16', label: 'A,5', totals: [16], moves: 'HHDDDHHHHH' },
    { key: 's17', label: 'A,6', totals: [17], moves: 'HDDDDHHHHH' },
    { key: 's18', label: 'A,7', totals: [18], moves: 'STTTTSSHHH' },
    { key: 's19', label: 'A,8', totals: [19], moves: 'SSSSSSSSSS' },
    { key: 's20', label: 'A,9', totals: [20, 21], moves: 'SSSSSSSSSS' },
  ],
  pairs: [
    { key: 'p2', label: '2,2', value: 2, moves: 'PPPPPPHHHH' },
    { key: 'p3', label: '3,3', value: 3, moves: 'PPPPPPHHHH' },
    { key: 'p4', label: '4,4', value: 4, moves: 'HHHPPHHHHH' },
    { key: 'p5', label: '5,5', value: 5, moves: 'DDDDDDDDHH' },
    { key: 'p6', label: '6,6', value: 6, moves: 'PPPPPHHHHH' },
    { key: 'p7', label: '7,7', value: 7, moves: 'PPPPPPHHHH' },
    { key: 'p8', label: '8,8', value: 8, moves: 'PPPPPPPPPP' },
    { key: 'p9', label: '9,9', value: 9, moves: 'PPPPPSPPSS' },
    { key: 'p10', label: '10,10', value: 10, moves: 'SSSSSSSSSS' },
    { key: 'pA', label: 'A,A', value: 11, moves: 'PPPPPPPPPP' },
  ],
});

/** Chart column (0..9) for the house's face-up card. */
export function houseColumn(up) {
  const v = valueOf(up);
  return v === 11 ? 9 : v - 2;
}

/** The chart row that applies to a hand. Pairs count as pairs only while a split is possible. */
export function chartRow(cards, canSplit) {
  if (cards.length === 2 && canSplit && valueOf(cards[0]) === valueOf(cards[1])) {
    const v = valueOf(cards[0]);
    return CHART.pairs.find((r) => r.value === v);
  }
  const { total, soft } = handTotal(cards);
  if (soft && total >= 13) return CHART.soft.find((r) => r.totals.includes(total));
  // Two aces that can no longer be split are a soft 12, which plays like a small soft hand: hit.
  if (soft) return CHART.soft[0];
  return CHART.hard.find((r) => r.totals.includes(Math.min(total, 21)));
}

/** The letter in the chart for this hand against this face-up card. */
export function chartLetter(cards, up, canSplit) {
  return chartRow(cards, canSplit).moves[houseColumn(up)];
}

/** The basic-strategy move that is actually available right now. */
export function bestMove(cards, up, legal) {
  if (cards.length === 2 && !legal.split) {
    const { total, soft } = handTotal(cards);
    if (soft && total === 12) return 'hit';
  }
  switch (chartLetter(cards, up, legal.split)) {
    case 'P':
      return 'split';
    case 'D':
      return legal.double ? 'double' : 'hit';
    case 'T':
      return legal.double ? 'double' : 'stand';
    case 'S':
      return 'stand';
    default:
      return 'hit';
  }
}
