"""Egenmoder för en svetsad kedjelänk: FEM med 3D-balkelement runt en stadionformad stålring."""
import numpy as np
from scipy.linalg import eigh

E, RHO, NU = 206e9, 7850.0, 0.29


def link_modes(pitch=0.024, wire=0.0019, width=0.0072, n=56, fmax=19500.0):
    """pitch = innermått längs kedjan, width = innermått tvärs. Ger (frekvenser, modformer [mod, nod, 3], punkter)."""
    R = width / 2 + wire                       # centrumlinjens hörnradie
    L = max(1e-4, pitch - width)               # rak del
    per = 2 * L + 2 * np.pi * R
    s = np.arange(n) * per / n
    P = np.zeros((n, 3))
    for i, u in enumerate(s):
        if u < L:
            P[i] = (u - L / 2, -R, 0)
        elif u < L + np.pi * R:
            a = (u - L) / R - np.pi / 2
            P[i] = (L / 2 + R * np.cos(a), R * np.sin(a), 0)
        elif u < 2 * L + np.pi * R:
            P[i] = (L / 2 - (u - L - np.pi * R), R, 0)
        else:
            a = (u - 2 * L - np.pi * R) / R + np.pi / 2
            P[i] = (-L / 2 + R * np.cos(a), R * np.sin(a), 0)
    A, I = np.pi * wire**2, np.pi * wire**4 / 4
    J, G = 2 * I, E / (2 * (1 + NU))
    K, M = np.zeros((6 * n, 6 * n)), np.zeros((6 * n, 6 * n))
    for i in range(n):
        j = (i + 1) % n
        d = P[j] - P[i]
        l = np.linalg.norm(d)
        ex = d / l
        ez = np.array([0, 0, 1.0])
        T = np.kron(np.eye(4), np.array([ex, np.cross(ez, ex), ez]))
        k, m = np.zeros((12, 12)), np.zeros((12, 12))
        ax = np.array([[1, -1], [-1, 1]])
        k[np.ix_([0, 6], [0, 6])] = E * A / l * ax
        k[np.ix_([3, 9], [3, 9])] = G * J / l * ax
        cm = np.array([[2, 1], [1, 2]]) / 6
        m[np.ix_([0, 6], [0, 6])] = RHO * A * l * cm
        m[np.ix_([3, 9], [3, 9])] = RHO * J * l * cm
        for idx, sg in (([1, 5, 7, 11], 1), ([2, 4, 8, 10], -1)):
            D = np.diag([1, sg, 1, sg])
            kb = E * I / l**3 * np.array([[12, 6*l, -12, 6*l], [6*l, 4*l*l, -6*l, 2*l*l], [-12, -6*l, 12, -6*l], [6*l, 2*l*l, -6*l, 4*l*l]])
            mb = RHO * A * l / 420 * np.array([[156, 22*l, 54, -13*l], [22*l, 4*l*l, 13*l, -3*l*l], [54, 13*l, 156, -22*l], [-13*l, -3*l*l, -22*l, 4*l*l]])
            k[np.ix_(idx, idx)] += D @ kb @ D
            m[np.ix_(idx, idx)] += D @ mb @ D
        dof = np.r_[6 * i:6 * i + 6, 6 * j:6 * j + 6]
        K[np.ix_(dof, dof)] += T.T @ k @ T
        M[np.ix_(dof, dof)] += T.T @ m @ T
    w2, V = eigh(K, M)
    f = np.sqrt(np.maximum(w2, 0)) / 2 / np.pi
    ok = (f > 200) & (f < fmax)
    return f[ok], V[:, ok].T.reshape(ok.sum(), n, 6)[:, :, :3], P


if __name__ == "__main__":
    for w, wire, name in ((0.0072, .0019, "korgens länk 24 mm"), (.0085, .0019, "bredare"), (.0072, .0016, "tunnare")):
        print(name, np.round(link_modes(wire=wire, width=w)[0]).astype(int))
    # Kontroll mot sluten formel för cirkulär ring (Love): f2 = 2.683/(2 pi) * sqrt(EI/(rho A R^4))
    R, r = .02, .001
    f, _, _ = link_modes(pitch=2 * (R - r) + 1e-4, width=2 * (R - r), wire=r, n=80)
    print("ring FEM", f[:4].round(), "formel i planet", (2.6833 / 2 / np.pi * np.sqrt(E / RHO) * r / 2 / R**2).round())
