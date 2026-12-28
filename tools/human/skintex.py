"""Procedurell huddetalj för händer: höjdkarta (mm) och färg per texel utifrån läget i vilopose."""
import os, sys
import numpy as np
sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
from scipy.ndimage import map_coordinates, gaussian_filter
from scipy.spatial import cKDTree

_g = np.random.default_rng(7).random((64, 64, 64)).astype(np.float32)


def noise(p, scale, off=0):
    return map_coordinates(_g, ((p / scale) + off).T, order=1, mode='grid-wrap') * 2 - 1


def fbm(p, scale, n=4, off=0):
    return sum(noise(p, scale / 2 ** i, off + 7.3 * i) * .5 ** i for i in range(n)) / 1.6


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def polyline(xy, pts, sub=300):
    """Avstånd till en mjuk kurva genom punkterna, samt läget längs den (0..1)."""
    pts = np.asarray(pts, float); t = np.linspace(0, len(pts) - 1, len(pts) * sub)
    c = np.stack([np.interp(t, range(len(pts)), pts[:, i]) for i in (0, 1)], 1)
    k = np.ones(sub) / sub
    c = np.stack([np.convolve(np.pad(c[:, i], sub // 2, 'edge'), k, 'valid')[:len(t)] for i in (0, 1)], 1)
    d, i = cKDTree(c).query(xy); return d, i / (len(t) - 1)


def detail(P, N, rg, s='_r'):
    """P, N: läge (m) och normal i armaturrymd. Ger höjd (mm), färgfaktor (rgb) och ojämnhet."""
    H = rg.rest['hand' + s]; q = (P - H[:3, 3]) @ H[:3, :3]; nq = N @ H[:3, :3]
    pz = np.sign((H[:3, :3].T @ rg.__dict__['palm' + s])[2])
    back = np.zeros(len(P)); palm = np.zeros(len(P))
    h = np.zeros(len(P)); col = np.ones((len(P), 3)); rough = np.full(len(P), .56)
    # närmaste fingerben avgör vad som är ovansida
    best = np.full(len(P), 1e9); D = -nq[:, 2] * pz
    seg = {}
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for j in (1, 2, 3):
            b = f'{f}{j}{s}'; M = rg.rest[b]; l = (P - M[:3, 3]) @ M[:3, :3]; L = np.linalg.norm(rg.tail[b] - rg.head[b])
            y = np.clip(l[:, 1], 0, L); d = np.sqrt(l[:, 0] ** 2 + (l[:, 1] - y) ** 2 + l[:, 2] ** 2)
            seg[f, j] = (l, L)
            m = (d < best) & (d < .017)
            if f == 'thumb' and j == 1: m &= False
            # Z i benets bas: böjning kring +X för spetsen mot handflatan = +Z
            dn = -(N @ M[:3, :3])[:, 2]
            best = np.where(m, d, best); D = np.where(m, dn, D)
    back = smooth(-.15, .45, D); palm = 1 - smooth(-.45, .1, D)
    warp = fbm(P, .006, 3)
    # hudceller: finare i handflatan
    rng = np.random.default_rng(1)
    for scale, mask, amp in ((.00105, back, .045), (.0024, back, .035), (.0007, palm, .018)):
        n = int(min(len(P), .055 / scale ** 2)); seeds = P[rng.choice(len(P), n, replace=False)]
        d, _ = cKDTree(seeds).query(P + .0002 * fbm(P, .002, 2)[:, None], k=2, workers=-1)
        e = np.exp(-((d[:, 1] - d[:, 0]) / (scale * .16)) ** 2)
        h -= amp * e * mask; col *= 1 - (.05 * e * mask)[:, None] * [.6, 1, 1]
    h += .05 * fbm(P, .0035, 4) + .10 * fbm(P, .011, 2, 3) * back
    red = np.zeros(len(P))
    for f in ('thumb', 'index', 'middle', 'ring', 'pinky'):
        for j in (2, 3):
            l, L = seg[f, j]; w = .0095 if f != 'pinky' else .0075
            near = np.exp(-(np.hypot(l[:, 0], l[:, 2]) / .0135) ** 6)
            y = l[:, 1] + warp * .0007
            # veck på knogen: bågar som blir glesare utåt
            sp, wd = (.0021, .0068) if j == 2 else (.0015, .004)
            yy = y + np.sign(y) * 1.6 * l[:, 0] ** 2 / w * .35
            win = np.exp(-(y / wd) ** 2) * near * back
            r = np.abs(((yy / sp) + .35 * noise(P, .004)) % 1 - .5) * 2
            h -= win * .22 * np.exp(-(r / .28) ** 2) * (.6 + .4 * noise(P, .002, 5)); col *= 1 - (win * .13 * np.exp(-(r / .3) ** 2))[:, None] * [.6, 1, 1]
            red += win * .9
            # böjveck på undersidan
            for c0, a in ((0, 1), (.0021 if j == 2 else 9, .7)):
                g = np.exp(-((y - c0 - 1.2 * l[:, 0] ** 2) / .00042) ** 2) * near * palm * a
                h -= .22 * g; col *= 1 - g[:, None] * np.array([.16, .30, .30])
        l, L = seg[f, 1]
        if f != 'thumb':
            near = np.exp(-(np.hypot(l[:, 0], l[:, 2]) / .0145) ** 6)
            for c0 in (.50, .56):
                g = np.exp(-((l[:, 1] + warp * .0006 - c0 * L - .8 * l[:, 0] ** 2) / .00045) ** 2) * near * palm
                h -= .2 * g; col *= 1 - g[:, None] * np.array([.15, .28, .28])
            red += np.exp(-((np.linalg.norm(l, axis=1) - .012) / .010) ** 2) * back * .55   # grundknogar
        l, L = seg[f, 3]
        red += smooth(.35 * L, .95 * L, l[:, 1]) * np.exp(-(np.hypot(l[:, 0], l[:, 2]) / .013) ** 6) * (.55 + .25 * palm)
        # nagel: slät och blank
        nail = smooth(.50 * L, .56 * L, l[:, 1]) * smooth(1.06 * L, 1.0 * L, l[:, 1]) * smooth(.0068, .0058, np.abs(l[:, 0])) * smooth(.55, .8, -(N @ rg.rest[f'{f}3{s}'][:3, :3])[:, 2]) * (np.hypot(l[:, 0], l[:, 2]) < .014)
        h *= 1 - nail; h += nail * .02 * np.sin(l[:, 0] / .0011); rough = rough * (1 - nail) + .30 * nail
    # handflatans linjer; u tvärs (lillfinger -1 .. pekfinger 1), v längs (0 handled .. 1 knogar)
    k = rg.local['index1' + s][:3, 3]; p5 = rg.local['pinky1' + s][:3, 3]
    U = (q[:, 0] - (k[0] + p5[0]) / 2) / ((k[0] - p5[0]) / 2 + .008); V = q[:, 1] / rg.local['middle1' + s][1, 3]
    uv = np.stack([U + warp * .03, V + warp * .02], 1); flat = palm * (nq[:, 2] * pz > .1) * (V < 1.12) * (V > -.05)
    for pts, a, wd in (([(-1.05, .80), (-.45, .83), (.1, .92), (.42, 1.04)], 1, .010), ([(1.05, .80), (.45, .74), (-.1, .60), (-.62, .44)], .9, .009),
                       ([(1.05, .78), (.58, .64), (.25, .42), (.20, .18), (.28, .02)], 1, .011), ([(-.05, .1), (.02, .4), (0, .66)], .35, .007),
                       ([(-1, .55), (-.6, .60)], .35, .007), ([(-1, .30), (-.55, .33)], .3, .007), ([(.3, .95), (-.2, .80)], .25, .006)):
        d, t = polyline(uv, pts); g = np.exp(-(d / wd) ** 2) * flat * a * smooth(0, .08, t + .04) * smooth(1, .8, t)
        h -= .27 * g; col *= 1 - g[:, None] * np.array([.13, .27, .27])
    for v0 in (-.02, -.09):   # handledsveck
        g = np.exp(-((V - v0 - warp * .012) / .006) ** 2) * palm * (np.abs(U) < 1.4); h -= .3 * g; col *= 1 - g[:, None] * np.array([.08, .16, .16])
    # senor och ådror på handryggen
    M1 = {f: rg.local[f + '1' + s][:3, 3] for f in ('index', 'middle', 'ring', 'pinky')}
    top = back * (D > .2)
    for f, m in M1.items():
        x = q[:, 0] - (m[0] * V * .85 + .15 * m[0]); g = np.exp(-(x / .0026) ** 2) * smooth(.15, .5, V) * smooth(1.05, .9, V) * top; h += .5 * g
    for pts in ([(-.55, 1.0), (-.38, .75), (-.45, .5), (-.1, .2), (.05, -.2)], [(.1, .98), (.02, .8), (-.2, .62), (-.42, .52)], [(.62, .95), (.5, .7), (.62, .4), (.8, .1), (.7, -.4)],
                [(.5, .7), (.22, .55), (-.05, .35), (-.1, .2)], [(-.9, .8), (-.75, .5), (-.6, .1), (-.35, -.4)]):
        d, t = polyline(np.stack([U + .10 * fbm(P, .02, 2, 1), V + .05 * fbm(P, .02, 2, 5)], 1), pts)
        g = np.exp(-(d / .055) ** 2) * top * (.55 + .45 * noise(P, .015, 2)); h += .55 * g; col *= 1 - g[:, None] * np.array([.10, .035, -.01])
    red = np.clip(red, 0, 1.2) + .25 * smooth(.0, .8, fbm(P, .013, 3, 9)) + .22 * palm
    col *= 1 + red[:, None] * np.array([.045, -.085, -.075])
    col *= 1 + (.05 * fbm(P, .009, 4, 2))[:, None] * np.array([.7, 1, 1.1]) + (.03 * fbm(P, .0012, 2, 4))[:, None]
    d, _ = cKDTree(P[rng.choice(len(P), 170, replace=False)]).query(P)     # några få pigmentfläckar
    col *= 1 - (np.exp(-(d / .00055) ** 2) * back * .22)[:, None] * np.array([.6, .9, 1])
    rough += .07 * palm * 0 - .06 * np.clip(red, 0, 1) * .5
    return h, col, rough
