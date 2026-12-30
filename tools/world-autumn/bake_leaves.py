"""Ritar lövbilderna till Klubbhuset: grenknippen till trädkronorna och en ruta med nedfallna löv.
Allt är eget och procedurellt. Bilderna är data, inte färg: r = ljushet, g = nyans (0..1 i trädets palett), b = kvist
(knippen) eller turordning (markens löv), a = täckning. Kör: python bake_leaves.py <public>"""
import math, os, sys
import numpy as np
import scipy.ndimage as ndi
from PIL import Image, ImageDraw

PUB = sys.argv[1]
r = np.random.default_rng(11)

# Lönnlöv: fem flikar med tänder. Halva konturen, spets uppåt, foten i origo.
HALF = [(0.00, 1.00), (0.05, 0.84), (0.13, 0.80), (0.10, 0.62), (0.22, 0.66), (0.33, 0.78), (0.36, 0.66), (0.50, 0.64), (0.42, 0.52), (0.50, 0.42),
        (0.34, 0.33), (0.42, 0.24), (0.52, 0.18), (0.38, 0.13), (0.28, 0.02), (0.14, 0.06), (0.02, 0.10)]
MAPLE = np.array(HALF + [(-x, y) for x, y in HALF[::-1]])
t = np.linspace(0, 1, 9)
w = 0.30 * np.sin(math.pi * t ** 0.8) ** 0.8
OVAL = np.array([(a, b) for a, b in zip(w, t)] + [(-a, b) for a, b in zip(w[::-1], t[::-1])])
VEINS = {'maple': [((0, 0.05), (0, 0.95)), ((0, 0.10), (0.32, 0.72)), ((0, 0.10), (-0.32, 0.72)), ((0, 0.08), (0.44, 0.2)), ((0, 0.08), (-0.44, 0.2))], 'oval': [((0, 0), (0, 0.95))]}


def leaf(d, kind, at, ang, size, fore, lum, hue, third, S):
    """fore: hopptryckning tvärs lövet (vinkling mot betraktaren)."""
    shape = MAPLE if kind == 'maple' else OVAL
    c, s = math.cos(ang), math.sin(ang)
    T = lambda p: [(float(at[0] + (x * fore * c - y * s) * size) * S, float(at[1] - (x * fore * s + y * c) * size) * S) for x, y in p]
    q = T(shape)
    fill = lambda k: (int(255 * min(1, lum * k)), int(255 * hue), int(255 * third), 255)
    d.polygon(q, fill=fill(1))
    # Ena halvan lite mörkare: vikningen längs mittnerven
    d.polygon(T(shape[:len(shape) // 2 + 1]), fill=fill(0.84))
    for a, b in VEINS[kind]:
        d.line(T([a, b]), fill=fill(1.14), width=max(1, int(size * 0.022 * S)))


def finish(im, size):
    """Ner till målstorlek med färgen utdragen under genomskinliga pixlar."""
    a = np.asarray(im, np.float32) / 255
    k = a.shape[0] // size[1]
    pm = np.dstack([a[..., :3] * a[..., 3:], a[..., 3:]])
    pm = pm.reshape(size[1], k, size[0], k, 4).mean((1, 3))
    rgb = pm[..., :3] / np.maximum(pm[..., 3:], 1e-4)
    al = pm[..., 3:]
    acc, wt = rgb * al, al.copy()
    for rad in (2, 5, 12, 30):
        f = lambda x: ndi.gaussian_filter(x, rad)
        bl = np.dstack([f(acc[..., i]) for i in range(3)])
        bw = f(wt[..., 0])[..., None]
        rgb = np.where(wt > 0.02, rgb, np.where(bw > 1e-3, bl / np.maximum(bw, 1e-3), rgb))
        wt = np.maximum(wt, (bw > 1e-3) * 0.03)
        acc = rgb * wt
    return np.dstack([rgb, al])


def cluster(kind, n, size, spread, S=1024):
    """Grenknippe sett rakt från sidan: kvistar från nederkanten, löv i lager bakifrån och fram."""
    im = Image.new('RGBA', (S, S), (90, 128, 0, 0))
    d = ImageDraw.Draw(im)
    tips = []
    twigs = []
    for i in range(17):
        a = r.uniform(-1.15, 1.15)
        L = r.uniform(0.42, 0.92) * (1 - 0.12 * abs(a))
        p = np.array([0.5 + 0.05 * a, 0.93])
        path = [p]
        for k in range(8):
            a2 = a * (0.55 + 0.6 * k / 8) + r.normal(0, 0.12)
            p = p + np.array([math.sin(a2), -math.cos(a2)]) * L / 8
            path.append(p)
        twigs.append(path)
        tips += [(path[k] + (path[k + 1] - path[k]) * r.uniform(), k / 8, a) for k in range(1, 8) for _ in range(3)]
    for q in twigs:
        for k in range(8):
            d.line([tuple(q[k] * S), tuple(q[k + 1] * S)], fill=(70, 100, 255, 255), width=int((0.0095 - 0.0009 * k) * S))
    for i in range(n):
        depth = i / n
        at, f, a = tips[r.integers(len(tips))]
        at = at + r.normal(0, spread, 2)
        # Rund kontur
        if np.hypot(at[0] - 0.5, at[1] - 0.49) > 0.49 - size * 0.4:
            continue
        ang = -a * 0.8 + r.normal(0, 0.9) + (math.pi if r.uniform() < 0.45 else 0)
        lum = (0.16 + 0.62 * depth) * r.uniform(0.6, 1.3)
        leaf(d, kind, at, ang, size * r.uniform(0.7, 1.15), r.uniform(0.45, 1.0), lum, np.clip(r.normal(0.5, 0.24), 0, 1), 0, S)
    return finish(im, (512, 512))


cells = [cluster('maple', 560, 0.088, 0.05), cluster('maple', 430, 0.086, 0.06), cluster('oval', 900, 0.056, 0.04), cluster('oval', 480, 0.056, 0.035)]
atlas = np.concatenate(cells, 1)
os.makedirs(PUB + '/textures', exist_ok=True)


def save(a, name, q):
    fn = f'{PUB}/textures/{name}.webp'
    Image.fromarray(np.round(np.clip(a, 0, 1) * 255).astype(np.uint8), 'RGBA').save(fn, quality=q, method=6, exact=True, alpha_quality=92)
    print(name, a.shape, os.path.getsize(fn) // 1024, 'kB')


save(atlas, 'autumn-leaves', 90)

# Nedfallna löv: en upprepande ruta på 2,4 m. b = turordning, så att shadern kan visa fler löv där det ligger tätt.
S, M = 2048, 1024
im = Image.new('RGBA', (S, S), (110, 128, 0, 0))
n = 900
for i in range(n):
    one = 'maple' if r.uniform() < 0.62 else 'oval'
    at, ang = r.uniform(0, 1, 2), r.uniform(0, 6.28)
    size = r.uniform(0.030, 0.052) if one == 'maple' else r.uniform(0.018, 0.030)
    args = (size, r.uniform(0.55, 1), r.uniform(0.45, 1.0), np.clip(r.normal(0.5, 0.28), 0, 1), 1 - i / n)
    d = ImageDraw.Draw(im)
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            q = at + [ox, oy]
            if -0.06 < q[0] < 1.06 and -0.06 < q[1] < 1.06:
                leaf(d, one, q, ang, *args, S)
save(finish(im, (M, M)), 'autumn-litter', 86)
