"""Undervegetation (bildkort), stenar och trävirke. Kör: python bake_props.py <källmapp> <arbetsmapp> <public>"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
import bpy
import blrender as B
from gltf_np import Gltf
from glb import write_glb

SRC, OUT, PUB = sys.argv[1:4]
PH = SRC + '/ph/'


def mesh(name, m):
    return Gltf(f'{PH}{name}/1k/{name}_1k.gltf').prims(m)


def dil(im):
    m = im[..., 3] > 0.35
    i = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True)
    o = im.copy(); o[..., :3] = im[i[0], i[1], :3]
    return o


C = 512
at = np.zeros((C, 4 * C, 4), np.float32)


def shot(col, W, H, build):
    B.reset(24)
    build()
    im = B.render((0, H / 2 - 0.01 * H, 0), (1, 0, 0), (0, 1, 0), W, H, C * 2, C * 2, 12)
    pm = np.dstack([im[..., :3] * im[..., 3:], im[..., 3]]).reshape(C, 2, C, 2, 4).mean((1, 3))
    f = np.dstack([pm[..., :3] / np.maximum(pm[..., 3:], 1e-3), pm[..., 3]])
    f[:3] = 0; f[:, :3] = 0; f[:, -3:] = 0
    at[:, col * C:(col + 1) * C] = dil(np.clip(f, 0, 1))
    B.clear()


def one(name, m, mat, rot=0.0, off=(0, 0, 0), s=1.0):
    c, sn = np.cos(rot), np.sin(rot)
    R = np.array([[c, 0, sn], [0, 1, 0], [-sn, 0, c]])
    for k, (mn, p, n, uv, t) in enumerate(mesh(name, m)):
        if isinstance(mat, dict):
            mm = next((v for q, v in mat.items() if q in mn), None)
            if mm is None:
                continue
        else:
            mm = mat
        B.add_mesh(name, (p @ R.T) * s + np.array(off), t, uv, mm)


def fern():
    M = B.material('f', PH + 'fern_02/1k/textures/fern_02_diff_1k.jpg', (1.1, 1.1, 1.0), 0.4)
    one('fern_02', 0, M, 0.3)
    one('fern_02', 1, M, 2.0, (0.12, 0, -0.1), 0.9)


def shrub():
    # Buske: björkblad på uppåtriktade kvistar (egen modell, ambientCG-blad).
    import treelib as TL
    L = SRC + '/acg/LeafSet014/2K-JPG/LeafSet014_2K-JPG_'
    M = B.material('l', L + 'Color.jpg', (0.62, 0.78, 0.5), 0.4, alpha=L + 'Opacity.jpg')
    S = B.material('s', PH + 'fir_tree_01/2k/textures/fir_tree_01_bark_diff_2k.jpg', (1.6, 1.3, 1))
    r = np.random.default_rng(4)
    P, U, T = [], [], []
    for s in range(60):
        az = r.uniform(0, 6.28); el = r.uniform(0.5, 1.4)
        d = np.array([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)])
        p = np.array([0, 0, 0.0]); path = [p]; m = 8; LL = r.uniform(0.6, 1.15)
        for i in range(m):
            d = d + r.normal(0, 0.12, 3) + [0, -0.05, 0]; d /= np.linalg.norm(d); p = p + d * LL / m; path.append(p)
        path = np.array(path)
        a, _, u, t = TL.tube(path, np.linspace(0.009, 0.002, m + 1), 4, 0, 1, 1); B.add_mesh('s', a, t, u, S)
        for i in range(int(LL * 60)):
            t = r.uniform(0.2, 1) * m; k = min(m - 1, int(t)); b = path[k] + (path[k + 1] - path[k]) * (t - k)
            ax = r.normal(0, 1, 3) + [0, 0.1, 0]; ax /= np.linalg.norm(ax)
            sd = np.cross(ax, r.normal(0, 1, 3)); sd /= np.linalg.norm(sd); sz = r.uniform(0.06, 0.1)
            cx, cy = r.integers(3), r.integers(2); n0 = len(P)
            P += [b - sd * sz * .35, b + sd * sz * .35, b - sd * sz * .35 + ax * sz, b + sd * sz * .35 + ax * sz]
            U += [[cx / 3, (cy + 1) / 2], [(cx + 1) / 3, (cy + 1) / 2], [cx / 3, cy / 2], [(cx + 1) / 3, cy / 2]]
            T += [[n0, n0 + 1, n0 + 2], [n0 + 1, n0 + 3, n0 + 2]]
    B.add_mesh('l', np.array(P), np.array(T), np.array(U), M)


def nettle():
    fn = PH + 'nettle_plant/1k/textures/nettle_plant_diff_1k.jpg'
    a = np.asarray(Image.open(fn).convert('RGB'), np.float32).max(2)
    Image.fromarray((np.clip((a - 14) / 12, 0, 1) * 255).astype(np.uint8)).save(OUT + '/nettle_a.png')  # svart = utanför bladet
    M = B.material('n', fn, (1.5, 1.5, 1.4), 0.4, alpha=OUT + '/nettle_a.png')
    r = np.random.default_rng(2)
    for i in range(16):
        one('nettle_plant', [0, 1, 4, 5][r.integers(4)], M, r.uniform(0, 6.28), (r.uniform(-.085, .085), -0.002, r.uniform(-.06, .06)), r.uniform(0.8, 1.15))


def sapling():
    T = PH + 'fir_sapling_medium/1k/textures/fir_sapling_medium_'
    M = {'twigs': B.material('t', T + 'twigs_diff_1k.jpg', (1.15, 1.15, 1.05), 0.3), 'branches': B.material('b', T + 'branches_diff_1k.jpg')}
    one('fir_sapling_medium', 2, M)


def rocks():
    src = f'{PH}rock_moss_set_02/1k/textures/rock_moss_set_02_'
    prims = []
    B.reset(1)
    m = B.material('m', None)
    for i, k in enumerate((2, 4)):
        _, p, n, uv, t = mesh('rock_moss_set_02', k)[0]
        o = B.add_mesh('r', p, t, uv, m)
        # Svetsa UV-sömmar geometriskt räcker inte; decimera med UV-gränser låsta.
        d = o.modifiers.new('d', 'DECIMATE'); d.ratio = 260 / len(t)
        me = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        me.calc_loop_triangles()
        T = np.array([x.loops for x in me.loop_triangles]); V = np.array([x.vertices for x in me.loop_triangles])
        co = np.array([v.co for v in me.vertices]); uu = np.array([u.uv for u in me.uv_layers[0].data])
        nn = np.array([v.normal for v in me.vertices])
        key = np.column_stack([V.ravel(), np.round(uu[T.ravel()] * 4096)]).astype(int)
        _, f, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        v = V.ravel()[f]; g = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
        u = uu[T.ravel()][f]; u = np.stack([u[:, 0], 1 - u[:, 1]], 1)
        P, N = g(co[v]), g(nn[v])
        c = np.ones((len(P), 4)); c[:, 0] = np.clip(0.35 + (P[:, 1] - P[:, 1].min()) * 1.6, 0, 1)
        prims.append((f'rock{i}', P, N, u, c, inv.reshape(-1, 3)))
        print('sten', len(inv) // 3)
    write_glb(PUB + '/models/world-rocks.glb', prims)
    a = np.asarray(Image.open(src + 'diff_1k.jpg').convert('RGB').resize((512, 512), Image.LANCZOS))
    Image.fromarray(a).save(PUB + '/textures/world-rock.webp', quality=82)


rocks()
if 'rocks' in sys.argv:
    sys.exit()
shot(0, 1.15, 0.55, fern)
shot(1, 2.0, 1.25, shrub)
shot(2, 0.27, 0.24, nettle)
shot(3, 4.4, 5.9, sapling)
Image.fromarray((at * 255 + .5).astype(np.uint8)).save(OUT + '/under.png')
