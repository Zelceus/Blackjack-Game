"""Cuts the Mirelo recordings into the sounds the game uses.

    python3 tools/sounds.py mirelo-sounds.mp3 mirelo-sounds-2.mp3

Mirelo made every sound; its takes come as two long files. This script cuts out each one, brings them
to an even loudness, builds the shuffle from card sounds, and writes every sound as a file of its own
to web/sounds/. Needs ffmpeg and numpy.
"""
import os, subprocess, sys
import numpy as np

SR = 44100
OUT = 'web/sounds'
rng = np.random.default_rng(7)

# Where to cut, in seconds from the start of the recording: each window holds one sound and nothing
# else. Mirelo's takes come with a wait in front of them, or with several sounds in a row, so these
# were set by looking at each one closely. What you tap has to be heard at once.
CUTS = {
    'button-pop': [(.081, .27), (1.179, 1.33), (2.0, 2.25), (3.054, 3.22)],
    'chip': [(4.322, 4.50), (5.012, 5.20), (6.0, 6.26), (7.024, 7.21), (7.358, 7.56)],
    'chips': [(8.165, 8.93), (9.5, 10.10)],
    'flames': [(11.0, 12.46), (13.31, 14.55), (15.605, 16.75)],
    'card': [(17.62, 17.82), (18.80, 18.99), (20.045, 20.23), (21.06, 21.27)],
    'card-turn': [(21.60, 21.84), (23.025, 23.16), (23.775, 24.0)],
    'cut': [(34.99, 35.18), (37.53, 37.80), (39.44, 39.60)],
    'cut-down': [(36.375, 36.56)],
}
SNAPS = [(24.6, 27.6), (28.0, 28.8), (29.7, 31.1), (31.4, 32.8)]  # where single card edges can be heard
OPENING = (41.0, 49.6)
LOUNGE = (53.0, 129.4)

# The second recording, made for version 1.4: where each take begins and how long it is.
TAKES = {
    'fanfare': (0, 10.03), 'cheer': (10.5, 6), 'surprise-a': (17, 2), 'surprise-b': (19.5, 2),
    'groan': (22, 2.5), 'trombone': (25, 2.5), 'no-way-a': (28, 2.08), 'no-way-b': (30.5, 2.32),
    'soft-a': (33.5, 1.44), 'soft-b': (35.5, 1.28), 'mid-a': (37.5, 1.28), 'mid-b': (39.5, 1.12), 'mid-crowd': (41.5, 1.5),
    'loud-a': (43.5, 1.6), 'loud-b': (45.5, 1.52), 'loud-crowd-a': (47.5, 2.2), 'loud-crowd-b': (50.5, 2.2),
    'count': (53.5, 4.5), 'whoosh-a': (58.86, .56), 'whoosh-b': (60.1, .6), 'win-a': (61.5, 1.2), 'win-b': (64.07, .63),
    'lose-a': (65.5, 1), 'lose-b': (67, 1), 'tick': (68.5, 1), 'shimmer-a': (70, 1.5), 'shimmer-b': (72, 1.5), 'ding': (74, 1),
}
MENU = (76.0, 132.6)


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def write(path, x, kbps):
    x = np.asarray(x, dtype=np.float32)
    ch = 1 if x.ndim == 1 else 2
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', path], input=x.tobytes(), check=True)


def db(v):
    return 10 ** (v / 20)


def loudness(x, window=.05):
    """How loud the loudest moment seems. Ears miss much of what is low and favour what is bright, so
    this weighs the sound the way loudness meters do (about 4 dB more from 1.5 kHz up, less below 100 Hz)."""
    f = np.fft.rfft(x, len(x) * 2)
    w = np.fft.rfftfreq(len(x) * 2, 1 / SR)
    weigh = (1 + (db(4) - 1) * (w ** 2 / (w ** 2 + 1500 ** 2))) * (w ** 2 / (w ** 2 + 60 ** 2))
    y = np.fft.irfft(f * weigh, len(x) * 2)[:len(x)]
    n = int(window * SR)
    return np.sqrt(np.convolve(y ** 2, np.ones(n) / n, 'full').max())


def highpass(x, hz):
    f = np.fft.rfft(x, len(x) * 2)
    w = np.fft.rfftfreq(len(x) * 2, 1 / SR)
    return np.fft.irfft(f * (w ** 4 / (w ** 4 + hz ** 4)), len(x) * 2)[:len(x)]


def lowpass(x, hz):
    f = np.fft.rfft(x, len(x) * 2)
    w = np.fft.rfftfreq(len(x) * 2, 1 / SR)
    return np.fft.irfft(f / (1 + (w / hz) ** 4), len(x) * 2)[:len(x)]


def edges(x, fade_in=.0015, fade_out=.03):
    x = x.copy()
    a, b = int(fade_in * SR), min(len(x) // 2, int(fade_out * SR))
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x


def level(x, loud=-17, peak=-1.5):
    """Bring a sound to an even loudness. Some takes have a spike or two far above the rest, which
    would keep them too quiet; those tips are rounded off."""
    top = db(peak)
    for _ in range(6):
        x = x * db(loud) / max(1e-9, loudness(x))
        x = np.where(np.abs(x) > .5 * top, np.sign(x) * top * (.5 + .5 * np.tanh((np.abs(x) / top - .5) / .5)), x)
    return x


def cut(mix, start, end):
    return mix[int(start * SR):int(end * SR)].mean(axis=1)


def take(mix, name, quiet=.03, lead=.004):
    """One take of the second recording, without the silence around it."""
    start, long = TAKES[name]
    x = highpass(cut(mix, start, start + long), 45)
    e = np.convolve(np.abs(x), np.ones(220) / 220, 'same')
    there = np.nonzero(e > e.max() * quiet)[0]
    return x[max(0, there[0] - int(lead * SR)):min(len(x), there[-1] + int(.02 * SR))]


def together(*parts):
    """Lay sounds over each other: (sound, how loud, when in seconds). Each is brought to the same loudness first."""
    n = max(int(at * SR) + len(x) for x, _, at in parts)
    out = np.zeros(n)
    for x, loud, at in parts:
        i = int(at * SR)
        out[i:i + len(x)] += level(x) * loud
    return out


def second(mix):
    """The sounds of version 1.4."""
    t = lambda name, **k: take(mix, name, **k)
    done = lambda x, tail: level(edges(x, fade_out=tail))
    fanfare = mix[:int(6.2 * SR)].copy()
    fade = int(1.1 * SR)
    fanfare[-fade:] *= np.linspace(1, 0, fade)[:, None]
    return {
        'whoosh': [level(edges(t('whoosh-a', quiet=0), .06, .16)), level(edges(t('whoosh-b', quiet=0), .06, .16))],
        'tick': [done(t('tick')[:int(.12 * SR)], .04)],
        'ding': [done(t('ding'), .3)],
        'win': [done(t('win-a'), .3), done(t('win-b'), .3)],
        'lose': [done(t('lose-a'), .25), done(t('lose-b'), .25)],
        'shimmer': [done(t('shimmer-a'), .4), done(t('shimmer-b'), .4)],
        'blackjack': [done(t('surprise-a'), .4), done(t('surprise-b'), .4)],
        # Somebody says it, the table groans, and a trombone agrees.
        'no-way': [done(together((t('no-way-a'), 1, 0), (t('groan'), .4, .15), (t('trombone'), .3, .1)), .4),
                   done(together((t('no-way-b'), 1, 0), (t('groan'), .4, .15), (t('trombone'), .3, .1)), .4)],
        # One voice, then a few, then everybody.
        'whoa-1': [done(t('soft-a'), .2), done(t('soft-b'), .2)],
        'whoa-2': [done(together((t('mid-a'), 1, 0), (t('mid-crowd'), .7, .03)), .25), done(together((t('mid-b'), 1, .02), (t('mid-crowd'), .7, 0)), .25)],
        'whoa-3': [done(together((t('loud-crowd-a'), 1, 0), (t('loud-a'), .6, .04)), .5), done(together((t('loud-crowd-b'), 1, 0), (t('loud-b'), .6, .04)), .5)],
        'cheer': [done(t('cheer')[:int(5.2 * SR)], 1.2)],
        'count': [done(cut(mix, 53.5, 57.9), .3)],
        'fanfare': [fanfare * db(-3) / np.abs(fanfare).max()],
    }


def ticks(x, width=.011):
    """The separate little snaps of card edges in a take."""
    e = np.abs(highpass(x, 900))
    smooth = np.convolve(e, np.ones(int(.0015 * SR)) / int(.0015 * SR), 'same')
    found = []
    order = np.argsort(-smooth)
    for i in order[:200000]:
        if smooth[i] < smooth.max() * .12:
            break
        if all(abs(i - j) > .02 * SR for j in found):
            found.append(i)
        if len(found) >= 24:
            break
    out = []
    for i in found:
        a = i - int(.0015 * SR)
        if a < 0 or a + int(width * SR) > len(x):
            continue
        t = highpass(x[a:a + int(width * SR)], 300)
        t = t * np.exp(-np.arange(len(t)) / (.0042 * SR))
        t[:24] *= np.linspace(0, 1, 24)
        out.append(t / np.abs(t).max())
    return out


def riffle(snaps, slide, tap, long=.92):
    """One riffle: the card edges of two half packs let go one after another, faster and faster, then
    the pack pushed together. Every snap in it is a card edge from Mirelo's shuffle takes."""
    n = int(long * SR)
    x = np.zeros(n + SR // 4)
    t, end = .012, long * .74
    while t < end:
        p = t / end
        s = snaps[rng.integers(len(snaps))]
        speed = rng.uniform(.82, 1.12)
        s = np.interp(np.arange(0, len(s) - 1, speed), np.arange(len(s)), s)
        swell = .45 + .55 * np.sin(np.pi * min(1, p * 1.05)) ** .7
        i = int(t * SR)
        x[i:i + len(s)] += s * swell * rng.uniform(.55, 1)
        t += rng.uniform(.75, 1.25) / (46 + 66 * p)
    # Under it, card sliding on card; at the end the pack is squared with a push.
    bed = np.interp(np.linspace(0, len(slide) - 1, int(end * SR)), np.arange(len(slide)), slide)
    bed *= np.sin(np.linspace(0, np.pi, len(bed))) * .1 / np.abs(bed).max()
    x[:len(bed)] += bed
    i = int(long * .77 * SR)
    push = edges(slide, .01, .05)[:int(.2 * SR)]
    x[i:i + len(push)] += push / np.abs(push).max() * .42
    j = int(long * .87 * SR)
    knock = lowpass(tap, 2600)[:int(.12 * SR)]
    x[j:j + len(knock)] += knock / np.abs(knock).max() * .5
    return edges(x[:n], .002, .03)


def main(path, path2):
    mix = read(path)
    mix2 = read(path2)
    clips = {}
    for name, cuts in CUTS.items():
        tail = .35 if name == 'flames' else .05
        clips[name] = [level(edges(highpass(cut(mix, a, b), 45), fade_out=tail)) for a, b in cuts]
    snaps = [t for a, b in SNAPS for t in ticks(cut(mix, a, b))]
    clips['shuffle'] = [level(riffle(snaps, clips['card'][3], clips['cut-down'][0]), -16) for _ in range(3)]
    clips.update(second(mix2))

    os.makedirs(OUT, exist_ok=True)
    for old in os.listdir(OUT):
        os.remove(f'{OUT}/{old}')
    loads, effects = [], []
    for name, takes in clips.items():
        short = name.replace('-', '') + ('_' if name[-1].isdigit() else '')
        for k, x in enumerate(takes, 1):
            write(f'{OUT}/{name}-{k}.mp3', x, 112 if np.asarray(x).ndim == 2 else 80 if len(x) > SR else 96)
            loads.append(f"import {short}{k} from './{name}-{k}.mp3';")
        effects.append(f"  '{name}': [" + ', '.join(f'[{short}{k}, {len(x) / SR:.4f}]' for k, x in enumerate(takes, 1)) + '],')

    tune = mix[int(OPENING[0] * SR):int(OPENING[1] * SR)].copy()
    fade = int(.5 * SR)
    tune[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    write(f'{OUT}/opening-tune.mp3', tune * db(-1.5) / np.abs(tune).max(), 112)

    # The two long pieces have an ending of their own, so they are left whole: they play to their last
    # chord, wait a moment, and start again.
    long = {}
    for name, source, (start, end) in [('lounge', mix, LOUNGE), ('menu', mix2, MENU)]:
        music = source[int(start * SR):int(end * SR)].copy()
        fade = int(.8 * SR)
        music[-fade:] *= np.linspace(1, 0, fade)[:, None]
        music = np.concatenate([music, np.zeros((int(1.2 * SR), 2))])
        write(f'{OUT}/{name}-music.mp3', music * db(-1.5) / np.abs(music).max(), 96)
        long[name] = len(music) / SR

    with open(f'{OUT}/index.js', 'w') as f:
        f.write('\n'.join([
            '// Written by tools/sounds.py. Every sound is its own file; each comes with its length in seconds.',
            *loads,
            "import opening from './opening-tune.mp3';",
            "import lounge from './lounge-music.mp3';",
            "import menu from './menu-music.mp3';",
            '',
            'export const EFFECTS = {',
            *effects,
            '};',
            f'export const OPENING = [opening, {len(tune) / SR:.4f}];',
            f'export const LOUNGE = [lounge, {long["lounge"]:.4f}];',
            f'export const MENU = [menu, {long["menu"]:.4f}];',
            '',
        ]))
    print(f'{len(snaps)} card snaps for the shuffle')
    print({k: [round(len(x) / SR, 2) for x in v] for k, v in clips.items()})


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
