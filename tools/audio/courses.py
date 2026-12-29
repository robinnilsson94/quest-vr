"""Bygger ljuden som laddas per bana: underlag, fåglar, ljudmiljöer. Allt utgår från CC0-inspelningar.

  sh fetch.sh /tmp/audio-src && python courses.py /tmp/audio-src
Skriver public/audio/{surfaces,forest-events,winter,winter-events,sea,sea-events}.ogg och src/audio/courseSprites.ts.
Kör synth.py först om kedjeljuden ändrats; filerna är oberoende av varandra.
"""
import os
import numpy as np
from scipy.signal import istft, stft
import synth
from synth import SR, SRC, ROOT, add, db, disc_body, encode, filt, finish, gust, limit, modal, onset, pitch
from spectro import load

rng = np.random.default_rng(77)
synth.rng = rng
FS = lambda i: os.path.join(SRC, "fs", f"{i}.ogg")
_cache = {}


def rec(i, hp=80):
    if i not in _cache:
        _cache[i] = load(FS(i))
    x = filt(_cache[i], "high", hp)
    return x / np.abs(x).max()


def clip(i, a, b, hp=80, tail=.03):
    """Bit ur en inspelning med korta kanter, normerad."""
    x = rec(i, hp)[int(a * SR):int(b * SR)].copy()
    k = min(len(x) // 2, int(tail * SR))
    x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    x[:48] *= np.linspace(0, 1, 48)
    return x / np.abs(x).max()


def decay(x, tau, hold=0.):
    return x * np.exp(-np.maximum(0, np.arange(len(x)) / SR - hold) / tau)


def pick(seq):
    return seq[rng.integers(len(seq))]


def denoise(x, k=2.2, floor=.06):
    """Spektral grind mot stationärt brus; brusprofilen är en låg percentil per frekvens."""
    f, t, S = stft(x, SR, nperseg=1024, noverlap=768)
    m = np.abs(S)
    n = np.percentile(m, 25, axis=1, keepdims=True)
    g = np.clip((m - k * n) / np.maximum(m, 1e-12), floor, 1)
    ker = np.ones(5) / 5
    g = np.apply_along_axis(lambda r: np.convolve(r, ker, "same"), 1, g)
    g = np.apply_along_axis(lambda r: np.convolve(r, np.ones(3) / 3, "same"), 0, g)
    return istft(S * g, SR, nperseg=1024, noverlap=768)[1][:len(x)]


# ---------- underlag ----------
CRUNCH = [(543385, .02, .75), (543385, 1.2, 1.85), (543385, 2.62, 3.3), (543385, 3.9, 4.6)]
SNOW_BODY = [(675895, 5.02, 5.5), (675895, 10.64, 11.1), (675895, 16.57, 17.1)]


def snow_hit(level):
    """Discen skär ned i skaren: dov duns, kort knarr, lite yrande korn."""
    dur = (.3, .42, .6)[level]
    y = np.zeros(int((dur + .1) * SR))
    c = pitch(clip(*pick(CRUNCH)), rng.uniform(1.0, 1.35))
    c = filt(c, "low", (3200, 4200, 5500)[level], 1)
    add(y, decay(c, dur * .3, .03), 0, .8)
    b = pitch(clip(*pick(SNOW_BODY), hp=60), rng.uniform(1.0, 1.4))
    add(y, decay(filt(b, "low", 2600, 1), .07), .002, .55)
    d = disc_body(.09, .003, rng.uniform(110, 135))
    add(y, d / np.abs(d).max(), .001, (.35, .4, .45)[level])
    if level:                                    # snö som rasar tillbaka
        s = pitch(clip(*pick(CRUNCH), hp=1200), rng.uniform(1.3, 1.7))
        add(y, decay(s, .12), rng.uniform(.07, .13), (0, .12, .2)[level])
    return y


CLACK = [(505963, t - .02, t + .28) for t in (2.17, 3.34, 5.49, 7.40, 9.37, 10.98, 12.92, 14.67)]
STONE_DRAG = [(455672, .95, 1.75), (455672, 3.5, 4.5), (455672, 5.6, 6.15), (455672, 12.0, 12.75), (455672, 7.8, 8.4)]


def rock_hit(level):
    """Hård plast mot berghäll: skarpt klack, tätnande studsar, skrap när discen glider."""
    dur = (.35, .7, 1.05)[level]
    y = np.zeros(int((dur + .15) * SR))
    def knock(t, a):
        c = onset(pitch(clip(*pick(CLACK), hp=200), rng.uniform(.62, .82)))
        add(y, decay(c, .06), t, a)
        d = disc_body(.08, .00045, rng.uniform(190, 240))
        add(y, d / np.abs(d).max(), t, .24 * a)
    knock(0, 1)
    if level == 2:
        lid = onset(pitch(clip(383457, 1.0, 1.45, hp=150), rng.uniform(.85, 1.0)))
        add(y, decay(lid, .07), 0, .5)
    t, gap = 0, (.05, .085, .12)[level]
    a = 1
    for _ in range((1, 3, 5)[level]):            # kanten slår i runt om medan discen lägger sig
        t += gap * rng.uniform(.8, 1.2)
        gap *= .72
        a *= rng.uniform(.4, .62)
        knock(t, a)
    if level:
        s = pitch(clip(*pick(STONE_DRAG), hp=500, tail=.2), rng.uniform(1.15, 1.45))
        s = filt(s, "low", 7500, 1)
        k = int(.04 * SR)
        s[:k] *= np.linspace(0, 1, k)
        add(y, decay(s / np.abs(s).max(), dur * .45), .05, (0, .28, .42)[level])
    return y


BOWL = [(730026, .03, .3), (730026, 4.95, 5.2), (730026, 5.53, 5.8), (730026, 6.54, 6.8), (730026, 7.68, 7.95), (730026, 8.71, 9.0), (730026, 10.56, 10.85)]
WOBBLE = [(565728, .69, 1.2), (565728, 22.35, 22.9), (565728, 36.18, 36.75), (565728, 32.08, 32.6)]


def floor_hit(level):
    """Plast mot parkett: trägolvets dova svar, klack och litet skallrande när discen lägger sig."""
    dur = (.35, .6, .85)[level]
    y = np.zeros(int((dur + .15) * SR))
    f = np.array([92, 148, 215, 330, 470, 690, 980]) * rng.normal(1, .04, 7)
    w = modal(f, f ** -.35, .16 * (100 / f) ** .4, .3, .0012)
    add(y, w / np.abs(w).max(), 0, .4)
    c = onset(pitch(clip(*pick(BOWL), hp=150), rng.uniform(.72, .92)))
    add(y, decay(filt(c, "low", 6500, 1), .055), 0, .75)
    if level:
        r = pitch(clip(*pick(WOBBLE), hp=250, tail=.1), rng.uniform(1.0, 1.2))
        add(y, decay(filt(r, "low", 5000, 1), dur * .3), .05, (0, .26, .36)[level])
        a = rng.uniform(1, 18)
        s = pitch(clip(342940, a, a + dur, hp=700, tail=.2), 1)
        k = int(.05 * SR)
        s[:k] *= np.linspace(0, 1, k)
        add(y, decay(filt(s, "low", 4500, 1), dur * .35), .04, (0, .1, .16)[level])
    for t in np.cumsum((.055, .04, .028)[:level + 1]) * rng.uniform(.9, 1.4):
        g = onset(pitch(clip(*pick(BOWL), hp=250), rng.uniform(.8, 1.05)))
        add(y, decay(g, .03), t, .32 * np.exp(-t / .1))
        add(y, w / np.abs(w).max(), t, .12)
    return y


# ---------- läten ----------
def calls(i, band, spans, k=2.2):
    """Brusrensade läten på angivna tider, med mjuka kanter."""
    x = load(FS(i))
    x = denoise(filt(filt(x, "high", band[0], 4, True), "low", band[1], 4, True), k)
    out = []
    for a, b in spans:
        y = x[int(a * SR):int(b * SR)].copy()
        n = int(.06 * SR)
        r = np.sin(np.linspace(0, np.pi / 2, n)) ** 2
        y[:n] *= r
        y[-n:] *= r[::-1]
        out.append(y)
    return out


def phrases(i, band, lo, hi, lmin, lmax, gap=.45, thr=10):
    """Hittar strofer: sammanhängande partier som ligger thr dB över bakgrunden."""
    x = filt(load(FS(i))[int(lo * SR):int(hi * SR)], "band", band, 4)
    e = np.convolve(x ** 2, np.ones(2400) / 2400, "same")[::480]
    on = 10 * np.log10(e / np.percentile(e, 20)) > thr
    ix = np.nonzero(on)[0]
    out, s = [], ix[0]
    for p, q in zip(ix, np.r_[ix[1:], 10 ** 9]):
        if q - p > gap * 100:
            a, b = lo + s / 100 - .07, lo + p / 100 + .12
            if lmin <= b - a <= lmax:
                out.append((max(0, a), b))
            s = q
    return out


def loop(i, start, dur, fade=4., hp=45):
    """Stereoslinga med korsad övergång: slutet tonar över i det som låg före början."""
    x = np.stack([filt(c, "high", hp) for c in load(FS(i), 2).T])
    n, k, a = int(dur * SR), int(fade * SR), int(start * SR)
    y = x[:, a:a + n].copy()
    r = np.sin(np.linspace(0, np.pi / 2, k))     # okorrelerat ljud: lika effekt
    y[:, -k:] = y[:, -k:] * r[::-1] + x[:, a - k:a] * r
    return y


def level(y, lufs):
    p = np.mean([synth.kweight(c) ** 2 for c in y])
    return y * db(lufs + .691 - 10 * np.log10(p))


PAD = .25


def write_loop(name, y):
    k = int(PAD * SR)
    encode(np.concatenate([y[:, -k:], y, y[:, :k]], 1), f"{ROOT}/public/audio/{name}.ogg", 64)
    return [PAD, y.shape[1] / SR]


def write_sprites(name, groups, kbps):
    gap = np.zeros(int(.045 * SR))
    parts, pos, table = [gap], len(gap), {}
    for g, xs in groups.items():
        table[g] = []
        for x in xs:
            table[g] += [round(pos / SR, 4), round(len(x) / SR, 4)]
            parts += [x, gap]
            pos += len(x) + len(gap)
        print(f"{g:14s} {len(xs)} st, {np.mean([len(x) for x in xs]) / SR:.2f} s")
    encode(np.concatenate(parts), f"{ROOT}/public/audio/{name}.ogg", kbps)
    return table


def main():
    s = {}
    for lv in range(3):
        for nm, fn, base, hp in (("snow", snow_hit, -22, 50), ("rock", rock_hit, -18, 120), ("floor", floor_hit, -18, 60)):
            s[f"{nm}{lv}"] = [finish(fn(lv), base + lv, hp=hp, trim=-44) for _ in range(6)]
    tables = {"SURFACES": write_sprites("surfaces", s, 80)}

    CH, RO, BB, TIT = (2200, 8000), (1800, 9500), (1300, 7000), (2800, 6200)
    birds = {}
    for nm, i, band, args, n in (
            ("chaffinch", 725328, CH, (0, 54, 1.6, 4), 4),
            ("robin", 725331, RO, (3, 72, 1.2, 4.5), 4),
            ("blackbird", 811988, BB, (4, 58, 1.2, 4), 4),
            ("tit", 849566, TIT, (10, 118, 1.5, 4), 4)):
        sp = phrases(i, band, *args)
        print(nm, [(round(float(a), 1), round(float(b), 1)) for a, b in sp])
        birds[nm] = [finish(y, -23, hp=900, fade=.1, trim=-40) for y in calls(i, band, sp[:n])]
    tables["FOREST"] = write_sprites("forest-events", birds, 64)

    owl = calls(864872, (450, 5200), [(1.6, 3.0), (6.15, 8.4)], 1.5)
    tables["WINTER"] = write_sprites("winter-events", {"owl": [finish(filt(y, "low", 2600, 1), -25, hp=350, fade=.3, trim=-50) for y in owl]}, 48)
    gull = calls(73497, (900, 7000), [(.02, 2.95)], 1.5) + calls(75195, (900, 7000), [(.12, .75)], 1.5) + calls(538015, (900, 7000), [(.15, 1.55), (2.55, 3.75)], 2)
    tables["SEA"] = write_sprites("sea-events", {"gull": [finish(filt(y, "low", 4200, 1), -25, hp=800, fade=.12, trim=-46) for y in gull]}, 48)

    w = loop(352436, 11, 40)
    n = w.shape[1]
    w = w * gust(n, (1, 2, 3, 5), .5)            # inspelningen är jämn; lägg på långsamma byar
    loops = {"WINTER_LOOP": write_loop("winter", level(w, -36))}
    loops["SEA_LOOP"] = write_loop("sea", np.stack([limit(c, db(-22)) for c in level(loop(730568, 64, 46), -33)]))

    with open(f"{ROOT}/src/audio/courseSprites.ts", "w") as fh:
        fh.write("/** Genererad av tools/audio/courses.py. Växlande start och längd i sekunder i respektive fil. */\n")
        for n, t in tables.items():
            fh.write(f"export const {n} = {{\n" + "".join(f"  {k}: [{', '.join(f'{v:g}' for v in xs)}],\n" for k, xs in t.items()) + "} as const;\n\n")
        for n, t in loops.items():
            fh.write(f"export const {n} = [{t[0]:g}, {t[1]:g}] as const;\n")
    for f in sorted(os.listdir(f"{ROOT}/public/audio")):
        print(f, os.path.getsize(f"{ROOT}/public/audio/{f}"))


if __name__ == "__main__":
    main()
