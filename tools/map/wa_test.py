"""Compare the game's own sys_<map>_wa mesh against the derived walkable grid.

For every cell of a map's walk grid this reports four things measured from the
map's own geometry and from the game's own files, then crosses them:

    floor    the map's ground triangles cover the cell
    above    something covers the cell more than 3 units above its ground
    wa       the game's sys_<map>_wa mesh covers the cell
    lk       the game's sys_<map>_lk mesh covers the cell

It also writes an overlay PNG so the disagreement can be looked at instead of
only counted: green = both agree walkable, blue = wa only, orange = derived
only, dark = neither.

    python3 wa_test.py <map.glb> <walk.json> <wa.glb> [--lk lk.glb] [--out overlay.png]
"""
import sys, os, json, argparse
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbrender2 as G


def tri_cover(tris, pts):
    """Boolean per point: is the point inside any of these XZ triangles."""
    out = np.zeros(len(pts), bool)
    for a, b, c in tris:
        v0 = b - a
        v1 = c - a
        d00 = v0 @ v0
        d01 = v0 @ v1
        d11 = v1 @ v1
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-9:
            continue
        d = pts - a
        d20 = d @ v0
        d21 = d @ v1
        u = (d11 * d20 - d01 * d21) / den
        v = (d00 * d21 - d01 * d20) / den
        out |= (u >= 0) & (v >= 0) & (u + v <= 1)
    return out


def load_tris(glb):
    """All triangles of a model, as (pos, uv, col, idx, tex) prims -> list of 3x3 arrays."""
    prims = G.load_prims(glb)
    tris = []
    for pos, uv, col, idx, tex in prims:
        P = np.asarray(pos, float)
        arr = np.asarray(idx if idx is not None else range(len(P)), int)
        arr = arr[:len(arr) // 3 * 3]
        for t in arr.reshape(-1, 3):
            tris.append(P[t])
    return tris


def surfaces(glb, pts, n, x0, z0, x1, z1):
    """Highest surface and lowest upward-facing surface over every cell centre."""
    prims = G.load_prims(glb)
    gx = np.linspace(x0, x1, n + 1)
    gz = np.linspace(z0, z1, n + 1)
    PX, PZ = np.meshgrid((gx[:-1] + gx[1:]) / 2, (gz[:-1] + gz[1:]) / 2, indexing='ij')
    top = np.full((n, n), -1e9)
    ground = np.full((n, n), 1e9)
    flat = np.zeros((n, n), bool)      # any upward-facing (floor-like) surface
    for pos, uv, col, idx, tex in prims:
        P = np.asarray(pos, float)
        arr = np.asarray(idx if idx is not None else range(len(P)), int)
        arr = arr[:len(arr) // 3 * 3]
        for t in arr.reshape(-1, 3):
            Q = P[t]
            nn = np.cross(Q[1] - Q[0], Q[2] - Q[0])
            ln = np.linalg.norm(nn)
            if ln < 1e-9:
                continue
            x1_, z1_ = Q[0][0], Q[0][2]
            x2_, z2_ = Q[1][0], Q[1][2]
            x3_, z3_ = Q[2][0], Q[2][2]
            den = (z2_ - z3_) * (x1_ - x3_) + (x3_ - x2_) * (z1_ - z3_)
            if abs(den) < 1e-12:
                continue
            a = ((z2_ - z3_) * (PX - x3_) + (x3_ - x2_) * (PZ - z3_)) / den
            b = ((z3_ - z1_) * (PX - x3_) + (x1_ - x3_) * (PZ - z3_)) / den
            g = 1 - a - b
            inside = (a >= 0) & (b >= 0) & (g >= 0)
            if not inside.any():
                continue
            y = a * Q[0][1] + b * Q[1][1] + g * Q[2][1]
            top = np.where(inside, np.maximum(top, y), top)
            if nn[1] / ln >= 0.75:
                ground = np.where(inside, np.minimum(ground, y), ground)
                flat |= inside
    return top, ground, flat


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('map_glb')
    ap.add_argument('walk_json')
    ap.add_argument('wa_glb')
    ap.add_argument('--lk', default=None)
    ap.add_argument('--out', default=None)
    a = ap.parse_args()

    w = json.load(open(a.walk_json))
    n = w['n']
    x0, z0 = w['min']
    x1, z1 = w['max']
    gx = np.linspace(x0, x1, n, endpoint=False) + (x1 - x0) / (2 * n)
    gz = np.linspace(z0, z1, n, endpoint=False) + (z1 - z0) / (2 * n)
    X, Z = np.meshgrid(gx, gz, indexing='ij')
    pts = np.stack([X.ravel(), Z.ravel()], 1)

    top, ground, flat = surfaces(a.map_glb, pts, n, x0, z0, x1, z1)
    roofed = flat & (top > ground + 0.30)      # walkgrid's own rule
    der = np.array(w['walk'], bool)

    wa = tri_cover([t[:, [0, 2]] for t in load_tris(a.wa_glb)], pts).reshape(n, n)
    lk = np.zeros((n, n), bool)
    if a.lk:
        lk = tri_cover([t[:, [0, 2]] for t in load_tris(a.lk)], pts).reshape(n, n)

    def pct(x):
        return '%.1f%%' % (100.0 * x.mean())

    print('cells', n * n)
    print('floor surface (upward facing)', int(flat.sum()), pct(flat))
    print('floor with something above it', int(roofed.sum()))
    print('wa', int(wa.sum()), 'lk', int(lk.sum()), 'derived walkable', int(der.sum()))
    print('wa and not derived', int((wa & ~der).sum()))
    print('derived and not wa', int((der & ~wa).sum()))
    print('agree', int((wa == der).sum()), pct(wa == der))
    print()
    print('-- the cells that separate the readings --')
    waonly = wa & ~der
    print('wa-only, over a roofed cell', int((waonly & roofed).sum()), 'of', int(waonly.sum()))
    print('wa-only, open ground', int((waonly & flat & ~roofed).sum()))
    print('wa-only, no floor surface at all', int((waonly & ~flat).sum()))
    deronly = der & ~wa
    print('derived-only, open ground', int((deronly & flat & ~roofed).sum()), 'of', int(deronly.sum()))
    print('derived-only, roofed', int((deronly & roofed).sum()))
    print('derived-only, no floor surface', int((deronly & ~flat).sum()))
    print()
    print('-- lk --')
    print('lk cells', int(lk.sum()), '| lk where derived walks', int((lk & der).sum()),
          '| lk where wa allows', int((lk & wa).sum()), '| wa minus lk', int((wa & ~lk).sum()))

    if a.out:
        img = Image.new('RGB', (n, n), (20, 20, 24))
        px = img.load()
        for r in range(n):
            for c in range(n):
                if wa[r, c] and der[r, c]:
                    col = (60, 200, 90)
                elif wa[r, c]:
                    col = (60, 110, 230)
                elif der[r, c]:
                    col = (235, 150, 40)
                else:
                    col = (40, 40, 46)
                if lk[r, c]:
                    col = (220, 40, 60)
                px[c, r] = col
        img.resize((n * 6, n * 6), Image.NEAREST).save(a.out)
        print('overlay', a.out)


if __name__ == '__main__':
    main()
