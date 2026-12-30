"""Fjällets landskap: höjder, normaler, solljus, snö och berg. Allt är eget, genererat här.
Kör: python -I bake_terrain.py <arbetsmapp> <public>

Avstånd är hoptryckta: berg som ser ut att ligga flera kilometer bort står 300-560 m bort i skala cirka 1:8,
så att de ryms inom kamerans bortre plan. Med ett huvud som bara rör sig några meter går det inte att skilja.
"""
import sys
import numpy as np
from scipy import ndimage as ndi
from PIL import Image

OUT, PUB = sys.argv[1:3]
HALF, N = 580.0, 2048
LAKE = -5.5
SUN_EL, SUN_H = np.radians(38), np.array([-0.82, 0.572])
SUN_H = SUN_H / np.hypot(*SUN_H)


def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(x, z, seed):
    """Gradientbrus, cirka -1..1."""
    r = np.random.default_rng(seed)
    a = r.random((256, 256)) * 2 * np.pi
    gx, gz = np.cos(a), np.sin(a)
    i, j = np.floor(x).astype(int), np.floor(z).astype(int)
    f, g = x - i, z - j
    u, v = f * f * f * (f * (f * 6 - 15) + 10), g * g * g * (g * (g * 6 - 15) + 10)

    def d(di, dj):
        p, q = (i + di) & 255, (j + dj) & 255
        return gx[p, q] * (f - di) + gz[p, q] * (g - dj)
    return 1.5 * ((d(0, 0) * (1 - u) + d(1, 0) * u) * (1 - v) + (d(0, 1) * (1 - u) + d(1, 1) * u) * v)


def fbm(x, z, seed, o=5, ridged=False):
    s, a, t = 0, 1, 0
    for k in range(o):
        n = noise(x * 2 ** k + 17.3 * k, z * 2 ** k - 9.1 * k, seed + k)
        s = s + a * ((1 - np.abs(n) * 1.6) if ridged else n)
        t += a
        a *= 0.5
    return s / t


# Berg: mitt x, mitt z, halvaxlar, vridning, höjd, form (0 rundat, 1 platå med stup, 2 taggig kam)
MASSIFS = [
    (-265, -330, 190, 120, 0.55, 104, 1), (300, -300, 210, 140, -0.65, 112, 0), (40, -600, 230, 130, 0.05, 104, 2), (-120, -550, 170, 120, 0.2, 92, 2),
    (200, -545, 200, 140, -0.25, 96, 2), (-500, -90, 230, 230, 0.2, 92, 0), (510, -20, 230, 260, 0.1, 86, 0), (-440, 260, 240, 200, -0.6, 74, 0),
    (60, 500, 330, 150, 0.05, 66, 0), (460, 340, 230, 210, 0.5, 90, 2), (-240, 540, 230, 160, 0.3, 82, 2),
]
LAKE_LINE = np.array([(-66, -128), (-38, -165), (4, -205), (26, -262), (34, -330), (30, -400)], float)
LAKE_WIDE = np.array([40, 52, 46, 42, 40, 22], float)


def lake_distance(x, z):
    """Avstånd till strandlinjen, negativt i sjön."""
    best = np.full(x.shape, 1e9)
    for (a, b, wa, wb) in zip(LAKE_LINE[:-1], LAKE_LINE[1:], LAKE_WIDE[:-1], LAKE_WIDE[1:]):
        d = b - a
        t = np.clip(((x - a[0]) * d[0] + (z - a[1]) * d[1]) / (d @ d), 0, 1)
        best = np.minimum(best, np.hypot(x - a[0] - t * d[0], z - a[1] - t * d[1]) - (wa + (wb - wa) * t))
    return best + 9 * noise(x / 34, z / 34, 5) + 3.5 * noise(x / 11, z / 11, 6)


def base(x, z):
    r = np.hypot(x, z)
    wx, wz = x + 26 * noise(x / 90, z / 90, 40), z + 26 * noise(x / 90, z / 90, 41)
    ld = lake_distance(x, z)
    # Heden: lutar mjukt mot sjön, stiger bakåt och åt sidorna
    a = np.arctan2(x, -z)
    h = LAKE + 0.4 + 5.2 * ss(4, 92, ld) + 11 * ss(70, 330, ld) + (8 * ss(40, 260, z) + 5.5 * ss(45, 170, np.abs(x) - 0.1 * z)) * ss(0, 70, ld)
    h += (2.6 * noise(x / 47, z / 47, 11) + 1.1 * noise(x / 19, z / 19, 12)) * ss(6, 60, ld) * ss(18, 60, r)
    # Förfjäll som binder ihop massiven till en kedja; öppet där sjön ligger
    ring = ss(190, 470, r + 45 * noise(x / 130, z / 130, 50)) * ss(20, 130, ld)
    big = ring * (20 + 44 * np.clip(fbm(wx / 150, wz / 150, 52, 5, True), 0, 1))
    for k, (cx, cz, rx, rz, rot, top, form) in enumerate(MASSIFS):
        c, s = np.cos(rot), np.sin(rot)
        dx, dz = wx - cx, wz - cz
        d = np.hypot((dx * c + dz * s) / rx, (-dx * s + dz * c) / rz)
        e = np.clip(1 - d, 0, 1)
        if form == 1:
            crag = fbm(x / 60, z / 60, 90, 4)
            e = 0.30 * e + 0.62 * ss(0.30, 0.50, e + 0.16 * crag) + 0.10 * ss(0.5, 0.9, e)
            m = e * (1 + 0.16 * fbm(x / 70, z / 70, 60 + k, 4))
        elif form == 0:
            m = (0.35 * e + 0.65 * ss(0, 0.95, e)) * (0.80 + 0.34 * fbm(wx / 120, wz / 120, 60 + k, 5, True))
        else:
            m = (0.55 * e + 0.45 * e * e) * (0.62 + 0.62 * fbm(wx / 120, wz / 120, 60 + k, 6, True)) * 1.2
        big = np.maximum(big, m * top) + 0.12 * np.minimum(big, m * top)
    h += big * ss(2, 95, ld)
    # Sjöbotten
    h = np.where(ld < 4, np.minimum(h, LAKE + 0.4 + (ld - 4) * 0.10 - 0.25 * ss(4, -4, ld)), h)
    return h, ld


def erode(h, cell, seed=3, drops=420000, steps=70):
    """Regndroppar som gräver rännor och lägger av i svackorna."""
    r = np.random.default_rng(seed)
    h = h.copy()
    n = h.shape[0]
    track = np.zeros_like(h)
    batch = 30000
    for b in range(drops // batch):
        x, y = r.random(batch) * (n - 3) + 1, r.random(batch) * (n - 3) + 1
        vx, vy, w, s = np.zeros(batch), np.zeros(batch), np.ones(batch), np.zeros(batch)
        for k in range(steps):
            i, j = x.astype(int), y.astype(int)
            f, g = x - i, y - j
            a, c, d, e = h[j, i], h[j, i + 1], h[j + 1, i], h[j + 1, i + 1]
            gx, gy = (c - a) * (1 - g) + (e - d) * g, (d - a) * (1 - f) + (e - c) * f
            z0 = a * (1 - f) * (1 - g) + c * f * (1 - g) + d * (1 - f) * g + e * f * g
            vx, vy = vx * 0.25 - gx * 0.75, vy * 0.25 - gy * 0.75
            l = np.hypot(vx, vy) + 1e-9
            nx, ny = np.clip(x + vx / l, 1, n - 3), np.clip(y + vy / l, 1, n - 3)
            i2, j2 = nx.astype(int), ny.astype(int)
            f2, g2 = nx - i2, ny - j2
            z1 = h[j2, i2] * (1 - f2) * (1 - g2) + h[j2, i2 + 1] * f2 * (1 - g2) + h[j2 + 1, i2] * (1 - f2) * g2 + h[j2 + 1, i2 + 1] * f2 * g2
            dz = z1 - z0
            cap = np.maximum(-dz, 0.01) * w * 3.2
            dep = np.where(dz > 0, np.minimum(dz, s), np.where(s > cap, (s - cap) * 0.12, -np.minimum((cap - s) * 0.22, -dz * 0.5)))
            s = s - dep
            for (ii, jj, ww) in ((i, j, (1 - f) * (1 - g)), (i + 1, j, f * (1 - g)), (i, j + 1, (1 - f) * g), (i + 1, j + 1, f * g)):
                np.add.at(h, (jj, ii), dep * ww * 0.55)
            np.add.at(track, (j, i), w)
            w *= 0.975
            x, y = nx, ny
    return h, track


def flat(h, x, z):
    """Exakt plan kring korgen, mjuk övergång till tuvig hed."""
    r = np.hypot(x, z)
    small = 0.42 * noise(x / 8.5, z / 8.5, 21) + 0.20 * noise(x / 3.7, z / 3.7, 22) + 0.9 * noise(x / 23, z / 23, 23)
    near = h * ss(17, 52, r) + small * ss(16.2, 26, r) * (1 - 0.7 * ss(60, 160, r))
    # Fri sikt från banan ned till sjön: marken framför faller jämnt mot stranden
    front = ss(0.80, 0.42, np.abs(np.arctan2(x, -z) + 0.08)) * ss(130, 100, r)
    near = near + (np.minimum(near, -0.078 * (r - 16) + 0.30 * small * ss(16, 24, r)) - near) * front
    # Stugans tomt
    d = np.hypot(x + 29, z + 41)
    near = near + (-1.1 - near) * ss(10.5, 5.5, d)
    return np.where(r < 16.0, 0, near)


ax = (np.arange(1024) + 0.5) / 1024 * 2 * HALF - HALF
X, Z = np.meshgrid(ax, ax)
h, ld = base(X, Z)
e, track = erode(h, 2 * HALF / 1024)
keep = ss(60, 130, np.hypot(X, Z)) * ss(0, 20, ld)
h1 = h + (ndi.gaussian_filter(e, 0.8) - h) * keep * 0.72
ax = (np.arange(N) + 0.5) / N * 2 * HALF - HALF
X2, Z2 = np.meshgrid(ax, ax)
H = ndi.zoom(h1, 2, order=3, mode='nearest', grid_mode=True)
LD = ndi.zoom(ld, 2, order=1, mode='nearest', grid_mode=True)
T = ndi.zoom(np.log1p(ndi.gaussian_filter(track, 0.8)), 2, order=1, mode='nearest', grid_mode=True)
high = ss(6, 40, H)
H += high * (1.5 * fbm(X2 / 13, Z2 / 13, 130, 4, True) - 0.75)
H = flat(H, X2, Z2)
np.savez(OUT + '/terrain.npz', H=H.astype('f4'), LD=LD.astype('f4'), T=T.astype('f4'))

cell = 2 * HALF / N
gz, gx = np.gradient(H, cell)
ln = np.sqrt(1 + gx * gx + gz * gz)
slope = np.hypot(gx, gz)

# Solsynlighet: stega mot solen och jämför höjd
vis = np.full(H.shape, 9.0)
for k in range(1, 130):
    d = k * 1.6 if k < 60 else 96 + (k - 60) * 4.2
    sx, sz = SUN_H[0] * d / cell, SUN_H[1] * d / cell
    hs = ndi.shift(H, (-sz, -sx), order=1, mode='nearest')
    vis = np.minimum(vis, (H + 0.15 + d * np.tan(SUN_EL) - hs) / d)
sun = ss(-0.02, 0.05, vis)
ao = np.clip(1 - sum(np.clip(ndi.gaussian_filter(H, s) - H, 0, 99) / (s * cell) * q for s, q in ((2, .5), (7, .7), (24, .9))), 0.25, 1)
# Bergkaraktär: brant eller högt
nse = fbm(X2 / 40, Z2 / 40, 150, 6)
rock = ss(0.62, 1.05, slope + 0.35 * nse) * 0.9 + 0.75 * ss(48, 78, H + 22 * nse)
rock = np.clip(rock, 0, 1) * ss(4, 14, H)
# Snölegor: i rännor och svackor högt upp, mest i skugga
hollow = ndi.gaussian_filter(H, 5) - H
shade = 1 - np.clip((-gx * SUN_H[0] - gz * SUN_H[1]) / ln * np.cos(SUN_EL) + np.sin(SUN_EL) / ln, 0, 1)
tn = (T - ndi.gaussian_filter(T, 8))
far = ss(330, 520, -Z2)
snow = 0.55 * hollow + 0.55 * tn + 0.9 * shade + 0.016 * (H - 62) + 0.75 * fbm(X2 / 26, Z2 / 26, 170, 5) + 0.45 * far
snow = ss(1.14, 1.27, snow - 0.35 * ss(1.1, 1.8, slope)) * ss(34, 58, H)

form = np.dstack([0.5 - 0.5 * gx / ln, 0.5 - 0.5 * gz / ln, sun])
mask = np.dstack([snow, rock, ao])
im8 = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype('uint8'))
im8(form).save(PUB + '/textures/fell-form.webp', quality=86, method=6)
im8(mask).save(PUB + '/textures/fell-mask.webp', quality=82, method=6)

# Höjder för nätet: finmaskigt rutnät nära, polära ringar långt bort (samma vinklar och radier som i terrain.ts)


def sample(x, z, order=3):
    return ndi.map_coordinates(H, [(z + HALF) / cell - 0.5, (x + HALF) / cell - 0.5], order=order, mode='nearest')


g = np.arange(-56, 56.01, 0.5)
gx_, gz_ = np.meshgrid(g, g)
near = sample(gx_, gz_)
near[np.hypot(gx_, gz_) < 16.2] = 0
RINGS, SEG = 72, 960
r = 50 * (572 / 50) ** (np.arange(RINGS) / (RINGS - 1))
a = np.arange(SEG) / SEG * 2 * np.pi
R, A = np.meshgrid(r, a, indexing='ij')
polar = sample(np.cos(A) * R, np.sin(A) * R)
q = lambda v: np.clip(np.round(v * 200), -32768, 32767).astype('<i2').tobytes()
open(PUB + '/models/fell-height.bin', 'wb').write(q(near) + q(polar))
print('höjd', H.min(), H.max(), 'nära', near.min(), near.max(), 'snö', snow.mean())

lit = np.clip((-gx * SUN_H[0] - gz * SUN_H[1]) / ln * np.cos(SUN_EL) + np.sin(SUN_EL) / ln, 0, 1) * sun * 0.8 + 0.2 * ao
col = np.where(snow[..., None] > .5, 1.0, np.array([.42, .45, .25]) * (1 - rock[..., None]) + np.array([.5, .5, .52]) * rock[..., None])
col = np.where((H < LAKE)[..., None], np.array([.1, .2, .4]), col)
im8((col * lit[..., None]) ** 0.7).resize((1100, 1100)).save(OUT + '/terrain.jpg', quality=88)
