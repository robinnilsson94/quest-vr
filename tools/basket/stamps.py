"""Discarnas folietryck: åtta egna motiv i en 3 x 3-atlas (rad för rad). Vit = folie. Ritas i meter med y uppåt."""
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy.ndimage import gaussian_filter

SANS = '/usr/share/fonts/opentype/inter/InterDisplay-%s.otf'
SIZE = .164; TILE = 682; S = 3; M = TILE * S; m = M / SIZE; C = M / 2
rng = np.random.default_rng(11)

def spline(p, n=10, closed=True):
    p = np.asarray(p, float); k = len(p); out = []
    for i in range(k if closed else k - 1):
        a, b, c, d = (p[(i + j) % k] if closed else p[min(max(i + j, 0), k - 1)] for j in (-1, 0, 1, 2))
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return out if closed else out + [p[-1]]

class Art:
    def __init__(s): s.im = Image.new('L', (M, M), 0); s.d = ImageDraw.Draw(s.im)
    P = staticmethod(lambda q: (C + q[0] * m, C - q[1] * m))
    def poly(s, p, on=255): s.d.polygon([s.P(q) for q in p], fill=on)
    def blob(s, p, on=255): s.poly(spline(p), on)
    def line(s, p, w=.001, on=255):
        q = [s.P(x) for x in p]; s.d.line(q, fill=on, width=max(1, int(w * m)), joint='curve')
        for x, y in (q[0], q[-1]): r = w * m / 2; s.d.ellipse([x - r, y - r, x + r, y + r], fill=on)
    def curve(s, p, w=.001, on=255): s.line(spline(p, closed=False), w, on)
    def dot(s, x, y, r, on=255, ry=None): a, b = s.P((x - r, y + (ry or r))); c, d = s.P((x + r, y - (ry or r))); s.d.ellipse([a, b, c, d], fill=on)
    def ring(s, r, w, x=0, y=0, on=255): a, b = s.P((x - r, y + r)); c, d = s.P((x + r, y - r)); s.d.ellipse([a, b, c, d], outline=on, width=max(1, int(w * m)))
    def clip(s, r, on=0): k = Image.new('L', (M, M), 0); ImageDraw.Draw(k).ellipse([C - r * m, C - r * m, C + r * m, C + r * m], fill=255); s.im.paste(Image.composite(s.im, Image.new('L', (M, M), on), k)); s.d = ImageDraw.Draw(s.im)
    def text(s, t, y, size, w='Bold', x=0, on=255, track=1.0):
        f = ImageFont.truetype(SANS % w, int(size * m)); W = sum(f.getlength(c) for c in t) * track; px = C + x * m - W / 2
        for c in t: q = f.getlength(c) * track; s.d.text((px + q / 2, C - y * m), c, font=f, fill=on, anchor='mm'); px += q
    def arc(s, t, r, size, mid=0, w='Bold', track=1.12, inward=False):
        f = ImageFont.truetype(SANS % w, int(size * m)); R = r * m; L = sum(f.getlength(c) for c in t) * track / R; a = mid + (L / 2 if inward else -L / 2); sg = -1 if inward else 1
        for c in t:
            q = f.getlength(c) * track / R; a += sg * q / 2; g = Image.new('L', (int(f.size * 2),) * 2, 0)
            ImageDraw.Draw(g).text((g.width / 2, g.height / 2), c, font=f, fill=255, anchor='mm'); g = g.rotate(-np.degrees(a) + (180 if inward else 0), Image.BICUBIC)
            s.im.paste(255, (int(C + R * np.sin(a) - g.width / 2), int(C - R * np.cos(a) - g.height / 2)), g); a += sg * q / 2
    def tree(s, x, y, h, on=255):
        for k in range(6):
            w = h * (.07 + .21 * (k + 1) / 6); yb = y + h * (1 - (k + 1) / 6 * .92); yt = y + h * (1 - k / 6 * .82)
            s.poly([(x, yt), (x + w, yb), (x + w * .3, yb + h * .025), (x - w * .3, yb + h * .025), (x - w, yb)], on)
        s.poly([(x - h * .025, y + h * .1), (x + h * .025, y + h * .1), (x + h * .025, y), (x - h * .025, y)], on)

FINE = 'PUTT & APPROACH  ·  2 | 3 | 0 | 1'

def fjall(a):
    sx, sy = .022, .024; a.dot(sx, sy, .0125)
    for k in range(20):
        t = k * np.pi / 10; e = np.array([np.cos(t), np.sin(t)]); a.line([(sx, sy) + e * .0155, (sx, sy) + e * (.0205 if k % 2 else .0245)], .0009)
    ridge = [(-.07, -.012), (-.046, .008), (-.038, .003), (-.016, .040), (-.006, .024), (.002, .029), (.020, .002), (.032, .010), (.052, -.008), (.07, -.004)]
    a.poly(ridge + [(.07, -.07), (-.07, -.07)], 0); a.line(ridge, .0014)
    for x0, y0, h in [(-.016, .040, .040), (.002, .029, .022), (.032, .010, .016), (-.046, .008, .016)]:
        for k in range(1, 9): t = k / 9; x, y = x0 + t * h * .42, y0 - t * h * .92; a.line([(x, y), (x - (1 - t) * .001 - .0055 * t ** .6, y - h * .30 * (1 - t * .7))], .0008)
    g = [(-.07, -.030), (-.03, -.022), (.01, -.029), (.07, -.018)]; a.poly(g + [(.07, -.07), (-.07, -.07)], 0); a.line(g, .001)
    for x, y, h in [(-.043, -.033, .034), (-.030, -.040, .042), (-.014, -.036, .024), (.018, -.040, .026), (.032, -.034, .036), (.044, -.028, .026)]: a.tree(x, y, h * 1.12, 0); a.tree(x, y, h)
    for k, y in enumerate((-.0435, -.0475, -.0515)): a.line([(-.034 + .008 * k, y), (.030 - .010 * k, y)], .0009)
    a.clip(.0597); a.ring(.0600, .0007); a.ring(.0800, .0011); a.ring(.0778, .0004); a.arc('FJÄLLGLIMT', .0689, .0125); a.arc(FINE, .0689, .0062, np.pi, 'SemiBold', inward=True)

def alg(a):
    ant = [(.004, .020), (.010, .026), (.018, .029), (.020, .040), (.020, .053), (.0245, .046), (.029, .058), (.033, .047), (.041, .056), (.042, .043), (.053, .047), (.050, .036), (.060, .034), (.051, .026), (.056, .019), (.043, .016), (.030, .013), (.018, .017), (.009, .013)]
    head = [(0, .021), (.008, .017), (.0115, .006), (.0085, -.008), (.0105, -.020), (.0128, -.030), (.0105, -.038), (.004, -.041), (0, -.0412)]
    for sg in (1, -1):
        F = lambda p: [(x * sg, y) for x, y in p]
        a.poly(F(ant)); a.poly(F([(.010, .014), (.018, .012), (.0255, .004), (.018, .0035), (.0105, .005)]))
        for q in ([(.014, .0215), (.026, .024), (.038, .024), (.048, .027)], [(.022, .028), (.030, .034), (.037, .043)], [(.030, .027), (.040, .033), (.049, .038)]): a.curve(F(q), .0011, 0)
    a.blob(head + [(-x, y) for x, y in head[-2:0:-1]])
    a.blob([(-.003, -.040), (.003, -.040), (.0028, -.050), (0, -.057), (-.0022, -.050)])
    for sg in (1, -1):
        F = lambda p: [(x * sg, y) for x, y in p]
        a.dot(sg * .0066, .003, .0013, 0); a.curve(F([(.0095, .0062), (.0066, .0062), (.0042, .003)]), .0008, 0)
        a.dot(sg * .0058, -.030, .0019, 0, .0026); a.curve(F([(.0036, -.002), (.0030, -.014), (.0050, -.024)]), .0008, 0)
        for k in range(4): a.line(F([(.0012 + .0018 * k, .014 - .0018 * k), (.0008 + .0014 * k, .008 - .002 * k)]), .0006, 0)
        for x, h in ((.030, .030), (.041, .038), (.052, .026)): a.tree(sg * x, -.044 + .06 * max(0, x - .045), h)
    a.curve([(-.062, -.044), (-.03, -.047), (-.010, -.045)], .001); a.curve([(.062, -.044), (.03, -.047), (.010, -.045)], .001)
    a.arc('SKOGSKUNG', .0705, .0118, np.pi, inward=True); a.ring(.0803, .0009)

def vag(a):
    for k in range(5): a.curve([(-.047 - .002 * k, .038 - k * .0052), (-.036, .040 - k * .0052), (-.022 - .002 * k, .037 - k * .0052)], .0007 + .0002 * k)
    a.dot(.031, .043, .009)
    for k in range(3): a.line([(.019, .040 - k * .003), (.045, .040 - k * .003)], .0009, 0)
    crest = [(-.064, -.022), (-.040, -.014), (-.022, .006), (-.008, .026), (.010, .036), (.028, .032), (.038, .019), (.036, .005), (.030, .001), (.031, .012), (.024, .019), (.014, .018), (.008, .008), (.010, -.006), (.022, -.018), (.042, -.023), (.064, -.021)]
    a.poly([*spline(crest, closed=False), (.064, -.034), (-.064, -.034)])
    for k in range(1, 6):  # vattenlinjer följer kammen
        t = k / 6.3; o = np.array(crest[1:9]) * (1 - t) + np.array([crest[15 - int(i * .6)] for i in range(8)]) * t; a.curve(o, .0010 + .0005 * (k % 2), 0)
    for t in np.linspace(0, 1, 9): q = np.array([.038, .021]) + .0055 * np.array([np.cos(6.3 * t), np.sin(6.3 * t)]) * (.6 + t); a.dot(*(q + [.003, -.004 * t]), .0011 + .0012 * (1 - t))
    for r in range(3):  # fjällmönstrade vågor framför
        for i in range(-6, 7):
            x = (i + .5 * (r % 2)) * .0125; y = -.030 - r * .0085
            a.dot(x, y, .0072, 0); [a.ring(q, .0009, x, y) for q in (.0068, .0045, .0022)]
    a.poly([(-.08, -.047), (.08, -.047), (.08, -.08), (-.08, -.08)], 0); a.clip(.0625)
    a.text('BÖLJA', -.0555, .0150, 'Black', track=1.25)
    a.arc('PUTT & APPROACH', .0735, .0062, 0, 'SemiBold', 1.3); a.arc('SALT  ·  VIND  ·  KEDJOR', .0735, .0062, np.pi, 'SemiBold', 1.3, True)

def norrsken(a):
    for x, y in rng.uniform(-.06, .06, (60, 2)):
        if y > .0 and np.hypot(x, y) < .058: a.dot(x, y, rng.uniform(.0003, .0008))
    for off, amp, h, ph in ((.020, .010, .030, .3), (.004, .008, .034, 2.0), (-.012, .006, .022, 4.1)):
        f = lambda x: off + amp * np.sin(x * 70 + ph) + .005 * np.sin(x * 151 + ph)
        X = np.arange(-.060, .0601, .00125)
        a.poly([(x, f(x)) for x in X] + [(x, f(x) + h * .55) for x in X[::-1]], 0)
        for x in X: a.line([(x, f(x)), (x + .002 * np.sin(x * 40), f(x) + h * (.45 + .5 * abs(np.sin(x * 95 + ph * 2))) * (1 - (x / .066) ** 2) ** .5)], .00075)
        a.line([(x, f(x)) for x in X], .0013)
    hill = [(-.066, -.026), (-.03, -.019), (.0, -.027), (.03, -.018), (.066, -.028)]; a.poly([*spline(hill, closed=False), (.07, -.08), (-.07, -.08)], 0); a.curve(hill, .001)
    for x in np.arange(-.054, .056, .0072): h = rng.uniform(.015, .030); y = -.034 - .003 * np.cos(x * 60); a.tree(x, y, h * 1.12, 0); a.tree(x, y, h)
    a.poly([(-.08, -.036), (.08, -.036), (.08, -.08), (-.08, -.08)], 0); a.clip(.0605)
    a.text('NORRSKEN', -.0455, .0122, 'ExtraBold', track=1.18); a.text('NORR OM POLCIRKELN', -.0560, .0040, 'SemiBold', track=1.35)
    for r, w in ((.0795, .0014), (.0765, .0004), (.0640, .0005)): a.ring(r, w)
    for k in range(120): t = k / 120 * 2 * np.pi; e = np.array([np.cos(t), np.sin(t)]); a.line([e * .0662, e * (.0738 if k % 5 == 0 else .0700)], .0006)

def uggla(a):
    a.dot(.041, .034, .0135); a.dot(.0465, .038, .0115, 0)
    body = [(0, .034), (.013, .036), (.021, .044), (.0215, .026), (.024, .006), (.021, -.016), (.012, -.032), (0, -.037)]; b2 = body + [(-x, y) for x, y in body[-2:0:-1]]
    a.blob([(x * 1.09, y * 1.05) for x, y in b2], 0); a.blob(b2)
    for sg in (1, -1):
        a.dot(sg * .0098, .021, .0098, 0); a.ring(.0080, .0008, sg * .0098, .021); a.dot(sg * .0098, .021, .0052); a.dot(sg * .0098, .021, .0029, 0); a.dot(sg * .0088, .0222, .0009)
        a.curve([(sg * .020, .008), (sg * .0135, -.006), (sg * .0145, -.026)], .0010, 0)
        for k in range(3): a.curve([(sg * (.0210 - .001 * k), -.002 - .007 * k), (sg * .0175, -.006 - .007 * k), (sg * .0150, -.004 - .007 * k)], .0008, 0)
        for k in range(3): a.dot(sg * .007 + (k - 1) * .0026, -.0375, .0015, 255, .0034)
    a.poly([(-.0028, .017), (.0028, .017), (0, .0095)], 0)
    for r in range(5):
        for i in range(-2, 3):
            x = (i + .5 * (r % 2)) * .0052; y = .005 - r * .0062
            if abs(x) < .0125: a.d.arc([*a.P((x - .0026, y + .0026)), *a.P((x + .0026, y - .0026))], 0, 180, fill=0, width=int(.0008 * m))
    a.poly(spline([(-.055, -.043), (-.02, -.040), (.02, -.041), (.056, -.036), (.055, -.039), (.02, -.0455), (-.02, -.044), (-.055, -.046)]))
    a.curve([(.036, -.041), (.046, -.050), (.053, -.052)], .0014); a.curve([(-.036, -.043), (-.045, -.036), (-.049, -.028)], .0012)
    for x, y in [(-.045, .035), (-.035, .050), (-.050, .012), (.052, .000), (.046, -.016), (-.040, -.012), (-.028, .018)]: [a.line([(x - dx, y - dy), (x + dx, y + dy)], .0005) for dx, dy in ((.0022, 0), (0, .0022))]
    a.arc('NATTUGGLA', .0690, .0125, np.pi, 'ExtraBold', 1.2, True); a.arc('LYSER I MÖRKER', .0705, .0062, 0, 'SemiBold', 1.4)

def vindros(a):
    for r, w in ((.0790, .0012), (.0585, .0008), (.0560, .0020), (.0300, .0006)): a.ring(r, w)
    for k in range(72): t = k * np.pi / 36; e = np.array([np.sin(t), np.cos(t)]); a.line([e * .0600, e * (.0665 if k % 6 == 0 else .0630)], .0009 if k % 6 == 0 else .0005)
    for n, (R, r) in ((1, (.036, .009)), (2, (.045, .012)), (0, (.0555, .0135))):
        for k in range(8 if n == 1 else 4):
            t = k * (np.pi / 4 if n == 1 else np.pi / 2) + (np.pi / 8 if n == 1 else np.pi / 4 if n == 2 else 0); u = np.array([np.sin(t), np.cos(t)]); v = np.array([u[1], -u[0]]); w = (u + v) / 2 ** .5 * r; w2 = (u - v) / 2 ** .5 * r
            a.poly([u * R * 1.05, w * 1.15, (0, 0), w2 * 1.15], 0); a.poly([u * R, w, (0, 0)]); a.line([u * R, w2, (0, 0), u * R], .0008)
    a.dot(0, 0, .0052, 0); a.ring(.0045, .0009); a.dot(0, 0, .0018)
    a.arc('N', .0718, .0095); a.arc('S', .0718, .0095, np.pi, inward=True); a.arc('VINDROS', .0718, .0085, np.pi / 2 * 1.0, 'ExtraBold', 1.5); a.arc('LÄS VINDEN', .0718, .0070, -np.pi / 2, 'SemiBold', 1.3)

def glod(a):
    fl = [(-.004, -.026), (-.022, -.020), (-.031, -.002), (-.026, .018), (-.018, .028), (-.016, .012), (-.008, .030), (.004, .058), (.006, .038), (.014, .026), (.018, .036), (.028, .016), (.031, -.004), (.021, -.021), (.006, -.026)]
    a.blob(fl); a.blob([(x * .70 + .001, y * .62 - .0095) for x, y in fl], 0); a.blob([(x * .50, y * .46 - .0135) for x, y in fl]); a.blob([(x * .26, y * .26 - .018) for x, y in fl], 0)
    for sg in (1, -1):
        r = lambda x, y: (sg * (x * .96 - y * .28), x * .28 + y * .96 - .034)
        a.poly([r(-.040, .0052), r(.040, .0052), r(.040, -.0052), r(-.040, -.0052)], 0); a.poly([r(-.038, .0038), r(.038, .0038), r(.038, -.0038), r(-.038, -.0038)])
        x, y = r(.038, 0); a.dot(x, y, .0042, 255); a.dot(x, y, .0031, 0); a.ring(.0019, .0006, x, y)
        for k in range(4): a.line([r(-.034 + .015 * k, .0012 - .0026 * (k % 2)), r(-.022 + .015 * k, .0012 - .0026 * (k % 2))], .0006, 0)
    for x, y in rng.uniform([-.045, .0], [.045, .06], (26, 2)):
        if abs(x) > .034 - .4 * max(0, y - .02): a.dot(x, y, rng.uniform(.0005, .0014))
    a.arc('GLÖD', .0680, .0190, np.pi, 'Black', 1.2, True); a.arc('LÄGERELDSPUTTAR  ·  2 | 3 | 0 | 1', .0725, .0058, 0, 'SemiBold', 1.25)

def kotte(a):
    H, W = .034, .021
    for sg in (1, -1):  # kvist med barr
        for j, (x0, y0, x1, y1) in enumerate([(0, .036, sg * .050, .014), (0, .038, sg * .036, .049)]):
            a.curve([(x0, y0), ((x0 + x1) / 2, (y0 + y1) / 2 + .005), (x1, y1)], .0012)
            for t in np.linspace(.12, 1, 17):
                q = np.array([x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + .010 * 2 * t * (1 - t)])
                for s2 in (1, -1): d = np.array([sg * .72, s2 * .7]) * .0125 * (1 - .35 * t); a.line([q, q + d], .0007)
    a.blob([(0, .038), (.022, .030), (.022, .008), (.012, -.026), (0, -.040), (-.012, -.026), (-.022, .008), (-.022, .030)], 0)
    for r in range(11):
        y = .031 - r * .0061; u = (y + .033) / .066; w = W * (.30 + 1.0 * u ** .8 * (1 - .38 * u ** 5)); n = (5 if r % 2 else 4) - (r > 7)
        for i in range(n):
            f = (i - (n - 1) / 2) / ((n - 1) / 2 + .35); x = w * np.sin(f * 1.35); q = .0056 * (.45 + .6 * np.cos(f * 1.35)) * (w / W) ** .5
            sh = [(x, y - .0078), (x + q, y - .0012), (x + q * .55, y + .0042), (x - q * .55, y + .0042), (x - q, y - .0012)]
            a.poly([(x + (u - x) * 1.28, y + (v - y) * 1.24) for u, v in sh], 0); a.poly(sh); a.line([(x, y - .0052), (x, y - .0012)], .0008, 0); a.line([(x - q * .5, y - .0006), (x + q * .5, y - .0006)], .0005, 0)
    a.text('KOTTE', -.0530, .0125, 'Black', track=1.3); a.line([(-.050, -.053), (-.030, -.053)], .0008); a.line([(.030, -.053), (.050, -.053)], .0008)
    a.arc('BAS  ·  MJUKT GREPP  ·  174 G', .0725, .0060, 0, 'SemiBold', 1.3); a.arc('PUTT & APPROACH', .0740, .0060, np.pi, 'SemiBold', 1.3, True)

ORDER = (fjall, alg, vag, norrsken, uggla, vindros, glod, kotte)

def atlas(path):
    """2048 x 2048, en kanal används. Rutorna är 682 px och täcker 164 mm."""
    out = Image.new('L', (2048, 2048), 0)
    for i, f in enumerate(ORDER):
        a = Art(); f(a); x = np.asarray(a.im.resize((TILE, TILE), Image.LANCZOS), float) / 255
        n = rng.standard_normal((2, TILE, TILE)); g = lambda k, s: (lambda v: v / v.std())(gaussian_filter(n[k], s))
        wear = np.clip(g(0, .9) * .5 + g(1, 26) * .8 - 1.45, 0, 1)  # folien släpper fläckvis
        scr = Image.new('L', (TILE, TILE), 0); d = ImageDraw.Draw(scr)
        for _ in range(26):
            p = rng.random(2) * TILE; t = rng.random() * 6.3; L = rng.exponential(45); d.line([*p, p[0] + L * np.cos(t), p[1] + L * np.sin(t)], fill=int(rng.integers(50, 170)), width=1)
        x = x * (1 - .55 * wear) * (1 - .6 * np.asarray(scr, float) / 255)
        out.paste(Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)), (i % 3 * TILE, i // 3 * TILE))
    out.convert('RGB').save(path, quality=88)

if __name__ == '__main__':
    import sys; atlas(sys.argv[1]); print('ok')
