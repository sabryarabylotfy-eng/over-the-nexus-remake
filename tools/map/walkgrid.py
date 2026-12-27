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


# The game's own water texture. Every map that sits on water draws it as several
# full-size planes stacked a few units apart (lan02: four planes 11 apart at y=-135..-100;
# pss02: four at y=-103.4..-102.5). Those planes are the sea, not ground, and they covered
# every cell of lan02, which is why its player could not move.
WATER_TEX = 'bad_wt01.png'


def prim_textures(outdir, name, count):
    """Texture name per prim, from the mesh json written beside the walk grid."""
    p = os.path.join(outdir, name + '-mesh.json')
    try:
        prims = json.load(open(p))['prims']
        names = [q.get('tex') for q in prims]
    except Exception:
        return [None] * count
    return (names + [None] * count)[:count]


def main(glb, outdir, name, N=96, ceiling=0.5):
    prims = G.load_prims(glb)
    texnames = prim_textures(outdir, name, len(prims))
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

    for pi, (pos, uv, col, idx, tex) in enumerate(prims):
        if texnames[pi] == WATER_TEX:
            continue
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
        # Walkable where nothing sits directly above the floor in that cell. The first
        # version compared every cell's ceiling against the map-wide median floor height,
        # which fails on any map whose ground is not flat: pss02 came out with 0 walkable
        # cells of 9,216 and its player could not move at all. The test is local now.
        # "nothing above the floor" means nothing at head height. The threshold was half a
        # unit, which counts a road's own overhead signs and overpasses as walls: on lan02
        # the junction came out unwalkable and the road split into four pieces, so the
        # player was stuck in one quadrant of the highway. A ceiling well above a person
        # does not stop him walking.
        walk = (ground < 1e8) & ((height - ground) < ceiling)

    # Keep the area he can actually reach: a few cells of decoration (lan02's flame
    # rings float 1,300 units over the road) are not floor. Components smaller than
    # 2% of the largest are dropped.
    if walk.any():
        from collections import deque
        seen = np.zeros_like(walk)
        comps = []
        for i, j in zip(*np.nonzero(walk)):
            if seen[i, j]:
                continue
            q = deque([(i, j)]); seen[i, j] = True; cells = [(i, j)]
            while q:
                a, b = q.popleft()
                for da, db in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    x, y = a + da, b + db
                    if 0 <= x < N and 0 <= y < N and walk[x, y] and not seen[x, y]:
                        seen[x, y] = True; q.append((x, y)); cells.append((x, y))
            comps.append(cells)
        if comps:
            biggest = max(len(c) for c in comps)
            keep = np.zeros_like(walk)
            for c in comps:
                if len(c) >= max(8, biggest * 0.02):
                    for i, j in c:
                        keep[i, j] = True
            walk = keep

    # The grid above is indexed [x][z], because the barycentric test is built that way.
    # Every reader - the page, the start picker, the townsperson builder - indexes it
    # [row=z][col=x], the same order as "ground". Writing it untransposed put the
    # collision grid at right angles to the map: on lan03, whose ground is 693 units
    # across in x and 9,600 in z, the opening spot landed on a cell with no floor under
    # it at all and the player stood in mid-air.
    data = {'n': N, 'min': [float(mn[0]), float(mn[2])], 'max': [float(mx[0]), float(mx[2])],
            'walk': walk.T.astype(int).tolist(), 'derived': True, 'order': 'z,x',
            'note': "Walkable area derived from the map's own floor geometry, not from the game's scripts."}
    os.makedirs(outdir, exist_ok=True)
    path = os.path.join(outdir, name + '-walk.json')
    json.dump(data, open(path, 'w'))
    start = None
    if walk.any():
        # middle of the walkable area, so a map with no placed start still opens on ground
        ii, jj = np.nonzero(walk)
        cxw = float(cx[ii].mean()); czw = float(cz[jj].mean())
        k = int(np.argmin((cx[ii] - cxw) ** 2 + (cz[jj] - czw) ** 2))
        start = (round(float(cx[ii[k]]), 2), round(float(cz[jj[k]]), 2))
    print('%s: %d of %d cells walkable -> %s%s' % (name, int(walk.sum()), N * N, path,
          ('  start %s' % (start,)) if start else ''))
    return path


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('glb'); ap.add_argument('outdir'); ap.add_argument('name')
    ap.add_argument('--cells', type=int, default=96)
    ap.add_argument('--ceiling', type=float, default=0.5,
                    help='how close above the floor a surface must be to block a cell')
    a = ap.parse_args()
    main(a.glb, a.outdir, a.name, a.cells, a.ceiling)
