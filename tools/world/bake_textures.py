"""Markstrukturer och himmel. Kör: python bake_textures.py <källmapp> <arbetsmapp> <public/textures>"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

SRC, WORK, PUB = sys.argv[1:4]


def lin(f, s=1024):
    a = np.asarray(Image.open(f).convert('RGB').resize((s, s), Image.LANCZOS), np.float32) / 255
    return a ** 2.2


def save(a, name, q=86):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))
    im.save(f'{PUB}/{name}', quality=q, method=6)
    print(name, os.path.getsize(f'{PUB}/{name}') // 1024, 'kB')


def flatten(a, amount, sigma=90):
    """Tar bort storskalig ljusvariation som annars syns som upprepning."""
    lo = np.stack([ndi.gaussian_filter(a[..., k], sigma, mode='wrap') for k in range(3)], -1)
    return a * (a.mean((0, 1)) / lo) ** amount


def grade(a, mean, sat=1.0):
    g = a.mean(2, keepdims=True)
    a = np.clip(g + (a - g) * sat, 0, None)
    return a / a.mean((0, 1)) * np.array(mean)


G = f'{SRC}/acg/Grass004/2K-JPG/Grass004_2K-JPG_'
ao = lin(G + 'AmbientOcclusion.jpg') ** (1 / 2.2)
g = grade(flatten(lin(G + 'Color.jpg'), 0.9) * (0.45 + 0.55 * ao), (0.080, 0.122, 0.037), 1.1)
save(g ** (1 / 2.2), 'world-grass.webp', 84)
n = np.asarray(Image.open(G + 'NormalGL.jpg').convert('RGB').resize((1024, 1024), Image.LANCZOS), np.float32) / 255
save(n, 'world-grass-n.webp', 80)

F = f'{SRC}/ph/forrest_ground_01/2k/forrest_ground_01_'
f = lin(F + 'diff_2k.jpg') * (0.4 + 0.6 * lin(F + 'ao_2k.jpg') ** (1 / 2.2))
save(grade(flatten(f, 0.6), (0.125, 0.112, 0.060), 1.15) ** (1 / 2.2), 'world-forest.webp', 82)

P = f'{SRC}/ph/park_dirt/2k/park_dirt_'
fn = P + ('diff_2k.jpg' if os.path.exists(P + 'diff_2k.jpg') else 'diffuse_2k.jpg')
p = lin(fn)
save(grade(flatten(p, 0.7), (0.30, 0.232, 0.160), 0.85) ** (1 / 2.2), 'world-path.webp', 82)

# Himmel: övre halvklotet, kodad som sqrt(L / 4). Solskivan klipps; solen är en egen lampa.
h = np.load(f'{WORK}/sky.npy')
h = np.minimum(h[:len(h) // 2], 4.0)
if h.shape[1] > 4096:  # 8k-förlagan halveras till 4096 x 1024
    h = h.reshape(1024, 2, 4096, 2, 3).mean((1, 3))
save(np.sqrt(h / 4) + np.random.default_rng(1).uniform(-0.5, 0.5, h.shape) / 255, 'world-sky.webp', 95)
