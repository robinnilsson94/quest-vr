"""Bygger den flyttbara korgen: public/models/basket-portable.glb (bara geometri, materialen delas med basket.glb)
och dess skuggor för vardagsrummet, Skogsparken och Vinterkväll. Skärgårdens skugga ritas av spelet.

  <python med bpy, pillow, scipy> tools/basket/build_portable.py <vinterns layout.json>

Måtten läses ur src/physics/basketDimensions.ts och basketShapes.ts. layout.json: se tools/world-winter/README.md.
"""
import sys, os, re, json
import numpy as np
import bpy
from mathutils.bvhtree import BVHTree
from PIL import Image, ImageDraw, ImageFilter
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.abspath(f'{HERE}/../..')
sys.path.insert(0, HERE)
from geo import *

B = {}
for f in ('basketDimensions', 'basketShapes'):
    B |= {k: float(v) for k, v in re.findall(r'^\s*(\w+):\s*([\d.]+),', open(f'{ROOT}/src/physics/{f}.ts').read(), re.M)}
pr, top, H, Rc, Rb = B['poleRadius'], B['poleTop'], B['rimHeight'], B['cageRadius'], B['bandRadius']
wr, rr, Ru = B['cageWireRadius'], B['rimTubeRadius'], B['uprightRadius']
b0, b1, ct = B['bandBottom'], B['bandTop'], B['chainTop']
fy = H - B['cageDepth'] - .0105  # ekrarnas mitt; ringarna ovanpå ligger då i höjd med fysikens botten
outer, inner = int(B['outerStrands']), int(B['innerStrands'])
STRANDS = [(k / outer * TAU, B['outerTopRadius']) for k in range(outer)] + [((k + .25) / inner * TAU, B['innerTopRadius']) for k in range(inner)]

def fillet(P, r, n=5):
    """Rundar hörnen i en bruten linje, som en bockad stång."""
    P = [np.asarray(p, float) for p in P]; out = [P[0]]
    for a, p, c in zip(P, P[1:], P[2:]):
        u, v = norm(a - p), norm(c - p); h = np.arccos(np.clip(u @ v, -1, 1)) / 2; d = r / np.tan(h)
        m = p + norm(u + v) * r / np.sin(h); A, C = p + u * d - m, p + v * d - m; w = np.pi - 2 * h
        out += [m + (A * np.sin((1 - t) * w) + C * np.sin(t * w)) / np.sin(w) for t in np.linspace(0, 1, n)]
    return np.array(out + [P[-1]])

# ---------------------------------------------------------------- stål
S = Geo(); hubTop = b1 - .003
lathe(S, [(pr, y) for y in (.004, B['footHeight'] - .004, .3, .5, fy - .03, H - .14, .9, 1.2, b0, hubTop)], 24)
lathe(S, [(pr, hubTop), (pr + .0008, hubTop + .0004), (pr + .0010, top - .0025), (pr, top - .0008), (pr * .8, top), (1e-5, top)], 24, 60)  # ändlock
# fot: ring, fyra ben, fyra snedstag och hylsa
Rf, fr, fh = B['footRadius'], B['footTubeRadius'], B['footHeight']; sl = pr + .0034
ring(S, Rf, fr, fr, 64, 8)
lathe(S, cyl(sl, .001, fh), 24)
for k in range(4):
    a = (k + .5) / 4 * TAU
    sweep(S, [at(sl - .002, .021, a), at(Rf * .5, .017, a), at(Rf, fr + .004, a)], .0055, 8, caps=False)
    sweep(S, [at(sl - .002, fh - .014, a), at(Rf * .5, (fh - .014) * .5 + .008, a), at(Rf - .012, .021, a)], .0043, 7, caps=False)
    weld(S, at(sl, .021, a), .0072); weld(S, at(sl, fh - .014, a), .0060); weld(S, at(Rf - .010, .019, a), .0062); weld(S, at(Rf - .002, .015, a), .0068)
for a in (0, np.pi): bolt(S, at(sl - .0003, fh * .58, a), at(1, 0, a), .0072, .0065)
# bur: tolv spröt som hakar över kantringen och bockas in till navet
ring(S, Rc, H - rr, rr, 72, 10)
yr, nu, hk = H - rr, int(B['cageUprights']), rr + wr
for i in range(nu):
    a = (i + B['uprightPhase']) / nu * TAU
    hook = [(Rc - hk, yr - .024)] + [(Rc - hk * np.cos(x), yr + hk * np.sin(x)) for x in np.linspace(0, np.pi, 7)]
    foot = fillet([[Ru, fy + .05, 0], [Ru, fy, 0], [Ru - .05, fy, 0]], .013, 5)[1:-1]
    pts = hook + [(Ru, H - .10)] + [(p[0], p[1]) for p in foot] + [(.2, fy), (pr + .006, fy)]
    sweep(S, [at(q, y, a) for q, y in pts], wr, 8)
    weld(S, at(Rc, yr - rr * .9, a + .016), .0042); weld(S, at(Rc, yr - rr * .9, a - .016), .0042)
    weld(S, at(pr + .008, fy, a), .0070)
rs = .0045
ring(S, Ru - wr - rs * .9, B['middleRingY'], rs, 72, 7)
for R, seg in ((Ru * .815, 64), (Ru * .46, 44)): ring(S, R, fy + wr + rs * .9, rs, seg, 7)
lathe(S, cyl(sl, fy - .010, fy + .088), 24)
for k in range(4): bolt(S, at(sl - .0003, fy + .066, (k + .5) / 4 * TAU), at(1, 0, (k + .5) / 4 * TAU), .0062, .0055)
# krage som kedjorna fäster i
yb = B['chainBottomY']; lathe(S, cyl(sl, yb - .016, yb + .056), 24)
# kedjehållare i lack: nav, tolv bockade armar som svetsas mot bandets insida, två ringar
mark = len(S.t)
lathe(S, [(pr, b0 + .008), *cyl(pr + .0030, b0 + .008, hubTop), (pr, hubTop)], 24)
for i in range(12):
    a = (i + .5) / 12 * TAU; R = Rb - .0092
    pts = fillet([[pr, b1 - .034, 0], [R - .008, b1 - .010, 0], [R, b1 - .022, 0], [R, b0 + .040, 0], [R - .014, b0 + .034, 0], [pr, b0 + .034, 0]], .0062, 4)
    sweep(S, [at(p[0], p[1], a) for p in pts], .0045, 7, caps=False)
    for y in np.linspace(b0 + .046, b1 - .030, 3): weld(S, at(Rb - .0078, y, a + rng.choice([-1, 1]) * .014), .0034)
    weld(S, at(pr + .003, b1 - .034, a), .0056); weld(S, at(pr + .003, b0 + .034, a), .0056)
hy = b0 + .028
for R, seg in ((B['outerTopRadius'], 72), (B['innerTopRadius'], 48)): ring(S, R, hy, .0032, seg, 7)
coat(S, mark)
for k in range(3): bolt(S, at(pr + .0028, b1 - .016, k * TAU / 3 + np.pi / 2), at(1, 0, k * TAU / 3 + np.pi / 2), .0058, .005)
# S-krokar mellan hållarens ringar och översta länken
lo = ct - .0015
for a, R in STRANDS:
    s = [(-.0060, hy - .006), (-.0056, hy + .0025), (0, hy + .0055), (.0056, hy + .0025), (.0058, hy - .006), (.0010, (hy + lo) / 2 + .002), (-.0052, lo + .010), (-.0050, lo + .0030), (0, lo - .0005), (.0052, lo + .0035), (.0062, lo + .012)]
    tw = rng.normal(0, .35)  # krokarna vrider sig lite olika
    sweep(S, [at(R + x * np.cos(tw), y, a + x * np.sin(tw) / R) for x, y in s], .0019, 5)
S.done()

# ---------------------------------------------------------------- band: slät plåt med rundade kanter
P = Geo(); h = .0016
lip = lambda y, t0, t1: [(Rb + h * np.cos(x), y + h * np.sin(x)) for x in np.radians(np.linspace(t0, t1, 5))]
prof = lip(b0 + h, -180, 0) + [(Rb + h, y) for y in (b0 + .02, b1 - .02)] + lip(b1 - h, 0, 180) + [(Rb - h, y) for y in (b1 - .02, b0 + .02)] + [(Rb - h, b0 + h)]
nout = 12
def band_uv(P_, N, a, l, idx):
    y = np.clip((P_[..., 1] - b0) / (b1 - b0), 0, 1); u = np.broadcast_to((a / TAU + .5)[None], y.shape)
    out = np.array([i < nout for i in idx])[:, None]
    return np.stack([u, np.where(out, 1 - (190 - 188 * y) / 512, 1 - (286 - 92 * y) / 512)], -1)
lathe(P, prof, 84, 100, uvf=band_uv); P.done() 

# ---------------------------------------------------------------- kedja: grövre länk och öglor runt kragen
def link(seg, sides, fat, bump):
    g = Geo(); w, hw = .0027, .0086; hl = B['linkPitch'] / 2 + w; k = seg // 2; pts, rad = [], []
    for s in (0, 1):
        for x in np.linspace(0, np.pi, k):
            sg = 1 - 2 * s; pts.append([sg * hw * np.cos(x), sg * (hl - hw + hw * np.sin(x)), 0]); rad.append(w * fat)
    if bump:
        mid = (np.array(pts[k - 1]) + pts[k]) / 2; e = np.array([0, .0036, 0]); pts[k:k] = [mid + e, mid, mid - e]; rad[k:k] = [w, w * 1.13, w]
    sweep(g, pts, rad, sides, True, up=[0, 0, 1]); return g.done()
LN, LF = link(10, 5, 1.04, True), link(8, 3, 1.24, False)
def link_ao(g):
    inn = np.clip(-(norm(g.p * [1, 1, 0]) * g.n).sum(1), 0, 1); end = np.clip(np.abs(g.p[:, 1]) / .0137, 0, 1) ** 4
    return np.repeat((1 - .55 * inn - .15 * end * inn)[:, None], 3, 1)
R0 = Geo(); Re = B['chainBottomRadius'] + .0018
for a, _ in STRANDS:
    sweep(R0, [at(sl - .002, .0045, a), at(Re - .004, .0042, a), at(Re, 0, a), at(Re - .004, -.0042, a), at(sl - .002, -.0045, a)], .0018, 4, caps=False)
R0.done()

# hängande kedjor för AO och skugga
CH = Geo()
for a, rt in STRANDS:
    A, E = np.array([rt, ct]), np.array([B['chainBottomRadius'], yb]); L = np.linalg.norm(A - E) * B['chainSlack']; t = np.linspace(0, 1, 160)
    for sag in np.linspace(0, .5, 101):
        q = A + (E - A) * t[:, None]; q[:, 1] -= sag * 4 * t * (1 - t) * .5; q[:, 0] += sag * .7 * 4 * t * (1 - t) * rt / .275 * .5
        l = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
        if l[-1] >= L: break
    n = int(round(L / B['linkPitch'])); n += 1 - n % 2; u = np.linspace(0, l[-1], n + 1); q = np.stack([np.interp(u, l, q[:, 0]), np.interp(u, l, q[:, 1])], 1)
    for j in range(n):
        p0, p1 = at(*q[j], a), at(*q[j + 1], a); y = norm(p0 - p1); tan = np.array([-np.sin(a), 0, np.cos(a)]); x = np.cross(y, tan); ph = (j % 2) * np.pi / 2 + rng.normal(0, .2)
        x, z = x * np.cos(ph) + tan * np.sin(ph), tan * np.cos(ph) - x * np.sin(ph); m = np.stack([x, y, z])
        CH.add(LF.p @ m + (p0 + p1) / 2, LF.n @ m, LF.t, LF.f)
CH.done()

# ---------------------------------------------------------------- AO i vertexfärg
gp = np.array([[-3, 0, -3], [3, 0, -3], [3, 0, 3], [-3, 0, 3]], float)
bvh = BVHTree.FromPolygons(np.concatenate([S.p, P.p, gp]).tolist(), np.concatenate([S.f, P.f + len(S.p), np.array([[0, 2, 1], [0, 3, 2]]) + len(S.p) + len(P.p)]).tolist())
def col(g):
    c = np.repeat((np.clip(bake_ao(g, bvh), .12, 1) ** 1.15)[:, None], 3, 1)
    return c * (1 - np.clip(1 - g.p[:, 1] / .05, 0, 1)[:, None] ** 1.6 * np.array([.20, .26, .32]))  # lite jord på fotringen

# ---------------------------------------------------------------- skuggor på marken
V = np.concatenate([S.p, P.p, CH.p]); F = np.concatenate([S.f, P.f + len(S.p), CH.f + len(S.p) + len(P.p)]); V = V * [1, 1, 1]; V[:, 1] = np.maximum(V[:, 1], 0)
def cast(project, rect, N, blur):
    """Skuggan i rutan (x0, z0, sida), mjukare ju högre upp delen sitter. `blur(y)` är radien i meter."""
    x0, z0, size = rect; M = N * 2; acc = np.ones((N, N)); q = (project(V) - [x0, z0]) / size * M; y = V[F][:, :, 1].mean(1)
    edges = [-1, .05, .15, .4, .6, .7, .85, 1., 1.15, 1.3, 1.6]
    for a, b in zip(edges, edges[1:]):
        im = Image.new('L', (M, M), 0); d = ImageDraw.Draw(im)
        for t in F[(y >= a) & (y < b)]: d.polygon([tuple(q[k]) for k in t], fill=255)
        acc *= 1 - np.asarray(im.filter(ImageFilter.GaussianBlur(max(.5, blur(max(0, (a + b) / 2)) / size * M))).resize((N, N), Image.BOX), float) / 255
    return 1 - acc
def save(a, path, q):
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).convert('RGB').save(f'{ROOT}/public/textures/{path}', quality=q, method=6); print(path, os.path.getsize(f'{ROOT}/public/textures/{path}') // 1024, 'kB')
def sun(d): return lambda p: np.stack([p[:, 0] - p[:, 1] * d[0] / d[1], p[:, 2] - p[:, 1] * d[2] / d[1]], 1)
N, box = 1024, (-1.5, -1.3, 2.0)
s = cast(sun((.45, .62, .35)), box, N, lambda y: max(.0015, .0045 * y))
yy, xx = np.mgrid[0:N, 0:N] / N * box[2]; R = np.hypot(xx + box[0], yy + box[1])
amb = .55 * np.exp(-((R / .06) ** 2)) + .20 * np.exp(-((R / .15) ** 2)) + .13 / (1 + np.exp((R - .33) / .06)) + .5 * np.exp(-(((R - Rf) / .013) ** 2))
a = 1 - (1 - .62 * s) * (1 - np.clip(amb, 0, .8)); e = np.minimum.reduce([xx, yy, box[2] - xx, box[2] - yy]) / .047
save(a * np.clip(e, 0, 1), 'basket/shadow-portable.webp', 82)
SUN = [float(v) for v in re.search(r'SUN_DIRECTION = \[(.*?)\]', open(f'{ROOT}/src/world/layout.ts').read())[1].split(',')]
save(1 - .95 * cast(sun(SUN), (-2.1, -2.0, 3.2), 512, lambda y: max(.003, .0063 * y)), 'world-basket-shadow-portable.webp', 88)
L = json.load(open(sys.argv[1])); q = L['shadow']; lp = np.array(L['lamps'][0]['pos']); acc = 0
for k in range(6):  # lampan har en utsträckning
    p0 = lp + [np.cos(k * 2.4) * .055 * np.sqrt((k + .5) / 6), .07 * np.sin(k * 1.7), np.sin(k * 2.4) * .055 * np.sqrt((k + .5) / 6)]
    def lamp(p):
        t = (p0[1] / (p0[1] - p[:, 1]))[:, None]; return (p0 + (p - p0) * t)[:, [0, 2]]
    acc = acc + cast(lamp, (q['x'] - q['half'], q['z'] - q['half'], 2 * q['half']), 768, lambda y: .003) / 6
save(1 - .95 * acc, 'winter-basket-shadow-portable.webp', 92)

# ---------------------------------------------------------------- GLB utan texturer
bpy.ops.wm.read_factory_settings(use_empty=True)
m = material('delat')
export([mesh('basket_steel', S, m, col(S)), mesh('basket_paint', P, m, col(P)), mesh('link_near', LN, m, link_ao(LN), False), mesh('link_far', LF, m, link_ao(LF), False), mesh('chain_ring', R0, m, np.ones_like(R0.p) * .8, False)], f'{ROOT}/public/models/basket-portable.glb')
