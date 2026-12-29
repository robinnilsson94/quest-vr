"""Gemensamt för korgmodellerna: geometri i numpy, bakad AO och steget till Blender och GLB."""
import numpy as np
import bpy

TAU = 2 * np.pi
TILE = .15  # meter per ståltextur
rng = np.random.default_rng(3)

class Geo:
    def __init__(s): s.p, s.n, s.t, s.f, s.k = [], [], [], [], 0
    def add(s, p, n, t, f):
        p = np.asarray(p, float); s.p.append(p); s.n.append(np.asarray(n, float)); s.t.append(np.asarray(t, float))
        s.f.append(np.asarray(f, int) + s.k); s.k += len(p)
    def done(s): s.p, s.n, s.t, s.f = map(np.concatenate, (s.p, s.n, s.t, s.f)); return s

norm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)

def grid_faces(a, b, flip=False):
    i, j = np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing='ij'); q = (i * b + j).ravel()
    f = np.concatenate([np.stack([q, q + 1, q + b], 1), np.stack([q + 1, q + b + 1, q + b], 1)])
    return f[:, ::-1] if flip else f

def sweep(g, path, r, sides, closed=False, up=None, caps=True):
    """Rör längs en bana. `r` kan vara en tal eller en lista per punkt."""
    P = np.asarray(path, float); n = len(P); r = np.broadcast_to(r, (n,))
    if closed: T = norm(np.roll(P, -1, 0) - np.roll(P, 1, 0))
    else: T = norm(np.gradient(P, axis=0))
    if up is None: up = [0, 1, 0] if abs(T[0][1]) < .9 else [1, 0, 0]
    N = np.zeros_like(P); u = np.asarray(up, float)
    for i in range(n):
        u = norm(u - T[i] * (u @ T[i])); N[i] = u
    Bn = np.cross(T, N)
    if closed: P, N, Bn, r = (np.concatenate([x, x[:1]]) for x in (P, N, Bn, r)); n += 1
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    a = np.linspace(0, TAU, sides + 1)
    d = N[:, None] * np.cos(a)[None, :, None] + Bn[:, None] * np.sin(a)[None, :, None]
    o = rng.random(2)
    uv = np.stack(np.broadcast_arrays(a[None] * r[:, None] / TILE + o[0], L[:, None] / TILE + o[1]), -1)
    g.add((P[:, None] + d * r[:, None, None]).reshape(-1, 3), d.reshape(-1, 3), uv.reshape(-1, 2), grid_faces(n, sides + 1))
    if caps and not closed:
        for i, s in ((0, -1), (n - 1, 1)):
            p = P[i] + d[i][:-1] * r[i]; f = np.stack([np.zeros(sides - 2, int), np.arange(1, sides - 1), np.arange(2, sides)], 1)
            g.add(p, np.tile(T[i] * s, (sides, 1)), uv[i][:-1], f if s > 0 else f[:, ::-1])

def ring(g, R, y, r, seg, sides, phase=0):
    a = np.arange(seg) / seg * TAU + phase
    sweep(g, np.stack([R * np.cos(a), np.full(seg, y), R * np.sin(a)], 1), r, sides, True)

def lathe(g, prof, seg, crease=40, uvf=None, disp=None, axis=None, flat=False):
    """Rotationskropp av (r, y) nerifrån och upp på utsidan. Hörn över `crease` grader blir skarpa."""
    q = np.asarray(prof, float); d = norm(np.diff(q, axis=0)); sn = np.stack([d[:, 1], -d[:, 0]], 1)
    rows = []  # (punkt, normal, radindex)
    segs = []; cur = [(q[0], sn[0], 0)]
    for i in range(1, len(q) - 1):
        if np.degrees(np.arccos(np.clip(d[i - 1] @ d[i], -1, 1))) > crease:
            cur.append((q[i], sn[i - 1], i)); segs.append(cur); cur = [(q[i], sn[i], i)]
        else: cur.append((q[i], norm(sn[i - 1] + sn[i]), i))
    cur.append((q[-1], sn[-1], len(q) - 1)); segs.append(cur)
    a = np.linspace(0, TAU, seg + 1); L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
    cs = np.stack([np.sin(a), np.zeros_like(a), np.cos(a)], 1)
    R, y0, M = 1, 0, None
    for s in segs:
        p = np.array([x[0] for x in s]); n = np.array([x[1] for x in s]); l = L[[x[2] for x in s]]
        P = p[:, None, :1] * cs[None] + p[:, None, 1:] * np.array([0, 1, 0]); N = n[:, None, :1] * cs[None] + n[:, None, 1:] * np.array([0, 1, 0])
        if disp: P = P + cs[None] * disp(np.broadcast_to(a[None], P.shape[:2]), P[..., 1])[..., None]
        T = uvf(P, N, a, l, [x[2] for x in s]) if uvf else np.stack(np.broadcast_arrays(a[None] * p[:, :1].max() / TILE, l[:, None] / TILE), -1)
        if disp:  # normaler ur den bucklade ytan
            e = 1e-3; A = np.broadcast_to(a[None], P.shape[:2]); Y = P[..., 1]
            da = (disp(A + e, Y) - disp(A - e, Y)) / (2 * e) / p[:, :1]; dy = (disp(A, Y + e) - disp(A, Y - e)) / (2 * e)
            tn = np.stack([np.cos(a), np.zeros_like(a), -np.sin(a)], 1)[None]
            N = norm(N - (n[:, None, :1]) * (tn * da[..., None] + np.array([0, 1, 0]) * dy[..., None]))
        P, N = P.reshape(-1, 3), N.reshape(-1, 3)
        if axis is not None:
            o, ax = axis; ax = norm(np.asarray(ax, float)); u = norm(np.cross(ax, [0.31, .9, .2])); v = np.cross(u, ax)
            m = np.stack([u, ax, v]); P = P @ m + o; N = N @ m
        fc = grid_faces(len(p), seg + 1, True)
        if flat:
            P, T = P[fc].reshape(-1, 3), T.reshape(-1, 2)[fc].reshape(-1, 2)
            F_ = norm(np.cross(P[1::3] - P[::3], P[2::3] - P[::3])); ref = N[fc].mean(1); F_ = F_ * np.where((F_ * ref).sum(1) < 0, -1, 1)[:, None]
            N = np.repeat(F_, 3, 0); fc = np.arange(len(P)).reshape(-1, 3)
        g.add(P, N, T.reshape(-1, 2), fc)

def bolt(g, o, ax, r=.0065, h=.005):
    lathe(g, [(r * 1.5, 0), (r * 1.5, .0012), (r, .0012), (r, h * .82), (r * .86, h), (1e-5, h)], 6, 1, axis=(np.asarray(o, float), ax), flat=True)
def rivet(g, o, ax, r=.004):
    lathe(g, [(r, 0), (r * .8, r * .4), (r * .4, r * .6), (1e-5, r * .65)], 7, 80, axis=(np.asarray(o, float), ax))
def weld(g, o, r):
    """Svetsklump: ojämn, lite utdragen droppe."""
    a = rng.random() * TAU; k = r * rng.uniform(.85, 1.15, 5)
    t = np.linspace(0, np.pi, 5); lathe(g, [(max(1e-5, q * np.sin(x)), -q * 1.15 * np.cos(x)) for x, q in zip(t, k)], 7, 90, axis=(np.asarray(o, float), [np.cos(a), .5, np.sin(a)]))

def cyl(r, y0, y1, b=.0015): return [(r - b, y0), (r - .3 * b, y0 + .3 * b), (r, y0 + b), (r, y1 - b), (r - .3 * b, y1 - .3 * b), (r - b, y1)]
at = lambda R, y, a: np.array([R * np.cos(a), y, R * np.sin(a)])

# Delar som pulverlackas på vissa stilar får u + COAT (heltal, så att texturen ligger kvar). Läses i basketMaterials.ts.
COAT = 64
def coat(g, start):
    for t in g.t[start:]: t[:, 0] += COAT - np.floor(t[:, 0].min())

def bake_ao(g, bvh, rays=72, dist=.22):
    i = np.arange(rays) + .5; ph = np.arccos(1 - i / rays); th = np.pi * (1 + 5 ** .5) * i
    d = np.stack([np.cos(th) * np.sin(ph), np.sin(th) * np.sin(ph), np.cos(ph)], 1)
    out = np.empty(len(g.p)); cache = {}
    for k, (p, n) in enumerate(zip(g.p, g.n)):
        key = tuple(np.round(np.concatenate([p, n]), 4))
        if key in cache: out[k] = cache[key]; continue
        u = norm(np.cross(n, [.3, .5, .81])); v = np.cross(n, u); w = d @ np.stack([u, v, n]); c0 = d[:, 2]; o = p + n * .0008; s = 0
        for j in range(rays):
            h_ = bvh.ray_cast(o, w[j], dist)
            s += c0[j] * (1 if h_[0] is None else (h_[3] / dist) ** .8 * .85)
        out[k] = cache[key] = s / c0.sum()
    return out

def material(name, color=None, orm=None, rgb=(1, 1, 1), rough=.4, metal=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Color'; mix = nt.nodes.new('ShaderNodeMix'); mix.data_type = 'RGBA'; mix.blend_type = 'MULTIPLY'
    mix.inputs[0].default_value = 1; mix.inputs[6].default_value = (*rgb, 1); nt.links.new(ca.outputs[0], mix.inputs[7]); nt.links.new(mix.outputs[2], b.inputs['Base Color'])
    if color:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(color); nt.links.new(t.outputs[0], mix.inputs[6])
        o = nt.nodes.new('ShaderNodeTexImage'); o.image = bpy.data.images.load(orm); o.image.colorspace_settings.name = 'Non-Color'
        s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(o.outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], b.inputs['Roughness']); nt.links.new(s.outputs[2], b.inputs['Metallic'])
    return m
yz = lambda v: np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1)
def mesh(name, g, mat, c=None, uv=True):
    f = g.f; area = np.linalg.norm(np.cross(g.p[f[:, 1]] - g.p[f[:, 0]], g.p[f[:, 2]] - g.p[f[:, 0]]), axis=1); f = f[area > 1e-12]
    fn = np.cross(g.p[f[:, 1]] - g.p[f[:, 0]], g.p[f[:, 2]] - g.p[f[:, 0]]); bad = (fn * g.n[f].mean(1)).sum(1) < 0
    f = f.copy(); f[bad] = f[bad][:, ::-1]
    me = bpy.data.meshes.new(name); me.from_pydata(yz(g.p).tolist(), [], f.tolist())
    if uv:
        l = me.uv_layers.new(name='UVMap'); idx = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', idx); l.data.foreach_set('uv', g.t[idx].ravel())
    if c is not None:
        ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.concatenate([c, np.ones((len(c), 1))], 1).ravel()); me.color_attributes.active_color = ca
    me.shade_smooth(); me.normals_split_custom_set_from_vertices(yz(g.n).tolist())
    ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); me.materials.append(mat); print(name, len(f), 'trianglar', len(g.p), 'hörn'); return ob
def export(objs, path, **k):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=86, export_animations=False, export_apply=True, **k)
