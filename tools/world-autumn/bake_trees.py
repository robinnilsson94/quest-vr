"""Bygger lövträden till Klubbhuset: lönn (tät, äggformad), bred ek/lönn, höga smala stammar och buske.
Kronan är lövknippen på kort, samlade i klumpar kring grenarnas ändar. Kör: python bake_trees.py <public>
Vertexfärg: r = ocklusion, g = vajning, b = slump per knippe (stam: 1 = gren)."""
import json, math, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE + '/../world')
from glb import write_glb

PUB = sys.argv[1]
UP = np.array([0, 1.0, 0])


def tube(path, radii, sides, u0, du, vs):
    path = np.asarray(path, float)
    tan = np.gradient(path, axis=0)
    tan /= np.linalg.norm(tan, axis=1, keepdims=True)
    d = np.r_[0, np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))]
    P, N, U, T = [], [], [], []
    for i in range(len(path)):
        ref = np.array([1.0, 0, 0]) if abs(tan[0][0]) < 0.8 else np.array([0, 0, 1.0])
        a = ref - tan[i] * (ref @ tan[i]); a /= np.linalg.norm(a)
        b = np.cross(tan[i], a)
        for s in range(sides + 1):
            t = 2 * math.pi * s / sides
            nn = math.cos(t) * a + math.sin(t) * b
            P.append(path[i] + nn * radii[i]); N.append(nn); U.append([u0 + du * s / sides, d[i] * vs])
    for i in range(len(path) - 1):
        for s in range(sides):
            k = i * (sides + 1) + s
            T += [[k, k + 1, k + sides + 1], [k + 1, k + sides + 2, k + sides + 1]]
    return np.array(P), np.array(N), np.array(U), np.array(T)


# Remsor i world-bark: gran, tall, björk
STRIP = {'grey': (0.004, 0.325), 'pale': (0.670, 0.326)}

SPEC = {
    # H höjd, crown0 kronans fot, R bredd, prof kronprofil, klumpar, kort per klump, kortstorlek, celler, stammar
    'maple0': dict(H=12.0, c0=1.3, R=3.7, prof='egg', blobs=30, per=11, size=1.75, cells=(0, 1), bark='grey', stems=1, br=1.15, seed=1),
    'maple1': dict(H=9.5, c0=1.2, R=3.4, prof='egg', blobs=25, per=11, size=1.65, cells=(0, 1), bark='grey', stems=1, br=1.15, seed=2),
    'broad0': dict(H=9.0, c0=1.1, R=4.8, prof='dome', blobs=30, per=11, size=1.8, cells=(0, 1), bark='grey', stems=2, br=1.4, seed=3),
    'broad1': dict(H=7.6, c0=0.9, R=4.0, prof='dome', blobs=25, per=11, size=1.7, cells=(1, 0), bark='grey', stems=2, br=1.3, seed=4),
    'tall0': dict(H=18.5, c0=8.0, R=2.5, prof='tall', blobs=27, per=5, size=1.6, cells=(3, 2), bark='pale', stems=2, br=0.85, seed=5),
    'tall1': dict(H=17.0, c0=7.0, R=2.9, prof='tall', blobs=30, per=5, size=1.6, cells=(3, 2), bark='pale', stems=3, br=0.9, seed=6),
    'tall2': dict(H=15.5, c0=5.0, R=2.7, prof='tall', blobs=30, per=6, size=1.6, cells=(2, 3), bark='pale', stems=1, br=0.95, seed=7),
    'bush': dict(H=3.4, c0=0.15, R=2.1, prof='dome', blobs=13, per=9, size=1.35, cells=(2, 2), bark='grey', stems=3, br=0.9, seed=8),
}


def profile(kind, t):
    if kind == 'egg':
        return math.sin(math.pi * min(1, 0.10 + 0.90 * t) ** 0.72) ** 0.72 if t < 1 else 0
    if kind == 'dome':
        return max(0.0, 1 - (max(0, t - 0.30) / 0.72) ** 2.2) ** 0.55 * min(1, 0.72 + t)
    return math.sin(math.pi * (0.10 + 0.86 * t) ** 0.85) ** 0.7


def build(s):
    r = np.random.default_rng(s['seed'] * 17)
    H, c0, R = s['H'], s['c0'], s['R']
    TR = [[] for _ in range(5)]
    u0, du = STRIP[s['bark']]

    def add_tube(path, rad, sides, limb):
        p, n, u, t = tube(path, rad, sides, u0, du, 0.5)
        off = sum(len(a) for a in TR[0])
        h = np.clip(p[:, 1] / H, 0, 1)
        inside = np.clip((p[:, 1] - c0) / (0.35 * H), 0, 1)
        ao = np.clip(1 - (0.18 if s['prof'] == 'tall' else 0.62) * inside, 0.3, 1) * np.clip(0.5 + p[:, 1] * 0.8, 0.5, 1)
        for a, b in zip(TR, (p, n, u, np.stack([ao, 0.25 * h ** 2, np.full(len(p), limb), np.ones(len(p))], 1), t + off)):
            a.append(b)

    # Stammar
    stems = []
    for k in range(s['stems']):
        a = k * 6.28 / s['stems'] + r.uniform(0, 1.5)
        spread = (0 if s['stems'] == 1 else (0.10 if s['prof'] == 'tall' else 0.28) * R)
        top = H * (0.97 if k == 0 else r.uniform(0.8, 0.92)) * (0.93 if s['prof'] != 'tall' else 1)
        m = 11
        f = np.linspace(0, 1, m)
        ph = r.uniform(0, 6.28, 2)
        wob = 0.018 * H * f
        x = math.cos(a) * (0.12 * (s['stems'] > 1) + spread * f ** 0.8) + wob * np.sin(f * 6 + ph[0])
        z = math.sin(a) * (0.12 * (s['stems'] > 1) + spread * f ** 0.8) + wob * np.sin(f * 5 + ph[1])
        path = np.stack([x, -0.2 + f * (top + 0.2), z], 1)
        base = (0.0085 if s['prof'] == 'tall' else 0.0155) * H * (1 if s['stems'] == 1 else 0.75)
        rad = base * (1 - f) ** 0.8 + 0.012 + base * 0.45 * np.exp(-f * H * 2.2)
        add_tube(path, rad, 7, 0)
        stems.append((path, rad))
    # Klumpar i kronan, spridda med gyllene vinkeln; varje klump får en gren
    B = []
    n = s['blobs']
    for i in range(n):
        t = ((i + 0.5) / n) ** (0.85 if s['prof'] != 'tall' else 0.9)
        y = c0 + (H - c0) * (0.05 + 0.90 * t)
        w = R * profile(s['prof'], t)
        a = i * 2.39996 + r.normal(0, 0.3)
        q = w * (0.66 + 0.16 * r.uniform()) if i % 5 else w * 0.2
        br = s['br'] * r.uniform(0.8, 1.2) * (0.75 + 0.4 * min(1, w / R))
        path, rad = stems[i % len(stems)]
        c = np.array([math.cos(a) * q, y, math.sin(a) * q])
        if s['prof'] == 'tall':
            c[[0, 2]] += [np.interp(y, path[:, 1], path[:, j]) for j in (0, 2)]
        B.append((c, br))
        # Gren: från stammen en bit längre ned, uppåtböjd
        y0 = max(0.25 * H if s['prof'] == 'tall' else 0.5, y - max(0.5, q * (1.35 if s['prof'] == 'tall' else 0.8)))
        y0 = min(y0, path[-1, 1] - 0.3)
        p0 = np.array([np.interp(y0, path[:, 1], path[:, j]) for j in range(3)])
        mid = p0 * 0.45 + c * 0.55 + np.array([math.cos(a), -0.5, math.sin(a)]) * 0.10 * q
        r0 = min(0.6 * np.interp(y0, path[:, 1], rad), 0.012 + 0.014 * np.linalg.norm(c - p0))
        add_tube([p0, mid, c + (c - mid) * 0.35], [r0, r0 * 0.65, 0.006], 4 if s['prof'] == 'tall' else 3, 1)
    P, N, U, C, T = [], [], [], [], []
    C0 = np.array([0, c0 + (H - c0) * 0.42, 0])
    cen = np.array([b[0] for b in B]); rr = np.array([b[1] for b in B])
    k = 0
    for bi, (c, br) in enumerate(B):
        for j in range(s['per']):
            # Riktning ut från klumpen, helst uppåt och utåt från kronan
            out = c - C0; out[1] *= 0.6
            out = out / max(np.linalg.norm(out), 1e-3)
            d = r.normal(0, 1, 3) + out * 0.9 + UP * 0.25
            d /= np.linalg.norm(d)
            p = c + d * br * r.uniform(0.45, 0.95) * np.array([1, 0.85, 1])
            if p[1] < 0.35:
                p[1] = 0.35 + r.uniform(0, 0.4)
            # Kortet: växer utåt/uppåt från klumpen, ytan vriden mot slumpad riktning
            v = d * 0.9 + UP * (0.55 if s['prof'] != 'tall' else 0.25) + r.normal(0, 0.45, 3)
            v /= np.linalg.norm(v)
            face = r.normal(0, 1, 3) + d * 0.8
            u = np.cross(v, face); u /= np.linalg.norm(u)
            nn = np.cross(u, v)
            sz = s['size'] * r.uniform(0.75, 1.12)
            cell = s['cells'][0] if r.uniform() < 0.65 else s['cells'][1]
            mir = r.integers(2)
            base = p - v * sz * 0.45
            off = k * 6
            rnd = r.uniform()
            for q in (0, 0.5, 1):
                for e in (0, 1):
                    x = base + v * sz * q + u * sz * (e - 0.5) + nn * sz * (0.10 if q == 0.5 else 0)
                    P.append(x)
                    cu = (1 - e) if mir else e
                    U.append([(cell + 0.004 + 0.992 * cu) / 4, 1 - q])
                    # Ljusnormal: klumpens rundning plus hela kronans
                    o = (x - C0) * np.array([1 / R, 0.8 / (H - c0) * 1.6, 1 / R])
                    o /= max(np.linalg.norm(o), 1e-3)
                    e1 = (x - c) / max(np.linalg.norm(x - c), 1e-3)
                    nr = o * 0.55 + e1 * 0.65 + UP * 0.15
                    N.append(nr / np.linalg.norm(nr))
                    # Ocklusion: hur djupt punkten ligger bland de andra klumparna, mest de ovanför
                    dd = cen - x
                    dist = np.linalg.norm(dd, axis=1)
                    above = np.clip(0.5 + dd[:, 1] / np.maximum(dist, 1e-3), 0, 1)
                    occ = np.sum(np.clip(1.5 - dist / (rr * 1.15), 0, 1) * above)
                    ao = math.exp(-occ * (0.80 if s['prof'] != 'tall' else 0.60)) * 1.22
                    hh = x[1] / H
                    C.append([np.clip(ao, 0.12, 1), np.clip(0.25 * hh ** 2 + 0.16 * q, 0, 1), rnd, 1])
            for a, b in ((0, 2), (2, 4)):
                T += [[off + a, off + a + 1, off + b], [off + a + 1, off + b + 1, off + b]]
            k += 1
    return [np.vstack(x) for x in TR], [np.array(x) for x in (P, N, U, C, T)]


prims, heights = [], {}
for name, s in SPEC.items():
    a, b = build(s)
    prims += [(name + '_trunk', *a), (name + '_leaf', *b)]
    top = float(b[0][:, 1].max())
    wide = float(np.abs(b[0][:, [0, 2]]).max())
    heights[name] = (round(top, 2), round(wide, 2))
    print(name, 'höjd', heights[name], 'trianglar', len(a[4]), len(b[4]))
fn = PUB + '/models/autumn-trees.glb'
write_glb(fn, prims)
print(json.dumps(heights), os.path.getsize(fn) // 1024, 'kB')
