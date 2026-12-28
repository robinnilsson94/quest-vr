"""Bygger public/models/hand.glb (höger hand; vänster speglas i koden).

Kör: python build_hand.py [texturstorlek]
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
import bpy
import numpy as np
from mathutils import Matrix
import mh, rig, shape, view, handpose, skintex
from scipy.ndimage import distance_transform_edt, gaussian_filter

SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 2048
WORK = os.environ.get('WORK', '/tmp/h/work'); os.makedirs(WORK, exist_ok=True)
OUT = os.path.join(HERE, '../../public/models/hand.glb')
SKIN = 'skin_middleage_caucasian_male.jpg'
J = json.load(open(HERE + '/poses.json'))
rad = np.radians

b = mh.Body(shape.TARGETS); rg = rig.Rig(b)
wrist, elbow = rg.head['hand_r'], rg.head['lowerarm_r']; fa = rig.norm(elbow - wrist)   # underarmens riktning bakåt
CUT, CUFF0, CUFF1 = .072, .052, .24

# ---- nät -------------------------------------------------------------------
V = b.verts; along = (V - wrist) @ fa
arm = np.array([sum(w for k, w in b.weights[i].items() if k.endswith('.R') and k.startswith(('finger', 'metacarpal', 'wrist', 'lowerarm'))) > .5 for i in range(13380)])
F = [(f, u) for f, u in zip(b.faces, b.fuv) if max(f) < 13380 and arm[f].all() and along[f].min() < CUT]
ids = sorted({int(i) for f, _ in F for i in f}); ix = {k: i for i, k in enumerate(ids)}
view.reset()
o = view.mesh('hand', V[ids], [[ix[int(i)] for i in f] for f, _ in F], [u for _, u in F], b.uvs)
o.data.uv_layers[0].name = 'src'
nhand = len(ids)
wts = [rig.remap(b.weights[i], collapse=lambda n: 'forearm' if n in ('lowerarm_r', 'lowerarm_tw_r', 'upperarm_tw_r') else n) for i in ids]

# ärmslut: skal runt underarmen, med vikt i kanten och mörk insida
fax = rig.frame(-fa, rg.rest['hand_r'][:3, 0]); fr = np.eye(4); fr[:3, :3] = fax; fr[:3, 3] = wrist
sec = np.abs(along - .06) < .02; c = V[:13380][arm & sec[:13380]] - wrist; loc = c @ fax
cx, cz = loc[:, 0].mean(), loc[:, 2].mean(); rx, rz = np.ptp(loc[:, 0]) / 2, np.ptp(loc[:, 2]) / 2
print('underarm', rx, rz)
# armen smalnar av innanför muddens kant så att den inte sticker ut genom tyget
for q_, i in enumerate(ids):
    t_ = np.clip((along[i] - (CUFF0 - .003)) / .010, 0, 1); lo_ = (V[i] - wrist) @ fax; k_ = 1 - .24 * t_
    lo_[0] = cx + (lo_[0] - cx) * k_; lo_[2] = cz + (lo_[2] - cz) * k_; o.data.vertices[q_].co = wrist + fax @ lo_
prof = [(CUFF0 + .012, -.0010), (CUFF0 + .002, .0004), (CUFF0, .0030), (CUFF0 + .001, .0052), (CUFF0 + .008, .0060), (CUFF0 + .020, .0060), (CUFF0 + .0225, .0050), (CUFF0 + .026, .0062),
        (.095, .0085), (.112, .0078), (.130, .0095), (.152, .0085), (.180, .0095), (.215, .0085), (CUFF1, .008), (CUFF1 + .006, .001), (CUFF1 + .008, None)]
n = 28; cv = []; cf = []
for i in range(n):
    a = 2 * np.pi * i / n
    for k, (y, e) in enumerate(prof):
        if e is None: cv.append(wrist + fax @ np.array([cx + 1e-5 * np.cos(a), -y, cz + 1e-5 * np.sin(a)])); continue
        w = .0012 * np.sin(3 * a + y * 90) + .0010 * np.sin(5 * a - y * 140) if 7 < k < 14 else 0
        g = 1 + min(.12, max(0, y - .06) * 1.1)
        cv.append(wrist + fax @ np.array([cx + (rx * g + e + w) * np.cos(a), -y, cz + (rz * g + e + w) * np.sin(a)]))
q = len(prof)
cu = []
for i in range(n):
    for k in range(q - 1):
        cf.append([i * q + k, ((i + 1) % n) * q + k, ((i + 1) % n) * q + k + 1, i * q + k + 1])
        cu.append([(i / n, k / (q - 1)), ((i + 1) / n, k / (q - 1)), ((i + 1) / n, (k + 1) / (q - 1)), (i / n, (k + 1) / (q - 1))])
cuff = view.mesh('cuff', cv, cf, np.arange(len(cf) * 4).reshape(-1, 4), np.array(cu).reshape(-1, 2)); cuff.data.uv_layers[0].name = 'src'
wts += [{'forearm': 1}] * len(cv)


def only(*obs):
    bpy.ops.object.select_all(action='DESELECT')
    for x in obs: x.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


# ---- atlas -------------------------------------------------------------------
m0, m1 = view.mat('skin'), view.mat('cuff'); o.data.materials.append(m0); cuff.data.materials.append(m1)
co = np.zeros(len(cuff.data.loops) * 2); L = cuff.data.uv_layers[0].data; L.foreach_get('uv', co)
co = co.reshape(-1, 2) * [.13, .05]; L.foreach_set('uv', co.ravel())      # ärmen får mindre plats än huden
only(o, cuff); bpy.ops.object.join()
at = o.data.uv_layers.new(name='atlas'); o.data.uv_layers.active = at; at.active_render = True
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT')
bpy.ops.uv.pack_islands(rotate=True, margin=.006, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
print('trianglar', sum(len(p.vertices) - 2 for p in o.data.polygons), 'verts', len(o.data.vertices))

# högupplöst kopia; lågnätets hörn läggs på gränsytan så att siluetterna stämmer
hi = o.copy(); hi.data = o.data.copy(); bpy.context.scene.collection.objects.link(hi); hi.name = 'hi'
md = hi.modifiers.new('s', 'SUBSURF'); md.levels = md.render_levels = 4; only(hi); bpy.ops.object.modifier_apply(modifier='s')
hv = np.zeros(len(hi.data.vertices) * 3); hi.data.vertices.foreach_get('co', hv); hv = hv.reshape(-1, 3)
NV = len(o.data.vertices); o.data.vertices.foreach_set('co', hv[:NV].ravel().astype(np.float32)); o.data.update()

# ---- bakning ------------------------------------------------------------------
sc = bpy.context.scene; sc.cycles.samples = 1; sc.render.bake.margin = 0


def image(name, f=True, size=SIZE):
    im = bpy.data.images.new(name, size, size, float_buffer=f, alpha=True); im.generated_color = (0, 0, 0, 0)
    if f: im.colorspace_settings.name = 'Non-Color'
    return im


def pix(im): a = np.empty(im.size[0] * im.size[1] * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(im.size[1], im.size[0], 4)


def emit(mats, build):
    for m in mats:
        nt = m.node_tree; nt.nodes.clear(); e = nt.nodes.new('ShaderNodeEmission'); out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(e.outputs[0], out.inputs[0]); build(nt, e.inputs[0], m)


def bake(ob, kind, im, **k):
    for m in ob.data.materials:
        nt = m.node_tree; t = nt.nodes.get('BAKE') or nt.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; t.image = im; nt.nodes.active = t; [setattr(x, 'select', x == t) for x in nt.nodes]
    bpy.ops.object.bake(type=kind, **k); return pix(im)


o.hide_render = True; only(hi); mats = list(hi.data.materials)
def geo(s): return lambda nt, i, m: nt.links.new(nt.nodes.new('ShaderNodeNewGeometry').outputs[s], i)
emit(mats, geo('Position')); P = bake(hi, 'EMIT', image('pos')).copy()
emit(mats, geo('Normal')); NN = bake(hi, 'EMIT', image('nrm')).copy()
emit(mats, lambda nt, i, m: setattr(i, 'default_value', (1, 0, 0, 1) if m == mats[0] else (0, 1, 0, 1))); ID = bake(hi, 'EMIT', image('id')).copy()


def src(nt, i, m):
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'src'
    if m == mats[0]:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(mh.TEX + SKIN, check_existing=True); t.interpolation = 'Cubic'; nt.links.new(uv.outputs[0], t.inputs[0]); nt.links.new(t.outputs[0], i)
    else: nt.links.new(uv.outputs[0], i)


emit(mats, src); A = bake(hi, 'EMIT', image('alb')).copy()
sc.cycles.samples = 48; ao = bake(hi, 'AO', image('ao', size=SIZE // 2)).copy()[..., 0]; sc.cycles.samples = 1
ao = np.kron(ao, np.ones((2, 2), np.float32)); ao = gaussian_filter(ao, 1.5)

sk = ID[..., 0] > .5; cl = ID[..., 1] > .5
h = np.zeros((SIZE, SIZE), np.float32); alb = np.zeros((SIZE, SIZE, 3), np.float32); rough = np.full((SIZE, SIZE), .85, np.float32)
hs, col, ro = skintex.detail(P[sk][:, :3].astype(float), NN[sk][:, :3].astype(float), rg)
base = A[sk][:, :3]                             # linjär färg
mean = base.mean(0); base = mean + (base - mean) * .85
alb[sk] = np.clip(base * np.array([.80, .74, .70]) * col, 0, 1); h[sk] = hs; rough[sk] = ro
# tyg: väv och söm. src-uv bakades i A
u, v = A[cl][:, 0] / .13, A[cl][:, 1] / .05
p = P[cl][:, :3].astype(float); lc = (p - wrist) @ fax; y = -lc[:, 1]; ang = np.arctan2(lc[:, 2] - cz, lc[:, 0] - cx) * .034
wv = np.sin(ang / .00042 * np.pi) * np.sin(y / .00042 * np.pi)
st = np.exp(-((y - (CUFF0 + .0185)) / .0006) ** 2) * (np.sin(ang / .0011 * np.pi) > -.2)
h[cl] = .05 * wv + .28 * st + .5 * skintex.fbm(p, .02, 3)
t = (np.array([.050, .062, .066]) * (1 + .10 * wv + .16 * skintex.fbm(p, .012, 4))[:, None]) * (1 + 1.3 * st)[:, None]
t = np.where((y < CUFF0 + .024)[:, None], t * .8, t); inside = ((np.hypot((lc[:, 0] - cx) / rx, (lc[:, 2] - cz) / rz) < 1.03) | (y > CUFF1 + 1))[:, None]
alb[cl] = np.where(inside, t * .25, t)
occ = np.clip(ao, 0, 1); alb *= (1 - .55 * (1 - occ[..., None]) * np.array([.75, 1, 1.05]))

# fyll ut utanför öarna
mask = sk | cl; near = distance_transform_edt(~mask, return_indices=True)[1]
fill = lambda a: a[tuple(near)]
alb, h, rough = fill(alb), fill(h), fill(rough)


def save(a, name, srgb):
    a = np.clip(a, 0, 1)
    if srgb: a = np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)
    from PIL import Image
    Image.fromarray((a[::-1] * 255 + .5).astype(np.uint8)).save(f'{WORK}/{name}.png'); return f'{WORK}/{name}.png'


falb = save(alb, 'hand_albedo', True)
him = image('height'); px = np.ones((SIZE, SIZE, 4), np.float32); px[..., :3] = h[..., None]; him.pixels.foreach_set(px.ravel()); him.update()


for m in mats:
    nt = m.node_tree; nt.nodes.clear(); bs = nt.nodes.new('ShaderNodeBsdfDiffuse'); out = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(bs.outputs[0], out.inputs[0])
    uv = nt.nodes.new('ShaderNodeUVMap'); uv.uv_map = 'atlas'; t = nt.nodes.new('ShaderNodeTexImage'); t.image = him; t.interpolation = 'Cubic'; nt.links.new(uv.outputs[0], t.inputs[0])
    bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 1; bp.inputs['Distance'].default_value = .001; nt.links.new(t.outputs[0], bp.inputs['Height']); nt.links.new(bp.outputs[0], bs.inputs['Normal'])
# lågnätet får egna material, annars bakas hi:s material över
o.data.materials.clear(); lm = view.mat('hand'); o.data.materials.append(lm); o.data.polygons.foreach_set('material_index', [0] * len(o.data.polygons))
o.hide_render = False; only(o, hi); hi.select_set(True); bpy.context.view_layer.objects.active = o
sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = .0025; sc.render.bake.max_ray_distance = .006; sc.cycles.samples = 4
nm = bake(o, 'NORMAL', image('normal'), use_selected_to_active=True, cage_extrusion=.0025, max_ray_distance=.006)[..., :3]
ok = (nm.sum(-1) > .1) & mask; near = distance_transform_edt(~ok, return_indices=True)[1]; fnrm = save(nm[tuple(near)], 'hand_normal', False)
orm = np.stack([fill(occ), rough, np.zeros_like(rough)], -1)[::4, ::4]; form = save(orm, 'hand_orm', False)
bpy.data.objects.remove(hi)

# ---- skelett ---------------------------------------------------------------------
H = rg.rest['hand_r']; pz = np.sign((H[:3, :3].T @ rg.palm_r)[2])
Q = np.array(J['discRot']); N = Q[:, 1]
# Kontrollens strålrymd: -Z framåt, +Y upp. Underarmen följer +Z, och i greppläget är disken plan.
GRIP = np.array([[.9925461, -.0861746, -.0861746, .0039798], [0, .7071067, -.7071067, -.0158579], [.1218693, .7018361, .7018361, .0496418], [0, 0, 0, 1]])
GRIP[:3, :3] = np.linalg.svd(GRIP[:3, :3])[0] @ np.linalg.svd(GRIP[:3, :3])[2]


def basis(up, fwd):
    """Handens rotation så att 'up' hamnar på +Y och 'fwd' så nära -Z det går."""
    up = rig.norm(up); f = rig.norm(np.asarray(fwd, float) - np.dot(fwd, up) * up); return np.stack([np.cross(f, up), up, -f]) 


yaw = lambda a: rig.rot((0, 1, 0), a)
hand_rot = {   # handbenets riktning i strålrymden per läge
    'grip': yaw(rad(4)) @ basis(N, [0, 1, 0]),
    'open': rig.rot((0, 0, 1), rad(24)) @ rig.rot((1, 0, 0), rad(-6)) @ basis([1, 0, 0], [0, 1, 0]),
    'point': rig.rot((0, 0, 1), rad(66)) @ rig.rot((1, 0, 0), 0) @ basis([1, 0, 0], handpose.chain(rg, handpose.joints(np.array(J['poses']['point'])))['index_dir']),
}
palmc = np.array([0, .078, pz * .030]); target = GRIP[:3, 3]
w0 = np.array([.032, -.018, .128])                       # handleden i strålrymden
fore = np.eye(4); fore[:3, 3] = w0
toGrip = np.linalg.inv(GRIP)
Y2Z = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1.]])          # glTF -> Blender

ad = bpy.data.armatures.new('rig'); ao_ = bpy.data.objects.new('handrig', ad); sc.collection.objects.link(ao_)
only(ao_); bpy.ops.object.mode_set(mode='EDIT')
names = ['forearm', 'hand_r'] + [f'{f}{j}_r' for f in rig.FINGERS.values() for j in (1, 2, 3)]
rest = {'forearm': fr, **{k: rg.rest[k] for k in names[1:]}}
for k in names:
    e = ad.edit_bones.new(k); e.head = (0, 0, 0); e.tail = (0, .03, 0); e.matrix = Matrix(rest[k]); e.length = .03
    p = 'forearm' if k == 'hand_r' else None if k == 'forearm' else rg.parent[k]
    if p: e.parent = ad.edit_bones[p]
bpy.ops.object.mode_set(mode='OBJECT')
for k in names: o.vertex_groups.new(name=k)
for i, w in enumerate(wts):
    for k, x in w.items():
        if k in names: o.vertex_groups[k].add([i], x, 'REPLACE')
o.parent = ao_; o.modifiers.new('a', 'ARMATURE').object = ao_
ad.pose_position = 'POSE'


def pose(name, fingers):
    """Ett klipp per handställning, med en enda bildruta."""
    act = bpy.data.actions.new(name); ao_.animation_data_create(); ao_.animation_data.action = act
    fore[:3, :3] = rig.frame([-.06, .05, -1], hand_rot[name][:, 0])      # underarmen följer handens vridning
    G = {'forearm': Y2Z @ toGrip @ fore}
    hm = np.eye(4); hm[:3, :3] = hand_rot[name]; hm[:3, 3] = w0; G['hand_r'] = Y2Z @ toGrip @ hm
    R = handpose.joints(np.array(fingers)); local = {}
    for k in names:
        pb = ao_.pose.bones[k]; pb.rotation_mode = 'QUATERNION'
        if k in G:
            p = 'forearm' if k == 'hand_r' else None
            rl = np.linalg.inv(rest[p]) @ rest[k] if p else rest[k]
            m = np.linalg.inv(rl) @ (np.linalg.inv(G[p]) @ G[k] if p else G[k])
        else: m = np.eye(4); m[:3, :3] = R[k]
        pb.matrix_basis = Matrix(m)
        for f in (1, 2):
            pb.keyframe_insert('rotation_quaternion', frame=f); pb.keyframe_insert('location', frame=f)
    return G


for nme in ('open', 'grip', 'point'):
    G = pose(nme, J['poses'][nme])
    if nme == 'grip': Gg = G['hand_r']
    tr = ao_.animation_data.nla_tracks.new(); tr.name = nme; tr.strips.new(nme, 1, ao_.animation_data.action); tr.mute = True; ao_.animation_data.action = None
D = np.eye(4); D[:3, :3] = Q; D[:3, 3] = J['discPos']; D = np.linalg.inv(Y2Z) @ Gg @ D        # diskens läge i greppets rymd
sock = bpy.data.objects.new('discSocket', None); sc.collection.objects.link(sock); sock.matrix_world = Matrix(Y2Z @ D @ np.linalg.inv(Y2Z))
print('diskuttag', D.round(3).tolist())

# ---- material och export ------------------------------------------------------------
nt = lm.node_tree; bs = nt.nodes['Principled BSDF']; bs.inputs['Metallic'].default_value = 0
def tex(path, nc):
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(path); t.image.colorspace_settings.name = 'Non-Color' if nc else 'sRGB'; return t
nt.links.new(tex(falb, 0).outputs[0], bs.inputs['Base Color'])
t = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(tex(fnrm, 1).outputs[0], t.inputs[1]); nt.links.new(t.outputs[0], bs.inputs['Normal'])
s = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(tex(form, 1).outputs[0], s.inputs[0]); nt.links.new(s.outputs[1], bs.inputs['Roughness'])
o.data.uv_layers.remove(o.data.uv_layers['src'])
for x in list(bpy.data.objects):
    if x.name in ('sun',): bpy.data.objects.remove(x)
bpy.ops.wm.save_as_mainfile(filepath=WORK + '/hand.blend')
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_image_format='WEBP', export_image_quality=86, export_animations=True, export_animation_mode='NLA_TRACKS',
                          export_force_sampling=False, export_optimize_animation_size=False, export_skins=True, export_tangents=False, export_cameras=False, export_lights=False)
print('storlek', os.path.getsize(OUT))
