"""Kims "aj": public/audio/kim.ogg och src/audio/kimSprites.ts.

  sh fetch.sh /tmp/audio-src && python kim.py /tmp/audio-src
Rösten är en riktig (Freesound 588557, CC0): korta smärtljud på [a]. Ingen inspelning med ett tydligt "aj" gick att hitta, så
munnens form byts ut. Varje rop delas med linjär prediktion i röstkälla och ansatsrör; källan behålls orörd och går genom ett
nytt rör som glider från [a] till [j], med formanterna i FORMANTS.
"""
import os
import numpy as np
from scipy.signal import resample_poly
import synth
from synth import ROOT, SR, SRC, filt, finish, onset
from spectro import load

FS = 16000                                         # talets band; ovanför ligger bara brus
HOP, WIN, ORDER = 80, 480, 18
# start, slut i källan, längd efter tänjning, när glidningen börjar (del av ljudet), tonhöjd
TAKES = [(27.345, 27.68, .40, .34, 1.0), (23.05, 23.25, .33, .36, .97), (2.305, 2.585, .36, .34, .94), (20.49, 20.66, .30, .32, 1.0)]
#            [a]    [j]   bandbredd: F1 till F5
FORMANTS = ((790, 360, 95), (1290, 2130, 110), (2560, 2760, 170), (3500, 3560, 240), (4500, 4500, 320))


def lpc(x):
    r = np.correlate(x, x, "full")[len(x) - 1:][:ORDER + 1] * np.exp(-.5 * (2 * np.pi * 40 / FS * np.arange(ORDER + 1)) ** 2)
    r[0] = r[0] * 1.0003 + 1e-9
    m = r[np.abs(np.subtract.outer(np.arange(ORDER), np.arange(ORDER)))]
    return np.concatenate([[1], np.linalg.solve(m, -r[1:])])


def source(x):
    """Röstkällan: ljudet utan ansatsrörets resonanser."""
    y, w = np.zeros(len(x)), np.hanning(WIN + 1)[:-1]
    p = np.pad(x, (WIN, WIN))
    out = np.zeros(len(p))
    norm = np.zeros(len(p))
    for i in range(ORDER, len(p) - WIN, HOP):
        a = lpc(p[i:i + WIN] * w)
        out[i:i + WIN] += np.convolve(p[i - ORDER:i + WIN], a)[ORDER:ORDER + WIN] * w
        norm[i:i + WIN] += w
    y = out / np.maximum(norm, 1e-3)
    return y[WIN:WIN + len(x)]


def stretch(x, length):
    """WSOLA: längre utan att tonhöjden ändras. Fogarna läggs där vågformen passar bäst."""
    n = int(length * FS); size, half, seek = 512, 256, 110
    w = np.hanning(size + 1)[:-1]; y = np.zeros(n + size); k = np.zeros(n + size); last = 0
    x = np.pad(x, (0, size * 2))
    for o in range(0, n, half):
        a = int(o / n * (len(x) - 2 * size)); i = a
        if o:
            ref = x[last + half:last + half + size]; s = range(max(0, a - seek), a + seek)
            i = max(s, key=lambda j: x[j:j + size] @ ref / (np.linalg.norm(x[j:j + size]) + 1e-9))
        y[o:o + size] += x[i:i + size] * w; k[o:o + size] += w; last = i
    return (y / np.maximum(k, .1))[:n]


def envelope(x, tc=.012):
    k = np.hanning(int(tc * FS) * 2 + 1); return np.sqrt(np.convolve(x * x, k / k.sum(), "same")) + 1e-9


def aj(a, b, length, glide, ratio):
    x = resample_poly(filt(load(os.path.join(SRC, "fs", "588557.ogg")), "high", 90)[int(a * SR):int(b * SR)], 1, 3)
    e = stretch(source(x), length); level = np.interp(np.linspace(0, 1, len(e)), np.linspace(0, 1, len(x)), envelope(x))
    e = e / envelope(e); t = np.linspace(0, 1, len(e)); u = np.clip((t - glide) / .48, 0, 1); u = u * u * (3 - 2 * u)
    y = e
    for f0, f1, bw in FORMANTS:                                         # resonatorer i serie, koefficienter per prov
        f = f0 * (f1 / f0) ** u; r = np.exp(-np.pi * bw / FS); c = 2 * r * np.cos(2 * np.pi * f / FS); g = 1 - c + r * r
        out = np.zeros(len(y)); p = q = 0.
        for i in range(len(y)): p, q = g[i] * y[i] + c[i] * p - r * r * q, p; out[i] = p
        y = out
    y = np.append(y[0], y[1:] + .35 * y[:-1]); y = y + .7 * np.diff(y, prepend=0)      # läpparnas strålning
    # styrkan följer inspelningen, men j:et klingar ut mjukt i stället för att klippas
    level = level / level.max(); level = np.maximum(level, .55 * np.exp(-((t - .30) / .42) ** 2) * (t > .3)); y = y / envelope(y, .02) * level
    y *= np.interp(t, [0, .02, .62, 1], [0, 1, .8, 0]); y = resample_poly(y, 3, 1)
    return np.interp(np.arange(0, len(y), ratio), np.arange(len(y)), y)


def main():
    takes = [finish(aj(*t), -17, hp=90, fade=.05, trim=-45) for t in TAKES]
    gap = np.zeros(int(.045 * SR)); parts, pos, table = [gap], len(gap), []
    for x in takes:
        table += [round(pos / SR, 4), round(len(x) / SR, 4)]; parts += [x, gap]; pos += len(x) + len(gap)
    synth.encode(np.concatenate(parts), f"{ROOT}/public/audio/kim.ogg", 64)
    with open(f"{ROOT}/src/audio/kimSprites.ts", "w") as f:
        f.write("/** Genererad av tools/audio/kim.py. Växlande start och längd i sekunder. */\nexport const KIM = {\n"
                f"  aj: [{', '.join(f'{v:g}' for v in table)}],\n}} as const;\n")
    print(table, os.path.getsize(f"{ROOT}/public/audio/kim.ogg"))


if __name__ == "__main__":
    main()
