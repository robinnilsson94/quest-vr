"""Lägger klippen ur anim.life() i en färdig player.glb utan att röra nät, texturer eller de gamla klippen.

  MH_ASSETS=... PYLIB=... python add_clips.py        # kan köras om; gamla versioner av klippen byts ut
Ger också handen `discStack`, där discar som Kim har plockat upp hänger, och klippet `carry` med fingrarna krökta om kanten.
"""
import json, os, struct, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
import numpy as np
from scipy.spatial.transform import Rotation
import anim, handpose, mh, rig, shape

GLB = os.path.join(HERE, '../../public/models/player.glb')
FINGERS = {'fist': .52, 'open': .48}                                  # vänster hand krokad om discens kant


def read(path):
    f = open(path, 'rb').read(); n = struct.unpack('<I', f[12:16])[0]; return json.loads(f[20:20 + n]), f[28 + n:]


def write(path, j, data):
    t = json.dumps(j, separators=(',', ':')).encode(); t += b' ' * (-len(t) % 4); data += b'\0' * (-len(data) % 4)
    open(path, 'wb').write(struct.pack('<4sIIII', b'glTF', 2, 28 + len(t) + len(data), len(t), 0x4E4F534A) + t + struct.pack('<II', len(data), 0x004E4942) + data)


def drop(j, data, names):
    """Tar bort klipp och deras data. De nya klippen ligger alltid sist i filen."""
    old = [a for a in j['animations'] if a['name'] in names]
    if not old: return data
    first = min(min(s['input'], s['output']) for a in old for s in a['samplers'])
    assert all(max(s['input'], s['output']) < first for a in j['animations'] if a['name'] not in names for s in a['samplers']), 'klippen ligger inte sist'
    view = min(a['bufferView'] for a in j['accessors'][first:]); start = j['bufferViews'][view]['byteOffset']
    j['animations'] = [a for a in j['animations'] if a['name'] not in names]; j['accessors'] = j['accessors'][:first]; j['bufferViews'] = j['bufferViews'][:view]
    return data[:start]


def main():
    b = mh.Body(shape.TARGETS); b.floor += b.clothes('shoes_shoes02')['verts'][:, 2].min() * 10; rg = rig.Rig(b)
    j, data = read(GLB); src = anim.life(); node = {x['name']: i for i, x in enumerate(j['nodes']) if 'name' in x}
    e = np.abs(np.array([j['nodes'][node[n]]['translation'] for n in rg.names if rg.parent[n]]) - [rg.local[n][:3, 3] for n in rg.names if rg.parent[n]]).max(); assert e < 1e-4, f'skelettet stämmer inte: {e}'
    data = bytearray(drop(j, data, {*src, 'carry'}))

    def add(a, kind):
        a = np.asarray(a, np.float32); j['bufferViews'].append(dict(buffer=0, byteOffset=len(data), byteLength=a.nbytes)); data.extend(a.tobytes())
        x = dict(bufferView=len(j['bufferViews']) - 1, componentType=5126, count=len(a), type=kind)
        if kind == 'SCALAR': x.update(min=[float(a.min())], max=[float(a.max())])
        j['accessors'].append(x); return len(j['accessors']) - 1

    def animation(name, tracks, length):
        n = max(len(v) for _, _, v in tracks); time = {n: add(np.linspace(0, length, n), 'SCALAR')} if n > 1 else {}; still = add([0.], 'SCALAR'); an = dict(name=name, channels=[], samplers=[])
        for bone, path, v in tracks:
            if np.abs(v - v[0]).max() < 2e-4: v = v[:1]
            an['samplers'].append(dict(input=time[n] if len(v) > 1 else still, interpolation='LINEAR', output=add(v, 'VEC4' if path == 'rotation' else 'VEC3')))
            an['channels'].append(dict(sampler=len(an['samplers']) - 1, target=dict(node=node[bone], path=path)))
        j['animations'].append(an)

    for name, frames in anim.generate(rg, src).items():
        tracks = []
        for n in rg.names:
            p = rg.parent[n]; G = np.stack([R[n] for R, _ in frames]) @ rg.rest[n][:3, :3]
            if p: L = np.stack([R[p] for R, _ in frames]) @ rg.rest[p][:3, :3]; L = np.swapaxes(L, 1, 2) @ G
            else: L = np.array([[1., 0, 0], [0, 0, 1], [0, -1, 0]]) @ G          # Z upp i Blender, Y upp i filen
            q = Rotation.from_matrix(L).as_quat()
            for i in range(1, len(q)):
                if q[i] @ q[i - 1] < 0: q[i] = -q[i]
            tracks.append((n, 'rotation', q))
        tracks.append(('pelvis', 'translation', np.array([[x, z, -y] for x, y, z in (pos['pelvis'] for _, pos in frames)])))
        animation(name, tracks, src[name][1])

    a = anim.Animator(rg); loc = handpose.joints(sum(anim.P[k] * w for k, w in FINGERS.items())); tracks = []
    for f in rig.FINGERS.values():
        for i in (1, 2, 3):
            n = f'{f}{i}_l'; tracks.append((n, 'rotation', Rotation.from_matrix(rg.local[n][:3, :3] @ a.mirror(f, i, loc[f'{f}{i}_r'])).as_quat()[None]))
    animation('carry', tracks, 0)

    # discen hänger i fingrarna: mitten under fingertopparna, ovansidan utåt från låret
    H = rg.rest['hand_l'][:3, :3]; palm = H.T @ rg.palm_l; along = np.array([0., 1, 0]); palm -= along * palm[1]; palm /= np.linalg.norm(palm)
    m = np.stack([along, -palm, np.cross(along, -palm)], 1)
    socket = dict(name='discStack', translation=[float(x) for x in along * .205 + palm * .040], rotation=[float(x) for x in Rotation.from_matrix(m).as_quat()])
    if 'discStack' in node: j['nodes'][node['discStack']] = socket
    else: j['nodes'].append(socket); j['nodes'][node['hand_l']].setdefault('children', []).append(len(j['nodes']) - 1)
    root = j['nodes'][node['player']]; root['extras'] = dict(releaseTime=anim.RELEASE, walkSpeed=anim.WALK_SPEED, takeTime=anim.TAKE, stowTime=anim.STOW)
    j['buffers'][0]['byteLength'] = len(data); write(GLB, j, bytes(data)); print('storlek', os.path.getsize(GLB))


main()
