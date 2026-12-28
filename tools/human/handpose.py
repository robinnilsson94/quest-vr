"""Löser greppet: fingrarna får kontakt med en putter (21,1 cm) utan att gå in i den. Resultat: poses.json."""
import json, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.environ.get('PYLIB', '/tmp/h/pylib'))
from scipy.optimize import least_squares
import mh, rig, shape

R, TOP, BOT, RIMW, PLATE_LO, PLATE_HI = .1055, .010, -.010, .011, .0062, .0092
RAD = {'thumb': (.0115, .0105, .0095), 'index': (.0095, .0085, .0075), 'middle': (.0095, .0085, .0075),
       'ring': (.009, .008, .0072), 'pinky': (.008, .007, .0062)}
FN = list(RAD)


def sdf(p):
    r, y = np.hypot(p[..., 0], p[..., 2]), p[..., 1]
    def box(r0, r1, y0, y1):
        a = np.stack([np.abs(r - (r0 + r1) / 2) - (r1 - r0) / 2, np.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2], -1)
        return np.linalg.norm(np.maximum(a, 0), axis=-1) + np.minimum(a.max(-1), 0)
    return np.minimum(box(R - RIMW, R, BOT, .008), box(-1e-3, R - .003, PLATE_LO, PLATE_HI))


def joints(ang):
    """ang: 5x5 = böj1..3, sidovinkel, vridning."""
    P = {}
    for n, a in zip(FN, ang):
        P[n + '1_r'] = rig.rot((0, 0, 1), a[3]) @ rig.rot((0, 1, 0), a[4]) @ rig.rot((1, 0, 0), a[0])
        P[n + '2_r'] = rig.rot((0, 0, 1), a[5] if len(a) > 5 else 0) @ rig.rot((1, 0, 0), a[1]); P[n + '3_r'] = rig.rot((1, 0, 0), a[2])
    return P


def chain(rg, P):
    """Fingerleder i handbenets rymd."""
    out = {}
    for n in FN:
        G = np.eye(4); pts = []
        for j in (1, 2, 3):
            m = np.eye(4); m[:3, :3] = P[f'{n}{j}_r']; G = G @ rg.local[f'{n}{j}_r'] @ m
            L = np.linalg.norm(rg.tail[f'{n}{j}_r'] - rg.head[f'{n}{j}_r'])
            t = np.linspace(0, 1 if j < 3 else .85, 6)[:, None]
            pts.append(G[:3, 3] + G[:3, 1] * t * L)
        out[n] = pts
        out[n + '_pad'] = G[:3, 3] + G[:3, 1] * L * .55
        out[n + '_dir'] = G[:3, 1]
    return out


def solve(rg):
    # Handbenets rymd: X = tvärs mot tummen, Y = mot fingrarna, Z = ur handflatan (kontrolleras nedan).
    H = rg.rest['hand_r'][:3, :3]
    palm = H.T @ rg.palm_r
    print('handflata i handrymd', palm.round(2))
    pz = np.sign(palm[2])

    def unpack(x):
        ang = np.zeros((5, 5)); ang[:, :5] = x[6:].reshape(5, 5)
        # N = diskens normal: mot tummen (X), lutad phi mot handflatan och psi längs fingrarna
        phi, psi, th = x[3:6]
        N = rig.norm([np.cos(phi) * np.cos(psi), np.sin(psi), pz * np.sin(phi) * np.cos(psi)])
        P = rig.norm(np.array([0, 0, pz]) - N * N[2] * pz); Fw = np.cross(N, P) * pz
        if Fw[1] < 0: Fw = -Fw
        d = np.cos(th) * P + np.sin(th) * Fw      # från beröringspunkten mot diskens mitt
        Q = np.stack([d, N, np.cross(d, N)], 1)
        return x[:3] + d * R, Q, ang

    x0 = np.zeros(31); x0[:3] = rest_e = rg.local['index1_r'][:3, 3] + [-.012, .01, pz * .014]
    lo = np.array([[-.3, -.1, -.1, -.35, -.35], [-.35, 0, 0, -.25, -.2], [-.35, 0, 0, -.15, -.2], [-.35, 0, 0, -.2, -.2], [-.35, 0, 0, -.35, -.2]])
    hi = np.array([[.6, .7, .9, .5, .6], [1.2, 1.4, .9, .25, .2], [1.2, 1.4, .9, .15, .2], [1.2, 1.4, .9, .2, .2], [1.2, 1.4, .9, .3, .2]])
    x0[6:] = np.clip(np.tile([.3, .3, .2, 0, 0], 5), lo.ravel(), hi.ravel())
    rest_lm = [rg.local[f'{n}1_r'][:3, 3] for n in FN]

    def res(x):
        c, Q, ang = unpack(x)
        C = chain(rg, joints(ang)); r = []
        D = lambda p: (np.asarray(p) - c) @ Q
        for n in FN:
            for j, pts in enumerate(C[n]):
                s = sdf(D(pts)) - RAD[n][j]
                r += list(np.minimum(s + .0008, 0) * 900)
        # handflatans leder ska ligga utanför kanten
        lm = D(np.array(rest_lm[1:])); r += list(np.minimum(sdf(lm) - .0125, 0) * 900)
        r.append((sdf(D(rest_lm[1] + np.array([0, .012, 0]))) - .0135) * 350)
        pads = {n: D(C[n + '_pad']) for n in FN}
        for n in FN[2:]:
            p = pads[n]; r.append((p[1] - (PLATE_LO - RAD[n][2] + .0005)) * 700)
            r.append(max(0, np.hypot(p[0], p[2]) - (R - .024)) * 400)
        p = pads['thumb']; r += [(p[1] - (TOP + RAD['thumb'][2] - .0015)) * 700, (np.hypot(p[0], p[2]) - (R - .026)) * 150]
        p = pads['index']; r += [(p[1] - (BOT - RAD['index'][2] + .0008)) * 500, (np.hypot(p[0], p[2]) - (R - .006)) * 400]
        # pekfingret ligger under kanten, aldrig ovanpå
        for pts in C['index'][1:]: r += list(np.maximum(D(pts)[:, 1] + .004, 0) * 500)
        # fingrarna solfjäderformat: jämn spridning av topparna
        q = [pads[n] for n in FN[1:]]
        for a, b, d in zip(q[1:], q[2:], (.026, .024)): r.append((np.linalg.norm(a - b) - d) * 120)
        for a, b in zip(q, q[1:]): r.append(min(0, np.linalg.norm(a - b) - .017) * 600)
        # diskens mitt ligger snett framåt från handen; lutning och vila
        r += [(x[3] - .3) * 5, (x[4] + .25) * 3, (x[5] - .55) * 4]; r += list((x[:3] - rest_e) * 60)
        r += list((ang - np.array([[.15, .25, .3, 0, 0]] + [[.35, .45, .3, 0, 0]] * 4)).ravel() * np.tile([.25, .25, .35, .7, .9], 5))
        return np.array(r)

    L = np.concatenate([rest_e - .03, [0, -.42, 0], lo.ravel() - 1e-6]); U = np.concatenate([rest_e + .03, [.65, .3, 1.3], hi.ravel() + 1e-6])
    best = None; rng = np.random.default_rng(3)
    for k in range(40):
        x = x0.copy(); x[3:6] = rng.uniform([.05, -.4, .2], [.6, 0, .9])
        x[6:] = (lo + (hi - lo) * rng.uniform(.15, .7, (5, 5))).ravel()
        s = least_squares(res, np.clip(x, L, U), bounds=(L, U), max_nfev=60)
        if best is None or s.cost < best.cost: best = s; print('kostnad', k, round(s.cost, 3), s.x[3:6].round(2))
    best = least_squares(res, best.x, bounds=(L, U), max_nfev=300); print(best.cost)
    c, Q, ang = unpack(best.x)
    return c, Q, ang


def main():
    b = mh.Body(shape.TARGETS); rg = rig.Rig(b)
    c, Q, ang = solve(rg)
    print('disk', c.round(3), '\n', Q.round(2), '\nvinklar', np.degrees(ang).round())
    D = np.degrees
    rad = np.radians
    poses = {
        'grip': ang.tolist(),
        # böj1, böj2, böj3, sida, vridning
        'open': rad([[4, 12, 10, 4, 0], [8, 16, 8, 2, 0], [10, 18, 10, 0, 0], [12, 20, 11, -1, 0], [13, 19, 11, -3, 0]]).tolist(),
        'point': rad([[28, 30, 30, -26, 25], [15, -11, -8, 0, 0], [68, 84, 42, 0, 0], [70, 86, 44, 0, 0], [68, 82, 42, 0, 0]]).tolist(),
        'flat': rad([[-6, 0, -4, 10, 0], [-2, 4, 2, 4, 0], [0, 4, 3, 0, 0], [0, 5, 3, -3, 0], [0, 5, 3, -7, 0]]).tolist(),
        'fist': rad([[34, 34, 40, -32, 30], [72, 88, 45, 0, 0], [74, 90, 45, 0, 0], [74, 90, 45, 0, 0], [72, 86, 44, 0, 0]]).tolist(),
    }
    # tummen läggs mot långfingrets (point) respektive pekfingrets (fist) mittersta led
    for name, over in (('point', 'middle'), ('fist', 'index')):
        a = np.array(poses[name]); C = chain(rg, joints(a)); goal = C[over][1][3]; o1 = C[over][1][0]
        axis = rig.norm(C[over][1][5] - o1); x = np.array([1., 0, 0])
        out = rig.norm(np.cross(axis, x)) if np.cross(axis, x)[2] > 0 else -rig.norm(np.cross(axis, x))
        goal = goal + out * (RAD[over][1] + RAD['thumb'][2])
        def res(t):
            b_ = a.copy(); b_[0] = t; c_ = chain(rg, joints(b_))
            r = list((c_['thumb_pad'] - goal) * 400)
            for g in ('index', 'middle'):
                for j in range(3):
                    d = np.linalg.norm(c_['thumb'][2][:, None] - c_[g][j][None], axis=-1).min(); r.append(min(0, d - RAD['thumb'][2] - RAD[g][j]) * 500)
            return np.array(r + list((t - rad([25, 25, 25, 15, 0])) * .5))
        lo_, hi_ = rad([-20, -5, -5, -35, -60]), rad([50, 55, 70, 60, 60]); best = None
        for sgn in (-1, 1):
            for tw in (-30, 30):
                s = least_squares(res, rad([20, 20, 20, 25 * sgn, tw]), bounds=(lo_, hi_))
                if best is None or s.cost < best.cost: best = s
        poses[name][0] = best.x.tolist(); print(name, best.cost, D(best.x).round())
    # pekande finger: räta ut MakeHumans naturliga sidoböj i mittleden
    a = [list(r) + [0.] for r in poses['point']]; best = None
    for t in rad(np.arange(-20, 20.5, .5)):
        a[1][5] = t; C = chain(rg, joints(a))['index']; d1, d2 = rig.norm(C[0][5] - C[0][0]), rig.norm(C[1][5] - C[1][0])
        e = abs(d1[0] / np.hypot(d1[1], d1[2]) - d2[0] / np.hypot(d2[1], d2[2]))
        if best is None or e < best[0]: best = (e, t)
    a[1][5] = best[1] * .8; poses['point'] = a; print('rätat', D(best[1]))
    json.dump(dict(discPos=c.tolist(), discRot=Q.tolist(), poses=poses), open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'poses.json'), 'w'), indent=1)


if __name__ == '__main__': main()
