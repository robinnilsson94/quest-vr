"""Delar upp ett skannat/högupplöst träd i primärgrenar med tillhörande kvistar."""
import numpy as np
from scipy.spatial import cKDTree
from gltf_np import Gltf, components


def load_tree(path, mesh, bark, trunk, twig):
    G = Gltf(path)
    out = {}
    for name, p, n, uv, t in G.prims(mesh):
        for k, s in (('bark', bark), ('trunk', trunk), ('twig', twig)):
            if s in name:
                out[k] = (p, n, uv, t)
    return out


def trunk_axis(p, step=0.5):
    """Trädets mittlinje och radie per höjd."""
    ys = np.arange(max(0.3, p[:, 1].min()), p[:, 1].max(), step)
    rows = []
    for y in ys:
        s = p[np.abs(p[:, 1] - y) < step * 0.5]
        if len(s) < 6:
            continue
        lo, hi = s[:, [0, 2]].min(0), s[:, [0, 2]].max(0)
        c = (lo + hi) / 2
        r = np.median(np.hypot(*(s[:, [0, 2]] - c).T))
        rows.append((y, c[0], c[1], r))
    return np.array(rows)


def axis_at(ax, y):
    return np.stack([np.interp(y, ax[:, 0], ax[:, k]) for k in (1, 2, 3)], -1)


def split(tree):
    """Ger (antal, etikett per bark-vertex, etikett per kvist-triangel, axel)."""
    ax = trunk_axis(tree['trunk'][0])
    bp, _, _, bt = tree['bark']
    k, lab = components(bp, bt)
    a = axis_at(ax, bp[:, 1])
    rad = np.hypot(bp[:, 0] - a[:, 0], bp[:, 2] - a[:, 1]) - a[:, 2]
    order = np.argsort(rad)
    root = np.full(k, -1)
    for v in order[::-1]:
        root[lab[v]] = v
    prim = np.where(rad[root] < 0.06)[0]
    own = np.full(k, -1)
    own[prim] = np.arange(len(prim))
    for _ in range(40):
        todo = np.where(own < 0)[0]
        if not len(todo):
            break
        mask = own[lab] >= 0
        src = np.where(mask)[0]
        d, j = cKDTree(bp[src]).query(bp[root[todo]])
        ok = d <= max(0.08, np.percentile(d, 25))
        own[todo[ok]] = own[lab[src[j[ok]]]]
    blab = own[lab]
    tp, _, _, tt = tree['twig']
    _, j = cKDTree(bp).query(tp[tt[:, 0]], workers=-1)
    return len(prim), blab, blab[j], ax
