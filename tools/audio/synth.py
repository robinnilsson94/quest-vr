"""Bygger alla spelljud offline: modalsyntes + stokastiska kollisioner + CC0-inspelningar.

  sh fetch.sh /tmp/audio-src && python synth.py /tmp/audio-src
Skriver public/audio/sfx.ogg, public/audio/ambience.ogg och src/audio/sprites.ts.
"""
import json, os, subprocess, sys
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, resample_poly, fftconvolve, lfilter
from links import link_modes
from spectro import load, SR

SRC = sys.argv[1] if len(sys.argv) > 1 else "/tmp/audio-src"
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
WAV = "/tmp/audio-wav"
rng = np.random.default_rng(20240618)
db = lambda x: 10 ** (x / 20)


# ---------- verktyg ----------
def filt(x, kind, f, order=2, zero=False):
    s = butter(order, f, kind, fs=SR, output="sos")
    return sosfiltfilt(s, x) if zero else sosfilt(s, x)


def src(name, hp=60):
    x = load(os.path.join(SRC, name))
    x = filt(x, "high", hp)
    return x / np.abs(x).max()


def pitch(x, ratio):
    """ratio < 1 = lägre och längre."""
    n = int(len(x) / ratio)
    return np.interp(np.arange(n) * ratio, np.arange(len(x)), x)


def add(y, g, t, a=1.0):
    i = int(t * SR)
    if i < 0 or i >= len(y):
        return
    n = min(len(g), len(y) - i)
    y[i:i + n] += a * g[:n]


def onset(x, thr=.08):
    """Klipper bort det före anslaget."""
    i = np.argmax(np.abs(x) > thr * np.abs(x).max())
    return x[max(0, i - 24):]


def pulse(f, tc):
    """Spektrum för en halvsinusformad kontaktkraft med längden tc."""
    u = 2 * np.asarray(f) * tc
    d = 1 - u * u
    d = np.where(np.abs(d) < 1e-3, 1e-3, d)
    return np.abs(np.cos(np.pi * u / 2) / d)


def modal(freqs, amps, t60, dur, tc):
    """Summa av dämpade sinusar med slumpade tecken, startar mjukt på kontaktens tidsskala."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    a = np.asarray(amps) * pulse(freqs, tc) * rng.choice([-1, 1], len(freqs))
    y = np.zeros(n)
    for f, g, d in zip(freqs, a, np.broadcast_to(t60, len(freqs))):
        if 30 < f < 21000 and abs(g) > 1e-6:
            y += g * np.sin(2 * np.pi * f * t) * np.exp(-6.91 * t / d)
    k = max(2, int(tc * SR))
    y[:k] *= np.sin(np.linspace(0, np.pi / 2, k)) ** 2
    return y


def click(tc, n=96):
    """Stelkroppsklick: accelerationen (derivatan) av kontaktpulsen."""
    m = max(3, int(tc * SR * 4))
    p = np.sin(np.linspace(0, np.pi, m)) ** 2
    y = np.zeros(n)
    y[:m - 1] = np.diff(p)
    return y / np.abs(y).max()


# ---------- K-vägd nivå, som BS.1770 men med 100 ms fönster ----------
def kweight(x):
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, .73248077421585], x)
    return lfilter([1, -2, 1], [1, -1.99004745483398, .99007225036621], y)


def loudness(x, win=.1):
    p = kweight(np.concatenate([x, np.zeros(int(win * SR))])) ** 2
    m = np.convolve(p, np.ones(int(win * SR)) / (win * SR), "valid")
    return -.691 + 10 * np.log10(m.max() + 1e-12)


def limit(x, ceil=.84):
    """Framåtblickande toppbegränsare, 1,5 ms."""
    need = np.minimum(1, ceil / np.maximum(np.abs(x), 1e-9))
    w = int(.003 * SR)
    pad = np.pad(need, w, constant_values=1)
    mn = np.lib.stride_tricks.sliding_window_view(pad, 2 * w + 1).min(1)
    h = np.hanning(w)
    return x * np.convolve(np.pad(mn, w // 2, mode="edge"), h / h.sum(), "same")[w // 2:w // 2 + len(x)]


def finish(x, lufs, hp=70, fade=.06, trim=-62):
    x = filt(x, "high", hp)
    env = np.abs(x)
    keep = np.nonzero(env > env.max() * db(trim))[0]
    x = np.concatenate([np.zeros(144), x[: keep[-1] + 1]])     # 3 ms tystnad tar hand om kodarens föreko
    k = int(min(fade, len(x) / SR / 3) * SR)
    x[-k:] *= np.cos(np.linspace(0, np.pi / 2, k)) ** 2
    x[144:168] *= np.linspace(0, 1, 24)
    for _ in range(3):
        x = limit(x * db(lufs - loudness(x)))
    return x


# ---------- kedjelänkar ----------
# Mått: innermått längs, tvärs, trådradie. FEM ger lägsta moder kring 5,2 / 7,1 / 8,6 / 10,7 kHz,
# och de två sista stämmer med linjerna i de inspelade kedjorna.
LINKS = [link_modes(p, r, w) for p, w, r in
         ((.050, .017, .0022), (.042, .014, .0022), (.036, .0125, .002), (.032, .010, .002), (.030, .014, .0016))]
LINK_P = [.22, .34, .26, .13, .05]


def link_grain(tc, free=1.0):
    """En länk som slås an i en slumpad punkt och riktning. free = hur fritt den hänger."""
    f, shp, _ = LINKS[rng.choice(len(LINKS), p=LINK_P)]
    d = rng.normal(size=3)
    d /= np.linalg.norm(d)
    hit, out = rng.integers(shp.shape[1], size=2)
    a = np.abs(shp[:, hit] @ d) * (.4 * np.linalg.norm(shp[:, out], axis=1) + .6 * np.abs(shp).max((1, 2)))
    f = f * rng.normal(1, .035) * rng.normal(1, .006, len(f))   # tillverkning, svets, slitage
    a = a / (a.max() + 1e-9) * (f / 8000) ** .3
    t60 = free * rng.uniform(.05, .22) * (8000 / f) ** .6 * rng.uniform(.7, 1.3, len(f))
    y = modal(f, a, t60, min(.35, t60.max() * 1.1), tc)
    # grannlänkarna hindrar: korta, breda klirr i 2-7 kHz
    m = rng.integers(3, 7)
    fb = np.exp(rng.uniform(np.log(1800), np.log(7500), m))
    y2 = modal(fb, rng.uniform(.15, .6, m), rng.uniform(.008, .035, m), .05, tc)
    y[:len(y2)] += y2[:len(y)]
    y[:96] += .5 * click(tc)
    return y / np.sqrt((y ** 2).sum() + 1e-12)


def onsets(x, gap=.03, thr=.12):
    """Hittar enskilda anslag i en inspelning."""
    e = np.sqrt(np.convolve(filt(x, "high", 800) ** 2, np.ones(96) / 96, "same"))
    d = np.maximum(0, e[144:] - e[:-144])
    out, i = [], 0
    while i < len(d):
        if d[i] > thr * d.max():
            j = i + np.argmax(d[i:i + int(gap * SR)])
            out.append(j + 100)
            i = j + int(gap * SR)
        else:
            i += 1
    return out


def cut(x, max_len):
    """Styckar en inspelning i korn med korta kanter."""
    o = onsets(x)
    r = []
    for a, b in zip(o, o[1:] + [len(x)]):
        s = max(0, a - 60)
        g = x[s:min(b - 60, s + int(max_len * SR))].copy()
        if len(g) < 700:
            continue
        k = min(len(g) // 2, 1200)
        g[-k:] *= np.linspace(1, 0, k) ** 2
        g[:24] *= np.linspace(0, 1, 24)
        r.append(g / np.sqrt((g ** 2).sum()))
    return r


REC_LINK = [g for n in ("small_chain.wav",) for g in cut(src(n, 1500), .12)] + \
           [g for n in ("jingle.wav", "jingle2.wav", "jingle3.wav", "jingle4.wav", "jingle5.wav") for g in cut(src(n, 1200), .3)]
# Rasslet efter träffarna i en riktig discgolfkorg får väga tyngst bland kornen.
BASKET = filt(load(os.path.join(SRC, "basket.ogg")), "high", 90, zero=True)
BASKET /= np.abs(BASKET).max()
def basket_hits():
    """Hittar de sex kasten i inspelningen: starka anslag med minst två sekunder emellan."""
    # Kedjorna känns igen på diskanten; ett dovt slag mellan kasten räknas inte.
    e = np.sqrt(np.convolve(filt(BASKET, "high", 7000) ** 2, np.ones(480) / 480, "same"))
    out = []
    for i in np.nonzero(e > .2 * e.max())[0]:
        if not out or i - out[-1] > 2 * SR:
            out.append(i)
    return [max(0, i - 240) for i in out]


BASKET_AT = basket_hits()
REC_BASKET = [g for a in BASKET_AT for g in cut(BASKET[a + int(.25 * SR):a + int(1.6 * SR)], .12)]
print("riktiga träffar", [round(float(a / SR), 2) for a in BASKET_AT], "korn", len(REC_BASKET))
REC_BODY = [g for n in ("winch2.wav", "winch5.wav", "winch6.wav", "winch8.wav") for g in cut(src(n, 500), .1)]
WASH = [onset(src(n, 900)) for n in ("chain_01.ogg", "chain_02.ogg", "chain_03.ogg", "chain_drop.wav")]
print("inspelade korn: länk", len(REC_LINK), "kropp", len(REC_BODY))

BANK = {k: [link_grain(tc) for _ in range(110)] for k, tc in (("soft", 95e-6), ("mid", 60e-6), ("hard", 38e-6))}
BODY = [pitch(g, rng.uniform(.8, 1.3)) for g in REC_BODY for _ in range(2)]


def grain(kind):
    if rng.random() < .45:
        return pitch(REC_BASKET[rng.integers(len(REC_BASKET))], rng.uniform(.88, 1.14))
    u = rng.random()
    if u < .58:
        return BANK[kind][rng.integers(len(BANK[kind]))]
    if u < .76:
        return pitch(REC_LINK[rng.integers(len(REC_LINK))], rng.uniform(.62, .95))
    return .8 * BODY[rng.integers(len(BODY))]


def ring_freqs(R, k, c=5050., nmax=40):
    """Böjmoder i planet för en ring (Love). k = tröghetsradie."""
    n = np.arange(2, nmax)
    return n * (n * n - 1) / np.sqrt(n * n + 1) * c * k / R ** 2 / 2 / np.pi


def beam_freqs(L, k, c=5050., m=12):
    b = (np.arange(1, m + 1) + .5) * np.pi
    return b * b * c * k / L ** 2 / 2 / np.pi


def jitter(f, s=.015):
    return f * rng.normal(1, s, len(f))


def holder(dur, tc, bright=1.0):
    """Kedjehållare och stolpe som medklingande kropp."""
    f = np.concatenate([jitter(ring_freqs(.275, .0045, nmax=16)), jitter(beam_freqs(1.5, .016, m=9)), jitter(beam_freqs(.27, .003, m=6))])
    f = f[(f > 180) & (f < 7000)]
    a = rng.uniform(.3, 1, len(f)) * (f / 900) ** (-.35 / bright)
    return modal(f, a, .12 + .35 * (600 / np.maximum(f, 600)) ** .6 * rng.uniform(.6, 1.3, len(f)), dur, tc)


def disc_body(dur=.12, tc=.0009, f0=170):
    """Plastdisc: få, hårt dämpade moder."""
    r = np.array([1, 1.62, 2.31, 3.1, 4.4, 5.9, 7.7])
    f = f0 * r * rng.normal(1, .04, len(r))
    return modal(f, r ** -.55, .075 / r ** .45, dur, tc)


# ---------- huvudljudet: disc i kedjorna ----------
def chain_hit(level):
    """level 0-2. Tre skeden: stänk när discen plöjer in, slingor som slår tillbaka, avklingande rassel."""
    kind = ("soft", "mid", "hard")[level]
    dur = (.95, 1.5, 1.95)[level]
    y = np.zeros(int(dur * SR))
    speed = (2.0, 6.0, 10.0)[level]
    strands = (3, 7, 10)[level]
    # 1. Slingorna träffas efter varandra; vågen löper längs länkarna i ett blixtlås av slag
    depth = .13 / speed
    t0 = np.sort(np.r_[0, rng.beta(1.2, 2.2, strands - 1) * depth * 1.7])
    for t in t0:
        n = rng.poisson((9, 16, 24)[level]) + 3
        gaps = rng.exponential((.0032, .0021, .0014)[level], n)
        amp = rng.lognormal(0, .55) * np.exp(-np.arange(n) / (n * .55))
        for dt, a in zip(np.cumsum(gaps), amp):
            add(y, grain(kind), t + dt, a * rng.lognormal(0, .5))
    # 2. Återslag: varje slinga pendlar in i stolpen och grannarna några gånger
    for _ in range((3, 8, 12)[level]):
        t, period, a = rng.uniform(.05, .13), rng.uniform(.10, .2), rng.uniform(.35, .75)
        while t < dur * .8 and a > .04:
            n = rng.poisson(9 * a + 2) + 1
            for dt in np.cumsum(rng.exponential(.0045, n)):
                add(y, grain("mid" if a > .3 and level else "soft"), t + dt, a * rng.lognormal(-.2, .6))
            t += period * rng.uniform(.8, 1.2)
            period *= .88
            a *= rng.uniform(.42, .68)
    # 3. PhISEM: slumpade kollisioner vars takt och styrka följer systemets energi
    tau = (.15, .26, .34)[level]
    t = .03
    while t < dur:
        e = np.exp(-t / tau)
        t += rng.exponential(1 / ((90, 230, 380)[level] * e ** .75 + 2.5))
        add(y, grain("soft" if rng.random() < .6 else kind), t, .5 * np.sqrt(e) * rng.lognormal(-.2, .7) + .012)
    y /= np.abs(y).max()
    # inspelad kedja som väv under kornen
    for _ in range((1, 2, 3)[level]):
        w = pitch(WASH[rng.integers(len(WASH))], rng.uniform(.6, .92))
        add(y, w * np.exp(-np.arange(len(w)) / SR / (.10, .15, .2)[level]), rng.uniform(0, .018), (.2, .26, .26)[level])
    # hållare, stolpe och discens dova smack
    h = holder(min(dur, .9), (.0005, .00032, .0002)[level])
    add(y, h / np.abs(h).max(), 0, (.10, .13, .15)[level])
    for t in t0[1:4]:
        add(y, h / np.abs(h).max(), t, .05)
    d = disc_body(f0=rng.uniform(150, 190))
    add(y, d / np.abs(d).max(), 0, (.24, .2, .17)[level])
    return y


def real_hit(i, level):
    """En riktig disc i en riktig korg. Bakgrundsljudet tonas bort med rasslet."""
    a = BASKET_AT[i % len(BASKET_AT)]
    dur = (0, 1.5, 2.1)[level]
    y = BASKET[a:a + int((dur + .4) * SR)]
    # Fler varianter än kast: samma träff i lite annan tonhöjd.
    y = pitch(y, (1, .94, 1.06)[i // len(BASKET_AT)] * (.97 if level == 1 else 1))[:int(dur * SR)]
    if level == 1:                               # mjukare kast har mindre diskant
        y = .55 * y + .45 * filt(y, "low", 5500, 1)
    t = np.arange(len(y)) / SR
    return y * np.exp(-np.maximum(0, t - .5 * dur) / (.16 * dur))


def rattle(n, span, kind="soft"):
    """Rasselkorn för chainMotion."""
    y = np.zeros(int((span + .3) * SR))
    for t in np.sort(rng.random(n)) * span:
        add(y, grain(kind), t, rng.lognormal(0, .5))
    return y


# ---------- övriga slag ----------
def cage_hit(level):
    """Discen landar i buren: plast mot trådgaller, ihåligt klonk och ett litet efterskrammel."""
    dur = (.55, .8, 1.0)[level]
    tc = (.00045, .00032, .00022)[level]
    y = np.zeros(int(dur * SR))
    f = np.concatenate([jitter(ring_freqs(.33, .0053, nmax=18)), jitter(beam_freqs(.33, .002, m=9), .03),
                        jitter(beam_freqs(.2, .002, m=7), .03), jitter(beam_freqs(.14, .002, m=5), .03)])
    f = f[(f > 140) & (f < 9000)]
    a = rng.uniform(.25, 1, len(f)) * (f / 500) ** .25 / (1 + (f / 3200) ** 2)
    t60 = np.clip(.42 * (500 / f) ** .45, .05, .5) * rng.uniform(.6, 1.3, len(f))
    m = modal(f, a, t60, dur, tc)
    m /= np.abs(m).max()
    add(y, m, 0)
    b = disc_body(.16, .0009, rng.uniform(125, 160))
    add(y, b / np.abs(b).max(), 0, .7)
    # kanten slår i strax efter flygplattan
    add(y, m, rng.uniform(.016, .038), rng.uniform(.25, .5))
    for t in .05 + np.cumsum(rng.exponential(.045, (3, 5, 8)[level])):
        g = modal(f * 1.01, rng.uniform(0, 1, len(f)) ** 2, t60 * .5, .2, tc * .5)
        add(y, g / np.abs(g).max(), t, .22 * np.exp(-t / .14) * rng.lognormal(0, .4))
    r = pitch(onset(src(f"plate_m{rng.integers(5)}.ogg", 160)), rng.uniform(1.0, 1.35))
    add(y, r, 0, .3)
    r = pitch(onset(src(("thunk1.wav", "thunk3.wav")[rng.integers(2)], 200)), rng.uniform(.9, 1.25))
    add(y, r * np.exp(-np.arange(len(r)) / SR / .09), .001, .3)
    # kedjorna ovanför skakas till
    for t in rng.exponential(.07, (4, 10, 18)[level]):
        add(y, grain("soft"), t + .01, .16 * np.exp(-t / .15))
    return y


def rim_hit(level):
    """Överkanten: rör som ringer, hårdare och längre än buren."""
    dur = (.7, 1.0, 1.3)[level]
    tc = (.0003, .00022, .00015)[level]
    f = np.concatenate([jitter(ring_freqs(.33, .0053, nmax=26)), jitter(ring_freqs(.33, .0053, nmax=20) * 1.09, .02)])
    f = f[(f > 200) & (f < 9000)]
    a = np.abs(np.sin(rng.uniform(0, np.pi, len(f)))) * (f / 800) ** .3 / (1 + (f / 4500) ** 2)
    y = modal(f, a, np.clip(.95 * (700 / f) ** .5, .1, 1.0) * rng.uniform(.6, 1.2, len(f)), dur, tc)
    y /= np.abs(y).max()
    b = disc_body(.1, .0007, rng.uniform(170, 210))
    add(y, b / np.abs(b).max(), 0, .5)
    r = pitch(onset(src(("rods.wav", "pitchfork.wav")[rng.integers(2)], 300)), rng.uniform(.5, .68))
    add(y, r * np.exp(-np.arange(len(r)) / SR / .16), 0, .34)
    for t in rng.exponential(.06, (3, 8, 14)[level]):
        add(y, grain("soft"), t + .006, .12 * np.exp(-t / .12))
    return y


def band_hit(level):
    """Plåtbandet: tätt med låga plåtmoder, dovt, med kedjor som skakar under."""
    dur = (.6, .85, 1.1)[level]
    tc = (.0005, .00036, .00026)[level]
    base = ring_freqs(.30, .00043, nmax=75)
    f = np.concatenate([jitter(np.sqrt(base ** 2 + b ** 2), .01) for b in (0, 420, 1150, 2300)])
    f = f[(f > 150) & (f < 8000)]
    a = np.abs(np.sin(rng.uniform(0, np.pi, len(f)))) * (f / 500) ** .1 / (1 + (f / 2600) ** 2)
    y = modal(f, a, np.clip(.36 * (500 / f) ** .5, .04, .45) * rng.uniform(.5, 1.3, len(f)), dur, tc)
    y /= np.abs(y).max()
    b = disc_body(.12, .0009, rng.uniform(160, 200))
    add(y, b / np.abs(b).max(), 0, .6)
    r = pitch(onset(src(f"plate_l{rng.integers(5)}.ogg", 180)), rng.uniform(.8, 1.15))
    add(y, r, 0, .5)
    for t in rng.exponential(.09, (6, 22, 45)[level]):
        add(y, grain("soft"), t + .01, .17 * np.exp(-t / .22))
    return y


def pole_hit(level):
    dur = (.6, .85, 1.1)[level]
    tc = (.0004, .0003, .0002)[level]
    f = jitter(beam_freqs(1.5, .016, m=16), .01)
    f = np.concatenate([f, jitter(np.array([2900., 3350, 5400, 7100, 8250]), .02)])   # rörets tvärsnittsmoder
    x0 = rng.uniform(.6, .8)
    a = np.abs(np.sin(np.arange(1, len(f) + 1) * np.pi * x0)) + .12
    y = modal(f, a * (f / 700) ** .3 / (1 + (f / 4000) ** 2), np.clip(.6 * (600 / f) ** .5, .06, .7) * rng.uniform(.7, 1.2, len(f)), dur, tc)
    y /= np.abs(y).max()
    b = disc_body(.1, .0008, rng.uniform(180, 220))
    add(y, b / np.abs(b).max(), 0, .45)
    r = pitch(onset(src("rods.wav", 250)), rng.uniform(.42, .55))
    add(y, r * np.exp(-np.arange(len(r)) / SR / .07), 0, .25)
    for t in rng.exponential(.1, (8, 26, 55)[level]):
        add(y, grain("soft"), t + .004, .2 * np.exp(-t / .2))
    return y


GRASS = [onset(src(f"grass{i}.ogg", 40)) for i in range(5)]
GRASS_HI = [filt(g[int(.02 * SR):int(.15 * SR)], "high", 500) for g in GRASS]


def grass_hit(level):
    """Dov duns, sedan strån som stryker mot kanten medan discen glider."""
    slide = (.16, .34, .55)[level]
    y = np.zeros(int((slide + .35) * SR))
    t = np.arange(int(.16 * SR)) / SR
    f = 62 + 75 * np.exp(-t / .018)
    th = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / .032) * np.minimum(1, t / .003)
    add(y, th, 0, (.3, .42, .5)[level])
    b = disc_body(.1, .0022, rng.uniform(120, 150))
    add(y, b / np.abs(b).max(), 0, .45)
    g = pitch(GRASS[rng.integers(5)], rng.uniform(.85, 1.15))
    add(y, filt(g, 'high', 110), 0, .55)
    s = np.zeros_like(y)
    tt = .012
    while tt < slide + .1:                       # stråkorn, takten följer glidfarten
        v = max(.05, 1 - tt / (slide + .1))
        h = GRASS_HI[rng.integers(5)]
        i = rng.integers(0, len(h) - 1500)
        n = rng.integers(400, 1500)
        add(s, pitch(h[i:i + n] * np.hanning(n), rng.uniform(.7, 1.6)), tt, v * rng.lognormal(0, .5))
        tt += rng.exponential(.0035 / v)
    s /= np.abs(s).max()
    return y + (.3, .5, .6)[level] * s


def ui_grab(release=False):
    """Fingrar mot plast; vid släpp ett kort snärt."""
    y = np.zeros(int(.3 * SR))
    p = filt(onset(src(("plastic6.wav", "plastic5.wav")[rng.integers(2)], 220)), "low", 6500)
    q = pitch(p, rng.uniform(1.1, 1.5))
    add(y, q * np.exp(-np.arange(len(q)) / SR / .03), .004, .5)
    if release:
        n = int(.13 * SR)
        w = filt(rng.normal(size=n), "band", [700, 4200]) * np.hanning(n) ** 1.5
        add(y, w / np.abs(w).max(), .0, .5)
    else:
        d = disc_body(.07, .0016, rng.uniform(200, 240))
        add(y, d / np.abs(d).max(), .004, .5)
        for t in (.03, .055):
            add(y, d / np.abs(d).max(), t + rng.uniform(0, .015), .14)
    return y


def hand_catch():
    y = np.zeros(int(.3 * SR))
    n = int(.05 * SR)
    slap = filt(rng.normal(size=n), "band", [350, 2600]) * np.exp(-np.arange(n) / SR / .008)
    add(y, slap / np.abs(slap).max(), .002, .7)
    s = pitch(onset(src(f"soft{rng.integers(5)}.ogg", 60)), rng.uniform(1.2, 1.6))
    add(y, s, 0, .6)
    d = disc_body(.1, .0014, rng.uniform(170, 200))
    add(y, d / np.abs(d).max(), .003, .6)
    return y


def mallet(notes, gap):
    """Dämpad vibrafonliknande ton: stavens 1 : 4 : 9,2."""
    y = np.zeros(int((gap * len(notes) + 1.3) * SR))
    for i, f in enumerate(notes):
        g = modal(np.array([f, f * 1.0015, f * 4, f * 9.2]), np.array([1, .5, .16, .035]), np.array([1.0, .9, .3, .08]), 1.25, .0009)
        k = int(.004 * SR)
        g[:k] *= np.linspace(0, 1, k)
        add(y, g, i * gap, 1 - .1 * i)
    return y


# ---------- fåglar: arttypisk struktur, rena toner med FM och AM ----------
def tone(f, amp):
    """f och amp är kurvor; svag andraton som hos riktiga fåglar."""
    ph = 2 * np.pi * np.cumsum(f) / SR
    return amp * (np.sin(ph) + .06 * np.sin(2 * ph + .4))


def note(f0, f1, dur, bend=0., trem=0., tf=0.):
    n = int(dur * SR)
    u = np.linspace(0, 1, n)
    f = f0 * (f1 / f0) ** u * (1 + bend * np.sin(np.pi * u)) * (1 + .003 * np.sin(2 * np.pi * rng.uniform(20, 40) * u * dur))
    if tf:
        f = f * (1 + trem * np.sin(2 * np.pi * tf * u * dur))
    return tone(f, np.sin(np.pi * u ** .8) ** .7 * (1 + .1 * np.sin(2 * np.pi * rng.uniform(30, 60) * u * dur)))


def seq(items, dur):
    y = np.zeros(int(dur * SR))
    for t, g, a in items:
        add(y, g, t, a)
    return y


def great_tit():
    hi, lo = rng.uniform(5600, 6100), rng.uniform(4000, 4400)
    it, t = [], .02
    for _ in range(rng.integers(4, 7)):
        it += [(t, note(hi, hi * .97, .085), .75), (t + .13, note(lo, lo * 1.01, .15), 1)]
        t += rng.uniform(.33, .35)
    return seq(it, t + .1)


def chaffinch():
    it, t, f = [], .02, rng.uniform(5200, 5600)
    for i in range(rng.integers(12, 16)):
        k = i // 5
        d = (.075, .085, .06)[min(k, 2)]
        it.append((t, note(f * 1.12, f * .78, d, bend=.06), .45 + .035 * i))
        t += d + .03
        f *= .965
    it += [(t, note(3200, 5600, .07), .9), (t + .08, note(5400, 2700, .16, bend=.1), 1), (t + .26, note(3000, 2500, .06), .5)]
    return seq(it, t + .45)


def willow_warbler():
    it, t = [], .02
    n = rng.integers(15, 19)
    for i in range(n):
        u = i / n
        f = 5900 * (2600 / 5900) ** u * rng.normal(1, .03)
        d = .06 + .05 * u
        it.append((t, note(f * 1.15, f * .88, d, bend=.05), np.sin(np.pi * (u * .8 + .1)) ** .7))
        t += d + .05 + .035 * u
    return seq(it, t + .15)


def blackbird():
    it, t = [], .02
    for _ in range(rng.integers(5, 7)):
        f = rng.uniform(1700, 2700)
        d = rng.uniform(.13, .3)
        it.append((t, note(f, f * rng.uniform(.8, 1.25), d, bend=rng.uniform(-.12, .12)), rng.uniform(.7, 1)))
        t += d + rng.uniform(.03, .09)
    for _ in range(rng.integers(4, 8)):
        f = rng.uniform(4000, 6500)
        it.append((t, note(f, f * rng.uniform(.7, 1.3), .045), .3))
        t += .06
    return seq(it, t + .1)


def robin():
    it, t = [], .02
    for _ in range(rng.integers(3, 5)):
        f, k, d = rng.uniform(3000, 7000), rng.integers(2, 8), rng.uniform(.045, .11)
        for _ in range(k):
            it.append((t, note(f * 1.1, f * .9, d, trem=.05, tf=rng.uniform(25, 60)), rng.uniform(.5, .9)))
            t += d + .02
        t += rng.uniform(.03, .1)
    return seq(it, t + .1)


def woodland(x, dist):
    """Avstånd: luftens dämpning av diskanten och spridda ekon från stammar."""
    n = int(.9 * SR)
    ir = np.zeros(n)
    k = rng.integers(int(.012 * SR), n, 420)
    ir[k] = rng.normal(size=420) * np.exp(-k / SR / .2)
    ir = filt(ir, "low", 5000)
    ir *= .55 * dist / np.sqrt((ir ** 2).sum())
    ir[0] = 1
    return filt(fftconvolve(x, ir), "low", 10500 - 3500 * dist, 1)


# ---------- vind ----------
def noise_loop(n, shape):
    """Periodiskt brus med valfritt spektrum: sömlöst per konstruktion."""
    f = np.fft.rfftfreq(n, 1 / SR)
    m = shape(np.maximum(f, 1))
    return np.fft.irfft(m * np.exp(2j * np.pi * rng.random(len(f))), n)


def gust(n, cyc, depth):
    t = np.arange(n) / n
    g = sum(np.sin(2 * np.pi * (c * t + rng.random())) / np.sqrt(c) for c in cyc)
    g = (g - g.min()) / (g.max() - g.min())
    return 1 - depth + depth * g ** 1.4


def wind_bed(dur):
    """Vind i tallbarr: dovt brus plus barrens sus kring 1-4 kHz, bredband men utan toner."""
    n = int(dur * SR)
    ga = gust(n, (1, 2, 3, 5, 8), .75)
    out = []
    band = lambda f, c, w: np.exp(-.5 * (np.log(f / c) / w) ** 2)
    for ch in range(2):
        low = noise_loop(n, lambda f: band(f, 170, .75) / np.sqrt(f / 100))
        mid = noise_loop(n, lambda f: band(f, 900, .8) / np.sqrt(f / 900))
        hi = noise_loop(n, lambda f: band(f, 2700, .62) / np.sqrt(f / 2700))
        for z in (low, mid, hi):
            z /= z.std()
        lag = int(ch * .35 * SR)                 # byn når ena örat först
        g = np.roll(ga, lag)
        fl = gust(n, (31, 47, 59, 83), .3)
        out.append(.5 * low * g + .5 * mid * g ** 1.3 + .34 * hi * g ** 1.9 * fl)
    x = np.stack(out)
    return x / np.sqrt((x ** 2).mean())


def air_loop(dur=2.0):
    """Discens luftbrus; spinnmoduleringen och tonhöjden styrs i realtid."""
    n = int(dur * SR)
    t = np.arange(n) / SR
    x = noise_loop(n, lambda f: np.exp(-.5 * (np.log(f / 750) / .55) ** 2) / np.sqrt(f / 700))
    y = noise_loop(n, lambda f: np.exp(-.5 * (np.log(f / 2600) / .4) ** 2) / np.sqrt(f / 2600))
    m = 1 + .22 * np.sin(2 * np.pi * 9 * t) + .09 * np.sin(2 * np.pi * 18 * t + 1)
    x = (x / x.std() + .22 * y / y.std()) * m
    return x / x.std()


# ---------- bygg ----------
def build():
    groups = {}

    def many(name, fn, n, lufs, **kw):
        groups[name] = [finish(fn(), lufs, **kw) for _ in range(n)]
        print(f"{name:10s} {n} st, {np.mean([len(x) for x in groups[name]]) / SR:.2f} s")

    for lv, tag in enumerate(("0", "1", "2")):
        it = iter(range(12))
        many("chain" + tag, lambda: real_hit(next(it), lv) if lv else chain_hit(lv), 12 if lv else 8, (-18, -15, -14)[lv], hp=110, trim=-50 if lv == 0 else -44)
        many("cage" + tag, lambda: cage_hit(lv), 6, (-17, -16, -15)[lv], hp=90, trim=-48)
        many("rim" + tag, lambda: rim_hit(lv), 6, (-17, -16, -15)[lv], hp=130, trim=-48)
        many("band" + tag, lambda: band_hit(lv), 6, (-17, -16, -15)[lv], hp=110, trim=-48)
        many("pole" + tag, lambda: pole_hit(lv), 6, (-17, -16, -15)[lv], hp=100, trim=-48)
        many("ground" + tag, lambda: grass_hit(lv), 6, (-20, -19, -18)[lv], hp=45, trim=-42)
    many("link", lambda: rattle(1, .01), 16, -24, hp=400, trim=-46)
    many("few", lambda: rattle(rng.integers(3, 6), .09), 12, -22, hp=400, trim=-44)
    many("many", lambda: rattle(rng.integers(12, 20), .16), 12, -20, hp=350, trim=-42)
    many("grab", ui_grab, 4, -22, hp=120, trim=-44)
    many("release", lambda: ui_grab(True), 4, -24, hp=150, trim=-44)
    many("catch", hand_catch, 4, -20, hp=70, trim=-44)
    many("made", lambda: mallet([587.33, 880.0], .13), 1, -24, hp=120, trim=-46)
    many("streak", lambda: mallet([587.33, 880.0, 1174.66], .11), 1, -23, hp=120, trim=-46)
    many("missed", lambda: mallet([293.66], .1), 1, -29, hp=80, trim=-40)
    for nm, fn in (("tit", great_tit), ("chaffinch", chaffinch), ("willow", willow_warbler), ("blackbird", blackbird), ("robin", robin)):
        many("bird_" + nm, lambda: woodland(fn(), rng.uniform(.35, .9)), 3, -23, hp=900, trim=-40)
    return groups


def encode(x, out, kbps):
    ch = 1 if x.ndim == 1 else 2
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", str(ch), "-i", "-", "-c:a", "libopus",
                    "-b:a", f"{kbps}k", "-vbr", "on", "-application", "audio", "-frame_duration", "20", "-map_metadata", "-1", out],
                   input=(x if ch == 1 else x.T).astype(np.float32).tobytes(), check=True)


def main():
    os.makedirs(WAV, exist_ok=True)
    gap = np.zeros(int(.045 * SR))
    parts, pos, table = [gap], len(gap), {}
    for name, xs in build().items():
        table[name] = []
        for i, x in enumerate(xs):
            subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-", f"{WAV}/{name}_{i}.wav"],
                           input=x.astype(np.float32).tobytes(), check=True)
            table[name] += [round(pos / SR, 4), round(len(x) / SR, 4)]
            parts += [x, gap]
            pos += len(x) + len(gap)
    pad = .25
    air = air_loop() * db(-24)
    k = int(pad * SR)
    a = np.concatenate([air[-k:], air, air[:k]])     # varv före och efter: skarven tål kodarens fördröjning
    table["air"] = [round((pos + k) / SR, 4), 2.0]
    parts += [a, gap]
    out = os.path.join(ROOT, "public", "audio")
    encode(np.concatenate(parts), f"{out}/sfx.ogg", 88)
    dur = 40.0
    w = wind_bed(dur) * db(-30)
    encode(np.concatenate([w[:, -k:], w, w[:, :k]], 1), f"{out}/ambience.ogg", 80)
    body = ",\n".join(f"  {n}: [{', '.join(f'{v:g}' for v in t)}]" for n, t in table.items())
    with open(os.path.join(ROOT, "src", "audio", "sprites.ts"), "w") as fh:
        fh.write("/** Genererad av tools/audio/synth.py. Växlande start och längd i sekunder i sfx.ogg. */\n"
                 f"export const SPRITES = {{\n{body},\n}} as const;\n\n"
                 f"/** Slinga i ambience.ogg: start och längd i sekunder. */\nexport const AMBIENCE_LOOP = [{pad}, {dur:g}] as const;\n")
    print("sprite", round(pos / SR, 1), "s", {f: os.path.getsize(f"{out}/{f}") for f in os.listdir(out)})


if __name__ == "__main__":
    main()
