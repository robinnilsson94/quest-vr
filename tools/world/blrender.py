"""Ortografisk Cycles-rendering av numpy-nät mot genomskinlig bakgrund, belyst av enbart himmelsljus.
Resultatet är albedo * himmelsocklusion, dvs. det som speltexturerna behöver (solen läggs på i shadern)."""
import math, os, tempfile
import bpy
import numpy as np
from PIL import Image
from mathutils import Matrix, Vector


def reset(samples=48, zenith=1.0, horizon=0.75, nadir=0.22):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = samples
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 6
    s.cycles.transparent_max_bounces = 32
    s.cycles.filter_width = 1.0
    s.render.film_transparent = True
    s.render.threads_mode = 'FIXED'
    s.render.threads = 3
    s.view_settings.view_transform = 'Standard'
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '8'
    w = bpy.data.worlds.new('w')
    s.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    geo = nt.nodes.new('ShaderNodeNewGeometry')
    sep = nt.nodes.new('ShaderNodeSeparateXYZ')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    mp = nt.nodes.new('ShaderNodeMapRange')
    bg = nt.nodes.new('ShaderNodeBackground')
    out = nt.nodes.new('ShaderNodeOutputWorld')
    # Incoming pekar mot betraktaren, så -z är riktningen uppåt.
    nt.links.new(geo.outputs['Incoming'], sep.inputs[0])
    nt.links.new(sep.outputs['Z'], mp.inputs[0])
    mp.inputs[1].default_value, mp.inputs[2].default_value = 1, -1
    nt.links.new(mp.outputs[0], ramp.inputs[0])
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = (nadir,) * 3 + (1,), (zenith,) * 3 + (1,)
    m = e.new(0.5)
    m.color = (horizon,) * 3 + (1,)
    nt.links.new(ramp.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.15
    nt.links.new(bg.outputs[0], out.inputs[0])
    return s


def material(name, tex, gain=(1, 1, 1), translucent=0.0, alpha=None, gamma=1.0, sat=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    L = nt.links.new
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if tex is not None:
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = bpy.data.images.load(tex, check_existing=True)
        col = t.outputs[0]
    else:
        r = nt.nodes.new('ShaderNodeRGB')
        r.outputs[0].default_value = (1, 1, 1, 1)
        col = r.outputs[0]
    h = nt.nodes.new('ShaderNodeHueSaturation')
    h.inputs['Saturation'].default_value = sat
    L(col, h.inputs['Color'])
    g = nt.nodes.new('ShaderNodeGamma')
    g.inputs[1].default_value = gamma
    L(h.outputs[0], g.inputs[0])
    mul = nt.nodes.new('ShaderNodeVectorMath')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = gain
    L(g.outputs[0], mul.inputs[0])
    d = nt.nodes.new('ShaderNodeBsdfDiffuse')
    L(mul.outputs[0], d.inputs[0])
    sh = d.outputs[0]
    if translucent:
        tr = nt.nodes.new('ShaderNodeBsdfTranslucent')
        L(mul.outputs[0], tr.inputs[0])
        mx = nt.nodes.new('ShaderNodeMixShader')
        mx.inputs[0].default_value = translucent
        L(sh, mx.inputs[1]); L(tr.outputs[0], mx.inputs[2])
        sh = mx.outputs[0]
    if alpha:
        a = nt.nodes.new('ShaderNodeTexImage')
        a.image = bpy.data.images.load(alpha, check_existing=True)
        a.image.colorspace_settings.name = 'Non-Color'
        tp = nt.nodes.new('ShaderNodeBsdfTransparent')
        mx = nt.nodes.new('ShaderNodeMixShader')
        L(a.outputs[0], mx.inputs[0]); L(tp.outputs[0], mx.inputs[1]); L(sh, mx.inputs[2])
        sh = mx.outputs[0]
    L(sh, out.inputs[0])
    return m


def add_mesh(name, pos, tris, uv, mat, nrm=None):
    """pos i glTF-rymd (Y upp) -> Blender (Z upp). uv per vertex, glTF-origo uppe till vänster."""
    used, inv = np.unique(tris, return_inverse=True)
    t = inv.reshape(-1, 3)
    p = pos[used]
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(p))
    me.vertices.foreach_set('co', np.stack([p[:, 0], -p[:, 2], p[:, 1]], 1).astype(np.float32).ravel())
    me.loops.add(t.size)
    me.loops.foreach_set('vertex_index', t.ravel().astype(np.int32))
    me.polygons.add(len(t))
    me.polygons.foreach_set('loop_start', np.arange(0, t.size, 3, dtype=np.int32))
    if uv is not None:
        l = me.uv_layers.new(name='uv')
        u = uv[used][t.ravel()].astype(np.float32).copy()
        u[:, 1] = 1 - u[:, 1]
        l.uv.foreach_set('vector', u.ravel())
    me.materials.append(mat)
    me.update(calc_edges=True)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def render(origin, right, up, width, height, px, py, depth=60.0):
    """Ortokamera centrerad i origin (glTF-rymd). Returnerar RGBA float (sRGB-kodad, rak alfa)."""
    B = lambda v: Vector((v[0], -v[2], v[1]))
    s = bpy.context.scene
    r, u = B(right).normalized(), B(up).normalized()
    f = r.cross(u)  # pekar bakåt, mot kameran
    cam = bpy.data.cameras.new('c')
    cam.type = 'ORTHO'
    cam.ortho_scale = max(width, height * px / py) if px >= py else max(height, width * py / px)
    cam.sensor_fit = 'HORIZONTAL' if px >= py else 'VERTICAL'
    cam.clip_end = depth * 2
    o = bpy.data.objects.new('c', cam)
    s.collection.objects.link(o)
    M = Matrix((r, u, f)).transposed().to_4x4()
    M.translation = B(origin) + f * depth
    o.matrix_world = M
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = px, py
    s.render.resolution_percentage = 100
    # Icke-uniform skala mellan px/py och width/height hanteras med pixelaspekt.
    s.render.pixel_aspect_x = 1
    s.render.pixel_aspect_y = 1
    fn = tempfile.mktemp('.png')
    s.render.filepath = fn
    bpy.ops.render.render(write_still=True)
    im = np.asarray(Image.open(fn).convert('RGBA'), np.float32) / 255
    os.remove(fn)
    bpy.data.objects.remove(o)
    return im


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o)
    for m in list(bpy.data.meshes):
        bpy.data.meshes.remove(m)
