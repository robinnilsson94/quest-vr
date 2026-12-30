"""Fjällets himmel, ytor och stenblock ur Poly Haven (CC0).
Kör: python -I bake_assets.py <källmapp> <public>   (källmapp: sky/k5.hdr, tex/*, mod/<namn>/<namn>.gltf)"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '../world'))
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from read_hdr import readhdr

SRC, PUB = sys.argv[1:3]
TEX = PUB + '/textures/'
save = lambda a, n, q=82: Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('uint8')).save(f'{TEX}{n}.webp', quality=q, method=6)
load = lambda n, s: np.asarray(Image.open(f'{SRC}/tex/{n}.jpg').convert('RGB').resize((s, s), Image.LANCZOS), np.float32) / 255
lin = lambda c: c ** 2.2
srgb = lambda c: np.clip(c, 0, 1) ** (1 / 2.2)

# Himmel: övre halvklotet. Källans sol står nästan i zenit; ovanför 50 grader läggs en jämn blå himmel, solen ritas i shadern.
h = readhdr(SRC + '/sky/k5.hdr')
h = h[:h.shape[0] // 2]
n = h.shape[0]
el = 90 - (np.arange(n) + .5) / n * 90
t = np.clip((el - 34) / 20, 0, 1)[:, None, None]
t = t * t * (3 - 2 * t)
row = np.median(h, axis=1)
ref = row[np.argmin(abs(el - 36))]
top = ref[None] * (1 - 0.45 * np.clip((el - 36) / 54, 0, 1))[:, None] ** np.array([1.35, 1.1, .8])
s = h * (1 - t) + top[:, None] * t
print('himmel median vid 5/20/60 grader', [np.median(s[np.argmin(abs(el - e))], 0).round(3) for e in (5, 20, 60)])
s = s / np.median(s[np.argmin(abs(el - 20))]) * 0.5
save(np.sqrt(np.clip(s, 0, 4) / 4), 'fell-sky', 88)

# Kartlavssten, bergssida och hedsluttning
save(load('mossy_rock_diff', 1024), 'fell-rock')
save(load('aerial_rocks_02_diff', 1024), 'fell-cliff', 78)
save(load('aerial_rocks_04_diff', 1024), 'fell-slope', 78)
# Markens ris uppifrån: smått löv i ljungens, kråkbärets och lavens färger. Färgen ligger i tre toner som shadern blandar.
a = lin(load('leafy_grass_diff', 1024))
l = a @ np.array([.3, .6, .1])
l = l / ndi.gaussian_filter(l, 40, mode='wrap')
warm = np.clip((a[..., 0] - a[..., 1]) / (a.sum(2) + .02) * 5 + .45, 0, 1)
nrm = load('leafy_grass_nor_gl', 1024)
save(np.dstack([nrm[..., 0], nrm[..., 1], np.clip(l * .42, 0, 1)]), 'fell-heath', 84)
rn = load('mossy_rock_nor_gl', 512)
save(np.dstack([rn[..., 0], rn[..., 1], np.asarray(Image.fromarray((warm * 255).astype('uint8')).resize((512, 512))) / 255.]), 'fell-rock-n', 84)

import bpy
import blrender as B
from gltf_np import Gltf
from glb import write_glb
prims = []
B.reset(1)
m = B.material('m', None)
for k, (name, want, turn) in enumerate((('boulder_01', 420, 0), ('namaqualand_boulder_02', 380, .4), ('namaqualand_boulder_05', 380, 1.1), ('rock_07', 260, 0), ('rock_09', 260, 0), ('stone_01', 84, 0))):
    G = Gltf(f'{SRC}/mod/{name}/{name}.gltf')
    _, p, _, uv, t = G.prims(0)[0]
    # Svetsa sömmar så att decimeringen inte river upp dem
    q = np.round(p / (np.ptp(p, 0).max()) * 20000).astype(np.int64)
    _, f, inv = np.unique(q, axis=0, return_index=True, return_inverse=True)
    p, t = p[f], inv.ravel()[t]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    o = B.add_mesh('r', p, t, None, m)
    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = want / len(t)
    me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    me.calc_loop_triangles()
    V = np.array([x.vertices for x in me.loop_triangles])
    P = np.array([v.co for v in me.vertices]); P = np.stack([P[:, 0], P[:, 2], -P[:, 1]], 1)
    P -= (P.min(0) + P.max(0)) / 2
    P[:, 1] -= P[:, 1].min()
    P /= max(np.ptp(P[:, 0]), np.ptp(P[:, 2])) / 2
    fn = np.cross(P[V[:, 1]] - P[V[:, 0]], P[V[:, 2]] - P[V[:, 0]])
    N = np.zeros_like(P)
    for i in range(3): np.add.at(N, V[:, i], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
    # Lådprojicerade texturkoordinater, delade där projektionen byter
    face = fn / (np.linalg.norm(fn, axis=1, keepdims=True) + 1e-9)
    ax = np.argmax(abs(face) * [1, 1.15, 1], axis=1)
    key = np.column_stack([V.ravel(), np.repeat(ax, 3)])
    _, f, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    v, x = V.ravel()[f], np.repeat(ax, 3)[f]
    Q = P[v]
    U = np.where((x == 0)[:, None], Q[:, [2, 1]], np.where((x == 1)[:, None], Q[:, [0, 2]], Q[:, [0, 1]])) * .5 + x[:, None] * .37
    # Ockluderad fot, ljus topp; mjukad kurvatur i gröna kanalen
    c = np.ones((len(Q), 4)); hgt = Q[:, 1] / Q[:, 1].max()
    c[:, 0] = np.clip(.35 + 1.5 * hgt, 0, 1) * np.clip(.72 + .4 * N[v][:, 1], .4, 1)
    prims.append((f'rock{k}', Q, N[v], U, c, inv.reshape(-1, 3)))
    print(name, 'trianglar', len(V), 'höjd', Q[:, 1].max().round(2))
write_glb(PUB + '/models/fell-rocks.glb', prims)
