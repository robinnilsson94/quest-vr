"""Hjälp för provrenderingar i Cycles."""
import bpy, math
import numpy as np
from mathutils import Vector


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 24
    s.cycles.use_denoising = True
    s.view_settings.view_transform = 'AgX'
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1)
    w.node_tree.nodes['Background'].inputs[1].default_value = .9
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.5; l.angle = .03; l.color = (1, .92, .8)
    o = bpy.data.objects.new('sun', l); s.collection.objects.link(o)
    o.rotation_euler = Vector((.45, -.35, .62)).to_track_quat('Z', 'Y').to_euler()


def mat(name, tex=None, color=(1, 1, 1, 1), rough=.8, normal=None, alpha=False, nstr=1):
    m = bpy.data.materials.new(name); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = rough
    b.inputs['Base Color'].default_value = color
    if tex:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(tex) if isinstance(tex, str) else tex
        nt.links.new(t.outputs[0], b.inputs['Base Color'])
        if alpha: nt.links.new(t.outputs[1], b.inputs['Alpha'])
    if normal:
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(normal) if isinstance(normal, str) else normal
        t.image.colorspace_settings.name = 'Non-Color'
        n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs[0].default_value = nstr
        nt.links.new(t.outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], b.inputs['Normal'])
    return m


def mesh(name, verts, faces, fuv=None, uvs=None, material=None, sizes=None, smooth=True):
    fl = [list(f) if sizes is None or sizes[i] == 4 else list(f[:3]) for i, f in enumerate(faces)]
    fl = [f if f[-1] != f[0] else f[:3] for f in fl]
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], [[int(i) for i in f] for f in fl])
    if uvs is not None:
        lay = me.uv_layers.new(name='UVMap'); k = 0
        co = np.zeros((len(me.loops), 2))
        for f, u in zip(fl, fuv):
            co[k:k + len(f)] = uvs[np.asarray(u[:len(f)], int)]; k += len(f)
        lay.data.foreach_set('uv', co.ravel())
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if material: me.materials.append(material)
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o


def shot(path, eye, at, fov=35, res=(700, 900)):
    s = bpy.context.scene
    c = bpy.data.objects.get('cam') or bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    if c.name not in s.collection.objects: s.collection.objects.link(c)
    c.data.sensor_fit = 'VERTICAL'; c.data.angle = math.radians(fov); c.data.clip_start = .01
    c.location = eye; c.rotation_euler = (Vector(eye) - Vector(at)).to_track_quat('Z', 'Y').to_euler()
    s.camera = c; s.render.resolution_x, s.render.resolution_y = res; s.render.filepath = path
    bpy.ops.render.render(write_still=True)
