"""Cuts the Mirelo recording into the sounds the game uses.

    python3 tools/sounds.py mirelo-sounds.mp3

Mirelo made every sound; its takes come as one long file, laid out as listed in TAKES. This script
trims them, brings them to an even loudness, builds the shuffle, finds where the lounge music can
loop, and writes web/sounds/. Needs ffmpeg and numpy.
"""
import json, subprocess, sys
import numpy as np

SR = 44100
OUT = 'web/sounds'
rng = np.random.default_rng(7)

# Where each take starts in the recording and how long it may be, in seconds.
TAKES = {
    'pop': [(0, .6), (1, .6), (2, .6), (3, .6)],
    'chip': [(4, .7), (5, .7), (6, .7), (7, .7)],
    'stack': [(8, 1.2), (9.5, 1.2)],
    'fire': [(11, 1.8), (13.2, 1.8), (15.4, 1.8)],
    'card': [(17.6, .7), (18.6, .7), (19.6, .7), (20.6, .7)],
    'flip': [(21.6, .6), (22.6, .6), (23.6, .6)],
    'cut': [(34.8, 1.0), (37.4, 1.0), (38.7, 1.0)],
    'place': [(36.1, 1.0)],
}
RIFFLES = [(28.0, 1.4), (29.7, 1.4), (31.4, 1.4)]
OPENING = (41.0, 10.03)
LOUNGE = (53.0, 80.03)
MARK = 0.1  # a click this far into the effects tells the game how its decoder pads the start


def read(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '2', '-ar', str(SR), '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float64)


def write(path, x, kbps):
    x = np.asarray(x, dtype=np.float32)
    ch = 1 if x.ndim == 1 else 2
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', str(ch), '-ar', str(SR), '-i', '-', '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', '-map_metadata', '-1', path], input=x.tobytes(), check=True)


def db(v):
    return 10 ** (v / 20)


def loudness(x, window=.04):
    """The loudest moment, as RMS over a short window."""
    n = max(1, int(window * SR))
    p = np.convolve(x ** 2, np.ones(n) / n, 'same')
    return np.sqrt(p.max())


def highpass(x, hz):
    f = np.fft.rfft(x, len(x) * 2)
    w = np.fft.rfftfreq(len(x) * 2, 1 / SR)
    return np.fft.irfft(f * (w ** 4 / (w ** 4 + hz ** 4)), len(x) * 2)[:len(x)]


def lowpass(x, hz):
    f = np.fft.rfft(x, len(x) * 2)
    w = np.fft.rfftfreq(len(x) * 2, 1 / SR)
    return np.fft.irfft(f / (1 + (w / hz) ** 4), len(x) * 2)[:len(x)]


def trim(x, floor=-42, pre=.003, post=.04):
    env = np.convolve(np.abs(x), np.ones(int(.004 * SR)) / int(.004 * SR), 'same')
    on = np.nonzero(env > env.max() * db(floor))[0]
    return x[max(0, on[0] - int(pre * SR)):min(len(x), on[-1] + int(post * SR))]


def edges(x, fade_in=.002, fade_out=.03):
    x = x.copy()
    a, b = int(fade_in * SR), min(len(x) // 2, int(fade_out * SR))
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x


def level(x, rms=-17, peak=-1.5):
    x = x * db(rms) / max(1e-9, loudness(x))
    return x * min(1, db(peak) / np.abs(x).max())


def cut(mix, at, long):
    return mix[int(at * SR):int((at + long) * SR)].mean(axis=1)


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


def loop_points(x):
    """Two places in the music that sound alike, bar for bar, so that jumping back can't be heard."""
    mono = lowpass(x.mean(axis=1), 6000)
    hop = 441
    frames = len(mono) // hop - 8
    win = np.hanning(hop * 8)
    spec = np.array([np.abs(np.fft.rfft(mono[i * hop:i * hop + hop * 8] * win))[:400] for i in range(frames)])
    bands = np.add.reduceat(spec, np.unique(np.geomspace(1, 399, 48).astype(int)), axis=1)
    f = np.log1p(bands * 20)
    f = (f - f.mean(0)) / (f.std(0) + 1e-6)
    flux = np.maximum(0, np.diff(f, axis=0)).sum(1)
    ac = np.correlate(flux - flux.mean(), flux - flux.mean(), 'full')[len(flux) - 1:]
    lags = np.arange(35, 90)
    beat = lags[np.argmax([ac[l] + .5 * ac[2 * l] + .5 * ac[4 * l] for l in lags])]
    look = 200  # two seconds either side of the join have to match
    best = None
    env = np.convolve((mono ** 2), np.ones(SR // 2) / (SR // 2), 'same')[::hop][:frames]
    quiet = np.nonzero(env > np.median(env) * .25)[0][-1]
    for b in range(int(quiet - 900), int(quiet - look - 40), 5):
        for a in range(600, 2400, 5):
            if b - a < 4000:
                continue
            d = ((f[a - look:a + look:4] - f[b - look:b + look:4]) ** 2).mean()
            if best is None or d < best[0]:
                best = (d, a, b)
    d, a, b = best
    for i in range(a - 5, a + 6):
        for j in range(b - 5, b + 6):
            e = ((f[i - look:i + look:2] - f[j - look:j + look:2]) ** 2).mean()
            if e < d:
                d, a, b = e, i, j
    # Line the two up to the sample.
    A, W, S = a * hop, int(.35 * SR), int(.012 * SR)
    B = b * hop
    ref = mono[A - W:A + W]
    scores = [np.dot(ref, mono[B + s - W:B + s + W]) / (np.linalg.norm(ref) * np.linalg.norm(mono[B + s - W:B + s + W]) + 1e-9) for s in range(-S, S + 1)]
    s = int(np.argmax(scores)) - S
    return A, B + s, d, scores[s + S], 6000 / beat


def main(path):
    mix = read(path)
    clips = {}
    for name, takes in TAKES.items():
        out = []
        for at, long in takes:
            x = highpass(cut(mix, at, long), 45)
            x = edges(trim(x, -36 if name == 'fire' else -42), .002, .12 if name == 'fire' else .03)
            out.append(level(x))
        clips[name] = out
    snaps = [t for at, long in RIFFLES for t in ticks(cut(mix, at, long))]
    tap = clips['place'][0]
    clips['riffle'] = [level(riffle(snaps, clips['card'][k % 4], tap), -16) for k in range(3)]

    gap = np.zeros(int(.15 * SR))
    strip = np.zeros(int(.35 * SR))
    strip[int(MARK * SR):int(MARK * SR) + 40] = .9
    effects = {}
    for name, takes in clips.items():
        effects[name] = []
        for x in takes:
            effects[name].append([round(len(strip) / SR, 4), round(len(x) / SR, 4)])
            strip = np.concatenate([strip, x, gap])
    write(f'{OUT}/effects.mp3', strip, 96)

    at, long = OPENING
    tune = mix[int(at * SR):int((at + long) * SR)]
    env = np.abs(tune).max(axis=1)
    last = np.nonzero(env > .004)[0][-1]
    tune = tune[:last + 1].copy()
    fade = int(.6 * SR)
    tune[-fade:] *= np.linspace(1, 0, fade)[:, None] ** 1.5
    write(f'{OUT}/opening.mp3', tune * db(-1.5) / np.abs(tune).max(), 112)

    at, long = LOUNGE
    music = mix[int(at * SR):int((at + long) * SR)]
    a, b, d, match, bpm = loop_points(music)
    # The last tenth of a second before the jump fades over into what comes before the place it jumps to.
    x = int(.1 * SR)
    w = np.linspace(0, np.pi / 2, x)[:, None]
    music = music[:b + int(.25 * SR)].copy()
    music[b - x:b] = music[b - x:b] * np.cos(w) + music[a - x:a] * np.sin(w)
    write(f'{OUT}/lounge.mp3', music * db(-1.5) / np.abs(music).max(), 96)
    json.dump({'mark': MARK, 'effects': effects, 'loop': [round(a / SR, 5), round(b / SR, 5)]}, open(f'{OUT}/sounds.json', 'w'), indent=1)
    print(f'loop {a / SR:.3f}..{b / SR:.3f} s ({(b - a) / SR:.1f} s), difference {d:.3f}, match {match:.3f}, about {bpm:.0f} bpm; {len(snaps)} card snaps')
    print({k: [round(len(x) / SR, 2) for x in v] for k, v in clips.items()})


if __name__ == '__main__':
    main(sys.argv[1])
