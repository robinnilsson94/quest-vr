"""Egengjorda texturer för korg och disc. Körs av build.py; skriver PNG/WebP till en arbetsmapp."""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, map_coordinates

rng = np.random.default_rng(7)
SANS = '/usr/share/fonts/opentype/inter/InterDisplay-%s.otf'

def noise(h, w, s, wrap='wrap'):
    n = gaussian_filter(rng.standard_normal((h, w)), s, mode=wrap)
    return n / n.std()

def save(a, path):
    Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).save(path)

def steel(out, N=512, cells=1100):
    """Varmförzinkat stål, sömlöst: diskreta zinkblommor, mattare fläckar och vitrost."""
    p = rng.random((cells, 2)) * N
    pts = np.concatenate([p + [i * N, j * N] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    val = np.tile(rng.random(cells), 9); ang = np.tile(rng.random(cells) * np.pi, 9)
    y, x = np.mgrid[0:N, 0:N]
    q = np.stack([y + 2.2 * noise(N, N, 5), x + 2.2 * noise(N, N, 5)], -1)
    d, i = cKDTree(pts).query(q.reshape(-1, 2), k=2)
    v = val[i[:, 0]].reshape(N, N); a = ang[i[:, 0]].reshape(N, N)
    edge = np.clip(1 - (d[:, 1] - d[:, 0]) / 1.6, 0, 1).reshape(N, N)
    feather = np.sin((x * np.cos(a) + y * np.sin(a)) * .9) * .5
    big, mid, fine = noise(N, N, 45), noise(N, N, 9), noise(N, N, 1)
    rust = np.clip(big * .6 + mid * .5 - 1.05, 0, 1)
    g = .74 + (v - .5) * .07 + feather * .012 - edge * .02 + big * .012 + mid * .010 + fine * .012
    rgb = np.stack([g * .985, g, g * 1.015], -1)
    rgb = rgb * (1 - .45 * rust[..., None]) + np.array([.78, .78, .76]) * .45 * rust[..., None]
    rough = .43 + (v - .5) * .12 + mid * .025 + fine * .02 + edge * .05 + rust * .3
    metal = .80 + (v - .5) * .08 - .35 * rust  # patinerad zink är delvis matt
    # R: 1 där pulverlack sitter kvar på de lackade stilarna, 0 i stenskott och skavmärken
    chip = np.zeros((N, N)); yy, xx = np.mgrid[0:N, 0:N]
    for _ in range(26):
        cy, cx = rng.random(2) * N; r = 2.0 + rng.exponential(3.0); dy, dx = (yy - cy + N / 2) % N - N / 2, (xx - cx + N / 2) % N - N / 2
        chip = np.maximum(chip, np.clip(r + .9 * noise(N, N, 2.5) - np.hypot(dx, dy * .7), 0, 1))
    save(rgb, f'{out}/steel_color.png'); save(np.stack([1 - chip, rough, metal], -1), f'{out}/steel_orm.png')

def paint(out, W=2048, H=512):
    """Bandets atlas. Rad 0-192 utsida, 192-288 insida, 288-512: nummerskylt (0-300) och slät gul lack."""
    big, mid, fine = noise(H, W, 40), noise(H, W, 7), noise(H, W, .9)
    g = 1 + big * .015 + mid * .012 + fine * .006
    lin = lambda *c: np.asarray(c) ** 2.2
    rgb = np.zeros((H, W, 3))  # smuts, repor och skylt, förmultiplicerat; lacken läggs till i skuggaren
    # solblekning uppåt
    yy = np.clip(np.arange(H)[:, None] / 192, 0, 1)
    fade = (1 - yy) * .10
    pure = .97 * g ** 2 * (1 - .5 * fade)  # andel ren lack som får stilens färg i skuggaren
    rgb = rgb + lin(.80, .80, .78) * .5 * fade[..., None]
    rough = .40 + mid * .03 + fine * .015 + (1 - yy) * .06
    # repor och stänk från discar
    S = 2
    scr = Image.new('L', (W * S, H * S), 0); dr = ImageDraw.Draw(scr)
    scuff = Image.new('L', (W * S, H * S), 0); ds = ImageDraw.Draw(scuff)
    for _ in range(150):
        x, y = rng.random() * W * S, rng.random() * 192 * S
        L = rng.exponential(26) * S + 5; sl = rng.normal(0, .18)
        dr.line([x, y, x + L, y + L * sl], fill=int(rng.integers(60, 230)), width=int(rng.integers(1, 3)))
    for _ in range(46):
        x, y = rng.random() * W * S, (30 + rng.random() * 155) * S
        L = (12 + rng.exponential(35)) * S
        for k in range(9):
            oy = rng.normal(0, 4 * S); ox = rng.normal(0, 8 * S)
            ds.line([x + ox, y + oy, x + ox + L, y + oy + rng.normal(0, 4)], fill=int(rng.integers(20, 90)), width=int(rng.integers(1, 5)))
    for _ in range(130):  # stenskott, tätast vid kanterna
        x = rng.random() * W * S; e = rng.exponential(9)
        y = (e if rng.random() < .35 else 191 - e) * S; r = (.5 + rng.exponential(.9)) * S
        dr.ellipse([x - r * 1.5, y - r, x + r * 1.5, y + r], fill=255)
    scr = np.asarray(scr.resize((W, H), Image.LANCZOS), float)[..., None] / 255
    scuff = np.asarray(scuff.filter(ImageFilter.GaussianBlur(1.5)).resize((W, H)), float)[..., None] / 255
    rgb = rgb * (1 - .55 * scuff) + lin(.42, .36, .26) * .55 * scuff
    rgb = rgb * (1 - .85 * scr) + lin(.50, .50, .49) * .85 * scr
    pure = pure * (1 - .55 * scuff[..., 0]) * (1 - .85 * scr[..., 0])
    # smutsrand och rinnspår
    runs = np.clip(gaussian_filter(rng.standard_normal((1, W)), (0, 3), mode='wrap'), 0, None); runs /= runs.max()
    dirt = np.clip((yy - .72) / .28, 0, 1) ** 2 * (.22 + .1 * big) + runs * yy * .16
    dirt[192:288] = .16 + .05 * big[192:288]; dirt[288:] = 0
    dirt = np.clip(dirt, 0, .6)[..., None]
    rgb = rgb * (1 - dirt) + lin(.34, .27, .16) * dirt
    pure = pure * (1 - dirt[..., 0])
    rough = rough - .06 + .24 * dirt[..., 0] + .12 * scr[..., 0] + .15 * scuff[..., 0]
    metal = scr[..., 0] * .5
    # nummerskylt 288..512, x 0..300
    s = 4; pw, ph = 300, 224
    im = Image.new('RGB', (pw * s, ph * s), (238, 238, 232)); d = ImageDraw.Draw(im)
    d.rounded_rectangle([9 * s, 9 * s, (pw - 9) * s, (ph - 9) * s], 14 * s, outline=(28, 44, 38), width=5 * s)
    f = ImageFont.truetype(SANS % 'Bold', 176 * s)
    d.text((104 * s, ph * s / 2), '8', font=f, fill=(28, 44, 38), anchor='mm')
    f2 = ImageFont.truetype(SANS % 'SemiBold', 26 * s)
    d.text((212 * s, 84 * s), 'PAR', font=f2, fill=(28, 44, 38), anchor='mm')
    d.text((212 * s, 134 * s), '3', font=ImageFont.truetype(SANS % 'Bold', 62 * s), fill=(28, 44, 38), anchor='mm')
    im = np.asarray(im.resize((pw, ph), Image.LANCZOS), float) / 255
    im = im * (1 + .02 * mid[288:, :pw, None]) * (1 - .12 * np.clip(big[288:, :pw, None], 0, 1))
    rgb[288:, :pw] = im ** 2.2; rough[288:, :pw] = .38 + .03 * mid[288:, :pw]; metal[288:, :pw] = 0; pure[288:, :pw] = 0
    save(np.clip(rgb, 0, 1) ** (1 / 2.2), f'{out}/paint_color.png'); save(np.stack([pure, rough, metal], -1), f'{out}/paint_orm.png')

def ring_text(im, text, font, cx, cy, r, start, fill, track=1.0, inward=False):
    a = start
    for ch in text:
        w = font.getlength(ch) * track
        a += (w / 2) / r * (-1 if inward else 1)
        g = Image.new('L', (int(font.size * 2),) * 2, 0)
        ImageDraw.Draw(g).text((g.width / 2, g.height / 2), ch, font=font, fill=fill, anchor='mm')
        rot = -np.degrees(a) + (180 if inward else 0)
        g = g.rotate(rot, Image.BICUBIC)
        p = (int(cx + r * np.sin(a) - g.width / 2), int(cy - r * np.cos(a) - g.height / 2))
        im.paste(255 if fill else 0, p, g)
        a += (w / 2) / r * (-1 if inward else 1)

def swirl(N, half=.108):
    """Strömmande plast: brus som dragits ut i slöjor genom upprepad domänförvridning och skjuvats runt ingjutspunkten.
    Samma fält på båda sidor så att mönstret går igenom discen."""
    y, x = np.mgrid[0:N, 0:N].astype(float); c = N / 2
    r = np.hypot(x - c, y - c) / c; a = np.arctan2(y - c, x - c) + 1.9 * r
    qx, qy = c + r * c * np.cos(a), c + r * c * np.sin(a)
    for s, k in ((130, 95), (60, 55), (30, 22)):
        n1, n2 = noise(N, N, s, 'reflect'), noise(N, N, s, 'reflect')
        g = lambda n: map_coordinates(n, [qy, qx], order=1, mode='reflect')
        qx, qy = qx + k * g(n1), qy + k * g(n2)
    base = gaussian_filter(rng.standard_normal((N, N)), (22, 60), mode='reflect'); base /= base.std()
    f = map_coordinates(base, [qy, qx], order=1, mode='reflect')
    f = np.sin(f * 2.1) + .22 * np.sin(f * 9)
    return np.clip(gaussian_filter(f, 1.2) / 2.5 + .5, 0, 1)

def disc(out, N=1024):
    """Vänster halva: ovansida, höger halva: undersida. R = plastens strömning, G = ytråhet, B = tusch/prägling (1 = ren).
    Folietrycken ligger i en egen atlas, se stamps.py."""
    S = 3; M = N * S; c = M / 2; m = M / 2 / .108  # pixlar per meter
    def centred(t, font, r, mid, tr, inward=False):
        L = sum(font.getlength(ch) for ch in t) * tr / r
        ring_text(f, t, font, c, c, r * 1, mid + (L / 2 if inward else -L / 2), 255, tr, inward)
    flow = swirl(N)
    # tusch: spelarens märke på skuldran och initialer
    ink = Image.new('L', (M, M), 0); d2 = ImageDraw.Draw(ink)
    d2.arc([c - .1 * m, c - .1 * m, c + .1 * m, c + .1 * m], 200, 222, fill=235, width=int(.012 * m))
    for t in (-34, -27, -20):
        t = np.radians(t); x, y, r = c + .0885 * m * np.cos(t), c + .0885 * m * np.sin(t), .0028 * m
        d2.ellipse([x - r, y - r, x + r, y + r], fill=230)
    ink = np.asarray(ink.filter(ImageFilter.GaussianBlur(2)).resize((N, N), Image.LANCZOS), float) / 255
    def rough_scratch(n):
        r = .34 + .025 * noise(N, N, 14) + .018 * noise(N, N, 1.2)
        s = Image.new('L', (M, M), 0); ds = ImageDraw.Draw(s)
        for _ in range(n):
            x, y = rng.random(2) * M; L = rng.exponential(.018) * m; t = rng.random() * 6.283; b = rng.normal(0, .15)
            ds.line([(x, y), (x + L * .5 * np.cos(t), y + L * .5 * np.sin(t)), (x + L * np.cos(t + b), y + L * np.sin(t + b))], fill=int(rng.integers(60, 255)), width=int(rng.integers(1, 4)))
        return r + .20 * np.asarray(s.resize((N, N), Image.LANCZOS), float) / 255
    top = np.stack([flow, rough_scratch(150), 1 - .92 * ink], -1)
    # undersida: gjutringar, ingjutspunkt och präglad text
    b = Image.new('L', (M, M), 0); d = ImageDraw.Draw(b)
    for r, w in [(.0065, .0006), (.030, .0003), (.0905, .0005)]:
        d.ellipse([c - r * m, c - r * m, c + r * m, c + r * m], outline=170, width=int(w * m))
    F3 = ImageFont.truetype(SANS % 'SemiBold', int(.0068 * m))
    f = b
    centred('PUTT & APPROACH  ·  21.2 CM  ·  174 G', F3, .079 * m, 0, 1.15)
    centred('GJUTEN I NORR  ·  FORM 03', F3, .079 * m, np.pi, 1.15, True)
    w = Image.new('L', (M, M), 0); ImageDraw.Draw(w).text((c, c - .042 * m), '174', font=ImageFont.truetype(SANS % 'MediumItalic', int(.013 * m)), fill=255, anchor='mm')
    emb = np.asarray(b.resize((N, N), Image.LANCZOS), float) / 255
    wt = np.asarray(w.rotate(4).resize((N, N), Image.LANCZOS), float) / 255
    bot = np.stack([flow, (rough_scratch(60) + .06)[:, ::-1], ((1 - .42 * emb) * (1 - .9 * wt))[:, ::-1]], -1)
    save(np.concatenate([top, bot], 1), f'{out}/disc_mask.png')

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    steel(out); paint(out); disc(out)
