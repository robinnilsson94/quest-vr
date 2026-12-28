"""Halvskugga per höjdskikt, packning av ljuskarta och .hdr. Kör: python finish_light.py <arbetsmapp> <public/textures> [light|env]"""
import sys, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

W, PUB, mode = sys.argv[1:4]
g = lambda n: np.asarray(Image.open(f'{W}/{n}.png').convert('L'), np.float32) / 255


def save(a, n, q):
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(f'{PUB}/{n}', quality=q, method=6)
    print(n, os.path.getsize(f'{PUB}/{n}') // 1024, 'kB')


if mode == 'light':
    slices = [0, 2, 5, 9, 14, 24]
    mpp = 96 / 2048
    vis = np.ones((2048, 2048), np.float32)
    for k in range(5):
        h = (slices[k] + slices[k + 1]) / 2
        penumbra = h / 0.736 * 0.0093  # solskivans diameter i radianer
        a = ndi.gaussian_filter(g(f'sun{k}'), max(0.6, penumbra * 0.45 / mpp))
        vis *= 1 - np.clip(a, 0, 1) * 0.97
    can = g('canopy')
    open_ = 1 - 0.75 * (0.5 * ndi.gaussian_filter(can, 1.1 / mpp) + 0.5 * ndi.gaussian_filter(can, 3.0 / mpp))
    open_ = np.clip(open_, 0, 1)
    path = np.asarray(Image.open(f'{W}/path.png').convert('L').resize((2048, 2048), Image.BICUBIC), np.float32) / 255
    # Sol i grönt: webp har högst upplösning i luma.
    save(np.dstack([open_, vis, path]), 'world-light.webp', 84)
    b = g('basket')
    y = np.linspace(0, 1, 1024)[:, None]
    b = np.clip(ndi.gaussian_filter(b, 1.6), 0, 1)
    b = np.asarray(Image.fromarray(b).resize((512, 512), Image.BOX))
    save(1 - b * 0.95, 'world-basket-shadow.webp', 88)
    print('sol på greenen', vis[1024 - 250:1024 + 250, 1024 - 250:1024 + 250].mean(), 'vid korgen', vis[1000:1048, 1000:1048].mean())
else:
    a = np.frombuffer(open(f'{W}/env.f32', 'rb').read(), np.float32).reshape(256, 512, 4)[::-1, :, :3]
    a = np.clip(np.nan_to_num(a), 0, 4.5)
    m = a.max(2)
    e = np.where(m > 1e-9, np.floor(np.log2(np.maximum(m, 1e-9))) + 1, -128)
    rgbe = np.dstack([np.clip(a / np.exp2(e - 8)[..., None], 0, 255), e + 128]).astype(np.uint8)
    with open(f'{PUB}/world-env.hdr', 'wb') as f:
        f.write(b'#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 256 +X 512\n')
        for row in rgbe:  # RLE per rad
            f.write(bytes([2, 2, 2, 0]))
            for c in range(4):
                r = row[:, c]
                for i in range(0, 512, 128):
                    f.write(bytes([128]) + r[i:i + 128].tobytes())
    print('env medel', a.mean((0, 1)), 'topp', a.max())
