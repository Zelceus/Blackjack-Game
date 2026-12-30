// Written by tools/sounds.py. Every sound is its own file; each comes with its length in seconds.
import buttonpop1 from './button-pop-1.mp3';
import buttonpop2 from './button-pop-2.mp3';
import buttonpop3 from './button-pop-3.mp3';
import buttonpop4 from './button-pop-4.mp3';
import chip1 from './chip-1.mp3';
import chip2 from './chip-2.mp3';
import chip3 from './chip-3.mp3';
import chip4 from './chip-4.mp3';
import chip5 from './chip-5.mp3';
import chips1 from './chips-1.mp3';
import chips2 from './chips-2.mp3';
import flames1 from './flames-1.mp3';
import flames2 from './flames-2.mp3';
import flames3 from './flames-3.mp3';
import card1 from './card-1.mp3';
import card2 from './card-2.mp3';
import card3 from './card-3.mp3';
import card4 from './card-4.mp3';
import cardturn1 from './card-turn-1.mp3';
import cardturn2 from './card-turn-2.mp3';
import cardturn3 from './card-turn-3.mp3';
import cut1 from './cut-1.mp3';
import cut2 from './cut-2.mp3';
import cut3 from './cut-3.mp3';
import cutdown1 from './cut-down-1.mp3';
import shuffle1 from './shuffle-1.mp3';
import shuffle2 from './shuffle-2.mp3';
import shuffle3 from './shuffle-3.mp3';
import opening from './opening-tune.mp3';
import lounge from './lounge-music.mp3';

export const EFFECTS = {
  'button-pop': [[buttonpop1, 0.1890], [buttonpop2, 0.1510], [buttonpop3, 0.2500], [buttonpop4, 0.1660]],
  'chip': [[chip1, 0.1780], [chip2, 0.1880], [chip3, 0.2600], [chip4, 0.1860], [chip5, 0.2020]],
  'chips': [[chips1, 0.7650], [chips2, 0.6000]],
  'flames': [[flames1, 1.4600], [flames2, 1.2400], [flames3, 1.1450]],
  'card': [[card1, 0.2000], [card2, 0.1900], [card3, 0.1850], [card4, 0.2100]],
  'card-turn': [[cardturn1, 0.2400], [cardturn2, 0.1350], [cardturn3, 0.2250]],
  'cut': [[cut1, 0.1900], [cut2, 0.2700], [cut3, 0.1600]],
  'cut-down': [[cutdown1, 0.1850]],
  'shuffle': [[shuffle1, 0.9200], [shuffle2, 0.9200], [shuffle3, 0.9200]],
};
export const OPENING = [opening, 8.6000];
export const LOUNGE = [lounge, 77.6000];
