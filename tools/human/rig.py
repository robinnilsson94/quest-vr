"""Reducerat skelett (56 ben) ovanpå MakeHumans standardvikter, plus framåtkinematik."""
import numpy as np

FINGERS = {1: 'thumb', 2: 'index', 3: 'middle', 4: 'ring', 5: 'pinky'}


def norm(v):
    v = np.asarray(v, float); return v / np.linalg.norm(v)


def rot(axis, a):
    x, y, z = norm(axis); c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s],
                     [y * x * C + z * s, c + y * y * C, y * z * C - x * s],
                     [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])


def frame(y, x):
    """Ortonormal bas med Y längs benet och X så nära angiven axel som möjligt."""
    y = norm(y); x = norm(np.asarray(x, float) - np.dot(x, y) * y)
    return np.stack([x, y, np.cross(x, y)], 1)


def bone_map():
    m = {'root': 'pelvis', 'spine05': 'pelvis', 'spine04': 'spine1', 'spine03': 'spine1', 'spine02': 'spine2',
         'spine01': 'chest', 'neck01': 'neck', 'neck02': 'neck', 'neck03': 'neck'}
    for S in 'LR':
        s = '_' + S.lower()
        m[f'pelvis.{S}'] = 'pelvis'; m[f'breast.{S}'] = 'spine2'; m[f'clavicle.{S}'] = 'clavicle' + s
        m[f'shoulder01.{S}'] = ('clavicle' + s, 'upperarm' + s)
        m[f'upperarm01.{S}'] = 'upperarm' + s; m[f'upperarm02.{S}'] = 'upperarm_tw' + s
        m[f'lowerarm01.{S}'] = 'lowerarm' + s; m[f'lowerarm02.{S}'] = 'lowerarm_tw' + s
        m[f'wrist.{S}'] = 'hand' + s
        for k in range(1, 5): m[f'metacarpal{k}.{S}'] = 'hand' + s
        for f, n in FINGERS.items():
            for j in (1, 2, 3): m[f'finger{f}-{j}.{S}'] = f'{n}{j}{s}'
        m[f'upperleg01.{S}'] = m[f'upperleg02.{S}'] = 'thigh' + s
        m[f'lowerleg01.{S}'] = m[f'lowerleg02.{S}'] = 'shin' + s
        m[f'foot.{S}'] = 'foot' + s
        for t in range(1, 6):
            for j in (1, 2, 3): m[f'toe{t}-{j}.{S}'] = 'toe' + s
    return m


MAP = bone_map()


def remap(w, keep=4, collapse=None):
    d = {}
    for b, x in w.items():
        t = MAP.get(b, 'head')
        for n in (t if isinstance(t, tuple) else (t,)):
            n = collapse(n) if collapse else n
            d[n] = d.get(n, 0) + x / (2 if isinstance(t, tuple) else 1)
    top = sorted(d.items(), key=lambda kv: -kv[1])[:keep]
    s = sum(x for _, x in top) or 1
    return {n: x / s for n, x in top if x / s > .004}


class Rig:
    """names, parent, rest (4x4 i armaturrymd). Pose = lokal 3x3 per ben (och ev. flytt av pelvis)."""

    def __init__(self, body):
        J = body.joint
        self.names, self.parent, self.head, self.tail, self.rest = [], {}, {}, {}, {}
        up, fwd, side = np.array([0, 0, 1.]), np.array([0, 1., 0]), np.array([1., 0, 0])

        def add(n, p, h, t, x):
            self.names.append(n); self.parent[n] = p; self.head[n] = np.array(h); self.tail[n] = np.array(t)
            m = np.eye(4); m[:3, :3] = frame(self.tail[n] - self.head[n], x); m[:3, 3] = h; self.rest[n] = m

        H = lambda b: J(b + '____head')
        T = lambda b: J(b + '____tail')
        add('pelvis', None, H('spine05'), H('spine04'), side)
        add('spine1', 'pelvis', H('spine04'), H('spine02'), side)
        add('spine2', 'spine1', H('spine02'), H('spine01'), side)
        add('chest', 'spine2', H('spine01'), T('spine01'), side)
        add('neck', 'chest', H('neck01'), H('head'), side)
        add('head', 'neck', H('head'), T('head'), side)
        for S in 'LR':
            s = '_' + S.lower()
            add('clavicle' + s, 'chest', H(f'clavicle.{S}'), T(f'clavicle.{S}'), fwd)
            sh, el, wr = H(f'upperarm01.{S}'), H(f'lowerarm01.{S}'), H(f'wrist.{S}')
            # Armbågens böjaxel: vinkelrät mot armen, så att positiv vinkel för handen framåt.
            ax = np.cross(norm(el - sh), fwd)
            add('upperarm' + s, 'clavicle' + s, sh, H(f'upperarm02.{S}'), ax)
            add('upperarm_tw' + s, 'upperarm' + s, H(f'upperarm02.{S}'), el, ax)
            add('lowerarm' + s, 'upperarm_tw' + s, el, H(f'lowerarm02.{S}'), ax)
            add('lowerarm_tw' + s, 'lowerarm' + s, H(f'lowerarm02.{S}'), wr, ax)
            k = [H(f'finger{f}-1.{S}') for f in (2, 3, 4, 5)]
            across = norm(k[0] - k[3])                       # lillfinger -> pekfinger
            along = norm(k[1] - wr)
            palm = norm(np.cross(across, along)) * (1 if S == 'R' else -1)
            # palm pekar ut ur handflatan; kontrolleras mot tummen
            self.__dict__['palm' + s] = palm
            add('hand' + s, 'lowerarm_tw' + s, wr, k[1], across)
            for f, n in FINGERS.items():
                p = 'hand' + s
                for j in (1, 2, 3):
                    h, t = H(f'finger{f}-{j}.{S}'), T(f'finger{f}-{j}.{S}')
                    d = norm(t - h)
                    # X = böjaxel: positiv rotation böjer mot handflatan
                    x = np.cross(d, palm) if f > 1 else np.cross(d, norm(.45 * palm - .9 * across))
                    add(f'{n}{j}{s}', p, h, t, x); p = f'{n}{j}{s}'
            hip, kn, an = H(f'upperleg01.{S}'), H(f'lowerleg01.{S}'), H(f'foot.{S}')
            add('thigh' + s, 'pelvis', hip, kn, side)
            add('shin' + s, 'thigh' + s, kn, an, side)
            ball = J(f'toe2-1.{S}____head')
            add('foot' + s, 'shin' + s, an, ball, side)
            add('toe' + s, 'foot' + s, ball, J(f'toe2-3.{S}____tail'), side)
        self.local = {n: (np.linalg.inv(self.rest[self.parent[n]]) @ self.rest[n]) if self.parent[n] else self.rest[n]
                      for n in self.names}

    def fk(self, R, offs=None, names=None, roots=None):
        """R: {ben: 3x3 i benets egen vilobas}; offs: flytt i vilobas; roots: färdiga globala matriser."""
        G = dict(roots or {})
        for n in names or self.names:
            if n in G: continue
            m = np.eye(4)
            if n in R: m[:3, :3] = R[n]
            if offs and n in offs: m[:3, 3] = offs[n]
            L = self.local[n] @ m
            G[n] = G[self.parent[n]] @ L if self.parent[n] in G else L
        return G


def skin(verts, weights, G, rig):
    M = {n: G[n] @ np.linalg.inv(rig.rest[n]) for n in G}
    out = np.zeros_like(verts)
    for i, (v, w) in enumerate(zip(verts, weights)):
        h = np.append(v, 1); s = 0
        for n, x in w.items():
            out[i] += x * (M[n] @ h)[:3]; s += x
        out[i] /= s or 1
    return out
