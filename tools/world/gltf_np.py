"""Minimal glTF-läsare till numpy (hanterar delade bin-filer)."""
import json, os
import numpy as np

TYPES = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8}
COMPS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Gltf:
    def __init__(self, path):
        self.dir = os.path.dirname(path)
        self.g = json.load(open(path))
        self.buf = {}

    def accessor(self, i):
        a = self.g['accessors'][i]
        v = self.g['bufferViews'][a['bufferView']]
        b = v['buffer']
        if b not in self.buf:
            self.buf[b] = np.memmap(os.path.join(self.dir, self.g['buffers'][b]['uri']), np.uint8, 'r')
        dt, n = np.dtype(TYPES[a['componentType']]), COMPS[a['type']]
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        stride = v.get('byteStride', 0) or dt.itemsize * n
        if stride != dt.itemsize * n:
            raw = np.lib.stride_tricks.as_strided(self.buf[b][off:], (a['count'], dt.itemsize * n), (stride, 1))
            return np.ascontiguousarray(raw).view(dt).reshape(-1, n)
        return np.array(self.buf[b][off:off + a['count'] * dt.itemsize * n]).view(dt).reshape(-1, n)

    def prims(self, mesh):
        """[(materialnamn, pos, nrm, uv, tris)]"""
        out = []
        for p in self.g['meshes'][mesh]['primitives']:
            at = p['attributes']
            out.append((self.g['materials'][p['material']]['name'], self.accessor(at['POSITION']),
                        self.accessor(at['NORMAL']), self.accessor(at['TEXCOORD_0']) if 'TEXCOORD_0' in at else None,
                        self.accessor(p['indices']).reshape(-1, 3).astype(np.int64)))
        return out


def components(pos, tris, decimals=5):
    """Sammanhängande delar efter att vertexar svetsats på position."""
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components
    q = np.round(pos.astype(np.float64) * 10 ** decimals).astype(np.int64)
    key = (q[:, 0] * 73856093) ^ (q[:, 1] * 19349663 * 131) ^ (q[:, 2] * 83492791 * 7)
    _, inv = np.unique(key, return_inverse=True)
    t = inv[tris]
    n = inv.max() + 1
    e = np.concatenate([t[:, [0, 1]], t[:, [1, 2]]])
    k, lab = connected_components(coo_matrix((np.ones(len(e), np.int8), (e[:, 0], e[:, 1])), (n, n)), False)
    return k, lab[inv]
