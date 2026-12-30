"""Nyckelrutor för spelaren. Allt i armaturrymd (Z upp, +Y mot korgen, +X åt spelarens höger), sekunder och grader.

Teknik (förskjuten fotställning, högerhänt): främre foten = höger, tyngden bakåt i laddningen, disken lågt vid midjan,
armen sträcks mot korgen, handleden fjädrar sist, handen stannar mot målet och bakre benet lyfter.
"""
import json, os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
from scipy.interpolate import PchipInterpolator
import rig, handpose
from rig import rot, norm, frame

X, Y, Z = np.eye(3)
FPS = 30
RELEASE = 1.10
J = json.load(open(HERE + '/poses.json'))
P = {k: np.array([list(r) + [0.] * (6 - len(r)) for r in v]) for k, v in J['poses'].items()}
rad = np.radians


def curve(keys):
    """{tid: värde/vektor} -> mjuk kurva utan översväng."""
    t = np.array(sorted(keys)); v = np.array([np.atleast_1d(np.asarray(keys[k], float)) for k in t])
    if len(t) == 1: return lambda x: v[0]
    f = PchipInterpolator(t, v); return lambda x: f(np.clip(x, t[0], t[-1]))


def euler(yaw, lean, side):
    """yaw + = mot vänster, lean + = framåt, side + = mot höger."""
    return rot(Z, rad(yaw)) @ rot(X, rad(-lean)) @ rot(Y, rad(side))


# Grundställningen. Varje klipp anger bara det som avviker.
BASE = dict(
    pel=[.005, .0, -.040], pelr=[12, 3, 0], tor=[6, 7, 0], look=[0, 4, 0], clr=[0, 0], cll=[0, 0],
    wr=[.265, .275, 1.075], hr=[38, -8, 0], er=[.75, -.75, -.6],       # hand: azimut, spets upp, hyzer; armbågens riktning
    wl=[-.335, .075, .915], hl=[-12, -62, 0], el=[-.55, -1, -.1],
    fr=[.105, .205, 0, 14, 0], fl=[-.125, -.185, 0, -36, 0],            # fotblad: x, y, z, tå utåt höger, hällyft
    gr={'grip': 1}, gl={'open': 1})


class Animator:
    def __init__(self, rg):
        self.rg = rg; H = rg.head
        self.B = {}
        Q = np.array(J['discRot']); N = Q[:, 1]                       # greppet: diskens normal blir Z, fingrarna mot +Y
        f = norm(Y - N[1] * N); self.B['r'] = np.stack([np.cross(f, N), f, N])
        self.palmz = np.sign((rg.rest['hand_r'][:3, :3].T @ rg.palm_r)[2])
        self.B['thumbup'] = np.stack([np.cross(Y, X), Y, X])          # handbenets X (tumsidan) uppåt
        self.limb = {}
        for n, (a, b_, c) in {'arm_r': ('upperarm_r', 'lowerarm_r', 'hand_r'), 'arm_l': ('upperarm_l', 'lowerarm_l', 'hand_l'),
                              'leg_r': ('thigh_r', 'shin_r', 'foot_r'), 'leg_l': ('thigh_l', 'shin_l', 'foot_l')}.items():
            A, B, C = H[a], H[b_], H[c]; ax = norm(np.cross(B - A, C - B))
            self.limb[n] = (np.linalg.norm(B - A), np.linalg.norm(C - B), frame(B - A, ax), frame(C - B, ax))

    def ik(self, n, S, T, pole):
        l1, l2, F1, F2 = self.limb[n]; d = T - S; D = np.linalg.norm(d); mx = (l1 + l2) * .9985
        if D > mx: self.miss = max(self.miss, D - mx); d *= mx / D; T = S + d; D = mx
        u = d / D; a = np.arccos(np.clip((l1 ** 2 + D ** 2 - l2 ** 2) / (2 * l1 * D), -1, 1))
        p = norm(pole - np.dot(pole, u) * u); M = S + l1 * (np.cos(a) * u + np.sin(a) * p)
        ax = norm(np.cross(M - S, T - M)) if a > 1e-3 else norm(np.cross(p, u))
        return M, T, frame(M - S, ax) @ F1.T, frame(T - M, ax) @ F2.T

    @staticmethod
    def twist_of(R, axis):
        """Vridning av R kring axis."""
        w = 1 + np.trace(R); v = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]]); return 2 * np.arctan2(np.dot(v, axis), w)

    def solve(self, c):
        rg, H = self.rg, self.rg.head; R, pos = {}, {}
        R['pelvis'] = euler(*c['pelr']); pos['pelvis'] = H['pelvis'] + c['pel']
        tor = np.asarray(c['tor'], float); pr = np.asarray(c['pelr'], float)
        for n, k in (('spine1', .3), ('spine2', .65), ('chest', 1)): R[n] = euler(*(pr + (tor - pr) * k))
        look = euler(*c['look']); R['head'] = look
        hn = euler(*(tor * .5 + np.asarray(c['look'], float) * .5)); R['neck'] = hn
        for _ in range(40):                                              # sänk höften tills benen når fotbladen
            over = 0
            for s, sg in (('_r', 1), ('_l', -1)):
                l1, l2, *_a = self.limb['leg' + s]; hip = pos['pelvis'] + R['pelvis'] @ (H['thigh' + s] - H['pelvis'])
                over = max(over, np.linalg.norm(self.ankle(c, s)[0] - hip) - (l1 + l2) * .997)
            if over <= 0: break
            pos['pelvis'] = pos['pelvis'] - np.array([0, 0, over + 1e-4]); self.drop = max(self.drop, H['pelvis'][2] + c['pel'][2] - pos['pelvis'][2])
        def place(n): p = rg.parent[n]; pos[n] = pos[p] + R[p] @ (H[n] - H[p])
        for n in ('spine1', 'spine2', 'chest', 'neck', 'head'): place(n)
        for s, sg in (('_r', 1), ('_l', -1)):
            up, fw = c['cl' + s[1]]
            cl = 'clavicle' + s; place(cl); R[cl] = R['chest'] @ rot(Y, rad(-up * sg)) @ rot(Z, rad(fw * sg)); ua = 'upperarm' + s; place(ua)
            T = np.asarray(c['w' + s[1]], float); az, tip, hy = c['h' + s[1]]
            M, T, R1, R2 = self.ik('arm' + s, pos[ua], T, np.asarray(c['e' + s[1]], float))
            # överarm: svängning + delad vridning så att axeln inte vrids sönder
            la = 'lowerarm' + s; d0 = norm(H[la] - H[ua]); rel = R[cl].T @ R1; tw = self.twist_of(rel, d0)
            R[ua] = R1 @ rot(d0, -tw * .6); R['upperarm_tw' + s] = R1; pos['upperarm_tw' + s] = pos[ua] + R[ua] @ (H['upperarm_tw' + s] - H[ua])
            # handens riktning
            D = rot(Z, rad(az * sg)) @ rot(X, rad(tip)) @ rot(Y, rad(-hy * sg))
            if s == '_r':
                G = D @ self.B['r']
            else:
                m = np.diag([-1., 1, 1]); G = m @ (rot(Z, rad(az)) @ rot(X, rad(tip)) @ rot(Y, rad(-hy))) @ m
                # vänster handben är spegelbild: X = tumsida, Y = fingrar, Z vänds
                G = G @ np.stack([np.cross(Y, X), Y, X])
            Rh = G @ rg.rest['hand' + s][:3, :3].T
            d1 = norm(H['hand' + s] - H[la]); b = self.twist_of(R2.T @ Rh, d1)
            pos[la] = M; R[la] = R2 @ rot(d1, b * .15); tw2 = 'lowerarm_tw' + s
            pos[tw2] = M + R[la] @ (H[tw2] - H[la]); R[tw2] = R2 @ rot(d1, b * .65); pos['hand' + s] = T; R['hand' + s] = Rh
            self.maxtw[s] = max(self.maxtw.get(s, 0), abs(np.degrees(b)))
            # ben: fotbladet är planterat, hälen lyfts kring trampdynan
            ank, F, Ff, fz, heel, rest_yaw = self.ankle(c, s); foot, toe = 'foot' + s, 'toe' + s; th = 'thigh' + s; place(th)
            kn = R['pelvis'] @ Y * .5 + F @ Y + X * sg * .10
            M, A, R1, R2 = self.ik('leg' + s, pos[th], ank, kn)
            R[th], R['shin' + s], pos['shin' + s], pos[foot], R[foot] = R1, R2, M, A, Ff
            k = np.clip(1 - fz / .08, 0, 1); R[toe] = Ff @ rot(rot(Z, -rest_yaw) @ X, rad(heel * k)); pos[toe] = A + Ff @ (H[toe] - H[foot])
            pose = c['g' + s[1]]; tot = sum(pose.values()); ang = sum(P[k] * w for k, w in pose.items()) / tot
            loc = handpose.joints(ang)
            for f in rig.FINGERS.values():
                for j in (1, 2, 3):
                    n = f'{f}{j}{s}'; r = loc[f'{f}{j}_r']
                    if s == '_l': r = self.mirror(f, j, r)
                    p = rg.parent[n]; G0 = rg.rest[n][:3, :3]; R[n] = R[p] @ G0 @ r @ G0.T; place(n)
        return R, pos

    def ankle(self, c, s):
        H = self.rg.head; fx, fy, fz, out, heel = c['f' + s[1]]; d = H['toe' + s] - H['foot' + s]
        rest_yaw = np.arctan2(d[0], d[1]); F = rot(Z, rad(-out)) @ rot(Z, rest_yaw)
        Ff = F @ rot(rot(Z, -rest_yaw) @ X, rad(-heel))
        return np.array([fx, fy, H['toe' + s][2] + fz]) - Ff @ d, F, Ff, fz, heel, rest_yaw

    def mirror(self, f, j, r):
        """Höger fingerrotation speglad till vänster: rest_l = M rest_r S med S = diag(±1)."""
        a = self.rg.rest[f'{f}{j}_r'][:3, :3]; b = self.rg.rest[f'{f}{j}_l'][:3, :3]; M = np.diag([-1., 1, 1])
        w = M @ (a @ r @ a.T) @ M; return b.T @ w @ b

    def clip(self, keys, length, wave=None):
        self.miss = self.drop = 0; self.maxtw = {}
        cs = {k: curve(v if isinstance(v, dict) else {0: v}) for k, v in {**{k: v for k, v in BASE.items() if k[0] != 'g'}, **{k: v for k, v in keys.items() if k[0] != 'g'}}.items()}
        gs = {}
        for g in ('gr', 'gl'):
            K = keys.get(g, {0: BASE[g]}); names = sorted({n for v in K.values() for n in v}); gs[g] = (names, curve({t: [v.get(n, 0) for n in names] for t, v in K.items()}))
        out = []; n = int(round(length * FPS))
        for i in range(n + 1):
            t = i / FPS; c = {k: f(t).copy() for k, f in cs.items()}
            for g, (names, f) in gs.items(): c[g] = {k: max(x, 0) + 1e-9 for k, x in zip(names, f(t))}
            if wave: wave(t, c)
            out.append(self.solve(c))
        return out


def clips():
    B = BASE; b = lambda k, *d: list(np.array(B[k], float) + d)
    T = 2 * np.pi

    def breathe(L):
        def w(t, c):
            br = np.sin(T * t * 2 / L); lag = np.sin(T * t * 2 / L - .5) + .479; sw = np.sin(T * t / L); sw2 = np.sin(T * t / L + 1.2) - .932
            c['pel'] += [.016 * sw, .007 * sw2, -.003 * sw * sw]; c['pelr'] += [1.2 * sw, 0, 1.0 * sw]
            c['tor'] += [1.6 * sw2, -.9 * br, -.8 * sw]; c['clr'] += [1.1 * br, 0]; c['cll'] += [1.1 * br, 0]
            c['look'] += [2.5 * sw2, -.6 * br, 0]; c['wr'] += [.008 * sw, .004 * sw2, .006 * lag]; c['wl'] += [.012 * sw, .006 * sw2, .004 * lag]; c['hr'] += [1.5 * sw2, 1.2 * lag, 0]
        return w

    R = RELEASE
    putt = dict(
        pel={0: B['pel'], .35: [.0, .02, -.045], .80: [-.035, -.085, -.105], R: [.040, .105, -.050], 1.32: [.070, .165, -.028], 1.62: [.070, .160, -.030], 2.10: [.02, .02, -.045], 2.4: B['pel']},
        pelr={0: B['pelr'], .74: [20, 9, -2], R - .06: [6, 7, 1], 1.30: [-4, 11, 3], 1.65: [-3, 10, 3], 2.4: B['pelr']},
        tor={0: B['tor'], .35: [8, 9, 0], .80: [27, 21, -3], R: [2, 16, 2], 1.32: [-8, 17, 3], 1.65: [-6, 15, 3], 2.4: B['tor']},
        look={0: B['look'], .3: [0, 3, 0], .82: [0, 5, 0], 1.3: [0, 2, 2], 2.4: B['look']},
        clr={0: [0, 0], .8: [-2, 6], R: [7, 9], 1.35: [10, 9], 1.7: [8, 6], 2.4: [0, 0]},
        cll={0: [0, 0], .8: [1, 2], R: [3, -7], 1.6: [2, -5], 2.4: [0, 0]},
        wr={0: B['wr'], .38: [.185, .46, 1.24], .82: [.085, .205, .925], .96: [.115, .43, 1.08], R: [.150, .690, 1.345], 1.20: [.150, .800, 1.500], 1.62: [.155, .780, 1.515], 2.05: [.24, .45, 1.20], 2.4: B['wr']},
        hr={0: B['hr'], .38: [22, -4, 0], .82: [76, -12, 5], .98: [62, -4, 7], R: [12, 7, 6], 1.20: [-2, 10, 4], 1.62: [0, 4, 2], 2.05: [15, -14, 0], 2.4: B['hr']},
        er={0: B['er'], .38: [.8, -.4, -.7], .82: [1, -.25, -.25], R: [.9, 0, -.7], 1.3: [.8, 0, -.9], 1.65: [.8, 0, -.9], 2.4: B['er']},
        wl={0: B['wl'], .80: [-.30, -.02, .93], R: [-.385, -.05, 1.00], 1.32: [-.455, -.13, 1.10], 1.66: [-.45, -.09, 1.08], 2.4: B['wl']},
        hl={0: B['hl'], .80: [0, -55, 0], 1.32: [-35, -30, 0], 1.68: [-32, -34, 0], 2.4: B['hl']},
        el={0: B['el'], 1.3: [-.6, -.8, .5], 2.4: B['el']},
        fr=B['fr'],
        fl={0: B['fl'], .84: B['fl'], R - .02: [-.125, -.185, 0, -36, 26], 1.17: [-.125, -.195, .012, -34, 44], 1.38: [-.105, -.315, .195, -24, 66], 1.62: [-.108, -.305, .180, -24, 64],
            1.98: [-.125, -.200, .022, -34, 16], 2.10: B['fl'], 2.4: B['fl']},
        gr={0: {'grip': 1}, R - .035: {'grip': 1}, R + .07: {'flat': 1}, 1.55: {'flat': .8, 'open': .2}, 1.95: {'open': 1}, 2.4: {'grip': 1}},
        gl={0: {'open': 1}, 1.3: {'open': .5, 'flat': .5}, 2.4: {'open': 1}})

    cel = dict(
        pel={0: B['pel'], .26: [0, -.01, -.105], .55: [.01, .01, -.015], .80: [.01, .0, -.085], 1.05: [0, .0, -.05], 1.7: [.01, 0, -.035], 2.6: B['pel']},
        pelr={0: B['pelr'], .8: [4, 0, 0], 1.7: [4, 1, 0], 2.6: B['pelr']},
        tor={0: B['tor'], .26: [14, 16, 0], .55: [-6, -5, -2], .82: [6, 14, 3], 1.1: [2, 5, 2], 1.75: [0, 3, 1], 2.6: B['tor']},
        look={0: B['look'], .3: [0, 8, 0], .6: [0, -10, 0], .88: [0, 4, 0], 1.2: [-4, -3, 3], 1.8: [-5, -2, 3], 2.6: B['look']},
        clr={0: [0, 0], .55: [20, 2], .85: [5, 4], 1.75: [3, 2], 2.6: [0, 0]}, cll={0: [0, 0], .55: [6, 0], .85: [4, 4], 2.6: [0, 0]},
        wr={0: B['wr'], .26: [.27, .25, .99], .55: [.31, .29, 1.80], .66: [.31, .30, 1.79], .84: [.30, .315, 1.30], 1.08: [.31, .33, 1.39], 1.65: [.31, .32, 1.36], 2.6: B['wr']},
        hr={0: B['hr'], .26: [35, 5, 0], .55: [25, 80, 0], .66: [25, 78, 0], .86: [38, 38, 0], 1.65: [35, 32, 0], 2.6: B['hr']},
        er={0: B['er'], .55: [1, .1, -.5], .85: [.7, -.8, -.6], 2.6: B['er']},
        wl={0: B['wl'], .26: [-.31, .10, .93], .58: [-.36, .22, 1.10], .86: [-.33, .26, 1.13], 1.65: [-.33, .22, 1.08], 2.6: B['wl']},
        hl={0: B['hl'], .58: [20, 10, 0], .86: [35, 25, 0], 1.65: [30, 10, 0], 2.6: B['hl']}, el={0: B['el'], .7: [-.9, -.8, -.4], 2.6: B['el']},
        fl={0: B['fl'], .15: B['fl'], .52: [-.125, -.185, 0, -36, 14], .82: B['fl'], 2.6: B['fl']},
        gr={0: {'grip': 1}, .26: {'fist': 1}, 1.7: {'fist': 1}, 2.3: {'open': .6, 'grip': .4}, 2.6: {'grip': 1}}, gl={0: {'open': 1}, .5: {'fist': .9, 'open': .1}, 1.7: {'fist': .8, 'open': .2}, 2.4: {'open': 1}})

    dis = dict(
        pel={0: B['pel'], .5: [.01, .01, -.03], 1.05: [-.01, -.02, -.075], 2.2: [-.015, -.02, -.065], 3.0: B['pel']},
        pelr={0: B['pelr'], 1.05: [8, 6, -1], 2.2: [8, 5, -1], 3.0: B['pelr']},
        tor={0: B['tor'], .45: [4, -3, 0], 1.1: [8, 20, -2], 2.2: [8, 17, -2], 3.0: B['tor']},
        look={0: B['look'], .42: [0, -12, 0], 1.1: [2, 34, 0], 1.38: [15, 35, 2], 1.72: [-13, 35, -2], 2.05: [10, 33, 1], 2.35: [0, 28, 0], 3.0: B['look']},
        clr={0: [0, 0], .45: [9, 0], 1.1: [-4, 6], 2.2: [-3, 5], 3.0: [0, 0]}, cll={0: [0, 0], .45: [9, 0], 1.1: [-4, 6], 2.2: [-3, 5], 3.0: [0, 0]},
        wr={0: B['wr'], .45: [.33, .26, 1.13], 1.0: [.31, .20, .90], 1.12: [.295, .185, .885], 2.2: [.30, .185, .89], 3.0: B['wr']},
        hr={0: B['hr'], .45: [20, -15, 0], 1.1: [18, -66, 0], 2.2: [18, -64, 0], 3.0: B['hr']}, er={0: B['er'], 1.0: [.6, -1, -.1], 2.2: [.6, -1, -.1], 3.0: B['er']},
        wl={0: B['wl'], .45: [-.39, .16, 1.05], 1.1: [-.31, .17, .895], 2.2: [-.31, .165, .90], 3.0: B['wl']},
        hl={0: B['hl'], .45: [-10, -30, 0], 1.1: [8, -66, 0], 2.2: [8, -64, 0], 3.0: B['hl']},
        gr={0: {'grip': 1}, .5: {'flat': .7, 'open': .3}, 1.1: {'open': 1}, 2.2: {'open': 1}, 3.0: {'grip': 1}}, gl={0: {'open': 1}, .5: {'flat': 1}, 1.1: {'open': 1}})
    return dict(idle=({}, 6.0, breathe(6.0)), putt=(putt, 2.4, None), celebrate=(cel, 2.6, None), disappointed=(dis, 3.0, None))


WALK_SPEED, WALK_TIME, STANCE = 1.35, 1.0, .62                          # m/s, sekunder per dubbelsteg, andel med foten i marken
TAKE, STOW = .85, 1.55                                                  # när handen når discen och när den läggs i vänster hand


def walk(t, c):
    """Gång på stället. Foten i marken rör sig bakåt med exakt WALK_SPEED, så att den inte glider när Kim flyttas framåt."""
    p = t / WALK_TIME; a = 2 * np.pi * p; w = lambda d=0: np.cos(a - 2 * np.pi * d); step = WALK_SPEED * WALK_TIME
    c['pel'][:] = [.020 * w(.31), .012 * np.cos(2 * a - .6), -.052 - .017 * np.cos(2 * a - .55)]
    c['pelr'][:] = [6 * w(), 4, 1.8 * w(.31)]; c['tor'][:] = [-5 * w(.03), 6 + 1.0 * np.cos(2 * a - 1), -1.0 * w(.31)]
    c['look'][:] = [-.6 * w(.05), 7, 0]; c['clr'][:] = [0, -3 * w(.03)]; c['cll'][:] = [0, 2 * w(.03)]
    for s, sg, q in (('r', 1, p % 1), ('l', -1, (p + .5) % 1)):
        if q < STANCE: y = .46 - step * q
        else:
            u = (q - STANCE) / (1 - STANCE); y0, y1, m = .46 - step * STANCE, .46, -step * (1 - STANCE)
            y = y0 * (2 * u ** 3 - 3 * u * u + 1) + m * (u ** 3 - 2 * u * u + u) + y1 * (3 * u * u - 2 * u ** 3) + m * (u ** 3 - u * u)
        heel = PERIODIC(HEEL, q); z = max(0, PERIODIC(TOE, q)) if q >= STANCE else 0
        if heel < 0: z = max(z, np.sin(rad(-heel)) * .19)
        c['f' + s][:] = [sg * .082, y, z, 7, heel]
    y = -.17 * w(.02); c['wr'][:] = [.300, .075 + y, .895 + (.55 if y > 0 else .25) * y * y / .17]; c['hr'][:] = [14, -72 + 95 * y, 0]; c['er'][:] = [.35, -1, -.1]
    y = .09 * w(.02); c['wl'][:] = [-.325, .055 + y, .895 + .5 * y * y / .17]; c['hl'][:] = [-6, -76 + 80 * y, 0]; c['el'][:] = [-.35, -1, -.1]


HEEL = {0: -17, .09: 0, .33: 0, .47: 13, .62: 50, .72: 52, .86: 12, .95: -14, 1: -17}
TOE = {.62: 0, .70: .035, .80: .055, .90: .055, 1: .055}


def PERIODIC(k, q):
    t = np.array(sorted(k)); return float(PchipInterpolator(t, [k[x] for x in t])(np.clip(q, t[0], t[-1])))


def life():
    """Klippen där Kim rör sig: gå, plocka upp från marken eller ur korgen, och reagera på en träff."""
    B = BASE
    stow = dict(wr=[-.09, .315, 1.01], hr=[62, -8, 0], er=[.9, -.5, -.6], wl=[-.235, .265, .985], hl=[25, -35, 0], el=[-.8, -.9, -.3])
    def arms(down, at, tip, left, hleft, er):
        """Högerarmen: ned till discen, upp till vänster hand, tillbaka."""
        return dict(
            wr={0: B['wr'], .35: down, TAKE - .06: at, TAKE + .06: at, 1.18: [.20, .43, 1.0], STOW - .04: stow['wr'], STOW + .06: stow['wr'], 2.1: B['wr']},
            hr={0: B['hr'], .35: [20, tip * .5, 0], TAKE: [6, tip, 0], 1.18: [25, -20, 0], STOW: stow['hr'], 2.1: B['hr']},
            er={0: B['er'], TAKE: er, STOW: stow['er'], 2.1: B['er']},
            wl={0: B['wl'], TAKE: left, 1.18: [-.32, .16, .93], STOW: stow['wl'], STOW + .08: stow['wl'], 2.1: B['wl']},
            hl={0: B['hl'], TAKE: hleft, 1.18: [0, -52, 0], STOW: stow['hl'], 2.1: B['hl']}, el={0: B['el'], TAKE: B['el'], STOW: stow['el'], 2.1: B['el']},
            gr={0: {'grip': 1}, .35: {'open': 1}, TAKE - .12: {'open': 1}, TAKE + .05: {'grip': 1}, STOW: {'grip': 1}, STOW + .15: {'open': 1}, 2.1: {'grip': 1}})

    pickup = dict(
        pel={0: B['pel'], TAKE - .05: [.01, .015, -.525], TAKE + .06: [.01, .015, -.525], 1.3: [.005, .01, -.07], 2.1: B['pel']},
        pelr={0: B['pelr'], TAKE - .05: [18, 42, 2], TAKE + .06: [18, 42, 2], 1.35: [12, 5, 0], 2.1: B['pelr']},
        tor={0: B['tor'], TAKE - .05: [30, 80, 6], TAKE + .06: [30, 80, 6], 1.38: [14, 12, 0], STOW: [12, 10, 0], 2.1: B['tor']},
        look={0: B['look'], .3: [0, 34, 0], TAKE: [6, 52, 0], 1.3: [10, 30, 0], STOW: [16, 32, 0], 2.1: B['look']},
        fl={0: B['fl'], .1: B['fl'], TAKE - .1: [-.125, -.185, 0, -30, 48], TAKE + .1: [-.125, -.185, 0, -30, 48], 1.28: B['fl'], 2.1: B['fl']},
        **arms([.24, .46, .70], [.150, .545, .105], -34, [-.42, .13, .56], [-10, -70, 0], [1, -.2, .2]))
    reach = dict(
        pel={0: B['pel'], TAKE: [.02, .085, -.085], 1.3: [.005, .01, -.05], 2.1: B['pel']},
        pelr={0: B['pelr'], TAKE: [14, 14, 0], 1.35: [12, 5, 0], 2.1: B['pelr']},
        tor={0: B['tor'], TAKE: [20, 34, 2], 1.38: [14, 11, 0], STOW: [12, 10, 0], 2.1: B['tor']},
        look={0: B['look'], .4: [0, 26, 0], TAKE: [0, 38, 0], 1.3: [10, 30, 0], STOW: [16, 32, 0], 2.1: B['look']},
        fl={0: B['fl'], .1: B['fl'], TAKE: [-.125, -.185, 0, -36, 20], 1.28: B['fl'], 2.1: B['fl']},
        **arms([.23, .40, 1.10], [.115, .640, .855], -42, [-.40, .02, .93], [-10, -60, 0], [1, -.1, .5]))

    def hurt(hand, side, lean, where, turn, elbow):
        """Rycker till bort från träffen, tar sig för stället, andas ut och rätar på sig."""
        other = 'l' if side == 'r' else 'r'; o = B['w' + other]
        return dict(
            pel={0: B['pel'], .13: [0, -.055, -.075], .45: [0, -.035, -.085], 1.05: [0, -.02, -.065], 1.7: B['pel']},
            pelr={0: B['pelr'], .13: [12, -2, 0], .45: [12, 7, 0], 1.7: B['pelr']},
            tor={0: B['tor'], .13: [4, lean[0], 0], .40: [9, lean[1], where[0] * 14], 1.05: [8, lean[1] * .8, where[0] * 10], 1.7: B['tor']},
            look={0: B['look'], .12: [0, lean[0] - 6, 0], .40: [turn, lean[2], -4], .95: [turn * .8, lean[2] * .8, -4], 1.25: [0, 2, 0], 1.7: B['look']},
            clr={0: [0, 0], .13: [13, 0], .5: [7, 3], 1.7: [0, 0]}, cll={0: [0, 0], .13: [13, 0], .5: [7, 3], 1.7: [0, 0]},
            fl={0: B['fl'], .06: B['fl'], .2: [-.125, -.215, .02, -36, 18], .32: [-.125, -.245, 0, -36, 6], 1.15: [-.125, -.245, 0, -36, 4], 1.32: [-.125, -.21, .02, -36, 14], 1.5: B['fl'], 1.7: B['fl']},
            **{'w' + side: {0: B['w' + side], .15: [where[0] * 1.6, .36, where[2] - .06], .34: where, .62: list(np.add(where, [0, .006, -.03])), .88: where, 1.12: list(np.add(where, [0, .01, -.02])), 1.7: B['w' + side]},
               'h' + side: {0: B['h' + side], .34: hand, 1.12: hand, 1.7: B['h' + side]},
               'e' + side: {0: B['e' + side], .34: elbow, 1.12: elbow, 1.7: B['e' + side]},
               'g' + side: {0: BASE['g' + side], .15: {'flat': 1}, .34: {'open': .7, 'flat': .3}, 1.12: {'open': 1}, 1.7: BASE['g' + side]},
               'w' + other: {0: o, .15: [o[0] * 1.12, .20, 1.10], .5: [o[0] * 1.02, .17, 1.0], 1.7: o}})
    # hand: azimut, spets upp, rullning. Vänster hand mot bröstet, höger när vänster är full, vänster mot huvudet.
    hit = hurt([62, 12, 0], 'l', (-7, 22, 24), [-.145, .275, 1.225], 4, [-.9, -.1, -.6])
    carry = hurt([72, 14, 78], 'r', (-7, 22, 24), [.150, .255, 1.215], 4, [.9, -.1, -.6])
    head = hurt([48, 62, 0], 'l', (-15, 13, 16), [-.150, .235, 1.560], -10, [-1, .15, -.4])
    return dict(walk=({}, WALK_TIME, walk), pickup=(pickup, 2.1, None), reach=(reach, 2.1, None), hit=(hit, 1.7, None), hitCarry=(carry, 1.7, None), hitHead=(head, 1.7, None))


def generate(rg, sources=None):
    a = Animator(rg); out = {}
    for n, (k, L, w) in (sources or {**clips(), **life()}).items():
        out[n] = a.clip(k, L, w); print(f'{n}: {len(out[n])} rutor, utom räckhåll {a.miss * 1000:.0f} mm, höften sänkt {a.drop * 1000:.0f} mm, underarmsvridning', {k: round(v) for k, v in a.maxtw.items()})
    return out
