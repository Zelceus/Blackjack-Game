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
import whoosh1 from './whoosh-1.mp3';
import whoosh2 from './whoosh-2.mp3';
import tick1 from './tick-1.mp3';
import ding1 from './ding-1.mp3';
import win1 from './win-1.mp3';
import win2 from './win-2.mp3';
import lose1 from './lose-1.mp3';
import lose2 from './lose-2.mp3';
import shimmer1 from './shimmer-1.mp3';
import shimmer2 from './shimmer-2.mp3';
import blackjack1 from './blackjack-1.mp3';
import blackjack2 from './blackjack-2.mp3';
import noway1 from './no-way-1.mp3';
import noway2 from './no-way-2.mp3';
import whoa1_1 from './whoa-1-1.mp3';
import whoa1_2 from './whoa-1-2.mp3';
import whoa2_1 from './whoa-2-1.mp3';
import whoa2_2 from './whoa-2-2.mp3';
import whoa3_1 from './whoa-3-1.mp3';
import whoa3_2 from './whoa-3-2.mp3';
import cheer1 from './cheer-1.mp3';
import count1 from './count-1.mp3';
import fanfare1 from './fanfare-1.mp3';
import opening from './opening-tune.mp3';
import lounge from './lounge-music.mp3';
import menu from './menu-music.mp3';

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
  'whoosh': [[whoosh1, 0.5600], [whoosh2, 0.6000]],
  'tick': [[tick1, 0.0739]],
  'ding': [[ding1, 0.8153]],
  'win': [[win1, 1.0927], [win2, 0.4514]],
  'lose': [[lose1, 0.4249], [lose2, 0.5673]],
  'shimmer': [[shimmer1, 1.3732], [shimmer2, 0.5964]],
  'blackjack': [[blackjack1, 1.4687], [blackjack2, 1.3909]],
  'no-way': [[noway1, 2.5424], [noway2, 2.5424]],
  'whoa-1': [[whoa1_1, 0.9742], [whoa1_2, 0.9044]],
  'whoa-2': [[whoa2_1, 0.9774], [whoa2_2, 0.9474]],
  'whoa-3': [[whoa3_1, 2.0228], [whoa3_2, 2.1210]],
  'cheer': [[cheer1, 5.2000]],
  'count': [[count1, 4.4000]],
  'fanfare': [[fanfare1, 6.2000]],
};
export const OPENING = [opening, 8.6000];
export const LOUNGE = [lounge, 77.6000];
export const MENU = [menu, 57.8000];
