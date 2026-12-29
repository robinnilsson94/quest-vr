"""Bygger public/textures/coast-*. Kör: python bake_textures.py <dl> <repo>. Se README.md."""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd
dl, repo = sys.argv[1], sys.argv[2]
only = sys.argv[3].split(',') if len(sys.argv) > 3 else ['sky', 'rock', 'macro', 'water', 'plants']
out = os.path.join(repo, 'public/textures')
P = lambda n: os.path.join(out, n)
rng = np.random.default_rng(7)

def read_hdr(p):
    b = open(p, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i)
    h, w = map(int, b[i:j].split()[1::2]); d = b[j + 1:]; o = np.zeros((h, w, 4), np.uint8); k = 0
    for y in range(h):
        k += 4
        for c in range(4):
            x = 0
            while x < w:
                n = d[k]; k += 1
                if n > 128: o[y, x:x + n - 128, c] = d[k]; k += 1; x += n - 128
                else: o[y, x:x + n, c] = np.frombuffer(d, np.uint8, n, k); k += n; x += n
    return o[..., :3] * np.exp2(o[..., 3:].astype(np.float32) - 136)

def noise(n, scale, seed, octaves=4, gain=0.5):
    """Periodiskt fraktalbrus 0..1; scale = antal celler över bilden."""
    r = np.random.default_rng(seed); s = np.zeros((n, n), np.float32); a = 1
    for o in range(octaves):
        c = min(n, int(scale * 2 ** o)); g = r.random((c, c)).astype(np.float32)
        t = np.linspace(0, c, n, endpoint=False)
        yy, xx = np.meshgrid(t, t, indexing='ij')
        s += a * nd.map_coordinates(g, [yy, xx], order=3, mode='grid-wrap'); a *= gain
    s -= s.min(); return s / s.max()

if 'sky' in only:
    h = read_hdr(os.path.join(dl, 'kloppenheim_06_puresky.4k'))
    H = h.shape[0] // 2
    a = h[:H] / 1.35  # övre halvklotet, rad 0 = zenit
    im = np.sqrt(np.clip(a / 4, 0, 1))
    Image.fromarray((im * 255 + rng.random(im.shape) * .99).astype(np.uint8)).save(P('coast-sky.webp'), quality=88, method=6)

if 'rock' in only:
    c = np.asarray(Image.open(os.path.join(dl, 't_rock_04.jpg')).convert('RGB').resize((1024, 1024))).astype(np.float32) / 255
    d = np.asarray(Image.open(os.path.join(dl, 't_rock_boulder_dry.jpg')).convert('RGB').resize((1024, 1024))).astype(np.float32) / 255
    # Lägre kontrast och rosagrå ton: granit i stället för sandsten. Storskaliga ljusskillnader tas bort (upprepning).
    lum = c.mean(2, keepdims=True); low = np.stack([nd.gaussian_filter(c[..., k], 90, mode='wrap') for k in range(3)], 2)
    c = c / low * low.mean((0, 1))
    mid = np.stack([nd.gaussian_filter(c[..., k], 7, mode='wrap') for k in range(3)], 2); c = c * (mid.mean((0, 1)) / mid) ** .62  # mindre fläckigt, mer korn
    lum = c.mean(2, keepdims=True)
    g = lum + (c - lum) * .75
    g = (g - g.mean()) * .82 + .55
    # Gnejsens kristaller: fältspat, kvarts, glimmer
    cr = nd.gaussian_filter(rng.random((1024, 1024)).astype(np.float32), 1.1, mode='wrap'); cr = (cr - cr.mean()) / cr.std()
    g += (cr[..., None] * .045); g += np.clip(cr - 1.3, 0, 1)[..., None] * np.array([.12, .07, .05]); g -= np.clip(-cr - 1.4, 0, 1)[..., None] * .22
    g *= np.array([1.03, .985, .965])
    Image.fromarray((np.clip(g, 0, 1) * 255).astype(np.uint8)).save(P('coast-rock.webp'), quality=84, method=6)
    n = Image.open(os.path.join(dl, 'n_rock_04.jpg')).convert('RGB').resize((1024, 1024), Image.LANCZOS)
    # b = grov ljusvariation från en annan häll, används som lav/fläckmask i större skala
    dl_ = d.mean(2); dl_ = dl_ - nd.gaussian_filter(dl_, 120, mode='wrap'); dl_ = np.clip(.5 + dl_ * 1.8, 0, 1)
    n = np.asarray(n).copy(); n[..., 2] = (dl_ * 255).astype(np.uint8)
    Image.fromarray(n).save(P('coast-rock-n.webp'), quality=84, method=6)

if 'macro' in only:
    N, HALF = 2048, 40.0; px = 2 * HALF / N
    ax = (np.arange(N) + .5) * px - HALF
    X, Z = np.meshgrid(ax, ax)  # rad = z, kolumn = x (flipY = false)
    warp = [(noise(N, 10, s, 5) - .5) * 3.2 for s in (1, 2)]
    # Sprickor: två sprickriktningar i urberget. En linje = en spricka med varierande bredd.
    im = Image.new('L', (N, N)); D = ImageDraw.Draw(im); r = np.random.default_rng(11)
    idx = np.zeros((N, N), np.float32)
    def crack(o, ang, length, width):
        u = np.array([np.cos(ang), np.sin(ang)]); pts = []; p = np.array(o, float) - u * length / 2; a = ang
        for i in range(int(length / .25)):
            a += r.normal(0, .13) + (.35 * r.choice([-1, 1]) if r.random() < .035 else 0); a += (ang - a) * .10; p = p + np.array([np.cos(a), np.sin(a)]) * .25; pts.append(p.copy())
        q = [tuple((np.array(p) + HALF) / px) for p in pts]
        w = Image.new('L', (N, N)); W = ImageDraw.Draw(w); W.line(q, fill=1, width=1)
        m = np.asarray(w) > 0; idx[m] = np.maximum(idx[m], width)
        return pts
    lines = []
    for k in range(-9, 10):  # huvudriktning, ungefär tvärs kastlinjen
        off = k * 4.3 + r.normal(0, .8); a = .38 + r.normal(0, .07); n_ = np.array([-np.sin(.38), np.cos(.38)])
        for s in (-22, 6, 30):
            if r.random() < .62: lines.append((crack(n_ * off + np.array([np.cos(.38), np.sin(.38)]) * (s + r.normal(0, 6)), a, 14 + 20 * r.random(), .02 + .11 * r.random() ** 2),))
    for k in range(-7, 8):
        off = k * 6.0 + r.normal(0, 1.6); a = 1.82 + r.normal(0, .12); n_ = np.array([-np.sin(1.82), np.cos(1.82)])
        for s in (-24, 0, 24):
            if r.random() < .6: lines.append((crack(n_ * off + np.array([np.cos(1.82), np.sin(1.82)]) * (s + r.normal(0, 7)), a, 6 + 12 * r.random(), .01 + .07 * r.random() ** 2),))
    for k in range(70):  # korta, fina sprickor i alla riktningar
        crack(r.uniform(-HALF, HALF, 2), r.uniform(0, np.pi), r.uniform(1.2, 5), .004 + .012 * r.random())
    dist, (iy, ix) = nd.distance_transform_edt(idx == 0, return_indices=True)
    wm = idx[iy, ix]; mod = noise(N, 34, 5, 4)
    width = wm * np.clip(mod * 3.4 - 1.25, .10, 1.6)
    edge = (noise(N, 260, 6, 3) - .5) * .05
    sd = dist * px - width + edge * np.clip(width / .05, .2, 1)
    R = np.hypot(X, Z)
    sd = np.where(R < 1.0, np.maximum(sd, .10 * (1 - R)), sd)
    field = np.clip(1 - np.maximum(sd, -.03) / .40, 0, 1)         # 1 = spricka, faller till 0 på 40 cm
    soil = np.clip((width - .055) / .05, 0, 1) * (sd < .02)        # breda sprickor har jord och gräs
    # Hällens mjuka former: isräfflor längs huvudriktningen + svaga valkar
    u = X * np.cos(1.25) + Z * np.sin(1.25); v = -X * np.sin(1.25) + Z * np.cos(1.25)
    big = nd.map_coordinates(noise(N, 14, 21, 4), [((v * 1.0 + HALF) / px) % N, ((u * .35 + HALF) / px) % N], order=1, mode='grid-wrap')
    stri = nd.map_coordinates(noise(N, 90, 22, 3), [((v + HALF) / px) % N, ((u * .08 + HALF) / px) % N], order=1, mode='grid-wrap')
    # Skållor: tunna skikt som spruckit loss ger låga trappsteg med mjuk kant
    st = noise(N, 7, 41, 5, .5) + .10 * (stri - .5); steps = sum(1 / (1 + np.exp(-(st - q) / .0035)) for q in (.34, .47, .58, .70))
    # Ådror: ljus pegmatit och mörk amfibolit
    vn = nd.map_coordinates(noise(N, 9, 51, 5, .45), [((v * 1.2 + HALF) / px) % N, ((u * .3 + HALF) / px) % N], order=1, mode='grid-wrap')
    vein = np.exp(-((vn - .52) / .008) ** 2) + .8 * np.exp(-((vn - .66) / .005) ** 2) - .8 * np.exp(-((vn - .40) / .010) ** 2)
    hgt = big * .50 + stri * .016 + steps * .035 - .05 * np.exp(-np.maximum(sd, 0) / .07) - .035 * np.exp(-np.maximum(sd, 0) / .35)
    hgt = nd.gaussian_filter(hgt, .8)
    gz, gx = np.gradient(hgt, px)
    nx, nz = np.clip(-gx * 1.0, -1, 1), np.clip(-gz * 1.0, -1, 1)
    ao = np.clip(nd.gaussian_filter(hgt, 3) - nd.gaussian_filter(hgt, 26), -.05, .05) / .16 + .5 + vein * .32
    A = np.stack([nx * .5 + .5, nz * .5 + .5, ao], 2)
    Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8)).save(P('coast-macro-n.webp'), quality=90, method=6)
    li = noise(N, 26, 31, 6, .62); da = noise(N, 9, 33, 6, .55)
    li = np.clip((li - .50) * 3.2 + .3, 0, 1)
    da = np.clip((da - .5) * 2.4 + .5 + np.exp(-np.maximum(sd, 0) / .5) * .12, 0, 1)
    M = np.stack([field, li, da], 2)
    Image.fromarray((np.clip(M, 0, 1) * 255 + .5).astype(np.uint8)).save(P('coast-macro.webp'), quality=86, method=6)
    # Tuvor i de breda sprickorna: [x cm, z cm, storlek %, sort]
    ys, xs = np.nonzero((soil > .35) & (R > 2.2) & (R < 30)); pick = r.permutation(len(ys)); t = []; grid = {}
    for i in pick:
        x, z = X[ys[i], xs[i]], Z[ys[i], xs[i]]; key = (int(x / .16), int(z / .16))
        if key in grid: continue
        grid[key] = 1
        clump = mod[ys[i], xs[i]]
        if r.random() > (clump - .42) * 3.5: continue
        t.append([round(x * 100), round(z * 100), round((.35 + 1.0 * r.random() ** 1.6) * 100 * (.6 + .9 * clump)), int(r.choice([0, 1, 2], p=[.45, .43, .12]))])
        if len(t) >= 900: break
    json.dump(t, open(os.path.join(repo, 'src/world/coast/tufts.json'), 'w'), separators=(',', ':')); print('tuvor', len(t), 'jord', soil.mean())

if 'water' in only:
    n = 512; kx = np.fft.fftfreq(n, 1 / n); KX, KY = np.meshgrid(kx, kx); k = np.hypot(KX, KY); k[0, 0] = 1
    th = np.arctan2(KY, KX); amp = np.exp(-(3.2 / k) ** 2) * k ** -1.75 * (.25 + np.abs(np.cos(th - .5)) ** 2) * np.exp(-(k / 130) ** 2)
    f = amp * (rng.normal(size=(n, n)) + 1j * rng.normal(size=(n, n)))
    dx, dy = np.fft.ifft2(1j * KX * f).real, np.fft.ifft2(1j * KY * f).real
    s = np.sqrt((dx ** 2 + dy ** 2).mean()); dx, dy = dx / s, dy / s
    Image.fromarray(np.clip(np.stack([dx * 42 + 128, dy * 42 + 128, dx * 0 + 255], 2), 0, 255).astype(np.uint8)).save(P('coast-water-n.webp'), quality=88, method=6)

if 'plants' in only:
    S = 4; C = 512; atlas = Image.new('RGBA', (C * 4, C)); r = np.random.default_rng(5)
    def blades(n, spread, hmin, hmax, cols, wid, head=None):
        im = Image.new('RGBA', (C * S // 2, C * S // 2)); D = ImageDraw.Draw(im); K = C * S // 2
        for i in range(n):
            x0 = K / 2 + r.normal(0, K * .045 * spread); lean = r.normal(0, .34) * spread; h = K * r.uniform(hmin, hmax); bend = r.uniform(.2, 1.3) * lean
            sh = .35 + .65 * i / n; col = np.array(cols[r.integers(len(cols))]) * (.7 + .5 * r.random())
            prev = None
            for j in range(15):
                t = j / 14; x = x0 + K * .5 * (lean * t * .5 + bend * t * t * .6); y = K - 2 - h * (t - .18 * abs(bend) * t * t)
                w = max(1.0, wid * (1 - t) ** .7)
                if prev: 
                    c = tuple(int(q) for q in np.clip(col * (sh * (.35 + .65 * t)) * 255, 0, 255)) + (255,)
                    D.line([prev, (x, y)], fill=c, width=max(1, int(round(w))))
                    if head and t > .5 and r.random() < head:
                        for _ in range(3):
                            hx, hy = x + r.normal(0, 5), y + r.normal(0, 4); q = r.uniform(2, 4.2); hc = np.array([[.42, .27, .42], [.34, .21, .36], [.50, .36, .48], [.32, .25, .18]][r.integers(4)]) * r.uniform(.6, 1.1) * (.5 + .5 * sh)
                            D.ellipse([hx - q, hy - q, hx + q, hy + q], fill=tuple(int(v * 255) for v in np.clip(hc, 0, 1)) + (255,))
                prev = (x, y)
        return im.resize((C, C), Image.LANCZOS)
    dry = [(.62, .55, .30), (.70, .60, .36), (.42, .47, .20), (.34, .42, .16)]; green = [(.33, .42, .15), (.42, .48, .2), (.55, .52, .27), (.26, .34, .12)]
    atlas.paste(blades(300, 1.7, .4, .95, dry, 5), (0, 0)); atlas.paste(blades(380, 2.3, .25, .66, green, 5), (C, 0))
    atlas.paste(blades(260, 1.9, .28, .62, [(.25, .24, .13), (.22, .27, .12), (.32, .24, .16)], 5, .55), (2 * C, 0))
    # En (juniperus): låg buske hopsatt av de skannade grangrenarna i skogsparkens atlas
    fol = Image.open(P('world-foliage.webp')).convert('RGBA'); cells = [fol.crop((i * 512, 0, i * 512 + 512, 512)) for i in range(3)]
    ju = Image.new('RGBA', (C * 2, C * 2))
    for i in range(110):
        t = i / 110; a = r.uniform(12, 168); R_ = r.uniform(.1, 1) ** .6 * (1 - .35 * t)
        q = int(C * r.uniform(.42, .62)); b = cells[r.integers(3)].resize((q, q), Image.LANCZOS).rotate(a, expand=True, resample=Image.BICUBIC)
        cx = C + np.cos(np.radians(a)) * R_ * C * .62; cy = C * 1.93 - np.sin(np.radians(a)) * R_ * C * .72
        k = np.asarray(b).astype(np.float32); k[..., :3] *= (.42 + .75 * t) * np.array([1.0, 1.06, .95]); b = Image.fromarray(np.clip(k, 0, 255).astype(np.uint8))
        ju.alpha_composite(b, (int(np.clip(cx - b.width / 2, 0, C * 2 - b.width)), int(np.clip(cy - b.height / 2, 0, C * 2 - b.height))))
    atlas.paste(ju.resize((C, C), Image.LANCZOS), (3 * C, 0))
    # Fyll färg under genomskinliga pixlar så att mipnivåerna inte får mörka kanter.
    a = np.asarray(atlas).astype(np.float32); al = a[..., 3:] / 255
    for c in range(4):
        s = np.s_[:, c * C:(c + 1) * C]; w = nd.gaussian_filter(al[s][..., 0], 14) + 1e-4
        f = np.stack([nd.gaussian_filter(a[s][..., k] * al[s][..., 0], 14) / w for k in range(3)], 2); m = np.clip(al[s] * 1.5, 0, 1); a[s][..., :3] = a[s][..., :3] * m + f * (1 - m)
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(P('coast-plants.webp'), quality=84, method=6, exact=True)
