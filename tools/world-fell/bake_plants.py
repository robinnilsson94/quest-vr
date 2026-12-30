"""Fjällhedens ris som bildkort: ljung, kråkbär/blåbär, dvärgbjörk, fjällgräs. Egna modeller, inga källfiler.
Kör: python -I bake_plants.py <public>"""
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../world'))
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import blrender as B

PUB = sys.argv[1]
C = 512
at = np.zeros((C, 4 * C, 4), np.float32)
r = np.random.default_rng(8)


class Heap:
    """Samlar små blad och kvistar per färg."""
    def __init__(self):
        self.p, self.t = {}, {}

    def leaf(self, col, b, ax, sd, l, w):
        P, T = self.p.setdefault(col, []), self.t.setdefault(col, [])
        n = len(P)
        P += [b, b + ax * l * .45 + sd * w * .5, b + ax * l, b + ax * l * .45 - sd * w * .5]
        T += [[n, n + 1, n + 2], [n, n + 2, n + 3]]

    def stem(self, col, path, w):
        for a, b in zip(path[:-1], path[1:]):
            d = b - a
            for s in (np.array([1., 0, 0]), np.array([0, 0, 1.])):
                P, T = self.p.setdefault(col, []), self.t.setdefault(col, [])
                n = len(P)
                P += [a - s * w, a + s * w, b + s * w * .8, b - s * w * .8]
                T += [[n, n + 1, n + 2], [n, n + 2, n + 3]]

    def build(self, tr=0.35):
        for i, c in enumerate(self.p):
            B.add_mesh(f'm{i}', np.array(self.p[c]), np.array(self.t[c]), None, B.material(f'm{i}', None, c, tr))


unit = lambda v: v / np.linalg.norm(v)


def twig(d, L, m, droop=0.0, wob=0.12, p=(0, 0, 0)):
    p = np.array(p, float)
    path = [p]
    for _ in range(m):
        d = unit(d + r.normal(0, wob, 3) + [0, droop, 0])
        p = p + d * L / m
        path.append(p)
    return np.array(path)


def direction(lo, hi):
    az, el = r.uniform(0, 6.283), r.uniform(lo, hi)
    return np.array([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)])


def along(path, lo):
    t = r.uniform(lo, 1) * (len(path) - 1)
    k = min(int(t), len(path) - 2)
    return path[k] + (path[k + 1] - path[k]) * (t - k), unit(path[k + 1] - path[k]), t / (len(path) - 1)


def heather(h):
    for _ in range(210):
        root = np.array([r.normal(0, .06), 0, r.normal(0, .06)])
        path = twig(direction(.55, 1.5), r.uniform(.14, .29), 7, .10, .10, root)
        h.stem((.16, .10, .06), path, .0011)
        bloom = r.random() < .72
        for _ in range(int(150 * 1)):
            b, d, t = along(path, .12)
            sd = unit(np.cross(d, r.normal(0, 1, 3)))
            ax = unit(d * .8 + sd * r.uniform(.5, 1.1))
            if bloom and t > .52 and r.random() < .72:
                col = [(.50, .17, .34), (.62, .27, .45), (.40, .12, .27), (.55, .30, .36)][r.integers(4)]
                h.leaf(col, b, ax, np.cross(ax, sd) + sd * .4, .0062, .0056)
            else:
                col = [(.09, .13, .035), (.13, .17, .05), (.17, .13, .05)][r.integers(3)]
                h.leaf(col, b, ax, unit(np.cross(ax, d)), .0062, .0020)


def berry(h):
    for _ in range(230):
        root = np.array([r.normal(0, .09), 0, r.normal(0, .08)])
        path = twig(direction(.35, 1.45), r.uniform(.10, .21), 6, .14, .16, root)
        h.stem((.20, .10, .05), path, .0012)
        kind = r.random()
        for _ in range(46 if kind < .55 else 120):
            b, d, t = along(path, .15)
            sd = unit(np.cross(d, r.normal(0, 1, 3)))
            ax = unit(d * .6 + sd)
            if kind < .55:  # blåbär och odon, några redan röda
                col = [(.13, .20, .035), (.18, .25, .05), (.24, .22, .05), (.38, .10, .035), (.45, .19, .05)][r.choice(5, p=[.34, .27, .15, .13, .11])]
                h.leaf(col, b, ax, unit(np.cross(ax, d) + sd * .3), .017, .0105)
            else:  # kråkbär
                h.leaf([(.045, .09, .025), (.07, .12, .03), (.10, .13, .03)][r.integers(3)], b, ax, unit(np.cross(ax, d)), .0085, .0026)
                if r.random() < .012:
                    h.leaf((.012, .010, .018), b, ax, unit(np.cross(ax, d)), .009, .009)


def dwarf_birch(h):
    for _ in range(95):
        root = np.array([r.normal(0, .07), 0, r.normal(0, .06)])
        path = twig(direction(.4, 1.45), r.uniform(.30, .62), 9, .07, .13, root)
        h.stem((.15, .09, .06), path, .0026)
        for q in range(7):
            b, d, t = along(path, .25)
            sub = twig(unit(d + r.normal(0, .55, 3)), r.uniform(.07, .19), 4, .05, .15, b)
            h.stem((.17, .10, .06), sub, .0013)
            for _ in range(24):
                b2, d2, _ = along(sub, .05)
                sd = unit(np.cross(d2, r.normal(0, 1, 3)))
                ax = unit(d2 * .4 + sd)
                col = [(.12, .19, .055), (.17, .23, .07), (.22, .25, .08), (.38, .24, .05), (.42, .13, .04)][r.choice(5, p=[.36, .32, .20, .08, .04])]
                h.leaf(col, b2, ax, unit(np.cross(ax, d2) + sd * .3), .021, .020)


def sedge(h):
    for _ in range(520):
        root = np.array([r.normal(0, .035), 0, r.normal(0, .035)])
        d = direction(.75, 1.54)
        L = r.uniform(.13, .34)
        path = twig(d, L, 6, -.13, .03, root)
        col = [(.36, .30, .13), (.28, .27, .09), (.20, .24, .07), (.44, .36, .19)][r.integers(4)]
        for k, (a, b) in enumerate(zip(path[:-1], path[1:])):
            w = .0014 * (1 - k / 6.5)
            sd = unit(np.cross(b - a, r.normal(0, 1, 3)) * .3 + np.array([1., 0, 0]))
            P, T = h.p.setdefault(col, []), h.t.setdefault(col, [])
            n = len(P)
            P += [a - sd * w, a + sd * w, b + sd * w * .85, b - sd * w * .85]
            T += [[n, n + 1, n + 2], [n, n + 2, n + 3]]


def shot(col, W, build):
    B.reset(32)
    h = Heap()
    build(h)
    h.build()
    im = B.render((0, W / 2 - 0.02 * W, 0), (1, 0, 0), (0, 1, 0), W, W, C * 2, C * 2, 12)
    pm = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]]).reshape(C, 2, C, 2, 4).mean((1, 3))
    f = np.dstack([pm[..., :3] / np.maximum(pm[..., 3:], 1e-3), pm[..., 3]])
    f[:3] = 0; f[:, :3] = 0; f[:, -3:] = 0
    m = f[..., 3] > 0.35
    i = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True)
    f[..., :3] = f[i[0], i[1], :3]
    at[:, col * C:(col + 1) * C] = np.clip(f, 0, 1)
    print(col, 'täckning', m.mean())
    B.clear()


shot(0, 0.50, heather)
shot(1, 0.46, berry)
shot(2, 1.10, dwarf_birch)
shot(3, 0.52, sedge)
Image.fromarray((at * 255 + .5).astype(np.uint8)).save(PUB + '/textures/fell-plants.webp', quality=84, method=6)
