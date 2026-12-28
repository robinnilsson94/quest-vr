"""Liten GLB-skrivare: pos f32, normal i8, uv f32, färg u8, index u16/u32. Ett nät per post."""
import json, struct
import numpy as np


def write_glb(fn, prims):
    buf = bytearray(); views, acc, meshes, nodes = [], [], [], []

    def add(a, ct, ty, target, norm=False, mm=False):
        while len(buf) % 4:
            buf.append(0)
        views.append(dict(buffer=0, byteOffset=len(buf), byteLength=a.nbytes, target=target))
        if target == 34962 and a.dtype.itemsize == 1:
            views[-1]['byteStride'] = a.shape[1]
        buf.extend(a.tobytes())
        d = dict(bufferView=len(views) - 1, componentType=ct, count=len(a), type=ty)
        if norm: d['normalized'] = True
        if mm: d['min'], d['max'] = a.min(0).tolist(), a.max(0).tolist()
        acc.append(d)
        return len(acc) - 1

    for name, p, n, uv, c, t in prims:
        n4 = np.zeros((len(n), 4), np.int8)
        n4[:, :3] = np.round(np.clip(n, -1, 1) * 127)
        at = dict(POSITION=add(np.asarray(p, np.float32), 5126, 'VEC3', 34962, mm=True))
        views_n = add(n4, 5120, 'VEC3', 34962, True)
        at['NORMAL'] = views_n
        at['TEXCOORD_0'] = add(np.asarray(uv, np.float32), 5126, 'VEC2', 34962)
        if c is not None:
            at['COLOR_0'] = add(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), 5121, 'VEC4', 34962, True)
        idx = np.asarray(t).ravel()
        i = add(idx.astype(np.uint16), 5123, 'SCALAR', 34963) if len(p) < 65535 else add(idx.astype(np.uint32), 5125, 'SCALAR', 34963)
        meshes.append(dict(name=name, primitives=[dict(attributes=at, indices=i)]))
        nodes.append(dict(mesh=len(meshes) - 1, name=name))
    while len(buf) % 4:
        buf.append(0)
    g = dict(asset=dict(version='2.0'), scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes,
             accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(buf))])
    j = json.dumps(g, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(fn, 'wb') as f:
        f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(buf)))
        f.write(struct.pack('<II', len(j), 0x4E4F534A) + j)
        f.write(struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))
