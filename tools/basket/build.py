"""Bygger public/models/basket.glb, disc.glb och korgens skuggtextur med Blender som Python-modul.

  <python med bpy, pillow, scipy> tools/basket/build.py <arbetsmapp> [--render]

Måtten läses ur src/physics/basketDimensions.ts. Geometrin byggs Y-upp i meter och vrids till Blenders Z-upp.
"""
import sys, os, re, json
import numpy as np
import bpy
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(f'{HERE}/../..')
sys.path.insert(0, HERE)
import textures, stamps

WORK = os.path.abspath(sys.argv[1]); os.makedirs(WORK, exist_ok=True)
src = open(f'{ROOT}/src/physics/basketDimensions.ts').read()
B = {k: float(v) for k, v in re.findall(r'^\s*(\w+):\s*([\d.]+),', src, re.M)}
TAU = 2 * np.pi
TILE = .15  # meter per ståltextur
rng = np.random.default_rng(3)

class Geo:
    def __init__(s): s.p, s.n, s.t, s.f, s.k = [], [], [], [], 0
    def add(s, p, n, t, f):
        p = np.asarray(p, float); s.p.append(p); s.n.append(np.asarray(n, float)); s.t.append(np.asarray(t, float))
        s.f.append(np.asarray(f, int) + s.k); s.k += len(p)
    def done(s): s.p, s.n, s.t, s.f = map(np.concatenate, (s.p, s.n, s.t, s.f)); return s

norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

def grid_faces(a, b, flip=False):
    i, j = np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing='ij'); q = (i * b + j).ravel()
    f = np.concatenate([np.stack([q, q + 1, q + b], 1), np.stack([q + 1, q + b + 1, q + b], 1)])
    return f[:, ::-1] if flip else f

def sweep(g, path, r, sides, closed=False, up=None, caps=True):
    """Rör längs en bana. `r` kan vara en tal eller en lista per punkt."""
    P = np.asarray(path, float); n = len(P); r = np.broadcast_to(r, (n,))
    if closed: T = norm(np.roll(P, -1, 0) - np.roll(P, 1, 0))
    else: T = norm(np.gradient(P, axis=0))
    if up is None: up = [0, 1, 0] if abs(T[0][1]) < .9 else [1, 0, 0]
    N = np.zeros_like(P); u = np.asarray(up, float)
    for i in range(n):
        u = norm(u - T[i] * (u @ T[i])); N[i] = u
    Bn = np.cross(T, N)
    if closed: P, N, Bn, r = (np.concatenate([x, x[:1]]) for x in (P, N, Bn, r)); n += 1
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    a = np.linspace(0, TAU, sides + 1)
    d = N[:, None] * np.cos(a)[None, :, None] + Bn[:, None] * np.sin(a)[None, :, None]
    o = rng.random(2)
    uv = np.stack(np.broadcast_arrays(a[None] * r[:, None] / TILE + o[0], L[:, None] / TILE + o[1]), -1)
    g.add((P[:, None] + d * r[:, None, None]).reshape(-1, 3), d.reshape(-1, 3), uv.reshape(-1, 2), grid_faces(n, sides + 1))
    if caps and not closed:
        for i, s in ((0, -1), (n - 1, 1)):
            p = P[i] + d[i][:-1] * r[i]; f = np.stack([np.zeros(sides - 2, int), np.arange(1, sides - 1), np.arange(2, sides)], 1)
            g.add(p, np.tile(T[i] * s, (sides, 1)), uv[i][:-1], f if s > 0 else f[:, ::-1])

def ring(g, R, y, r, seg, sides, phase=0):
    a = np.arange(seg) / seg * TAU + phase
    sweep(g, np.stack([R * np.cos(a), np.full(seg, y), R * np.sin(a)], 1), r, sides, True)

def lathe(g, prof, seg, crease=40, uvf=None, disp=None, axis=None, flat=False):
    """Rotationskropp av (r, y) nerifrån och upp på utsidan. Hörn över `crease` grader blir skarpa."""
    q = np.asarray(prof, float); d = norm(np.diff(q, axis=0)); sn = np.stack([d[:, 1], -d[:, 0]], 1)
    rows = []  # (punkt, normal, radindex)
    segs = []; cur = [(q[0], sn[0], 0)]
    for i in range(1, len(q) - 1):
        if np.degrees(np.arccos(np.clip(d[i - 1] @ d[i], -1, 1))) > crease:
            cur.append((q[i], sn[i - 1], i)); segs.append(cur); cur = [(q[i], sn[i], i)]
        else: cur.append((q[i], norm(sn[i - 1] + sn[i]), i))
    cur.append((q[-1], sn[-1], len(q) - 1)); segs.append(cur)
    a = np.linspace(0, TAU, seg + 1); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    cs = np.stack([np.sin(a), np.zeros_like(a), np.cos(a)], 1)
    R, y0, M = 1, 0, None
    for s in segs:
        p = np.array([x[0] for x in s]); n = np.array([x[1] for x in s]); l = L[[x[2] for x in s]]
        P = p[:, None, :1] * cs[None] + p[:, None, 1:] * np.array([0, 1, 0]); N = n[:, None, :1] * cs[None] + n[:, None, 1:] * np.array([0, 1, 0])
        if disp: P = P + cs[None] * disp(np.broadcast_to(a[None], P.shape[:2]), P[..., 1])[..., None]
        T = uvf(P, N, a, l, [x[2] for x in s]) if uvf else np.stack(np.broadcast_arrays(a[None] * p[:, :1].max() / TILE, l[:, None] / TILE), -1)
        if disp:  # normaler ur den bucklade ytan
            e = 1e-3; A = np.broadcast_to(a[None], P.shape[:2]); Y = P[..., 1]
            da = (disp(A + e, Y) - disp(A - e, Y)) / (2 * e) / p[:, :1]; dy = (disp(A, Y + e) - disp(A, Y - e)) / (2 * e)
            tn = np.stack([np.cos(a), np.zeros_like(a), -np.sin(a)], 1)[None]
            N = norm(N - (n[:, None, :1]) * (tn * da[..., None] + np.array([0, 1, 0]) * dy[..., None]))
        P, N = P.reshape(-1, 3), N.reshape(-1, 3)
        if axis is not None:
            o, ax = axis; ax = norm(np.asarray(ax, float)); u = norm(np.cross(ax, [0.31, .9, .2])); v = np.cross(u, ax)
            m = np.stack([u, ax, v]); P = P @ m + o; N = N @ m
        fc = grid_faces(len(p), seg + 1, True)
        if flat:
            P, T = P[fc].reshape(-1, 3), T.reshape(-1, 2)[fc].reshape(-1, 2)
            F_ = norm(np.cross(P[1::3] - P[::3], P[2::3] - P[::3])); ref = N[fc].mean(1); F_ = F_ * np.where((F_ * ref).sum(1) < 0, -1, 1)[:, None]
            N = np.repeat(F_, 3, 0); fc = np.arange(len(P)).reshape(-1, 3)
        g.add(P, N, T.reshape(-1, 2), fc)

def bolt(g, o, ax, r=.0065, h=.005):
    lathe(g, [(r * 1.5, 0), (r * 1.5, .0012), (r, .0012), (r, h * .82), (r * .86, h), (1e-5, h)], 6, 1, axis=(np.asarray(o, float), ax), flat=True)
def rivet(g, o, ax, r=.004):
    lathe(g, [(r, 0), (r * .8, r * .4), (r * .4, r * .6), (1e-5, r * .65)], 7, 80, axis=(np.asarray(o, float), ax))
def weld(g, o, r):
    """Svetsklump: ojämn, lite utdragen droppe."""
    a = rng.random() * TAU; k = r * rng.uniform(.85, 1.15, 5)
    t = np.linspace(0, np.pi, 5); lathe(g, [(max(1e-5, q * np.sin(x)), -q * 1.15 * np.cos(x)) for x, q in zip(t, k)], 7, 90, axis=(np.asarray(o, float), [np.cos(a), .5, np.sin(a)]))

def cyl(r, y0, y1, b=.0015): return [(r - b, y0), (r - .3 * b, y0 + .3 * b), (r, y0 + b), (r, y1 - b), (r - .3 * b, y1 - .3 * b), (r - b, y1)]
at = lambda R, y, a: np.array([R * np.cos(a), y, R * np.sin(a)])

# ---------------------------------------------------------------- korg, stål
# Delar som pulverlackas på vissa stilar får u + COAT (heltal, så att texturen ligger kvar). Läses i basketMaterials.ts.
COAT = 64
def coat(g, start):
    for t in g.t[start:]: t[:, 0] += COAT - np.floor(t[:, 0].min())
S = Geo()
pr, top = B['poleRadius'], B['poleTop']
H, D, Rc, wr, rr = B['rimHeight'], B['cageDepth'], B['cageRadius'], B['cageWireRadius'], B['rimTubeRadius']
fy = H - D
# stolpe med välvd kåpa
rows = [(pr, y) for y in (-.05, .118, .14, .3, .5, fy - .061, fy + .036, fy + .08, .9, 1.2, B['chainTop'] - .017, B['bandTop'] + .006, B['bandTop'] + .02, top - .0205)]
lathe(S, rows, 20)
lathe(S, [(pr + .0022, top - .02), (pr + .0028, top - .019), (pr + .0028, top - .006), (pr + .001, top - .002), (pr * .7, top - .0004), (1e-5, top)], 20, 60)
lathe(S, [(pr, top - .0205), (pr + .0022, top - .02)], 20)
# markhylsa med låsskruv
lathe(S, [(pr + .008, -.05), (pr + .008, .1185), (pr + .0074, .1200), (pr + .006, .1205), (pr, .1205)], 20)
bolt(S, [0, .085, pr + .0078], [0, 0, 1], .008, .007); bolt(S, at(pr + .0078, .085, np.radians(200)), at(1, 0, np.radians(200)), .008, .007)
# korgens rör och trådar
mark = len(S.t)
ring(S, Rc, H - rr, rr, 72, 10)
bend = .034; na = int(B['cageUprights'])
for i in range(na):
    a = (i + .5) / na * TAU
    t = np.linspace(0, np.pi / 2, 5)
    arc = [(Rc - bend + bend * np.cos(x), fy + wr + bend - bend * np.sin(x)) for x in t]
    end = .034 if i % 2 == 0 else .150
    pts = [(Rc, H - rr), (Rc, H - .10)] + arc + [(.23, fy + wr), (end, fy + wr)]
    sweep(S, [at(r, y, a) for r, y in pts], wr, 5, caps=i % 2 == 1)
    weld(S, at(Rc, H - 2 * rr, a), .0058)
    for y in (H - .068, H - .132): weld(S, at(Rc + wr, y - .0025, a + .010), .0036)
for y in (H - .068, H - .132): ring(S, Rc + wr * 1.75, y, wr * .9, 72, 5)
for R, seg in ((Rc - .040, 64), (.225, 48), (.155, 40), (.085, 28)): ring(S, R, fy - wr * .8, wr, seg, 5)
# nav: hylsa, fläns och skruvar
lathe(S, [(pr + .001, fy - .0235), (.054, fy - .0235), (.0555, fy - .022), (.0555, fy - .0185), (.054, fy - .017), (pr + .0075, fy - .017)], 28)
lathe(S, [(pr + .0062, fy - .06), *cyl(pr + .0075, fy - .06, fy + .034), (pr, fy + .034)], 20)
for k in range(3): bolt(S, at(pr + .0072, fy - .042, k * TAU / 3 + np.pi / 2), at(1, 0, k * TAU / 3 + np.pi / 2), .0062, .006)
ring(S, pr + .0085, fy - .0155, .0032, 20, 5)
coat(S, mark)
# kedjehållare: två ringar, ekrar och krage
ct, hr = B['chainTop'], .0028; hy = ct - hr
mark = len(S.t)
ring(S, B['outerTopRadius'], hy, hr, 72, 6); ring(S, B['innerTopRadius'], hy, hr, 48, 6)
lathe(S, [(pr, ct - .016), *cyl(pr + .0075, ct - .016, B['bandTop'] + .004), (pr, B['bandTop'] + .004)], 20)
for k in range(3): bolt(S, at(pr + .0072, ct + .045, k * TAU / 3 + np.pi / 2), at(1, 0, k * TAU / 3 + np.pi / 2), .0062, .006)
Rb = B['bandRadius']
for k in range(9):
    a = np.radians(5 + 40 * k); y = hy + hr + .0045
    sweep(S, [at(pr + .004, y, a), at(.16, y, a), at(Rb - .003, y, a)], .0048, 6)
    for R in (B['outerTopRadius'], B['innerTopRadius']): weld(S, at(R, hy + hr * .8, a), .0055)
    a += np.radians(20); y = B['bandTop'] - .010
    sweep(S, [at(pr + .004, y, a), at(.16, y, a), at(Rb - .003, y, a)], .0040, 6)
    weld(S, at(Rb - .005, y, a), .006)
coat(S, mark)
# kedjekrokar: böjd tråd svetsad över ringen, en per slinga
for cnt, R, o in ((int(B['outerStrands']), B['outerTopRadius'], 0), (int(B['innerStrands']), B['innerTopRadius'], .25)):
    for k in range(cnt):
        a = (k + o) / cnt * TAU; e = .0052
        for sg in (-1, 1):
            w = a + sg * .0062 / R
            sweep(S, [at(R - .0045, hy + .0040, w), at(R + .0015, hy + e, w), at(R + .0052, hy + .0005, w), at(R + .0040, hy - .0062, w - sg * .0022 / R), at(R + .0005, hy - .0092, a)], .0017, 5)
        weld(S, at(R - .003, hy + .0042, a), .0040)
S.done()

# ---------------------------------------------------------------- band och skylt, lack
Pn = Geo()
b0, b1 = B['bandBottom'], B['bandTop']; h = .0032; sh = .0008
hem = lambda y, t0, t1: [(Rb - h * .2 + h * np.cos(x), y + h * np.sin(x)) for x in np.radians(np.linspace(t0, t1, 5))]
prof = hem(b0 + h, -180, 0) + [(Rb + sh, b0 + 3 * h)] + [(Rb + sh, y) for y in np.linspace(b0 + .022, b1 - .022, 5)] + [(Rb + sh, b1 - 3 * h)] + hem(b1 - h, 0, 180)
nout = len(prof)
prof += [(Rb - sh, b1 - 3 * h)] + [(Rb - sh, y) for y in np.linspace(b1 - .022, b0 + .022, 5)] + [(Rb - sh, b0 + 3 * h), prof[0]]
def dents(a, y):
    m = np.sin(np.pi * np.clip((y - b0) / (b1 - b0), 0, 1)) ** .7
    d = .0009 * np.sin(3 * a + 1) + .0006 * np.sin(7 * a + y * 30) + .0004 * np.sin(13 * a + 2)
    for c, w, k in ((.62, .15, .0022), (-.9, .19, .0020), (2.1, .15, .0018), (3.9, .17, .0024)):
        x = (a - c + np.pi) % TAU - np.pi; d = d - k * np.exp(-(x / w) ** 2 - ((y - 1.385 - .01 * np.sin(c * 9)) / .030) ** 2)
    return d * m
def band_uv(P, N, a, l, idx):
    y = np.clip((P[..., 1] - b0) / (b1 - b0), 0, 1); u = np.broadcast_to((a / TAU + .5)[None], y.shape)
    out = np.array([i < nout - 2 for i in idx])[:, None]
    return np.stack([u, np.where(out, 1 - (190 - 188 * y) / 512, 1 - (286 - 92 * y) / 512)], -1)
lathe(Pn, prof, 96, 100, uvf=band_uv, disp=dents)
# skarv med nitar baktill, nummerskylt framtill
for y in (b0 + .022, b0 + .05, b0 + .078): 
    for da in (-.012, .012): rivet(Pn, [Rb * np.sin(np.pi + da), y, Rb * np.cos(np.pi + da) - .0015], [0, 0, -1])
for g_ in range(len(Pn.t) - 6, len(Pn.t)): Pn.t[g_] = Pn.t[g_] * .02 + [.5, .3]
W2, y0, y1, Rp = .057 / Rb, b0 + .007, b1 - .007, Rb + .0052
aa = np.linspace(-W2, W2, 9); c = .10  # hörnfas
def plate_row(y, a, R): return np.stack([R * np.sin(a), np.full(len(a), y), R * np.cos(a)], 1)
inset = [(y0, .93), (y0 + .003, .985), (y0 + .006, 1), (y1 - .006, 1), (y1 - .003, .985), (y1, .93)]
front = np.concatenate([plate_row(y, aa * k, Rp) for y, k in inset]); fn = norm(front * [1, 0, 1])
uv = np.stack([(front_a := np.concatenate([aa * k for _, k in inset])) / W2 * .5 + .5, (front[:, 1] - y0) / (y1 - y0)], 1)
Pn.add(front, fn, np.stack([(2 + uv[:, 0] * 296) / 2048, (2 + uv[:, 1] * 220) / 512], 1), grid_faces(6, 9, True)[:, ::-1])
edge = [r * 9 for r in range(6)] + list(range(46, 54)) + [r * 9 + 8 for r in range(4, -1, -1)] + list(range(7, -1, -1))
o = front[edge]; i_ = o - norm(o * [1, 0, 1]) * .0045; cen = np.array([0, (y0 + y1) / 2, Rp])
en = norm((o - cen) * [1, 1, .1]); m = len(o)
Pn.add(np.concatenate([o, i_]), np.tile(en, (2, 1)), np.tile([[.2, .3]], (2 * m, 1)) * [.02, 1] + [.004, .1], grid_faces(2, m, True)[:, ::-1])
for sx in (-1, 1):
    a = sx * W2 * .90
    for y in (y0 + .010, y1 - .010):
        rivet(Pn, [Rp * np.sin(a), y, Rp * np.cos(a)], [np.sin(a), 0, np.cos(a)], .0032); Pn.t[-1] = Pn.t[-1] * .001 + [.02, .22]
Pn.done()

# ---------------------------------------------------------------- kedjelänk
def link(seg, sides, fat, bump):
    g = Geo(); w = B['linkWireRadius']; hw = .0068; hl = B['linkPitch'] / 2 + w; k = seg // 2
    pts, rad = [], []
    for s in (0, 1):
        for x in np.linspace(0, np.pi, k):
            c, z = np.cos(x), np.sin(x); sg = 1 - 2 * s
            pts.append([sg * hw * c, sg * (hl - hw + hw * z), 0]); rad.append(w * fat)
    if bump:  # svetsvulst mitt på ena raka sidan
        i = k; mid = (np.array(pts[k - 1]) + pts[k]) / 2; e = np.array([0, .0034, 0])
        pts[i:i] = [mid + e, mid, mid - e]; rad[i:i] = [w, w * 1.16, w]
    sweep(g, pts, rad, sides, True, up=[0, 0, 1]); return g.done()
LN, LF = link(10, 5, 1.04, True), link(8, 3, 1.24, False)
def link_ao(g):  # mörkare på insidan och i ändarna där länkarna skaver
    inner = np.clip(-(norm(g.p * [1, 1, 0]) * g.n).sum(1), 0, 1); end = np.clip(np.abs(g.p[:, 1]) / .0137, 0, 1) ** 4
    return np.repeat((1 - .55 * inner - .15 * end * inner)[:, None], 3, 1)
R0 = Geo(); ring(R0, B['chainBottomRadius'], 0, .0028, 36, 6)
for cnt, o in ((int(B['outerStrands']), 0), (int(B['innerStrands']), .25)):  # S-krokar kring samlingsringen
    for k in range(cnt):
        a = (k + o) / cnt * TAU + .02; R = B['chainBottomRadius']; tilt = rng.normal(0, .3); h = np.linspace(.4, 5.6, 8)
        sweep(R0, [at(R + .0052 * np.cos(x), .0062 * np.sin(x) + .001, a + tilt * .03 * np.sin(x)) for x in h], .0016, 4)
R0.done()

# statiska kedjor för AO, skugga och provbilder
def strands():
    for cnt, rt in ((int(B['outerStrands']), B['outerTopRadius']), (int(B['innerStrands']), B['innerTopRadius'])):
        for k in range(cnt):
            a = (k + (0 if cnt == int(B['outerStrands']) else .25)) / cnt * TAU; t = np.linspace(0, 1, 200); A = np.array([rt, B['chainTop']]); E = np.array([B['chainBottomRadius'], B['chainBottomY']])
            L = np.linalg.norm(A - E) * B['chainSlack']; best = None
            for sag in np.linspace(0, .3, 61):
                q = A + (E - A) * t[:, None]; q[:, 1] -= sag * 4 * t * (1 - t); q[:, 0] -= sag * .5 * t * (1 - t)
                l = np.linalg.norm(np.diff(q, axis=0), axis=1).sum()
                if l >= L: break
            n = int(round(L / B['linkPitch'])); n += 1 - n % 2
            l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))]); u = np.linspace(0, l[-1], n + 1)
            yield a, np.stack([np.interp(u, l, q[:, 0]), np.interp(u, l, q[:, 1])], 1)
CH = Geo()
for a, q in strands():
    for j in range(len(q) - 1):
        p0, p1 = at(q[j][0], q[j][1], a), at(q[j + 1][0], q[j + 1][1], a); y = norm(p0 - p1); tan = np.array([-np.sin(a), 0, np.cos(a)]); x = np.cross(y, tan)
        ph = (j % 2) * np.pi / 2 + rng.normal(0, .15) + .5 * np.sin(j / len(q) * np.pi) * np.sin(a * 5)
        x, z = x * np.cos(ph) + tan * np.sin(ph), tan * np.cos(ph) - x * np.sin(ph); m = np.stack([x, y, z])
        CH.add(LN.p @ m + (p0 + p1) / 2, LN.n @ m, LN.t, LN.f)
CH.done()

# ---------------------------------------------------------------- bakad AO till vertexfärg
def bake_ao(g, bvh, rays=72, dist=.22):
    i = np.arange(rays) + .5; ph = np.arccos(1 - i / rays); th = np.pi * (1 + 5 ** .5) * i
    d = np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], 1)
    out = np.empty(len(g.p)); cache = {}
    for k, (p, n) in enumerate(zip(g.p, g.n)):
        key = tuple(np.round(np.concatenate([p, n]), 4))
        if key in cache: out[k] = cache[key]; continue
        u = norm(np.cross(n, [.3, .5, .81])); v = np.cross(n, u); w = d @ np.stack([u, v, n]); c0 = d[:, 2]; o = p + n * .0008; s = 0
        for j in range(rays):
            h_ = bvh.ray_cast(o, w[j], dist)
            s += c0[j] * (1 if h_[0] is None else (h_[3] / dist) ** .8 * .85)
        out[k] = cache[key] = s / c0.sum()
    return out
gp = np.array([[-3, 0, -3], [3, 0, -3], [3, 0, 3], [-3, 0, 3]], float)
allp = np.concatenate([S.p, Pn.p, gp]); allf = np.concatenate([S.f, Pn.f + len(S.p), np.array([[0, 2, 1], [0, 3, 2]]) + len(S.p) + len(Pn.p)])
bvh = BVHTree.FromPolygons(allp.tolist(), allf.tolist())
def col(g):
    a = np.clip(bake_ao(g, bvh), .12, 1) ** 1.15; c = np.repeat(a[:, None], 3, 1)
    soil = np.clip(1 - g.p[:, 1] / .13, 0, 1)[:, None] ** 1.6  # jordstänk nertill
    return c * (1 - soil * np.array([.45, .55, .68]))
cS, cP = col(S), col(Pn)

# ---------------------------------------------------------------- disc
r = .106; plate = .002
topc = [(.0, .0207), (.02, .02055), (.04, .0201), (.06, .0193), (.075, .0184), (.086, .01755), (.093, .01670), (.0972, .01575), (.1005, .01440), (.1030, .01255), (.1048, .01025), (.1057, .0082), (r, .0066), (.1058, .0047), (.1050, .0028), (.1036, .0012), (.1018, .0003), (.1000, 0)]
low = [(.0962, 0), (.0950, .0003), (.0942, .0011), (.0939, .0023), (.0936, .0115), (.0929, .0134), (.0912, .01465), (.086, .01535), (.070, .0166), (.045, .0179), (.022, .0186), (0, .0187)]
closed = np.array(low[::-1] + topc[::-1]); closed = np.vstack([closed, closed[:1]])
x0, y0_, x1, y1_ = closed[:-1, 0], closed[:-1, 1], closed[1:, 0], closed[1:, 1]; cr = x0 * y1_ - x1 * y0_
V = np.pi / 3 * ((x0 + x1) * cr).sum(); com = np.pi / 12 * (cr * (x0 * (y0_ * 2 + y1_) + x1 * (y0_ + 2 * y1_))).sum() / V
print('disc volym cm3', V * 1e6, 'tyngdpunkt över ringplanet', com)
DG = Geo()
def disc_uv(side):
    def f(P, N, a, l, idx):
        u, v = P[..., 0] / .216 + .5, .5 - P[..., 2] / .216
        return np.stack([u * .5 + (.5 if side else 0), v], -1)
    return f
shift = lambda q: [(max(1e-5, x), y - com) for x, y in q]
lathe(DG, shift(topc[::-1]), 72, 100, uvf=disc_uv(0)); lathe(DG, shift(low[::-1] + [topc[-1]]), 72, 100, uvf=disc_uv(1))
DG.done()

# ---------------------------------------------------------------- skugga på marken (solriktning enligt DESIGN.md)
def shadow(path, N=1024, x0=-1.5, z0=-1.3, size=2.0):
    ss = 2; M = N * ss; acc = np.ones((N, N)); sx, sz = .45 / .62, .35 / .62
    P = np.concatenate([S.p, Pn.p, CH.p]); F = np.concatenate([S.f, Pn.f + len(S.p), CH.f + len(S.p) + len(Pn.p)])
    q = np.stack([(P[:, 0] - P[:, 1] * sx - x0) / size, (P[:, 2] - P[:, 1] * sz - z0) / size], 1) * M
    y = P[F][:, :, 1].mean(1); edges = [-1, .15, .4, .6, .7, .85, 1., 1.15, 1.3, 1.6]
    for lo, hi in zip(edges, edges[1:]):
        im = Image.new('L', (M, M), 0); d = ImageDraw.Draw(im)
        for t in F[(y >= lo) & (y < hi)]: d.polygon([tuple(q[k]) for k in t], fill=255)
        s = max(.0015, .0046 * max(0, (lo + hi) / 2) / .755 * .75) / size * M
        acc *= 1 - np.asarray(im.filter(ImageFilter.GaussianBlur(s)).resize((N, N), Image.BOX), float) / 255
    sun = 1 - acc
    yy, xx = np.mgrid[0:N, 0:N]; R = np.hypot(xx / N * size + x0, yy / N * size + z0)
    amb = .55 * np.exp(-((R / .06) ** 2)) + .25 * np.exp(-((R / .15) ** 2)) + .13 / (1 + np.exp((R - .33) / .06))
    a = 1 - (1 - .62 * sun) * (1 - np.clip(amb, 0, .8))
    b = 24; e = np.minimum.reduce([xx, yy, N - 1 - xx, N - 1 - yy]) / b; a *= np.clip(e, 0, 1)
    Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).convert('RGB').save(path, quality=82)
os.makedirs(f'{ROOT}/public/textures/basket', exist_ok=True)
shadow(f'{ROOT}/public/textures/basket/shadow.webp')

# ---------------------------------------------------------------- till Blender och GLB
tex = f'{WORK}/tex'; os.makedirs(tex, exist_ok=True); textures.steel(tex); textures.paint(tex); textures.disc(tex)
stamps.atlas(f'{ROOT}/public/textures/basket/stamps.webp')
bpy.ops.wm.read_factory_settings(use_empty=True)
def material(name, color=None, orm=None, rgb=(1, 1, 1), rough=.4, metal=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Color'; mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1; mix.inputs[6].default_value = (*rgb, 1); nt.links.new(ca.outputs[0], mix.inputs[7]); nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    if color:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(color); nt.links.new(t.outputs[0], mix.inputs[6])
        o = nt.nodes.new('ShaderNodeTexImage'); o.image = bpy.data.images.load(orm); o.image.colorspace_settings.name = 'Non-Color'
        s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(o.outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs['Roughness']); nt.links.new(s.outputs[2], b.inputs['Metallic'])
    return m
yz = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
def mesh(name, g, mat, c=None, uv=True):
    f = g.f; area = np.linalg.norm(np.cross(g.p[f[:, 1]] - g.p[f[:, 0]], g.p[f[:, 2]] - g.p[f[:, 0]]), axis=1); f = f[area > 1e-12]
    fn = np.cross(g.p[f[:, 1]] - g.p[f[:, 0]], g.p[f[:, 2]] - g.p[f[:, 0]]); bad = (fn * g.n[f].mean(1)).sum(1) < 0
    f = f.copy(); f[bad] = f[bad][:, ::-1]
    me = bpy.data.meshes.new(name); me.from_pydata(yz(g.p).tolist(), [], f.tolist())
    if uv:
        l = me.uv_layers.new(name='UVMap'); idx = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', idx); l.data.foreach_set('uv', g.t[idx].ravel())
    if c is not None:
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).ravel()); me.color_attributes.active_color = ca
    me.shade_smooth(); me.normals_split_custom_set_from_vertices(yz(g.n).tolist())
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); me.materials.append(mat); print(name, len(f), 'trianglar', len(g.p), 'hörn'); return ob
steel = material('steel', f'{tex}/steel_color.png', f'{tex}/steel_orm.png'); paint = material('paint', f'{tex}/paint_color.png', f'{tex}/paint_orm.png')
zinc = material('zinc', rgb=(.66, .67, .69), rough=.3)
obs = [mesh('basket_steel', S, steel, cS), mesh('basket_paint', Pn, paint, cP), mesh('link_near', LN, zinc, link_ao(LN), False), mesh('link_far', LF, zinc, link_ao(LF), False), mesh('chain_ring', R0, zinc, np.ones_like(R0.p) * .8, False)]
def export(objs, path, **k):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=86, export_animations=False, export_apply=True, **k)
export(obs, f'{ROOT}/public/models/basket.glb')
plastic = material('plastic', rgb=(.8, .8, .8), rough=.35, metal=0)
dob = mesh('disc', DG, plastic); export([dob], f'{ROOT}/public/models/disc.glb')
Image.open(f'{tex}/disc_mask.png').save(f'{ROOT}/public/textures/basket/disc.webp', quality=88)

if '--render' in sys.argv:
    for o in obs[2:4]: o.hide_render = True
    obs[4].location = (0, 0, B['chainBottomY'] + .0028)
    chain = mesh('chain', CH, zinc, np.ones_like(CH.p), False); dob.location = (.6, -.6, .75)
    dob.rotation_euler = (.9, .2, 0)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = True; sc.render.threads_mode = 'FIXED'; sc.render.threads = 3
    sc.render.resolution_x, sc.render.resolution_y = 900, 1100
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = w.node_tree.nodes['Background']
    gr = w.node_tree.nodes.new('ShaderNodeTexGradient'); tc = w.node_tree.nodes.new('ShaderNodeTexCoord'); ramp = w.node_tree.nodes.new('ShaderNodeValToRGB'); mp = w.node_tree.nodes.new('ShaderNodeMapping')
    mp.inputs['Rotation'].default_value = (0, np.pi / 2, 0); mp.inputs['Location'].default_value = (.5, 0, 0); mp.inputs['Scale'].default_value = (.5, .5, .5)
    L = w.node_tree.links; L.new(tc.outputs['Generated'], mp.inputs[0]); L.new(mp.outputs[0], gr.inputs[0]); L.new(gr.outputs[0], ramp.inputs[0]); L.new(ramp.outputs[0], bg.inputs[0])
    e = ramp.color_ramp.elements; e[0].color = (.06, .09, .04, 1); e[0].position = .46; e[1].color = (.45, .62, .95, 1); e[1].position = .56
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.data.angle = .02; sun.data.color = (1, .92, .8); bpy.context.collection.objects.link(sun)
    from mathutils import Vector
    sun.rotation_euler = Vector((.45, -.35, .62)).to_track_quat('Z', 'Y').to_euler()
    bpy.ops.mesh.primitive_plane_add(size=30); gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (.09, .14, .04, 1); bpy.context.object.data.materials.append(gm)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); bpy.context.collection.objects.link(cam); sc.camera = cam; sc.view_settings.view_transform = 'AgX'
    for n, loc, tgt, f in (('blender_1', (.55, -1.25, 1.55), (0, 0, 1.08), 40), ('blender_2', (-1.2, -2.6, 1.6), (0, 0, .8), 48)):
        cam.location = loc; cam.rotation_euler = (Vector(tgt) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler(); cam.data.lens = f
        sc.render.filepath = f'{WORK}/{n}.png'; bpy.ops.render.render(write_still=True)
