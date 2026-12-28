"""Bygger trädkompositioner (skannade grenar på egna eller skannade stammar) och kortgeometri."""
import math
import numpy as np
from branches import load_tree, split, axis_at, trunk_axis

rng = np.random.default_rng(7)


def roty(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])


def rotz(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])


def rotx(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]])


class Branch:
    """En primärgren i lokal rymd: origo i fästet, +X utåt, +Y uppåt."""

    def __init__(self, tree, blab, tlab, i, ax):
        bp, _, buv, bt = tree['bark']
        tp, _, tuv, tt = tree['twig']
        sel = bt[blab[bt[:, 0]] == i]
        tw = tt[tlab == i]
        v = bp[np.unique(sel)]
        a = axis_at(ax, v[:, 1])
        self.base = v[np.argmin(np.hypot(v[:, 0] - a[:, 0], v[:, 2] - a[:, 1]))].astype(float)
        used = np.unique(tw)
        c = tp[used].mean(0) - self.base
        self.az = math.atan2(-c[2], c[0])
        R = roty(-self.az)
        loc = lambda p: (p - self.base) @ R.T
        ub, ib = np.unique(sel, return_inverse=True)
        self.bark = (loc(bp[ub]), buv[ub], ib.reshape(-1, 3))
        ut, it = np.unique(tw, return_inverse=True)
        self.twig = (loc(tp[ut]), tuv[ut], it.reshape(-1, 3))
        q = np.vstack([self.bark[0], self.twig[0][:: max(1, len(ut) // 20000)]])
        self.pts = q
        self.L = np.quantile(q[:, 0], 0.998)
        self.W = np.quantile(np.abs(q[:, 2]), 0.995)
        lo, hi = np.quantile(q[:, 1], [0.004, 0.996])
        self.ylo, self.yhi = lo, hi
        self.ntri = len(tw)


def species(path, meshes):
    out = []
    for m in meshes:
        t = load_tree(path, m, '_bark', '_trunk', '_twig')
        n, bl, tl, ax = split(t)
        cnt = np.bincount(tl, minlength=n)
        out.append(([Branch(t, bl, tl, i, ax) for i in range(n) if cnt[i] > 300], ax))
    return out


def card_branch(b, rep, cell_top, cell_side, M, base, tint, mirror, layers=1, segs=3):
    """Kort för en gren. M = 3x3 (rot*skala), base = fäste. Returnerar pos, nrm-hint, uv, tris."""
    P, UV, T = [], [], []
    xs = np.linspace(-0.02, 1, segs + 1) * b.L
    q = b.pts
    H = max(b.yhi - b.ylo, 1e-3)

    def height(x, z0, z1, qt):
        w = b.L / segs
        s = q[(np.abs(q[:, 0] - x) < w * 0.7) & (q[:, 2] >= z0) & (q[:, 2] <= z1)]
        if len(s) < 12:
            s = q[np.abs(q[:, 0] - x) < w]
        return np.quantile(s[:, 1], qt) if len(s) > 3 else 0.0

    for l in range(layers):
        qt = 0.55 if layers == 1 else (0.3, 0.75)[l]
        sg = -1 if (mirror ^ (l == 1)) else 1
        n0 = sum(len(p) for p in P)
        for i, x in enumerate(xs):
            for j, (z, a, c) in enumerate(((-b.W, -b.W * 1.1, -b.W * 0.4), (0, -b.W * 0.35, b.W * 0.35), (b.W, b.W * 0.4, b.W * 1.1))):
                y = height(x, a, c, qt) if i else 0.0
                P.append([[x, y, z]])
                u, v = max(x, 0) / b.L, 0.5 + 0.5 * sg * z / b.W
                UV.append([[cell_top[0] + u * cell_top[2], cell_top[1] + v * cell_top[3]]])
        for i in range(segs):
            for j in range(2):
                k = n0 + i * 3 + j
                T += [[k, k + 1, k + 3], [k + 1, k + 4, k + 3]]
    # Två stående kort i V-form: de bär upp intrycket när man ser grenen nerifrån eller från sidan.
    for sg in (-1, 1):
        n0 = sum(len(p) for p in P)
        ya = sg * 0.42
        for i, x in enumerate(xs):
            for y in (b.yhi, b.ylo):
                P.append([[x * math.cos(ya), y, x * math.sin(ya)]])
                UV.append([[cell_side[0] + max(x, 0) / b.L * cell_side[2], cell_side[1] + (b.yhi - y) / H * cell_side[3]]])
        for i in range(segs):
            k = n0 + i * 2
            T += [[k, k + 1, k + 2], [k + 1, k + 3, k + 2]]
    P = np.concatenate(P).astype(float)
    return P @ M.T + base, np.concatenate(UV), np.array(T)


def tube(path, radii, sides, u0, du, vscale, v0=0.0):
    """Rör längs path. Returnerar pos, nrm, uv, tris."""
    path = np.asarray(path, float)
    n = len(path)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    ref = np.array([1.0, 0, 0]) if abs(tan[0][0]) < 0.8 else np.array([0, 0, 1.0])
    P, N, U, T = [], [], [], []
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    for i in range(n):
        a = ref - tan[i] * (ref @ tan[i])
        a /= np.linalg.norm(a)
        b = np.cross(tan[i], a)
        for s in range(sides + 1):
            t = 2 * math.pi * s / sides
            nn = math.cos(t) * a + math.sin(t) * b
            P.append(path[i] + nn * radii[i]); N.append(nn)
            U.append([u0 + du * s / sides, v0 + d[i] * vscale])
    for i in range(n - 1):
        for s in range(sides):
            k = i * (sides + 1) + s
            T += [[k, k + 1, k + sides + 1], [k + 1, k + sides + 2, k + sides + 1]]
    return np.array(P), np.array(N), np.array(U), np.array(T)


# ---- Björk (helt egen modell) ----
def birch(seed, H=15.0, lean=0.4):
    """Ger dict med stam, grenar [(path, radii)] och hängande kvistar [(pos, längd, azimut, lutning)]."""
    r = np.random.default_rng(seed)
    n = 22
    y = np.linspace(-0.15, H, n)
    ph = r.uniform(0, 6.28, 4)
    f = np.clip(y / H, 0, 1)
    cx = lean * f ** 1.6 + 0.14 * np.sin(f * 7 + ph[0]) * f
    cz = 0.5 * lean * f ** 1.4 * math.cos(ph[1]) + 0.14 * np.sin(f * 6 + ph[2]) * f
    R0 = 0.0085 * H
    rad = R0 * (1 - f) ** 0.8 * 0.94 + 0.008 + 0.05 * np.exp(-np.clip(y, 0, 9) * 3.5)
    trunk = (np.stack([cx, y, cz], 1), rad)
    limbs, twigs = [], []
    nb = int(H * 3.4)
    for k in range(nb):
        t = 0.24 + 0.74 * ((k + r.uniform(0, 0.8)) / nb) ** 0.9
        p0 = np.array([np.interp(t * H, y, trunk[0][:, j]) for j in range(3)])
        az = k * 2.4 + r.normal(0, 0.4)
        # Kronprofil: smal oval
        prof = math.sin(math.pi * min(1, (t - 0.12) / 0.92)) ** 0.8 * min(1, (1.03 - t) * 2.6)
        L = (0.35 + 2.9 * prof) * r.uniform(0.75, 1.15) * H / 15
        el = math.radians(r.uniform(40, 66) + 22 * (t - 0.4))
        m = 6
        pts = [p0]
        d = np.array([math.cos(el) * math.cos(az), math.sin(el), math.cos(el) * math.sin(az)])
        for s in range(m):
            sag = np.array([0, -1.0, 0]) * (0.05 + 0.2 * s / m)
            d = d + sag + r.normal(0, 0.07, 3)
            d /= np.linalg.norm(d)
            pts.append(pts[-1] + d * L / m)
        pts = np.array(pts)
        rr = np.linspace(0.014 + 0.011 * L, 0.004, m + 1)
        limbs.append((pts, rr))
        nt = int(2 + L * 3.0)
        for j in range(nt):
            s = 0.28 + 0.72 * (j + r.uniform()) / nt
            i = min(m - 1, int(s * m)); fr = s * m - i
            p = pts[i] * (1 - fr) + pts[i + 1] * fr
            side = r.uniform(0, 6.28)
            off = np.array([math.cos(side), r.uniform(-1.0, 0.7), math.sin(side)]) * r.uniform(0.05, 0.38) * (1.15 - 0.6 * s)
            twigs.append((p + off, r.uniform(0.62, 1.12), r.uniform(0, 6.28), r.uniform(-0.35, 0.35)))
    top = trunk[0][-1]
    for j in range(5):
        twigs.append((top + r.normal(0, 0.12, 3) + [0, 0.3, 0], 0.55, r.uniform(0, 6.28), r.uniform(-.5, .5)))
    return dict(H=H, trunk=trunk, limbs=limbs, twigs=twigs)


def birch_cluster(seed):
    """Hängande kvistknippe ca 1 x 1 m: (blad pos/uv/tris, kvistar som rör). Fäste i origo, hänger mot -Y."""
    r = np.random.default_rng(seed)
    P, U, T, sticks = [], [], [], []
    cells = [(c, w) for c in range(3) for w in range(3)]
    for s in range(26):
        az = r.uniform(0, 6.28)
        sp = r.uniform(0.15, 1.0)
        d = np.array([math.cos(az) * sp, r.uniform(-0.5, 0.45), math.sin(az) * sp]); d /= np.linalg.norm(d)
        p = np.zeros(3); path = [p]
        L = r.uniform(0.35, 1.1); m = 9
        for i in range(m):
            d = d + [0, -0.2, 0] + r.normal(0, 0.09, 3); d /= np.linalg.norm(d)
            p = p + d * L / m; path.append(p)
        path = np.array(path)
        sticks.append((path, np.linspace(0.005, 0.0015, m + 1)))
        for i in range(int(L * 46)):
            t = r.uniform(0.12, 1) * m; k = min(m - 1, int(t)); f = t - k
            b = path[k] * (1 - f) + path[k + 1] * f
            sz = r.uniform(0.042, 0.066)
            # Bladriktning: nedåt/utåt, slumpad vridning
            ax = np.array([r.normal(0, 0.8), -1.0 + r.normal(0, 0.4), r.normal(0, 0.8)]); ax /= np.linalg.norm(ax)
            sd = np.cross(ax, r.normal(0, 1, 3)); sd /= np.linalg.norm(sd)
            b = b + sd * r.uniform(-0.03, 0.03) + ax * 0.015
            cx, cy = cells[r.integers(9)]
            u0, v0 = cx / 3, cy / 3
            n0 = len(P)
            w = sz * 0.5
            up = np.cross(sd, ax) * sz * 0.12
            P += [b - sd * w + up, b + sd * w + up, b - sd * w + ax * sz + up, b + sd * w + ax * sz + up, b, b + ax * sz]
            # Bladspetsen är uppåt i texturen
            U += [[u0, v0 + 1 / 3], [u0 + 1 / 3, v0 + 1 / 3], [u0, v0], [u0 + 1 / 3, v0], [u0 + 1 / 6, v0 + 1 / 3], [u0 + 1 / 6, v0]]
            T += [[n0, n0 + 4, n0 + 2], [n0 + 4, n0 + 5, n0 + 2], [n0 + 4, n0 + 1, n0 + 5], [n0 + 1, n0 + 3, n0 + 5]]
    return np.array(P), np.array(U), np.array(T), sticks


# ---- Gran: skannade grenar på en stam med grenar ända ner ----
def spruce(seed, pool, H=19.0, R=2.9, low=0.5):
    r = np.random.default_rng(seed)
    y = np.linspace(-0.15, H, 20); f = np.clip(y / H, 0, 1)
    ph = r.uniform(0, 6.28, 2)
    ax = np.stack([0.10 * np.sin(f * 4 + ph[0]) * f, y, 0.10 * np.sin(f * 5 + ph[1]) * f], 1)
    rad = 0.0086 * H * (1 - f) ** 1.05 + 0.008 + 0.06 * np.exp(-np.clip(y, 0, 9) * 3)
    big = [b for b in pool if b.L > 1.3]
    items = []
    nb = int(H * 8.2)
    for k in range(nb):
        t = (k + r.uniform(0, 0.9)) / nb
        yy = low + (H - low - 0.25) * t ** 0.97
        reach = max(0.32, R * (1 - t ** 1.25) ** 0.95 * min(1, 0.78 + t * 1.4)) * r.uniform(0.72, 1.14)
        b = big[r.integers(len(big))]
        s = reach / b.L
        s = min(max(s, 0.22), 1.35)
        pitch = math.radians(np.interp(t, [0, 0.4, 0.8, 1], [-24, -12, 14, 50]) + r.normal(0, 5))
        # Räta upp grenens egen lutning
        own = math.atan2(np.median(b.pts[b.pts[:, 0] > b.L * 0.6][:, 1]), b.L * 0.8)
        M = roty(k * 2.399 + r.normal(0, 0.25)) @ rotz(pitch - own) @ rotx(r.normal(0, 0.15)) * s
        base = np.array([np.interp(yy, y, ax[:, j]) for j in range(3)])
        items.append((b, M, base))
    return dict(H=H, trunk=(ax, rad), items=items)


def pine(branches, ax, H=None):
    y0 = ax[0, 0]
    path = np.vstack([[ax[1, 1], -0.15, ax[1, 2]], np.stack([ax[1:, 1], ax[1:, 0], ax[1:, 2]], 1)])
    rad = np.r_[ax[1, 3], ax[1:, 3]] * 1.12
    rad = np.minimum.accumulate(rad) + 0.055 * np.exp(-np.clip(path[:, 1], 0, 9) * 3.2)
    keep = np.linspace(0, len(path) - 1, 14).round().astype(int)
    items = [(b, roty(b.az), b.base) for b in branches]
    top = max(float((b.pts @ m.T + b.base)[:, 1].max()) for b, m, _ in items)
    return dict(H=top, trunk=(path[keep], rad[keep]), items=items)
