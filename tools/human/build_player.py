"""Bygger public/models/player.glb: kropp, kläder, keps, glasögon, skägg, skelett och animationer."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from PIL import Image
from scipy.ndimage import distance_transform_edt, gaussian_filter
import mh, rig, shape, view, anim, skintex

WORK = os.environ.get('WORK', '/tmp/h/work'); os.makedirs(WORK, exist_ok=True)
OUT = os.path.join(HERE, '../../public/models/player.glb')
SKIN = 'skin_middleage_caucasian_male.jpg'
QUICK = '--quick' in sys.argv
S_SKIN, S_CLOTH = (512, 1024) if QUICK else (1024, 2048)

b = mh.Body(shape.TARGETS)
b.floor += b.clothes('shoes_shoes02')['verts'][:, 2].min() * 10          # skosulan på y = 0
rg = rig.Rig(b); V = b.verts; view.reset(); sc = bpy.context.scene
suit, shoes, hair, brows, eyes = (b.clothes(n) for n in ('outfit_male_casualsuit06', 'shoes_shoes02', 'hair_short02', 'eyebrows_eyebrow008', 'eyes_low-poly'))
WT = {}                                                                  # vikter per objekt


def keep_faces(p, ok, uvs=None):
    f = [(q, u) for q, u, k in zip(p['faces'], p['fuv'], ok) if k]; ids = sorted({int(i) for q, _ in f for i in q}); ix = {k: i for i, k in enumerate(ids)}
    return p['verts'][ids], [[ix[int(i)] for i in q] for q, _ in f], [u for _, u in f], [p['weights'][i] for i in ids]


def part(name, p, material, ok=None):
    ok = np.ones(len(p['faces']), bool) if ok is None else ok
    v, f, u, w = keep_faces(p, ok); o = view.mesh(name, v, f, u, p['uvs'], material); o.data.uv_layers[0].name = 'src'; WT[name] = [rig.remap(x) for x in w]; return o


# ---- hud ----------------------------------------------------------------------
dele = set(suit['delete'].tolist()) | set(shoes['delete'].tolist())
ok = []
for f, u in zip(b.faces, b.fuv):
    c = b.uvs[u].mean(0)
    mouth = (c[0] > .74 and c[1] < .143)                                    # munhålan syns aldrig
    ok.append(max(f) < 13380 and not all(int(x) in dele for x in f) and not mouth)
# hud under tröjan: ta bort det som ligger väl inne, tryck in kantraden så att inget sticker igenom
sbv = BVHTree.FromPolygons([tuple(x) for x in suit['verts']], [[int(i) for i in f] for f in suit['faces']])
nr0 = np.zeros_like(V)
for f in b.faces:
    if max(f) < 13380: nr0[f] += np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]])
nr0 /= np.linalg.norm(nr0, axis=1)[:, None] + 1e-12; cov = np.zeros(len(V), bool)
for i in sorted({int(i) for f, k in zip(b.faces, ok) if k for i in f}):
    h_ = sbv.ray_cast(Vector(V[i] - nr0[i] * .006), Vector(nr0[i]), .045); cov[i] = h_[0] is not None and h_[1].dot(Vector(nr0[i])) > .6
far = cov.copy()
for _ in range(2):
    bad = np.zeros(len(V), bool)
    for f in b.faces:
        if max(f) < 13380 and not far[f].all(): bad[f] = True
    far &= ~bad
ok = [k and not far[f].all() for f, k in zip(b.faces, ok)]
V = V.copy(); V[cov] -= nr0[cov] * .0065; print('täckt hud', cov.sum(), far.sum())
body = dict(verts=V, faces=b.faces, fuv=b.fuv, uvs=b.uvs, weights=b.weights)
MS = {n: view.mat(n) for n in ('skin', 'eye', 'suit', 'trousers', 'shoe', 'plain')}
skin = part('skin', body, MS['skin'], np.array(ok)); eye = part('eyes', eyes, MS['eye'])
# hårbotten ligger under kepsen
headv = [i for i in range(13380) if sum(w for k, w in b.weights[i].items() if rig.MAP.get(k, 'head') == 'head') > .6]
hv = V[headv]; bvh = BVHTree.FromPolygons([tuple(x) for x in V[:13380]], [[int(i) for i in f] for f in b.faces if max(f) < 13380])
top = hv[:, 2].max(); el, er = b.joint('eye.L____head'), b.joint('eye.R____head'); em = (el + er) / 2
ctr = np.array([0, hv[hv[:, 2] > em[2]][:, 1].mean(), em[2] + .035]); print('hjässa', top, 'ögon', em, 'centrum', ctr)


def surf(d, o=None):
    """Avstånd från huvudets mitt till huden."""
    o = ctr if o is None else o
    h = bvh.ray_cast(Vector(np.asarray(o) + np.asarray(d) * .35), Vector(-np.asarray(d)), .35); return .35 - h[3] if h[0] else .08


# ---- keps: svep runt skallen med rundad kulle, skärm och söm -----------------------
NA, NR = 40, 11
bandz = lambda a: .017 + .013 * np.sin(a)                                  # bandet högre fram (a = 90° är fram)
rad_ = np.zeros((NR, NA))
for j in range(NR):
    e = (j / (NR - 1)) * np.pi / 2 * .985
    for i in range(NA):
        a = 2 * np.pi * i / NA; d = np.array([np.cos(a) * np.cos(e), np.sin(a) * np.cos(e), np.sin(e)]); rad_[j, i] = surf(d)
pad = np.concatenate([rad_[::-1], rad_]); k = np.concatenate([rad_, rad_, rad_], 1); rad_ = gaussian_filter(k, (.8, 1.6))[:, NA:2 * NA]
cv, cf, cu = [], [], []
def capr(j, i):
    e = (j / (NR - 1)) * np.pi / 2 * .985; a = 2 * np.pi * i / NA; q = np.sin(e)
    r = rad_[j, i % NA] + .0080 + .030 * q ** 1.5 * np.cos(e) * (.55 + .45 * max(0, np.sin(a)) ** 1.5) + .015 * q * q
    d = np.array([np.cos(a) * np.cos(e), np.sin(a) * np.cos(e), np.sin(e)]); return ctr + d * r + np.array([0, 0, bandz(a) * (1 - q)])
rows = [[capr(j, i) for i in range(NA)] for j in range(NR)]
inner = [[ctr + (p - ctr) * np.array([.955, .955, 1]) + [0, 0, .004] for p in rows[0]]]            # insidan av bandet
rows = inner + rows
for r_ in rows: cv += r_
for j in range(len(rows) - 1):
    for i in range(NA):
        n = (i + 1) % NA; cf.append([j * NA + i, j * NA + n, (j + 1) * NA + n, (j + 1) * NA + i])
        cu.append([(i / NA, j / 12), ((i + 1) / NA, j / 12), ((i + 1) / NA, (j + 1) / 12), (i / NA, (j + 1) / 12)])
t = len(cv); cv.append(ctr + [0, 0, rad_[-1].mean() + .0232])
for i in range(NA): cf.append([(len(rows) - 1) * NA + i, (len(rows) - 1) * NA + (i + 1) % NA, t]); cu.append([(i / NA, 11 / 12), ((i + 1) / NA, 11 / 12), ((i + .5) / NA, 1)])
# skärm: böjd skiva med tjocklek
NB, ND = 18, 5; base = len(cv); lo, hi_ = np.pi / 2 - .98, np.pi / 2 + .98
for side in (0, 1):
    for i in range(NB + 1):
        s = np.sin(np.pi * (i / NB - .5)); a = (lo + hi_) / 2 + (hi_ - lo) / 2 * s; k0 = a / (2 * np.pi) * NA; i0 = int(k0); fr = k0 - i0
        p0 = np.array(rows[1][i0]) * (1 - fr) + np.array(rows[1][(i0 + 1) % NA]) * fr; p0 = ctr + (p0 - ctr) * [.985, .985, 1] + [0, 0, .003]
        L = .070 * (1 - abs(s) ** 3) ** .62 + .001
        for d in range(ND + 1):
            q = d / ND; y = p0[1] + L * q; z = p0[2] - .004 * q - .010 * q * q; x = p0[0] * (1 - .06 * q)
            z -= .017 * s * s * min(1, L * q / .045); cv.append(np.array([x, y, z - side * .0028 * (1 if d < ND else .4)]))
W1 = ND + 1; off = (NB + 1) * W1
for side in (0, 1):
    for i in range(NB):
        for d in range(ND):
            q = [base + side * off + x for x in (i * W1 + d, i * W1 + d + 1, (i + 1) * W1 + d + 1, (i + 1) * W1 + d)]; uq = [(i / NB, d / ND), (i / NB, (d + 1) / ND), ((i + 1) / NB, (d + 1) / ND), ((i + 1) / NB, d / ND)]
            uq = [(1.1 + x * .6 + side * .7, y * .25) for x, y in uq]
            cf.append(q[::-1] if side == 0 else q); cu.append(uq[::-1] if side == 0 else uq)
for i in range(NB):
    q = [base + i * W1 + ND, base + (i + 1) * W1 + ND, base + off + (i + 1) * W1 + ND, base + off + i * W1 + ND]; cf.append(q); cu.append([(1.1 + .6 * i / NB, .26), (1.1 + .6 * (i + 1) / NB, .26), (1.1 + .6 * (i + 1) / NB, .28), (1.1 + .6 * i / NB, .28)])


def plain(name, v, f, u):
    n = 0; idx = []; uv = []
    for q in u: idx.append(list(range(n, n + len(q))) + ([n] if len(q) == 3 else [])); uv += q; n += len(q)
    f2 = [list(q) + ([q[0]] if len(q) == 3 else []) for q in f]
    o = view.mesh(name, v, f2, idx, np.array(uv, float), MS['plain']); o.data.uv_layers[0].name = 'src'; WT[name] = [{'head': 1}] * len(v)
    return o


cap = plain('cap', cv, cf, cu)
import bmesh
bm = bmesh.new(); bm.from_mesh(cap.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(cap.data); bm.free()

# ---- glasögon ------------------------------------------------------------------------
gv, gf, gu = [], [], []
def ray_y(x, z):
    h = bvh.ray_cast(Vector((x, em[1] + .2, z)), Vector((0, -1, 0)), .3); return h[0][1] if h[0] else em[1]
half = abs(er[0] - el[0]) / 2; front = max(ray_y(x, em[2] + dz) for x in np.linspace(half - .02, half + .012, 6) for dz in (-.010, 0, .012, .018)) + .0045
print('glasöga', half, front, em[1])
def gy(x, z): return front - 3.6 * x * x - .9 * (z - em[2]) ** 2 * 4 - .10 * max(0, em[2] - z)
NS = 20
def outline(sg, s):
    pts = []
    for i in range(NS):
        a = 2 * np.pi * i / NS; ca, sa = np.cos(a), np.sin(a); e = .62
        x = .0290 * np.sign(ca) * abs(ca) ** e; z = .0195 * np.sign(sa) * abs(sa) ** e; z *= 1 - .22 * (x / .029) * (-1 if z < 0 else .2); x *= 1 + .10 * (z / .02)
        pts.append((sg * (half + .0025 + x * s), em[2] - .001 + z * s))
    return pts
def quadring(a, b_, u):
    n = len(a)
    for i in range(n): gf.append([a[i], a[(i + 1) % n], b_[(i + 1) % n], b_[i]]); gu.append([(u, 0), (u, .02), (u + .02, .02), (u + .02, 0)])
def addring(pts): i = len(gv); gv.extend(pts); return list(range(i, i + len(pts)))
for sg in (1, -1):
    c0 = addring([np.array([x, gy(x, z), z]) for x, z in outline(sg, .94)]); c1 = addring([np.array([x, gy(x, z) + .0006, z]) for x, z in outline(sg, .5)]); m = addring([np.array([sg * (half + .0025), gy(half, em[2]) + .0008, em[2]])])[0]
    quadring(c0, c1, .5)                                                                 # lins
    for i in range(NS): gf.append([c1[i], c1[(i + 1) % NS], m]); gu.append([(.5, 0), (.5, .02), (.52, .01)])
    f1 = addring([np.array([x, gy(x, z) + .0016, z]) for x, z in outline(sg, .93)]); f2 = addring([np.array([x, gy(x, z) + .0014, z]) for x, z in outline(sg, 1.06)])
    f3 = addring([np.array([x, gy(x, z) - .0026, z]) for x, z in outline(sg, 1.06)]); f4 = addring([np.array([x, gy(x, z) - .0026, z]) for x, z in outline(sg, .93)])
    quadring(f1, f2, .1); quadring(f2, f3, .1); quadring(f3, f4, .1); quadring(f4, c0, .1)
    # skalm bakåt till örat, utanför huden
    xs = []
    for q in np.linspace(0, 1, 7):
        x0 = sg * (half + .0025 + .0298); y = gy(x0, em[2]) * (1 - q) + (ctr[1] - .004) * q; z = em[2] + .010 - .004 * q - .010 * max(0, q - .8) * 5
        h = bvh.ray_cast(Vector((sg * .2, y, z)), Vector((-sg, 0, 0)), .25); xh = h[0][0] if h[0] else x0
        x = max(abs(x0) + .002, abs(xh) + .0022) if q > .05 else abs(x0) + .001; xs.append((sg * x, y, z))
    r_ = [addring([np.array([x + sg * dx, y, z + dz]) for dx, dz in ((0, -.0028), (.0022, -.0028), (.0022, .0030), (0, .0030))]) for x, y, z in xs]
    for a_, b2 in zip(r_, r_[1:]): quadring(a_, b2, .1)
    gf.append(r_[-1]); gu.append([(.1, 0), (.1, .02), (.12, .02), (.12, 0)]); gf.append(r_[0]); gu.append([(.1, 0), (.1, .02), (.12, .02), (.12, 0)])
br = []
for q in np.linspace(-1, 1, 5):
    x = q * (half - .0245); z = em[2] + .0065 + .003 * (1 - q * q); y = gy(x, z) + .0002; br.append(addring([np.array([x, y + a_, z + c_]) for a_, c_ in ((-.0018, -.0022), (.0016, -.0022), (.0016, .0022), (-.0018, .0022))]))
for a_, b2 in zip(br, br[1:]): quadring(a_, b2, .1)
glasses = plain('glasses', gv, gf, gu)
bm = bmesh.new(); bm.from_mesh(glasses.data); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); ul = bm.loops.layers.uv.active
for f in bm.faces:                                                     # linsen ska synas framifrån
    if f.loops[0][ul].uv.x > .45 and f.normal.y < 0: f.normal_flip()
bm.to_mesh(glasses.data); bm.free()

# ---- hår under kepsen, ögonbryn och skägg ---------------------------------------------
def capline(p):
    a = np.arctan2(p[1] - ctr[1], p[0] - ctr[0]); return ctr[2] + bandz(a)
hp = hair['verts'].copy()
for i, p in enumerate(hp):                                                   # tryck in håret mot skallen vid kepsen
    d = p - ctr; L = np.linalg.norm(d); s_ = surf(d / L); lim = s_ + .0040 + .0045 * np.clip((capline(p) - p[2]) / .04, 0, 1)
    if L > lim: hp[i] = ctr + d / L * lim
hair['verts'] = hp
hk = np.array([hp[f].mean(0)[2] < capline(hp[f].mean(0)) + .004 for f in hair['faces']]) & np.array([hp[f].mean(0)[1] < em[1] - .02 for f in hair['faces']])
mh_ = view.mat('hair'); mb_ = view.mat('brow'); mbd = view.mat('beard')
ho = part('hair', hair, mh_, hk); bo = part('brows', brows, mb_)
mj = {n: b.joint(n + '____head') for n in ('jaw', 'oris01', 'oris05')}; print({k: v.round(3) for k, v in mj.items()})
sel = {int(i) for i in headv}


def beard_mask(P):
    """1 där skägget växer. P i armaturrymd."""
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]; m = MOUTH
    up = skintex.smooth(m[1] - .022, m[1] - .056, y)                          # kinden: linjen stiger mot polisongen
    upper = m[2] + .008 + (em[2] - .004 - m[2] - .008) * up ** 1.5
    upper = np.where(x < .034, np.maximum(upper, m[2] + .019), upper)          # mustasch
    lower = m[2] - .060 + .022 * skintex.smooth(m[1] - .03, m[1] - .065, y)
    a = skintex.smooth(0, .009, upper - z) * skintex.smooth(0, .010, z - lower) * skintex.smooth(ctr[1] - .026, ctr[1] - .014, y)
    lips = np.exp(-(np.maximum(0, np.hypot(x / .029, (z - m[2]) / .0118) - .86) / .10) ** 2) * (y > m[1] - .035)
    return np.clip(a * (1 - lips), 0, 1)


# munnens mitt: främsta hudpunkten vid läppspringan
MOUTH = np.array([0, ray_y(0, (mj['oris01'][2] + mj['oris05'][2]) / 2), (mj['oris01'][2] + mj['oris05'][2]) / 2]); print('mun', MOUTH)
nrm = np.zeros_like(V)
for f in b.faces:
    if max(f) < 13380: n_ = np.cross(V[f[1]] - V[f[0]], V[f[2]] - V[f[0]]); nrm[f] += n_
nrm /= np.linalg.norm(nrm, axis=1)[:, None] + 1e-12
bm_ = beard_mask(V[:13380]); shells = []
for k, off_ in enumerate((.0014, .0034)):
    fs = [f for f, o_ in zip(b.faces, ok) if o_ and all(int(i) in sel for i in f) and bm_[f].max() > .25]
    ids = sorted({int(i) for f in fs for i in f}); ix = {q: i for i, q in enumerate(ids)}
    v = V[ids] + nrm[ids] * (off_ * np.clip(bm_[ids] * 1.3, 0, 1))[:, None] + np.array([0, 0, -.0012 * k])
    ang = np.arctan2(V[ids][:, 0], V[ids][:, 1] - ctr[1] + .02); uv = np.stack([ang / 3.2 + .5, (V[ids][:, 2] - MOUTH[2] + .09) / .20 + 0 * k], 1)
    o = view.mesh(f'beard{k}', v, [[ix[int(i)] for i in f] for f in fs], [[ix[int(i)] for i in f] for f in fs], uv, mbd); o.data.uv_layers[0].name = 'src'
    WT[o.name] = [rig.remap(b.weights[i]) for i in ids]; at_ = o.data.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT')
    at_.data.foreach_set('color', np.repeat(np.stack([bm_[ids]] * 4, 1), 1).astype(np.float32).ravel()); shells.append(o)

par = list(range(len(suit['verts'])))
def root(i):
    while par[i] != i: par[i] = par[par[i]]; i = par[i]
    return i
for f in suit['faces']:
    for i in f[1:]: par[root(int(i))] = root(int(f[0]))
low = {}
for i in range(len(par)): r_ = root(i); low[r_] = min(low.get(r_, 9), suit['verts'][i][2])
isp = np.array([low[root(int(f[0]))] < .5 for f in suit['faces']]); print('byxor', isp.sum(), 'tröja', (~isp).sum())
trouo = part('trousers', suit, MS['trousers'], isp); suito = part('suit', suit, MS['suit'], ~isp); shoeo = part('shoes', shoes, MS['shoe'])


def only(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for x in obs: x.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def weigh(o):
    for n in rg.names: o.vertex_groups.new(name=n)
    for i, w in enumerate(WT[o.name]):
        for n, x in w.items(): o.vertex_groups[n].add([i], x, 'REPLACE')


def join(name, obs):
    # vikterna läggs som vertexgrupper före sammanslagningen, eftersom join inte bevarar listordningen
    for o in obs: weigh(o)
    only(*obs); bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name; return o


def uvscale(o, s):
    L = o.data.uv_layers['src'].data; c = np.zeros(len(L) * 2); L.foreach_get('uv', c); at = o.data.uv_layers.new(name='atlas'); at.data.foreach_set('uv', (c.reshape(-1, 2) * s).ravel().astype(np.float32)); o.data.uv_layers.active = at; at.active_render = True


# ytan per del i atlaserna: huvudet får mest
uvscale(skin, 1); L = skin.data.uv_layers['atlas'].data; co = np.zeros(len(L) * 2); L.foreach_get('uv', co); co = co.reshape(-1, 2)
vi = np.zeros(len(skin.data.loops), int); skin.data.loops.foreach_get('vertex_index', vi); ish = np.array([w.get('head', 0) + w.get('neck', 0) for w in WT['skin']])[vi] > .4
co[~ish] *= .62; L.foreach_set('uv', co.ravel().astype(np.float32)); uvscale(eye, .10)
for o, s in ((suito, 1), (trouo, 1), (shoeo, .36), (cap, .20), (glasses, .12)): uvscale(o, s)
skin = join('skin', [skin, eye]); cloth = join('cloth', [suito, trouo, shoeo, cap, glasses])
for o, mg in ((skin, .008), (cloth, .004)):
    only(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
    # öar i skinnet kan ha delats av skalningen, annars bevaras de
    bpy.ops.uv.pack_islands(rotate=True, margin=mg, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')

# ---- bakning ---------------------------------------------------------------------------
sc.render.bake.margin = 0
def image(name, size, f=True):
    im = bpy.data.images.new(name, size, size, float_buffer=f, alpha=True); im.generated_color = (0, 0, 0, 0); im.colorspace_settings.name = 'Non-Color'; return im
def pix(im): a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(im.size[1], im.size[0], 4)
def bake(ob, kind, size, spp=1):
    im = image(kind, size); sc.cycles.samples = spp; only(ob)
    for m in ob.data.materials:
        nt = m.node_tree; t = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; nt.nodes.active = t
        for x in nt.nodes: x.select = x == t
    bpy.ops.object.bake(type=kind, normal_space='TANGENT') if kind == 'NORMAL' else bpy.ops.object.bake(type=kind); return pix(im).copy()
def emit(ob, build):
    for m in ob.data.materials:
        nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeEmission'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], o.inputs[0]); build(nt, e.inputs[0], m)
def geo(s): return lambda nt, i, m: nt.links.new(nt.nodes.new('ShaderNodeNewGeometry').outputs[s], i)
def texs(files, nc=False):
    def f(nt, i, m):
        uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'src'
        if m.name in files:
            t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(mh.TEX + files[m.name], check_existing=True); t.interpolation = 'Cubic'; nt.links.new(uv.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], i)
        else: nt.links.new(uv.outputs[0], i)
    return f
def ids(nt, i, m): i.default_value = {'skin': (1, 0, 0, 1), 'eye': (0, 1, 0, 1), 'suit': (1, 0, 0, 1), 'trousers': (1, 1, 0, 1), 'shoe': (0, 1, 0, 1), 'plain': (0, 0, 1, 1)}[m.name]
def lin2s(a): a = np.clip(a, 0, 1); return np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
def save(a, name, srgb): Image.fromarray(((lin2s(a) if srgb else np.clip(a, 0, 1))[::-1] * 255 + .5).astype(np.uint8)).save(f'{WORK}/{name}.png'); return f'{WORK}/{name}.png'
def filler(mask): n = distance_transform_edt(~mask, return_indices=True)[1]; return lambda a: a[tuple(n)]
smooth = skintex.smooth; spp = 8 if QUICK else 48

emit(skin, ids); I = bake(skin, 'EMIT', S_SKIN); emit(skin, geo('Position')); P = bake(skin, 'EMIT', S_SKIN)[..., :3]; emit(skin, geo('Normal')); NN = bake(skin, 'EMIT', S_SKIN)[..., :3]
emit(skin, texs({'skin': SKIN, 'eye': 'eyes_brown.png'})); A = bake(skin, 'EMIT', S_SKIN)[..., :3]
for s_ in shells + [ho, bo]: s_.hide_render = True
ao = bake(skin, 'AO', S_SKIN, spp)[..., 0]
sk = I[..., 0] > .5; ey = I[..., 1] > .5; alb = A.copy(); p = P[sk].astype(float); c = A[sk]
c = c * np.array([.80, .74, .70]); m = beard_mask(p); q = skintex.fbm(p, .010, 3)
c *= 1 + (.05 * q + .04 * skintex.fbm(p, .0016, 2, 3))[:, None]
BE = np.array([.040, .026, .017]); strands = .5 + .5 * skintex.noise(p * [1, 1, .22], .0010, 4); dens = np.clip(m * (.62 + .45 * strands), 0, .93)
isface = np.linalg.norm(p - ctr, axis=1) < .24
c = np.where(isface[:, None], c * (1 - dens[:, None]) + BE * dens[:, None], c)
# solbränd näsa och kinder
tan = np.exp(-(np.hypot(np.abs(p[:, 0]) - .0, (p[:, 2] - em[2] + .03) / 1) / .045) ** 2) * isface * (p[:, 1] > em[1]); c *= 1 + tan[:, None] * [.03, -.08, -.07]
alb[sk] = c; alb[ey] = A[ey] * .75
occ = np.where(sk | ey, np.clip(ao * 1.05, 0, 1), 1)[..., None]; alb = alb * (1 - (1 - occ) * .72 * np.array([.85, 1, 1.03]))
fill = filler(sk | ey); fskin = save(fill(alb), 'player_skin', True)

emit(cloth, ids); I = bake(cloth, 'EMIT', S_CLOTH); emit(cloth, geo('Position')); P = bake(cloth, 'EMIT', S_CLOTH)[..., :3]
emit(cloth, texs({'suit': 'outfit_male_casualsuit06.jpg', 'trousers': 'outfit_male_casualsuit06.jpg', 'shoe': 'outfit_shoes02.jpg'})); A = bake(cloth, 'EMIT', S_CLOTH)[..., :3]
ao = np.asarray(bake(cloth, 'AO', S_CLOTH // 2, spp)[..., 0]); ao = np.kron(ao, np.ones((2, 2), np.float32))
su = I[..., 0] > .5; sh = (I[..., 1] > .5) & ~su; pl = I[..., 2] > .5; alb = np.zeros_like(A); rough = np.full(A.shape[:2], .88, np.float32); bump = np.zeros(A.shape[:2], np.float32)
p = P[su].astype(float); c = A[su]; lum = c @ np.array([.25, .6, .15]); sat = c.max(1) - c.min(1)
# tröja eller byxor avgörs av färgen i originalet: jeansen är blå, tröjan ljusgrå. Loggan (färgad, ljus) målas bort.
den = I[..., 1][su] > .5
shade = np.clip(lum / np.median(lum[~den]), .8, 1.15); shade = np.where(np.abs(shade - 1) > .13, 1, shade)
heather = 1 + .10 * skintex.fbm(p, .0035, 3) + .05 * skintex.fbm(p, .05, 2, 5)
tee = np.array([.032, .110, .125]) * (shade * heather)[:, None]
jl = np.clip(lum / np.median(lum[den]), .25, 2.2) ** .55
trs = np.array([.150, .122, .088]) * (jl * (1 + .08 * skintex.fbm(p, .004, 3)))[:, None]
dirt = smooth(.30, .04, p[:, 2]) * (.5 + .5 * skintex.fbm(p, .03, 4)); trs = trs * (1 - .28 * dirt[:, None])
alb[su] = np.where(den[:, None], trs, tee)
alb[sh] = np.clip(A[sh], 0, 1) * [.9, .86, .82]; rough[sh] = .72
uu, vv = A[..., 0][pl], A[..., 1][pl]; p = P[pl].astype(float); isg = np.zeros(pl.sum(), bool)
G = np.array(gv); gmin, gmax = G.min(0) - .001, G.max(0) + .001; isg = ((p > gmin) & (p < gmax)).all(1) & (vv < .05) & (uu < .56)
pc = np.zeros((pl.sum(), 3)); rp = np.full(pl.sum(), .9); bp = np.zeros(pl.sum())
crown = ~isg & (uu <= 1.02); brim = ~isg & (uu > 1.02); weave = np.sin((uu * 540)) * np.sin(vv * 330)
pan = np.abs(((uu * 6 + .5) % 1) - .5) / 6 * .6; cosv = np.cos(np.clip(vv * 12 - 1, 0, 10) / 10 * np.pi / 2) + .03
seam = np.exp(-(pan * cosv / .0012) ** 2) * (vv > .1); stitch = np.exp(-((pan * cosv - .0035) / .0007) ** 2) * (np.sin(vv * 520) > -.2) * (vv > .2)
pc[:] = np.array([.022, .026, .034]) * (1 + .10 * skintex.fbm(p, .006, 3) + .10 * skintex.fbm(p, .04, 2, 2))[:, None]
pc[crown] *= (1 - .45 * seam + .8 * stitch)[crown][:, None]; bp[crown] = (.25 * weave - 1.2 * seam)[crown]
arc = np.sin(vv / .25 * np.pi * 7.5) ** 14 * (uu < 1.72); pc[brim] *= (1 + .5 * arc * .8)[brim][:, None]; pc[brim & (uu > 1.75)] *= .8
lens = isg & (uu > .3); pc[isg] = [.012, .012, .013]; rp[isg] = .35; rp[lens] = .07; pc[lens] = [.010, .013, .016]
alb[pl] = pc; rough[pl] = rp; bump[pl] = bp
occ = np.clip(ao * 1.08, 0, 1); occ[I[..., :3].sum(-1) < .5] = 1; alb = alb * (1 - (1 - occ[..., None]) * .8)
mask = su | sh | pl; fill = filler(mask); fcloth = save(fill(alb), 'player_cloth', True)
form = save(np.stack([fill(occ), fill(rough), np.zeros_like(rough)], -1)[::4, ::4], 'player_orm', False)
bi = image('bump', S_CLOTH); px = np.ones((S_CLOTH, S_CLOTH, 4), np.float32); px[..., :3] = fill(bump)[..., None]; bi.pixels.foreach_set(px.ravel()); bi.update()
for m in cloth.data.materials:
    nt = m.node_tree; nt.nodes.clear(); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(d.outputs[0], o.inputs[0])
    uv = nt.nodes.new('ShaderNodeUVMap'); t = nt.nodes.new('ShaderNodeTexImage'); nt.links.new(uv.outputs[0], t.inputs[0])
    if m.name in ('suit', 'trousers'):
        uv.uv_map = 'src'; t.image = bpy.data.images.load(mh.TEX + 'outfit_male_casualsuit06_normal.jpg'); t.image.colorspace_settings.name = 'Non-Color'; n = nt.nodes.new('ShaderNodeNormalMap'); n.uv_map = 'src'; n.inputs[0].default_value = 1.4; nt.links.new(t.outputs[0], n.inputs[1])
    else:
        uv.uv_map = 'atlas'; t.image = bi; n = nt.nodes.new('ShaderNodeBump'); n.inputs['Distance'].default_value = .001; nt.links.new(t.outputs[0], n.inputs['Height'])
    nt.links.new(n.outputs[0], d.inputs['Normal'])
nm = bake(cloth, 'NORMAL', S_CLOTH // 2, 4)[..., :3]; ok_ = nm.sum(-1) > .1; fnrm = save(filler(ok_)(nm), 'player_cloth_n', False)

# ---- hårtextur: 1024x512 med hår, bryn och skäggstrån -------------------------------------
HA = np.zeros((512, 1024, 4), np.float32)
def put(path, x, y, w, h):
    im = Image.open(mh.TEX + path).convert('RGBA').resize((w, h), Image.LANCZOS); a = np.asarray(im, np.float32)[::-1] / 255; HA[y:y + h, x:x + w] = a; return (x / 1024, y / 512, w / 1024, h / 512)
Rh = put('hair_short02.png', 0, 0, 512, 512); HA[0:512, 0:512, :3] *= [.62, .56, .52]; Rb = put(brows['meta']['material']['diffuse'], 512, 384, 256, 128); Rd = (512 / 1024, 0, 512 / 1024, 384 / 512)
rng = np.random.default_rng(5); hgt = np.zeros((384, 512), np.float32); sh_ = np.zeros((384, 512), np.float32)
for _ in range(7500):
    x, y = rng.uniform(0, 512), rng.uniform(0, 384); L_ = rng.uniform(9, 22); an = rng.normal(-np.pi / 2, .35); cu_ = rng.normal(0, .03); w = rng.uniform(.45, 1)
    for s in range(int(L_ * 1.5)):
        x += np.cos(an) * .67; y += np.sin(an) * .67; an += cu_; i, j = int(y) % 384, int(x) % 512; f = 1 - s / (L_ * 1.5) * .6
        if hgt[i, j] < f: hgt[i, j] = f; sh_[i, j] = w
hb = gaussian_filter(hgt, .55); HA[0:384, 512:, 3] = np.clip(hb * 1.6, 0, 1); HA[0:384, 512:, :3] = lin2s(BE * (.6 + 1.5 * gaussian_filter(sh_, .7)[..., None])[..., :1] * 1.15)
HA[..., :3] = np.where(HA[..., 3:] > .02, HA[..., :3], lin2s(BE)[None, None])
Image.fromarray((np.clip(HA[::-1], 0, 1) * 255).astype(np.uint8)).save(WORK + '/player_hair.png')
for o in [ho, bo] + shells: o.hide_render = False
for o, (x, y, w, h) in [(ho, Rh), (bo, Rb)] + [(s, Rd) for s in shells]:
    L = o.data.uv_layers['src'].data; c = np.zeros(len(L) * 2); L.foreach_get('uv', c); c = np.clip(c.reshape(-1, 2), .002, .998) * [w, h] + [x, y]; at = o.data.uv_layers.new(name='atlas'); at.data.foreach_set('uv', c.ravel().astype(np.float32)); o.data.uv_layers.active = at
# skäggets kant: alfan sitter i hörnfärgen (COLOR_0 multipliceras in av three.js)
for o in (ho, bo):
    a_ = o.data.color_attributes.new('mask', 'FLOAT_COLOR', 'POINT'); a_.data.foreach_set('color', np.ones(len(o.data.vertices) * 4, np.float32))
for o in shells:
    a_ = o.data.color_attributes['mask']; n = len(o.data.vertices); c = np.zeros(n * 4, np.float32); a_.data.foreach_get('color', c); c = c.reshape(-1, 4); c[:, 3] = np.clip(c[:, 0] * 1.1, 0, 1); c[:, :3] = 1; a_.data.foreach_set('color', c.ravel())
hairo = join('hair', [ho, bo] + shells)

# ---- slutmaterial --------------------------------------------------------------------------
def final(o, name, alb, nrm=None, orm=None, rough=.55, alpha=False):
    o.data.uv_layers.remove(o.data.uv_layers['src']); o.data.materials.clear(); m = view.mat(name, rough=rough); o.data.materials.append(m); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
    nt = m.node_tree; bs = nt.nodes['Principled BSDF']; t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(alb); nt.links.new(t.outputs[0], bs.inputs['Base Color'])
    if alpha:
        v = nt.nodes.new('ShaderNodeVertexColor'); v.layer_name = 'mask'; mu = nt.nodes.new('ShaderNodeMath'); mu.operation = 'MULTIPLY'; mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; nt.links.new(t.outputs[0], mx.inputs[6]); nt.links.new(v.outputs[0], mx.inputs[7]); nt.links.new(mx.outputs[2], bs.inputs['Base Color']); nt.links.new(t.outputs[1], mu.inputs[0]); nt.links.new(v.outputs[1], mu.inputs[1])
        g = nt.nodes.new('ShaderNodeMath'); g.operation = 'GREATER_THAN'; g.inputs[1].default_value = .42; nt.links.new(mu.outputs[0], g.inputs[0]); nt.links.new(g.outputs[0], bs.inputs['Alpha']); m.use_backface_culling = False
    else: m.use_backface_culling = name == 'skin'              # kragens och ärmarnas insida syns
    if nrm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(nrm); t.image.colorspace_settings.name = 'Non-Color'; n = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(t.outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], bs.inputs['Normal'])
    if orm:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(orm); t.image.colorspace_settings.name = 'Non-Color'; s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], bs.inputs['Roughness'])
final(skin, 'skin', fskin, rough=.55); final(cloth, 'cloth', fcloth, fnrm, form); final(hairo, 'hair', WORK + '/player_hair.png', rough=.7, alpha=True)

# ---- skelett, vikter och klipp ----------------------------------------------------------------
ad = bpy.data.armatures.new('player'); ar = bpy.data.objects.new('player', ad); sc.collection.objects.link(ar); only(ar); bpy.ops.object.mode_set(mode='EDIT')
for n in rg.names:
    e = ad.edit_bones.new(n); e.head = (0, 0, 0); e.tail = (0, .05, 0); e.matrix = Matrix(rg.rest[n]); e.length = max(.02, np.linalg.norm(rg.tail[n] - rg.head[n]))
    if rg.parent[n]: e.parent = ad.edit_bones[rg.parent[n]]
J = json.load(open(HERE + '/poses.json')); D = np.eye(4); D[:3, :3] = J['discRot']; D[:3, 3] = J['discPos']; M = rg.rest['hand_r'] @ D
e = ad.edit_bones.new('discSocket'); e.head = (0, 0, 0); e.tail = (0, .03, 0); e.matrix = Matrix(M); e.length = .03; e.parent = ad.edit_bones['hand_r']; e.use_deform = False
bpy.ops.object.mode_set(mode='OBJECT')
for o in (skin, cloth, hairo):
    keep = {skin: .87, cloth: .95}.get(o)
    if keep: only(o); d_ = o.modifiers.new('d', 'DECIMATE'); d_.ratio = keep; bpy.ops.object.modifier_apply(modifier='d')
    o.parent = ar; o.modifiers.new('a', 'ARMATURE').object = ar
    print(o.name, 'trianglar', sum(len(q.vertices) - 2 for q in o.data.polygons), 'hörn', len(o.data.vertices))
sc.render.fps = anim.FPS; ar.animation_data_create()
from bpy_extras import anim_utils
for name, frames in anim.generate(rg).items():
    act = bpy.data.actions.new(name); ar.animation_data.action = act; prev = {}
    slot = act.slots.new('OBJECT', 'player'); ar.animation_data.action_slot = slot; bag = act.layers.new('l').strips.new(type='KEYFRAME').channelbag(slot, ensure=True)
    nf = len(frames); rotk = {n: np.zeros((nf, 4)) for n in rg.names}; lock = np.zeros((nf, 3))
    for fi, (R, pos) in enumerate(frames):
        for n in rg.names:
            p_ = rg.parent[n]; r0 = rg.rest[n][:3, :3]
            r = r0.T @ (R[p_].T @ R[n] if p_ else R[n]) @ r0; q = np.array(Matrix(r).to_quaternion())
            if n in prev and np.dot(q, prev[n]) < 0: q = -q
            prev[n] = q; rotk[n][fi] = q
        lock[fi] = rg.rest['pelvis'][:3, :3].T @ (pos['pelvis'] - rg.head['pelvis'])
    def fc(path, idx, vals):
        f = bag.fcurves.new(path, index=idx); f.keyframe_points.add(nf); f.keyframe_points.foreach_set('co', np.stack([np.arange(nf), vals], 1).ravel().astype(np.float32)); [setattr(kp, 'interpolation', 'LINEAR') for kp in f.keyframe_points]; f.update()
    for n in rg.names:
        ar.pose.bones[n].rotation_mode = 'QUATERNION'
        for k in range(4): fc(f'pose.bones["{n}"].rotation_quaternion', k, rotk[n][:, k])
    for k in range(3): fc('pose.bones["pelvis"].location', k, lock[:, k])
    tr = ar.animation_data.nla_tracks.new(); tr.name = name; st = tr.strips.new(name, 0, act); st.action_slot = slot; tr.mute = True; ar.animation_data.action = None
ar['releaseTime'] = anim.RELEASE
for x in list(bpy.data.objects):
    if x.type in ('LIGHT', 'CAMERA'): bpy.data.objects.remove(x)
bpy.ops.wm.save_as_mainfile(filepath=WORK + '/player.blend')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_image_format='WEBP', export_image_quality=84, export_animation_mode='NLA_TRACKS', export_force_sampling=False, export_extras=True,
                          export_skins=True, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_cameras=False, export_lights=False, export_def_bones=False)
print('storlek', os.path.getsize(OUT))
