"""Bakar vinterbanans kartor. Kör: python bake.py <layout.json> <källmapp> <public/textures> [namn ...]"""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter as blur, zoom

L = json.load(open(sys.argv[1])); src, out = sys.argv[2], sys.argv[3]; only = sys.argv[4:]
rng = np.random.default_rng(7)
def want(n): return not only or n in only
def save(a, name, q=90):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)); im.save(f'{out}/winter-{name}.webp', quality=q, method=6)
def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def noise(n, sig, seed):
    a = blur(np.random.default_rng(seed).standard_normal((n, n)).astype(np.float32), sig, mode='wrap'); return a / a.std()
def trail_dist(X, Z):
    d = np.full(X.shape, 1e9, np.float32); t = np.array(L['trail']).reshape(-1, 2)
    for a, b in zip(t[:-1], t[1:]):
        e = b - a; k = np.clip(((X - a[0]) * e[0] + (Z - a[1]) * e[1]) / (e @ e), 0, 1)
        d = np.minimum(d, (X - a[0] - e[0] * k) ** 2 + (Z - a[1] - e[1] * k) ** 2)
    return np.sqrt(d)

if want('snow'):
    # rg = lutning i världens x/z, b = ljushet (sprickor och gropar)
    n = np.asarray(Image.open(f'{src}/snow_02_nor_gl_1k.jpg').convert('RGB')) / 255.
    d = np.asarray(Image.open(f'{src}/snow_02_diff_1k.jpg').convert('L')) / 255.
    b = np.clip(d / np.percentile(d, 60), 0, 1.0)
    save(np.dstack([n[..., 0], 1 - n[..., 1], b]), 'snow', 88)

if want('light'):
    N, H = 1536, L['half']
    c = ((np.arange(N) + .5) / N * 2 - 1) * H; X, Z = np.meshgrid(c.astype(np.float32), c.astype(np.float32))
    num = np.zeros((N, N), np.float32); den = np.full((N, N), 1e-5, np.float32)
    # Bänk, räcken och stenar: låga saker med kort skugga (samma lägen som i props.ts)
    small = [(-7.2 + math.cos(1.45) * s, 3.2 - math.sin(1.45) * s, .13, .75, .7) for s in np.linspace(-.8, .8, 9)]
    for x, z, a in ((-4.5, -14.5, -.55), (-2.2, -12.8, -.8), (-6.7, -16.6, -.8)):
        small += [(x + math.cos(a) * s, z - math.sin(a) * s, .06, 1., 1.) for s in (-1.3, 1.3)] + [(x + math.cos(a) * s, z - math.sin(a) * s, .13, .45, .8) for s in np.linspace(-1.2, 1.2, 11)]
    for x, z, k in ((-13.2, -9.2, .55), (15.6, -10.8, .8), (17.2, 6.2, .7), (-15.6, 11.5, .6), (-14.2, -8.6, .42), (12, -19, .9), (-18.6, 1, .75), (9, -14.9, .45)): small.append((x, z, .7 * k, .9, .5 * k))
    for l in L['lamps']:
        lx, ly, lz = l['pos']; dx, dz = X - lx, Z - lz; D = np.hypot(dx, dz) + 1e-4; ux, uz = dx / D, dz / D
        w = l['power'] * ly / (D * D + ly * ly) ** 1.5; vis = np.ones_like(D)
        occ = [(l['x'], l['z'], .075, 1., 99)] + small
        for t in L['trees']:
            if math.hypot(t['x'] - lx, t['z'] - lz) > 26: continue
            occ.append((t['x'], t['z'], (.2 if t['kind'] < 6 else .12) * t['scale'], 1., 99))
            if t['kind'] < 3: occ.append((t['x'], t['z'], 1.5 * t['scale'], .7, 99))
        for x, z, r, k, hh in occ:
            al = (x - lx) * ux + (z - lz) * uz; pe = np.abs((x - lx) * uz - (z - lz) * ux)
            pen = .012 + .07 * np.clip((D - al) / D, 0, 1) + (.5 if r > 1 else 0)
            vis *= 1 - k * (1 - ss(r - pen, r + pen, pe)) * ss(0, .3, al) * ss(al, al + .15, D) * (1 - ss(.9, 1.1, D / (np.maximum(al, .2) * ly / max(ly - hh, .3))) if hh < 9 else 1)
        num += w * vis; den += w
    # utanför lampornas räckvidd spelar värdet ingen roll
    vis = num / den
    op = 1 - .6 * blur(zoom(np.array(L['mask'], np.float32).reshape(L['n'], L['n']), N / L['n'], order=1), 12)
    for t in L['trees']:
        d2 = (X - t['x']) ** 2 + (Z - t['z']) ** 2; r = (2. if t['kind'] < 3 else 1.1) * t['scale']
        op *= 1 - (.45 if t['kind'] < 3 else .22) * np.exp(-d2 / (r * r)); op *= 1 - .35 * np.exp(-d2 / .12)
    for x, z, r, k, hh in small: op *= 1 - (.16 if r < .2 else .5) * np.exp(-((X - x) ** 2 + (Z - z) ** 2) / (r * r * (3.5 if r < .2 else 1.6)))
    d = trail_dist(X, Z) + .07 * noise(N, 5, 2) + .05 * noise(N, 2, 3)
    path = 1 - ss(.42, .82, d)
    path *= .82 + .18 * np.clip(noise(N, 2.5, 4) * .5 + .5, 0, 1)
    save(np.dstack([vis, op, path]), 'light', 90)

if want('tracks'):
    N, T = 1024, L['tracks']; px = 2 * T['half'] / N
    c = ((np.arange(N) + .5) / N * 2 - 1) * T['half']; X, Z = np.meshgrid(c + T['x'], c + T['z'])
    h = np.zeros((N, N), np.float32); rim = np.zeros_like(h)
    def step(x, z, a, side, depth):
        """Ett skoavtryck, a = gångriktning."""
        ca, sa = math.cos(a), math.sin(a); x += -sa * .085 * side; z += ca * .085 * side
        i0, i1 = [int(np.clip((x - T['x'] + T['half'] + s * .3) / px, 0, N)) for s in (-1, 1)]; j0, j1 = [int(np.clip((z - T['z'] + T['half'] + s * .3) / px, 0, N)) for s in (-1, 1)]
        if i1 <= i0 or j1 <= j0: return
        s = np.s_[j0:j1, i0:i1]; u = (X[s] - x) * ca + (Z[s] - z) * sa; v = -(X[s] - x) * sa + (Z[s] - z) * ca
        f = np.minimum(np.hypot((u - .06) / .095, v / .053), np.hypot((u + .085) / .062, v / .04)); f = np.minimum(f, np.hypot(u / .11, v / .036))
        tread = .0035 * np.sin(u * 230) * (f < .9)
        h[s] = np.minimum(h[s], -(depth - tread) * (1 - ss(.86, 1.12, f)) + 0.0); rim[s] = np.maximum(rim[s], .008 * np.exp(-((f - 1.28) / .16) ** 2))
    def walk(pts, depth=.035, stride=.68):
        side = 1
        for (ax, az), (bx, bz) in zip(pts[:-1], pts[1:]):
            n = max(1, round(math.hypot(bx - ax, bz - az) / stride)); a = math.atan2(bz - az, bx - ax)
            for k in range(n):
                t = (k + rng.uniform(-.06, .06)) / n; step(ax + (bx - ax) * t + rng.normal(0, .02), az + (bz - az) * t + rng.normal(0, .02), a + rng.normal(0, .09) + side * .1, side, depth * rng.uniform(.8, 1.2)); side = -side
    # Upptrampat runt korgen
    r = np.hypot(X, Z); packed = 1 - ss(.75, 1.75, r + .16 * noise(N, 22, 5))
    lane = 1 - ss(.1, .75, np.abs(X - .12 * np.sin(Z * 1.3)) + .1 * noise(N, 18, 6)); lane *= ss(-.2, .6, Z) * .55
    for _ in range(95):
        a, d = rng.uniform(0, 6.283), abs(rng.normal(0, .5)) + .38; step(math.cos(a) * d, math.sin(a) * d, a + rng.choice([1.57, -1.57, 3.14]) + rng.normal(0, .5), rng.choice([-1, 1]), rng.uniform(.014, .03))
    walk([(.25, 8.3), (.4, 5), (.2, 2.6), (.35, .9)]); walk([(-.3, .9), (-.45, 3.2), (-.25, 6), (-.5, 8.3)]); walk([(.7, 8.3), (.9, 5.2), (.55, 2.4), (.5, .8)], .028)
    walk([(-5.4, 1.7), (-3.2, 1.3), (-1, .35)]); walk([(-.8, -.6), (-2.6, -3.2), (-4.4, -5)]); walk([(.6, -.7), (1.6, -2.4), (1.9, -3.3), (1.0, -2.9), (.2, -.9)]); walk([(.8, .4), (2.9, .9), (3.4, .4), (1.0, -.1)], .04)
    walk([(-3.9, 6.9), (-1.6, 5.1), (-.2, 4.6)])
    h = blur(h, .7) + blur(rim, .8) * (h > -.004)
    h += packed * (.0035 * noise(N, 3.2, 8) + .002 * noise(N, 1.3, 9) - .018) + lane * (.003 * noise(N, 3, 10) - .008)
    # En disc har legat här
    gz, gx = np.gradient(h, px)
    ao = np.clip(1 - 13 * np.clip(blur(h, 5) - h, 0, .05), .5, 1) * (1 - .1 * packed)
    save(np.dstack([.5 - gx * .42, .5 - gz * .42, ao]), 'tracks', 90)

if want('basket-shadow'):
    B, S = L['basket'], L['shadow']; N, K = 768, 3; M = N * K; lp = np.array(L['lamps'][0]['pos']); acc = np.zeros((N, N), np.float32)
    ang = lambda n: np.arange(n + 1) / n * 2 * math.pi
    ring = lambda r, y, n=64: np.stack([np.cos(ang(n)) * r, np.full(n + 1, y), np.sin(ang(n)) * r], 1)
    lines = [(np.array([[0, 0, 0], [0, B['poleTop'], 0]]), B['poleRadius'] * 2)]
    rh, cr, cb = B['rimHeight'], B['cageRadius'], B['rimHeight'] - B['cageDepth']
    lines += [(ring(cr, rh), .016)] + [(ring(cr, y), .008) for y in (rh - .07, rh - .14, cb)] + [(ring(cr * k, cb), .006) for k in (.75, .5, .25)]
    for a in ang(B['cageUprights'])[:-1]:
        p = lambda r, y: [math.cos(a) * r, y, math.sin(a) * r]
        lines.append((np.array([p(cr, rh), p(cr, cb), p(.03, cb)]), .008))
    for k in range(30): lines.append((ring(B['bandRadius'], B['bandBottom'] + (B['bandTop'] - B['bandBottom']) * k / 29), .008))
    for a in ang(6)[:-1]: lines.append((np.array([[0, B['bandTop'], 0], [math.cos(a) * .3, B['bandTop'], math.sin(a) * .3]]), .012))
    for n, r in ((B['outerStrands'], B['outerTopRadius']), (B['innerStrands'], B['innerTopRadius'])):
        for a in ang(n)[:-1]:
            t = np.linspace(0, 1, 9); rr = r + (B['chainBottomRadius'] - r) * t - .05 * r / .27 * np.sin(t * math.pi) ; y = B['chainTop'] + (B['chainBottomY'] - B['chainTop']) * t
            lines.append((np.stack([np.cos(a) * rr, y, np.sin(a) * rr], 1), .011))
    for k in range(14):
        a, q = k * 2.4, .055 * math.sqrt((k + .5) / 14); p0 = lp + [math.cos(a) * q, .07 * math.sin(k * 1.7), math.sin(a) * q]
        im = Image.new('L', (M, M), 0); dr = ImageDraw.Draw(im)
        for pts, w in lines:
            s = p0[1] / (p0[1] - pts[:, 1]); g = p0 + (pts - p0) * s[:, None]
            u = ((g[:, 0] - S['x']) / S['half'] * .5 + .5) * M; v = ((g[:, 2] - S['z']) / S['half'] * .5 + .5) * M
            for i in range(len(u) - 1): dr.line([u[i], v[i], u[i + 1], v[i + 1]], fill=255, width=max(1, round(w * (s[i] + s[i + 1]) / 2 / (2 * S['half']) * M)))
        acc += np.asarray(im.resize((N, N), Image.BOX), np.float32) / 255 / 14
    save(1 - acc * .95, 'basket-shadow', 92)

if want('twigs'):
    # Kala björkkvistar med rimfrost, fyra rutor med fästet upptill i mitten.
    C, K = 512, 3; res = Image.new('RGBA', (C * 4, C))
    for cell in range(4):
        im = Image.new('RGBA', (C * K, C * K), (92, 88, 96, 0)); dr = ImageDraw.Draw(im); r = np.random.default_rng(cell + 30); segs = []
        def grow(x, y, a, ln, w, lvl):
            n = 9
            for i in range(n):
                a += r.normal(0, .09) + (math.pi / 2 - a) * (.10 if lvl else .05)
                nx, ny = x + math.cos(a) * ln / n, y + math.sin(a) * ln / n; segs.append((x, y, nx, ny, w * (1 - .6 * i / n)))
                x, y = nx, ny
                if lvl < 3 and i > 0 and r.random() < (.62, .5, .25)[lvl]: grow(x, y, a + r.choice([-1, 1]) * r.uniform(.35, .85), ln * r.uniform(.4, .62) * (1 - .04 * i), w * .6, lvl + 1)
        for a in (.75, 1.2, 1.57, 1.95, 2.4): grow(.5 + (a - 1.57) * -.03, .005, a + r.normal(0, .08), r.uniform(.62, .86), 4.6, 0)
        for x, y, X1, Y1, w in segs:
            p = lambda q, o=0: (q * C + o) * K
            if max(x, X1) > .985 or min(x, X1) < .015 or Y1 > .985: continue
            ww = max(1.6, w); dr.line([p(x), p(y), p(X1), p(Y1)], fill=(62, 46, 44, 255), width=round(ww * K))
            if r.random() < .75: dr.line([p(x), p(y, -ww * .3), p(X1), p(Y1, -ww * .3)], fill=(186, 194, 208, 255), width=max(1, round(ww * .5 * K)))
        res.paste(im.resize((C, C), Image.LANCZOS), (cell * C, 0))
    a = np.asarray(res).copy(); m = a[..., 3] < 8; a[m, :3] = (120, 120, 130)
    Image.fromarray(a).save(f'{out}/winter-twigs.webp', quality=88, method=6, exact=True)
