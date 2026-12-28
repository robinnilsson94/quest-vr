"""Egengjorda texturer för korg och disc. Körs av build.py; skriver PNG/WebP till en arbetsmapp."""
import sys, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter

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
    save(rgb, f'{out}/steel_color.png'); save(np.stack([np.ones_like(g), rough, metal], -1), f'{out}/steel_orm.png')

def paint(out, W=2048, H=512):
    """Bandets atlas. Rad 0-192 utsida, 192-288 insida, 288-512: nummerskylt (0-300) och slät gul lack."""
    big, mid, fine = noise(H, W, 40), noise(H, W, 7), noise(H, W, .9)
    g = 1 + big * .015 + mid * .012 + fine * .006
    rgb = np.array([.955, .735, .075]) * g[..., None]
    # solblekning uppåt
    yy = np.clip(np.arange(H)[:, None] / 192, 0, 1)
    fade = (1 - yy) * .10
    rgb = rgb * (1 - fade[..., None]) + np.array([.97, .84, .38]) * fade[..., None]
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
    rgb = rgb * (1 - .55 * scuff) + np.array([.42, .36, .26]) * .55 * scuff
    rgb = rgb * (1 - .85 * scr) + np.array([.50, .50, .49]) * .85 * scr
    # smutsrand och rinnspår
    runs = np.clip(gaussian_filter(rng.standard_normal((1, W)), (0, 3), mode='wrap'), 0, None); runs /= runs.max()
    dirt = np.clip((yy - .72) / .28, 0, 1) ** 2 * (.22 + .1 * big) + runs * yy * .16
    dirt[192:288] = .16 + .05 * big[192:288]; dirt[288:] = 0
    dirt = np.clip(dirt, 0, .6)[..., None]
    rgb = rgb * (1 - dirt) + np.array([.34, .27, .16]) * dirt
    rough = rough + .22 * dirt[..., 0] + .12 * scr[..., 0] + .15 * scuff[..., 0]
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
    rgb[288:, :pw] = im; rough[288:, :pw] = .38 + .03 * mid[288:, :pw]; metal[288:, :pw] = 0
    save(rgb, f'{out}/paint_color.png'); save(np.stack([np.ones_like(rough), rough, metal], -1), f'{out}/paint_orm.png')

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

def disc(out, N=1024):
    """Vänster halva: ovansida, höger halva: undersida. R = folie, G = ytråhet, B = tusch/gjutskugga (1 = ren)."""
    S = 3; M = N * S; c = M / 2; m = M / 2 / .108  # pixlar per meter
    f = Image.new('L', (M, M), 0); d = ImageDraw.Draw(f)
    circ = lambda r, **k: d.ellipse([c - r * m, c - r * m, c + r * m, c + r * m], **k)
    circ(.0800, outline=255, width=int(.0011 * m)); circ(.0778, outline=255, width=int(.0004 * m))
    circ(.0600, outline=255, width=int(.0007 * m))
    # motiv: fjäll, sol och granar i cirkeln; tydligt osymmetriskt så att rotationen syns
    art = Image.new('L', (M, M), 0); a = ImageDraw.Draw(art)
    P = lambda x, y: (c + x * m, c - y * m)
    sx, sy, sr = .022, .024, .0125
    a.ellipse([*P(sx - sr, sy + sr), *P(sx + sr, sy - sr)], fill=255)
    for k in range(20):
        t = k * np.pi / 10; r0, r1 = .0155, .0205 if k % 2 else .0245
        a.line([*P(sx + r0 * np.cos(t), sy + r0 * np.sin(t)), *P(sx + r1 * np.cos(t), sy + r1 * np.sin(t))], fill=255, width=int(.0009 * m))
    ridge = [(-.07, -.012), (-.046, .008), (-.038, .003), (-.016, .040), (-.006, .024), (.002, .029), (.020, .002), (.032, .010), (.052, -.008), (.07, -.004)]
    a.polygon([P(*p) for p in ridge] + [P(.07, -.07), P(-.07, -.07)], fill=0)
    a.line([P(*p) for p in ridge], fill=255, width=int(.0014 * m), joint='curve')
    for x0, y0, h in [(-.016, .040, .040), (.002, .029, .022), (.032, .010, .016), (-.046, .008, .016)]:
        for k in range(1, 9):  # skuggsida som streck
            t = k / 9; a.line([P(x0 + t * h * .42, y0 - t * h * .92), P(x0 + t * h * .42 - (1 - t) * .001 - .0055 * t ** .6, y0 - t * h * .92 - h * .30 * (1 - t * .7))], fill=255, width=int(.0008 * m))
    def tree(x, y, h, on=255):
        for k in range(5):
            t0 = k / 5; w = h * (.10 + .20 * (k + 1) / 5); yb = y + h * (1 - (k + 1) / 5 * .92); yt = y + h * (1 - t0 * .80)
            a.polygon([P(x, yt), P(x + w, yb), P(x + w * .3, yb + h * .025), P(x - w * .3, yb + h * .025), P(x - w, yb)], fill=on)
        a.rectangle([*P(x - h * .03, y + h * .1), *P(x + h * .03, y)], fill=on)
    a.polygon([P(-.07, -.030), P(-.03, -.022), P(.01, -.029), P(.07, -.018), P(.07, -.07), P(-.07, -.07)], fill=0)
    a.line([P(-.07, -.030), P(-.03, -.022), P(.01, -.029), P(.07, -.018)], fill=255, width=int(.0010 * m), joint='curve')
    for x, y, h in [(-.043, -.033, .034), (-.030, -.040, .042), (-.014, -.036, .024), (.018, -.040, .026), (.032, -.034, .036), (.044, -.028, .026)]:
        tree(x, y, h * 1.12, 0); tree(x, y, h)
    for k, y in enumerate((-.0435, -.0475, -.0515)):  # vatten
        a.line([P(-.034 + .008 * k, y), P(.030 - .010 * k, y)], fill=255, width=int(.0009 * m))
    mask = Image.new('L', (M, M), 0); ImageDraw.Draw(mask).ellipse([*P(-.0597, .0597), *P(.0597, -.0597)], fill=255)
    f.paste(255, (0, 0), Image.fromarray(np.minimum(np.asarray(art), np.asarray(mask))))
    F1 = ImageFont.truetype(SANS % 'Bold', int(.0125 * m)); F2 = ImageFont.truetype(SANS % 'SemiBold', int(.0062 * m))
    def centred(t, font, r, mid, tr, inward=False):
        L = sum(font.getlength(ch) for ch in t) * tr / r
        ring_text(f, t, font, c, c, r * 1, mid + (L / 2 if inward else -L / 2), 255, tr, inward)
    centred('FJÄLLGLIMT', F1, .0689 * m, 0, 1.12)
    centred('PUTT & APPROACH  ·  2 | 3 | 0 | 1', F2, .0689 * m, np.pi, 1.12, True)
    foil = np.asarray(f.resize((N, N), Image.LANCZOS), float) / 255
    foil = foil * np.clip(1.02 - .30 * np.clip(noise(N, N, 1.1) * .5 + noise(N, N, 18) * .7 - 1.0, 0, 1), 0, 1)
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
    top = np.stack([foil, rough_scratch(150), 1 - .92 * ink], -1)
    # undersida: gjutringar, ingjutspunkt och präglad text
    b = Image.new('L', (M, M), 0); d = ImageDraw.Draw(b)
    for r, w in [(.0065, .0006), (.030, .0003), (.0905, .0005)]:
        d.ellipse([c - r * m, c - r * m, c + r * m, c + r * m], outline=170, width=int(w * m))
    F3 = ImageFont.truetype(SANS % 'SemiBold', int(.0068 * m))
    f = b
    centred('PUTT & APPROACH  ·  21.2 CM', F3, .079 * m, 0, 1.15)
    centred('FJÄLLGLIMT  ·  FORM 03', F3, .079 * m, np.pi, 1.15, True)
    w = Image.new('L', (M, M), 0); ImageDraw.Draw(w).text((c, c - .042 * m), '174', font=ImageFont.truetype(SANS % 'MediumItalic', int(.013 * m)), fill=255, anchor='mm')
    emb = np.asarray(b.resize((N, N), Image.LANCZOS), float) / 255
    wt = np.asarray(w.rotate(4).resize((N, N), Image.LANCZOS), float) / 255
    bot = np.stack([np.zeros((N, N)), rough_scratch(60) + .06, (1 - .42 * emb) * (1 - .9 * wt)], -1)[:, ::-1]
    save(np.concatenate([top, bot], 1), f'{out}/disc_mask.png')

if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True)
    steel(out); paint(out); disc(out)
