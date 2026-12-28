"""Läser MakeHuman-data (CC0) ur npm-paketet ara3d-data och bygger kropp, kläder och vikter.

Alla koordinater ut är Blender-rymd i meter: Z upp, figuren tittar mot +Y (= -Z i glTF), fötterna på z=0.
"""
import gzip, json, os, struct
import numpy as np

SRC = os.environ.get('MH_ASSETS', '/tmp/h/dl/npm/ara3d-data/package/assets')
TEX = SRC + '/textures/'
_T = {'Uint32Array': '<u4', 'Uint8Array': 'u1', 'Float32Array': '<f4', 'Int16Array': '<i2', 'Uint16Array': '<u2', 'Int8Array': 'i1', 'Int32Array': '<i4'}


def pack(name):
    b = gzip.decompress(open(f'{SRC}/{name}', 'rb').read())
    n = struct.unpack('<I', b[4:8])[0]
    head = json.loads(b[8:8 + n])
    arr = {a['name']: np.frombuffer(b, _T[a['type']], a['length'], 8 + n + a['offset']) for a in head['arrays']}
    return head['meta'], arr


class Body:
    def __init__(self, targets):
        self.meta, a = pack('base.pack')
        self.a = a
        v = a['positions'].reshape(-1, 3).astype(float).copy()
        tm, ta = pack('targets.pack')
        for name, w in targets.items():
            off, n, scale = tm['targets'][name]
            idx, d = self._target(ta, off, n, scale)
            v[idx] += d * w
        self.raw = v
        self.floor = v[:13380, 1].min()
        self.faces = a['faceVerts'].reshape(-1, 4)
        self.fuv = a['faceUVs'].reshape(-1, 4)
        self.uvs = a['uvs'].reshape(-1, 2)
        self.bones = {b['name']: b for b in self.meta['bones']}
        names = [b['name'] for b in self.meta['bones']]
        self.weights = [dict((names[b], w) for b, w in zip(a['wBone'][s:e], a['wVal'][s:e]))
                        for s, e in zip(a['wOff'][:-1], a['wOff'][1:])]

    def _target(self, ta, off, n, scale):
        sl = slice(off, off + n)
        ax = [(ta[c + 'lo'][sl].astype(np.uint16) | (ta[c + 'hi'][sl].astype(np.uint16) << 8)).view(np.int16) for c in 'xyz']
        return np.cumsum(ta['idx'][sl].astype(np.int64)), np.stack([np.cumsum(x.astype(np.int64)) for x in ax], -1) * scale

    def conv(self, p):
        p = np.asarray(p, float)
        return np.stack([-p[..., 0], p[..., 2], p[..., 1] - self.floor], -1) * 0.1

    @property
    def verts(self):
        return self.conv(self.raw)

    def joint(self, name):
        return self.conv(self.raw[self.meta['joints'][name]].mean(0))

    def clothes(self, name):
        """Passar in ett klädesplagg på den morfade kroppen (mhclo-formeln)."""
        m, a = pack(f'proxies/{name}.pack')
        r = a['refs'].reshape(-1, 3)
        w = a['weights'].reshape(-1, 3)
        o = a['offsets'].reshape(-1, 3)
        s = np.array([abs(self.raw[i][ax] - self.raw[j][ax]) / d for ax, (i, j, d) in enumerate(m['scale'])])
        p = (self.raw[r] * w[..., None]).sum(1) + o * s
        W = []
        for ri, wi in zip(r, w):
            d = {}
            for i, x in zip(ri, wi):
                for b, y in self.weights[i].items():
                    d[b] = d.get(b, 0) + max(x, 0) * y
            t = sum(d.values()) or 1
            W.append({b: y / t for b, y in d.items()})
        n = a['faceSizes']
        nmax = len(a['faceVerts']) // len(n)
        return dict(verts=self.conv(p), faces=a['faceVerts'].reshape(-1, nmax), fuv=a['faceUVs'].reshape(-1, nmax),
                    sizes=n, uvs=a['uvs'].reshape(-1, 2), weights=W, delete=a['deleteVerts'], meta=m)
