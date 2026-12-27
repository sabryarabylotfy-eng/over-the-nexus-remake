"""Add each map's ground height to its walk grid, so the camera and the people stand on
the map's own floor instead of on world zero.

The walk grid says which cells are walkable; it does not say how high the floor is there.
The camera's height and aim were absolute numbers, so a map whose floor sits well below
zero (pop03 is at -48.8, bad03 at -30, nbd03 at -30.9) put the camera about twice its
intended height over the player's ground and made him a small figure in a big frame.

This writes "ground": an N by N grid of the lowest upward-facing surface in each cell, in
the map's own units, rounded to a whole unit. It does not touch the walk bits.

    python3 groundgrid.py <model.glb> <map dir> <name> [--cells 96]
"""
import sys, os, json, argparse
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbrender2 as G

WATER_TEX = 'bad_wt01.png'


def prim_textures(outdir, name, count):
    p = os.path.join(outdir, name + '-mesh.json')
    try:
        names = [q.get('tex') for q in json.load(open(p))['prims']]
    except Exception:
        return [None] * count
    return (names + [None] * count)[:count]


def main(glb, outdir, name, N=96):
    walk_path = os.path.join(outdir, name + '-walk.json')
    data = json.load(open(walk_path))
    N = data['n']
    mn = data['min']; mx = data['max']
    prims = G.load_prims(glb)
    texnames = prim_textures(outdir, name, len(prims))

    gx = np.linspace(mn[0], mx[0], N + 1)
    gz = np.linspace(mn[1], mx[1], N + 1)
    ground = np.full((N, N), 1e9)
    cx = (gx[:-1] + gx[1:]) / 2
    cz = (gz[:-1] + gz[1:]) / 2
    PX, PZ = np.meshgrid(cx, cz, indexing='ij')   # [x][z]

    for pi, (pos, uv, col, idx, tex) in enumerate(prims):
        if texnames[pi] == WATER_TEX:
            continue
        tris = idx.reshape(-1, 3) if idx is not None else np.arange(len(pos)).reshape(-1, 3)
        for t in tris:
            P = pos[t]
            n = np.cross(P[1] - P[0], P[2] - P[0])
            ln = np.linalg.norm(n)
            if ln < 1e-9 or n[1] / ln < 0.75:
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
            ground = np.where(inside, np.minimum(ground, y), ground)

    grid = np.where(ground < 1e8, np.round(ground), -9999).astype(int)
    data['ground'] = grid.T.tolist()      # [row=z][col=x], the same order as "walk"
    data['groundNote'] = ("Height of the lowest upward-facing surface in each cell, in the "
                          "map's own units; -9999 where the cell has no floor.")
    json.dump(data, open(walk_path, 'w'))
    ok = int((grid > -9999).sum())
    print('%s: ground in %d of %d cells' % (name, ok, N * N))
    return walk_path


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('glb'); ap.add_argument('outdir'); ap.add_argument('name')
    ap.add_argument('--cells', type=int, default=96)
    a = ap.parse_args()
    main(a.glb, a.outdir, a.name, a.cells)
