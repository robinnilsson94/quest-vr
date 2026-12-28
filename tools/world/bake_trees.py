"""Bakar grenatlas, barkatlas, trädnät (GLB) och impostoratlas.
Kör: python bake_trees.py <mapp med ph/ och acg/> <utmapp> [atlas|geo|imp ...]"""
import sys, os, json, math, pickle
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import treelib as TL
from glb import write_glb

SRC, OUT = sys.argv[1], sys.argv[2]
STAGES = [a for a in sys.argv[3:] if '=' not in a] or ['atlas', 'geo', 'imp']
ONLY = next((a[5:] for a in sys.argv if a.startswith('only=')), '')  # t.ex. only=birch
os.makedirs(OUT, exist_ok=True)
A = 2048
C = 512
FIR, PINE = SRC + '/ph/fir_tree_01', SRC + '/ph/pine_tree_01'


def dilate(rgba, n=24):
    """Drar ut färgen i genomskinliga pixlar så att mipnivåer inte får mörka kanter."""
    rgb, a = rgba[..., :3].copy(), rgba[..., 3]
    m = a > 0.35
    if not m.any():
        return rgba
    idx = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True)
    out = rgba.copy()
    out[..., :3] = rgb[idx[0], idx[1]]
    return out


def png(a, fn):
    Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(fn)


cache = OUT + '/species.pkl'
if os.path.exists(cache):
    fir, pines = pickle.load(open(cache, 'rb'))
else:
    fir = TL.species(FIR + '/1k/fir_tree_01_1k.gltf', [0, 1])
    pines = TL.species(PINE + '/1k/pine_tree_01_1k.gltf', [0, 1, 2])
    pickle.dump((fir, pines), open(cache, 'wb'), 4)

firpool = [b for bs, _ in fir for b in bs]
pinepool = [b for bs, _ in pines for b in bs]


def reps(pool, k, Lmin, Lmax):
    """Välj k täta grenar med spridda proportioner."""
    c = [b for b in pool if Lmin < b.L < Lmax and (b.yhi - b.ylo) < 0.62 * b.L]
    dens = np.array([b.ntri / (b.L * b.W) for b in c])
    c = [c[i] for i in np.argsort(-dens)[: max(k * 3, 8)]]
    c.sort(key=lambda b: b.L / b.W)
    return [c[i] for i in np.linspace(0, len(c) - 1, k).round().astype(int)]


FREP = reps(firpool, 4, 1.7, 3.2)
PREP = reps(pinepool, 4, 1.9, 3.6)
# Sprucet: rad 0 topp, rad 1 sida; tall: rad 2/3; björk: sista raden.
cells = {'fir': [], 'pine': [], 'birch': []}
pad = 4
for i in range(4):
    x = i * C
    q = lambda y, h: ((x + pad) / A, (y + pad) / A, (C - 2 * pad) / A, (h - 2 * pad) / A)
    cells['fir'].append((q(0, 512), q(512, 256)))
    cells['pine'].append((q(768, 512), q(1280, 256)))
    cells['birch'].append(q(1536, 512))
BC = 1.02  # halva bredden på björkknippets kort (m)
BTOP, BBOT = 0.22, -1.05

FT, PT = FIR + '/2k/textures/fir_tree_01_', PINE + '/2k/textures/pine_tree_01_'
LEAF = SRC + '/acg/LeafSet024/2K-JPG/LeafSet024_2K-JPG_'


def mats(B):
    return dict(
        firb=B.material('firb', FT + 'bark_diff_2k.jpg', (1.3, 1.15, 1)),
        firt=B.material('firt', FT + 'twig_diff_2k.jpg', (1.25, 1.22, 1.15), 0.3, sat=0.92),
        pineb=B.material('pineb', PT + 'bark_diff_2k.jpg', (1.6, 1.32, 1.12)),
        pinet=B.material('pinet', PT + 'twig_diff_2k.jpg', (1.5, 1.95, 1.35), 0.35, sat=1.15),
        leaf=B.material('leaf', LEAF + 'Color.jpg', (1.0, 1.0, 0.72), 0.45, alpha=LEAF + 'Opacity.jpg', sat=0.9),
        stick=B.material('stick', FT + 'bark_diff_2k.jpg', (2.0, 1.4, 1.1)),
        barkatlas=B.material('ba', OUT + '/bark.png') if os.path.exists(OUT + '/bark.png') else None,
    )


def add_cluster(B, M, seed, name='c'):
    P, U, T, st = TL.birch_cluster(seed)
    o = [B.add_mesh(name, P, T, U, M['leaf'])]
    for p, r in st:
        a, _, u, t = TL.tube(p, r, 4, 0, 1, 1)
        o.append(B.add_mesh(name + 's', a, t, u, M['stick']))
    return o


if 'bark' in STAGES or 'atlas' in STAGES:
    # Tre barkremsor sida vid sida, periodiska i båda led. 1024 px högt = 2 m stam.
    S = 1024
    strip = [0, 341, 682, 1024]
    out = np.zeros((S, S, 3), np.float32)
    lin = lambda f, s: np.asarray(Image.open(f).convert('RGB').resize(s, Image.LANCZOS), np.float32) / 255

    def wrapx(im, w):
        b = 48
        t = np.linspace(0, 1, b)[None, :, None]
        r = im[:, :w].copy()
        r[:, :b] = im[:, :b] * t + im[:, w:w + b] * (1 - t)
        return r

    sp = lin(FT + 'bark_diff_2k.jpg', (1024, 1024))[:, :500]
    sp = sp / sp.mean((0, 1)) * np.array([0.36, 0.315, 0.28])
    out[:, 0:341] = wrapx(np.asarray(sp), 341)
    pi = lin(SRC + '/acg/Bark014/1K-JPG/Bark014_1K-JPG_Color.jpg', (700, 1024))
    ao = lin(SRC + '/acg/Bark014/1K-JPG/Bark014_1K-JPG_AmbientOcclusion.jpg', (700, 1024))
    g = pi.mean(2, keepdims=True)
    pi = (0.7 * pi + 0.3 * g) * (0.35 + 0.65 * ao)
    out[:, 341:682] = wrapx(pi / pi.mean((0, 1)) * np.array([0.46, 0.39, 0.34]), 341)
    # Björk: ljus näver från Bark009, plus egna lenticeller och svarta sprickor.
    w = 342
    be = lin(SRC + '/acg/Bark009/1K-JPG/Bark009_1K-JPG_Color.jpg', (800, 1024))
    g = be.mean(2, keepdims=True)
    be = wrapx((g - g.mean()) * 0.35 + np.array([0.80, 0.775, 0.735]), w)
    r = np.random.default_rng(3)
    dark = np.zeros((S, w), np.float32)
    yy, xx = np.mgrid[0:S, 0:w].astype(np.float32)

    def blob(cx, cy, rx, ry, a, tri=0.0):
        dx = (xx - cx + w / 2) % w - w / 2
        dy = (yy - cy + S / 2) % S - S / 2
        d = (dx / rx) ** 2 + ((dy + tri * np.abs(dx)) / ry) ** 2
        np.maximum(dark, a * np.exp(-d ** 1.5), out=dark)

    for _ in range(230):
        blob(r.uniform(0, w), r.uniform(0, S), r.uniform(4, 22), r.uniform(0.8, 2.2), r.uniform(0.3, 0.75))
    for _ in range(15):
        blob(r.uniform(0, w), r.uniform(0, S), r.uniform(16, 46), r.uniform(5, 15), r.uniform(0.8, 1), 0.35)
    n = ndi.gaussian_filter(r.normal(0, 1, (S, w)), (1.2, 4), mode='wrap'); n /= n.std()
    dark = np.clip(dark * (1 + 0.35 * n), 0, 1)[..., None]
    out[:, 682:] = be * (1 - dark) + np.array([0.09, 0.08, 0.075]) * dark
    png(out, OUT + '/bark.png')

if 'atlas' in STAGES:
    import blrender as B
    B.reset(28)
    M = mats(B)
    atlas = np.zeros((A, A, 4), np.float32)
    if ONLY:
        atlas = np.asarray(Image.open(OUT + '/foliage.png'), np.float32) / 255

    def put(im, cell):
        x, y = round(cell[0] * A), round(cell[1] * A)
        h, w = im.shape[:2]
        # Fyll även utfyllnaden runt cellen med utdragen färg.
        full = np.zeros((h + 2 * pad, w + 2 * pad, 4), np.float32)
        full[pad:-pad, pad:-pad] = im
        atlas[y - pad:y + h + pad, x - pad:x + w + pad] = dilate(full)

    for sp, rep, mb, mt in (('fir', FREP, 'firb', 'firt'), ('pine', PREP, 'pineb', 'pinet')):
        for b, (ct, cs) in zip(rep, cells[sp]) if ONLY in ('', sp) else ():
            B.add_mesh('b', b.bark[0], b.bark[2], b.bark[1], M[mb])
            B.add_mesh('t', b.twig[0], b.twig[2], b.twig[1], M[mt])
            for (c, ctr, up, h) in ((ct, (b.L / 2, 0, 0), (0, 0, -1), 2 * b.W), (cs, (b.L / 2, (b.ylo + b.yhi) / 2, 0), (0, 1, 0), b.yhi - b.ylo)):
                px, py = round(c[2] * A), round(c[3] * A)
                # Rendera i kvadratiska pixlar och skala om till cellen.
                ph = round(px * h / b.L)
                im = B.render(ctr, (1, 0, 0), up, b.L, h, px * 2, max(8, ph * 2), 12)
                pm = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]])
                ims = np.dstack([np.asarray(Image.fromarray(pm[..., k]).resize((px, py), Image.BOX if ph * 2 > py else Image.BICUBIC)) for k in range(4)])
                a = np.maximum(ims[..., 3:], 1e-3)
                put(np.dstack([np.clip(ims[..., :3] / a, 0, 1), np.clip(ims[..., 3], 0, 1)]), c)
            B.clear()
            print('gren klar', sp, flush=True)
    for i, c in enumerate(cells['birch']) if ONLY in ('', 'birch') else ():
        add_cluster(B, M, 100 + i)
        px = round(c[2] * A)
        im = B.render((0, (BTOP + BBOT) / 2, 0), (1, 0, 0), (0, 1, 0), 2 * BC * 0.7, BTOP - BBOT, px * 2, px * 2, 12)
        pm = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]]).reshape(px, 2, px, 2, 4).mean((1, 3))
        put(np.dstack([np.clip(pm[..., :3] / np.maximum(pm[..., 3:], 1e-3), 0, 1), pm[..., 3]]), c)
        B.clear()
    png(atlas, OUT + '/foliage.png')

# ---- Träddefinitioner, gemensamma för nät och impostorer ----
TREES = {}
for i, (H, R, low) in enumerate(((20.5, 3.0, 0.7), (16.5, 2.6, 0.35), (10.5, 2.05, 0.15))):
    TREES[f'spruce{i}'] = ('fir', TL.spruce(20 + i, firpool, H, R, low))
for i, (bs, ax) in enumerate(pines):
    TREES[f'pine{i}'] = ('pine', TL.pine(bs, ax))
for i, (H, l) in enumerate(((15.5, 0.5), (13.0, -0.7), (10.5, 0.3))):
    TREES[f'birch{i}'] = ('birch', TL.birch(40 + i, H, l))
STRIP = {'fir': (0.004, 0.325), 'pine': (0.337, 0.325), 'birch': (0.670, 0.326)}

if 'geo' in STAGES:
    r = np.random.default_rng(5)
    prims = []
    info = {}
    for name, (sp, t) in TREES.items():
        u0, du = STRIP[sp]
        # Stam: vertexfärg r = ljushet/AO, g = vajning, b = orange ton (tall)
        p, n, uv, tr = TL.tube(t['trunk'][0][::2] if len(t['trunk'][0]) > 16 else t['trunk'][0], t['trunk'][1][::2] if len(t['trunk'][0]) > 16 else t['trunk'][1], 8, u0, du, 0.5)
        TP, TN, TU, TT, TC = [p], [n], [uv], [tr], []
        h = np.clip(p[:, 1] / t['H'], 0, 1)
        crown0 = {'fir': 0.05, 'pine': 0.42, 'birch': 0.3}[sp]
        ao = np.clip(1.0 - 0.55 * (h - crown0) / 0.35, 0.45, 1) * np.clip(0.55 + p[:, 1] * 0.6, 0.55, 1)
        if sp == 'fir':
            ao = np.clip(0.5 + p[:, 1] * 0.3, 0.5, 0.8)
        orange = np.clip((h - 0.28) / 0.3, 0, 1) if sp == 'pine' else np.clip(1 - p[:, 1] / 1.3, 0, 1) if sp == 'birch' else np.clip(p[:, 1] * 0.7, 0, 1)
        TC.append(np.stack([ao, 0.25 * h ** 2, orange, h * 0 + 1], 1))
        if sp == 'birch':
            for path, rr in t['limbs']:
                off = sum(len(a) for a in TP)
                p, n, uv, tr = TL.tube(path[[0, 3, 6]], rr[[0, 3, 6]] * 1.15, 3, u0, du, 0.5)
                TP.append(p); TN.append(n); TU.append(uv); TT.append(tr + off)
                hh = np.clip(p[:, 1] / t['H'], 0, 1)
                TC.append(np.stack([0.42 + 0 * hh, 0.25 * hh ** 2, 0.55 + 0 * hh, 0 * hh + 1], 1))
        P, U, T, C4, NN = [], [], [], [], []
        H = t['H']
        axx = t['trunk'][0]
        axc = lambda y: np.stack([np.interp(y, axx[:, 1], axx[:, 0]), np.interp(y, axx[:, 1], axx[:, 2])], -1)

        def push(p, u, tt, reach_ref, inner=0.0):
            off = sum(len(a) for a in P)
            P.append(p); U.append(u); T.append(tt + off)
            c = axc(p[:, 1])
            o = np.stack([p[:, 0] - c[:, 0], 0 * p[:, 0], p[:, 2] - c[:, 1]], 1)
            d = np.linalg.norm(o, axis=1)
            nn = o / np.maximum(d, 1e-3)[:, None]
            f = np.clip(d / reach_ref, 0, 1)
            hh = np.clip(p[:, 1] / H, 0, 1)
            nn = nn * (0.35 + 0.65 * f)[:, None] + np.array([0, 1, 0]) * (0.45 + 0.5 * hh ** 2)[:, None]
            NN.append(nn / np.linalg.norm(nn, axis=1, keepdims=True))
            ao = np.clip(0.30 + 0.70 * f ** 1.1 + inner, 0.2, 1) * (0.72 + 0.28 * hh)
            flex = 0.25 * hh ** 2 + 0.35 * f * 0.6
            C4.append(np.stack([ao, flex, np.full(len(p), r.uniform()), np.ones(len(p))], 1))

        if sp == 'birch':
            c0 = np.array([np.median([q[0][0] for q in t['twigs']]), 0, np.median([q[0][2] for q in t['twigs']])])
            for k, (p0, s, az, tilt) in enumerate(t['twigs']):
                c = cells['birch'][k % 4]
                R = TL.roty(az) @ TL.rotz(tilt) * s
                hw = BC * 0.7
                q = np.array([[x, y, 0.0] for y in (BTOP, (BTOP + BBOT) / 2, BBOT) for x in (-hw, hw)])
                q[2:4, 2] = 0.12
                m = r.integers(2)
                u = np.array([[c[0] + c[2] * (1 - a if m else a), c[1] + c[3] * b] for b in (0, 0.5, 1) for a in (0, 1)])
                tt = np.array([[0, 2, 1], [1, 2, 3], [2, 4, 3], [3, 4, 5]])
                rr = 0.8 + 2.4 * math.sin(math.pi * np.clip((p0[1] / H - 0.16) / 0.92, 0, 1)) ** 0.8 * H / 15
                push(q @ R.T + p0, u, tt, rr)
        else:
            rep = FREP if sp == 'fir' else PREP
            asp = np.array([b.L / b.W for b in rep])
            for b, Mx, base in t['items']:
                i = int(np.argmin(np.abs(np.log(asp / (b.L / b.W))) + r.uniform(0, 0.35, 4)))
                small = np.linalg.norm(Mx[:, 0]) * b.L < 1.0
                p, u, tt = TL.card_branch(b, rep[i], *cells[sp][i], Mx, base, None, bool(r.integers(2)),
                                          layers=1, segs=1 if small else 2 if sp == 'fir' else 3)
                hh = base[1] / H
                ref = 3.0 * (1 - hh) ** 0.75 + 0.3 if sp == 'fir' else 3.3
                push(p, u, tt, ref)
        prims.append((name + '_trunk', np.vstack(TP), np.vstack(TN), np.vstack(TU), np.vstack(TC), np.vstack(TT)))
        prims.append((name + '_leaf', np.vstack(P), np.vstack(NN), np.vstack(U), np.vstack(C4), np.vstack(T)))
        info[name] = dict(H=round(float(H), 2), trunk=len(prims[-2][5]), leaf=len(prims[-1][5]))
    write_glb(OUT + '/world-trees.glb', prims)
    print(json.dumps(info, indent=1), os.path.getsize(OUT + '/world-trees.glb'))

if 'imp' in STAGES:
    import blrender as B
    import bpy
    from mathutils import Matrix
    names = list(TREES)
    IW, IH, W, HH = 341, 682, 11.0, 22.0
    imp = np.zeros((2048, 2048, 4), np.float32)
    if ONLY:
        imp = np.asarray(Image.open(OUT + '/impostors.png'), np.float32) / 255
    C3 = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0.0]])

    def inst(me, M3, base):
        o = bpy.data.objects.new('i', me)
        m = C3 @ M3 @ C3.T
        X = Matrix(m.tolist()).to_4x4()
        X.translation = (C3 @ base).tolist()
        o.matrix_world = X
        bpy.context.scene.collection.objects.link(o)

    for k, name in enumerate(names):
        sp, t = TREES[name]
        if not name.startswith(ONLY):
            continue
        B.reset(16)
        M = mats(B)
        u0, du = STRIP[sp]
        p, n, uv, tr = TL.tube(*t['trunk'], 14, u0, du, 0.5)
        B.add_mesh('trunk', p, tr, uv, M['barkatlas'])
        if sp == 'birch':
            for path, rr in t['limbs']:
                p, n, uv, tr = TL.tube(path, rr, 5, u0, du, 0.5)
                B.add_mesh('l', p, tr, uv, M['barkatlas'])
            cl = []
            for i in range(4):
                o = add_cluster(B, M, 100 + i)
                cl.append([x.data for x in o])
                for x in o:
                    bpy.data.objects.remove(x)
            for j, (p0, s, az, tilt) in enumerate(t['twigs']):
                for me in cl[j % 4]:
                    inst(me, TL.roty(az) @ TL.rotz(tilt) * s, p0)
        else:
            cachem = {}
            for b, Mx, base in t['items']:
                if id(b) not in cachem:
                    a = B.add_mesh('b', b.bark[0], b.bark[2], b.bark[1], M['firb' if sp == 'fir' else 'pineb'])
                    c = B.add_mesh('t', b.twig[0], b.twig[2], b.twig[1], M['firt' if sp == 'fir' else 'pinet'])
                    cachem[id(b)] = (a.data, c.data)
                    bpy.data.objects.remove(a); bpy.data.objects.remove(c)
                for me in cachem[id(b)]:
                    inst(me, Mx, np.asarray(base, float))
        # Cellen täcker trädets egen höjd (skala sparas i JSON).
        hh = t['H'] + 0.9
        ww = hh / 2
        for v in range(2):
            a = v * 1.9 + 0.3
            im = B.render((0, hh / 2 - 0.1, 0), (math.cos(a), 0, math.sin(a)), (0, 1, 0), ww, hh, IW * 2, IH * 2)
            pm = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]]).reshape(IH, 2, IW, 2, 4).mean((1, 3))
            if sp == 'pine':  # orange övre stam ligger i vertexfärgen i nätet; här räcker texturen
                pass
            full = np.dstack([np.clip(pm[..., :3] / np.maximum(pm[..., 3:], 1e-3), 0, 1), pm[..., 3]])
            full[:2] = 0; full[:, :2] = 0; full[:, -2:] = 0
            c = (k * 2 + v)
            x, y = (c % 6) * IW, (c // 6) * IH
            imp[y:y + IH, x:x + IW] = dilate(full)
        print(name, 'impostor klar', flush=True)
    png(imp, OUT + '/impostors.png')
    json.dump({n: round(TREES[n][1]['H'] + 0.9, 3) for n in names}, open(OUT + '/impostors.json', 'w'))
