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


def generate(rg):
    a = Animator(rg); out = {}
    for n, (k, L, w) in clips().items():
        out[n] = a.clip(k, L, w); print(f'{n}: {len(out[n])} rutor, utom räckhåll {a.miss * 1000:.0f} mm, höften sänkt {a.drop * 1000:.0f} mm, underarmsvridning', {k: round(v) for k, v in a.maxtw.items()})
    return out
