"""Mätningar på de avkodade spelljuden: python analyse.py  (läser sprites.ts + sfx.ogg)"""
import json, os, re, sys
import numpy as np
from spectro import load, SR

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")


def kw(x):
    from scipy.signal import lfilter
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x)
    return lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], y)


def stats(x):
    S = np.abs(np.fft.rfft(x)) ** 2
    f = np.fft.rfftfreq(len(x), 1 / SR)
    c = np.cumsum(S) / S.sum()
    q = [f[np.searchsorted(c, p)] / 1000 for p in (.1, .5, .9)]
    bands = [S[(f >= a) & (f < b)].sum() / S.sum() for a, b in ((0, 500), (500, 2000), (2000, 6000), (6000, 12000), (12000, 24000))]
    p = np.convolve(np.r_[kw(x), np.zeros(4800)] ** 2, np.ones(4800) / 4800, "valid")
    e = np.convolve(x ** 2, np.ones(480) / 480, "same")[::48]
    ed = 10 * np.log10(e / e.max() + 1e-12)
    i = ed.argmax()
    last = lambda d: (np.nonzero(ed > d)[0][-1] - i) / 1000
    # anslagstäthet: lokala toppar i högpassad energiökning, 1 ms upplösning
    hp = np.abs(np.diff(x, 2))
    h = np.convolve(hp, np.ones(24) / 24, "same")[::24]
    d = np.diff(np.log(h + 1e-4))
    pk = (d[1:-1] > d[:-2]) & (d[1:-1] >= d[2:]) & (d[1:-1] > .35)
    dens = lambda a, b: pk[int(a * 2000):int(b * 2000)].sum() / max(1e-3, min(b, len(x) / SR) - a) if len(x) / SR > a else 0
    return dict(dur=len(x) / SR, pk=20 * np.log10(np.abs(x).max() + 1e-9), lufs=-.691 + 10 * np.log10(p.max() + 1e-12),
                q=q, bands=bands, t20=last(-20), t40=last(-40), on=[dens(0, .15), dens(.15, .5), dens(.5, 1)], edge=max(abs(x[0]), abs(x[-1])), dc=x.mean())


def show(name, s):
    print(f"{name:14s} {s['dur']:5.2f}s pk{s['pk']:6.1f} L{s['lufs']:6.1f} f10/50/90 " + "/".join(f"{v:4.1f}" for v in s["q"]) +
          "  band% " + " ".join(f"{100 * v:3.0f}" for v in s["bands"]) + f"  T-20 {s['t20']:.2f} T-40 {s['t40']:.2f}  anslag/s " +
          "/".join(f"{v:3.0f}" for v in s["on"]) + f"  kant {s['edge']:.4f} dc {s['dc']:+.4f}")


def sprites():
    t = open(f"{ROOT}/src/audio/sprites.ts").read()
    return {m[1]: [float(v) for v in m[2].split(",")] for m in re.finditer(r"^  (\w+): \[([^\]]*)\]", t, re.M)}


if __name__ == "__main__":
    for f in sys.argv[1:]:
        show("REF " + os.path.basename(f)[:10], stats(load(f)))
    x = load(f"{ROOT}/public/audio/sfx.ogg")
    for n, t in sprites().items():
        ss = [stats(x[int(a * SR):int((a + d) * SR)]) for a, d in zip(t[::2], t[1::2])]
        m = {k: (np.mean([s[k] for s in ss], 0) if k not in ("pk", "edge") else max(s[k] for s in ss)) for k in ss[0]}
        show(f"{n} x{len(ss)}", m)
        if len(ss) > 1 and np.ptp([s["lufs"] for s in ss]) > 1:
            print("    ojämn nivå:", [round(s["lufs"], 1) for s in ss])
