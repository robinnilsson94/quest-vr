"""Packar arbetsbilderna till webp i public. Kör: python pack.py <källmapp> <arbetsmapp> <public>"""
import sys, os, shutil
import numpy as np
from PIL import Image

SRC, OUT, PUB = sys.argv[1:4]


def put(src, dst, q, size=None):
    im = Image.open(src)
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(f'{PUB}/textures/{dst}', quality=q, method=6, exact=True, alpha_quality=90)
    print(dst, im.size, os.path.getsize(f'{PUB}/textures/{dst}') // 1024, 'kB')


for s, d, q in (('foliage', 'world-foliage', 82), ('impostors', 'world-impostors', 82), ('under', 'world-under', 82), ('bark', 'world-bark', 82)):
    if os.path.exists(f'{OUT}/{s}.png'):
        put(f'{OUT}/{s}.png', d + '.webp', q)
put(SRC + '/ph/weathered_planks/1k/weathered_planks_diff_1k.jpg', 'world-wood.webp', 80, (512, 512))
if os.path.exists(OUT + '/impostors.json'):
    import json
    h = json.load(open(OUT + '/impostors.json'))
    with open(PUB + '/../src/world/impostorHeights.ts', 'w') as f:
        f.write('/** Genererad av tools/world/pack.py: cellhöjd i meter, i samma ordning som TREE_KINDS. */\n')
        f.write('export const IMPOSTOR_HEIGHT = [' + ', '.join(str(round(v, 2)) for v in h.values()) + '];\n')
shutil.copy(OUT + '/world-trees.glb', PUB + '/models/world-trees.glb')
