"""Derive a map's walkable grid from the map's own floor geometry.

A cell is walkable when the map's own ground triangles cover it and nothing above
that ground covers it either - which is how a building keeps a character out
without anyone authoring a collision mesh.

    python3 walkgrid.py <model.glb> <out dir> <name> [--cells 96]
"""
import sys, os, json, argparse
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbrender2 as G


def main(glb, outdir, name, N=96):
    prims = G.load_prims(glb)
    allpos = np.vstack([p[0] for p in prims])
    mn, mx = allpos.min(0), allpos.max(0)

    gx = np.linspace(mn[0], mx[0], N + 1)
    gz = np.linspace(mn[2], mx[2], N + 1)
    height = np.full((N, N), -1e9)     # highest surface over the cell
    ground = np.full((N, N), 1e9)      # lowest upward-facing surface over the cell

    # cell centres, and a barycentric test in the xz plane for every floor triangle
    cx = (gx[:-1] + gx[1:]) / 2
    cz = (gz[:-1] + gz[1:]) / 2
    PX, PZ = np.meshgrid(cx, cz, indexing='ij')

    for pos, uv, col, idx, tex in prims:
        tris = idx.reshape(-1, 3) if idx is not None else np.arange(len(pos)).reshape(-1, 3)
        for t in tris:
            P = pos[t]
            n = np.cross(P[1] - P[0], P[2] - P[0])
            ln = np.linalg.norm(n)
            if ln < 1e-9:
                continue
            if n[1] / ln < 0.75:          # not floor
                continue
            x1, z1 = P[0][0], P[0][2]
            x2, z2 = P[1][0], P[1][2]
            x3, z3 = P[2][0], P[2][2]
            den = (z2 - z3) * (x1 - x3) + (x3 - x2) * (z1 - z3)
            if abs(den) < 1e-12:
                continue
            a = ((z2 - z3) * (PX - x3) + (x3 - x2) * (PZ - z3)) / den
            b = ((z3 - z1) * (PX - x3) + (x1 - x3) * (PZ - z3)) / den
            g = 1 - a - b
            inside = (a >= 0) & (b >= 0) & (g >= 0)
            if not inside.any():
                continue
            y = a * P[0][1] + b * P[1][1] + g * P[2][1]
            height = np.where(inside, np.maximum(height, y), height)
            ground = np.where(inside, np.minimum(ground, y), ground)

    walk = np.zeros((N, N), bool)
    if (ground < 1e8).any():
        base = np.median(ground[ground < 1e8])
        # walkable where the ground is the top surface: a roof or a wall above it
        # makes the cell blocked
        walk = (ground < 1e8) & (height < base + 0.30)

    data = {'n': N, 'min': [float(mn[0]), float(mn[2])], 'max': [float(mx[0]), float(mx[2])],
            'walk': walk.astype(int).tolist(), 'derived': True,
            'note': "Walkable area derived from the map's own floor geometry, not from the game's scripts."}
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, name + '-walk.json')
    json.dump(data, open(path, 'w'))
    print('%s: %d of %d cells walkable -> %s' % (name, int(walk.sum()), N * N, path))
    return path


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('glb'); ap.add_argument('outdir'); ap.add_argument('name')
    ap.add_argument('--cells', type=int, default=96)
    a = ap.parse_args()
    main(a.glb, a.outdir, a.name, a.cells)
