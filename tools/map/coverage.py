"""How much of the map is actually in front of the camera from a spot.

Brightness is not a measure of a view: a lit wall fills a frame and scores higher
than a town square. What separates them is how much of the map's own geometry sits
in the view at a distance you can read. This counts the map's triangles inside the
camera's frustum, at a range, and reports them - so a spot that faces a wall at two
paces scores near nothing however bright it renders.

    python3 coverage.py app/public/map/nbd03-mesh.json --at 36.7,-46.3 --cam 78,50
    python3 coverage.py app/public/map/nbd03-mesh.json --top app/public/map/nbd03-walk.json
"""
import sys, os, json, math, struct, argparse
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from startpick import look_at, perspective


def read_mesh(path):
    j = json.load(open(path))
    b = open(path.replace('.json', '.bin'), 'rb').read()
    hl, stride = struct.unpack_from('<II', b, 0)
    start = 8 + hl
    n, ic = j['vertexCount'], j['indexCount']
    raw = np.frombuffer(b, dtype=np.uint8, count=n * stride, offset=start).reshape(n, stride)
    pos = raw[:, 0:12].copy().view('<f4').reshape(n, 3).astype(float)
    idx = np.frombuffer(b, dtype='<u4', count=ic, offset=start + n * stride).reshape(-1, 3)
    return pos[idx]


def score(tri, px, pz, dist, height, aim=6.0, fov=44.0, aspect=1.6, near=8.0, far=260.0):
    # the samples are the map's own vertices: a floor that spans the whole map has
    # its centroid outside the view while filling it, so the vertices of every
    # triangle are what is counted, not one point per triangle
    eye = np.array([px, height, pz + dist], float)
    target = np.array([px, aim, pz], float)
    vp = perspective(fov, aspect, 1, 1400) @ look_at(eye, target)
    c = tri.reshape(-1, 3)
    v = np.concatenate([c, np.ones((len(c), 1))], 1)
    clip = v @ vp.T
    w = clip[:, 3]
    # this projection carries a negative w in front of the camera, so "in front"
    # is w below zero, not above it
    ok = w < -1e-6
    ndc = np.zeros((len(c), 3))
    ndc[ok] = clip[ok, :3] / w[ok, None]
    # the depth test is left to the distance band below: this projection puts the
    # near plane at z = -1 and everything further away past it
    inside = ok & (np.abs(ndc[:, 0]) <= 1) & (np.abs(ndc[:, 1]) <= 1)
    d = np.linalg.norm(c - eye, axis=1)
    band = inside & (d >= near) & (d <= far)
    if not band.any():
        return {'tris': 0, 'mean_dist': 0.0, 'far_tris': 0, 'score': 0.0}
    dd = d[band]
    far_tris = int((dd > 40).sum())

    # Being inside the frustum is not being seen: a wall two paces from the lens
    # fills the frame with its own back and hides everything behind it. So the
    # view is divided into screen cells and each cell keeps only its nearest
    # sample; a cell counts as covered when that nearest thing is at a readable
    # distance rather than against the lens.
    GU, GV = 32, 18
    uu = np.clip(((ndc[band, 0] + 1) * 0.5 * GU).astype(int), 0, GU - 1)
    vv = np.clip(((ndc[band, 1] + 1) * 0.5 * GV).astype(int), 0, GV - 1)
    nearest = np.full((GV, GU), np.inf)
    for u, v, dist_ in zip(uu, vv, dd):
        if dist_ < nearest[v, u]:
            nearest[v, u] = dist_
    seen = nearest[np.isfinite(nearest)]
    covered = int((seen > 30.0).sum())
    # A wall is one distance repeated across the whole frame; a place you can see
    # into has near things and far things at once. The spread of the per-cell
    # nearest distances is what separates the two, and it is what a good opening
    # view has: depth to look into.
    spread = float(seen.std()) if seen.size else 0.0
    return {'tris': int(band.sum()), 'mean_dist': float(dd.mean()), 'far_tris': far_tris,
            'cells': int(seen.size), 'covered': covered, 'spread': round(spread, 1),
            'nearest_dist': float(seen.min()) if seen.size else 0.0,
            'score': round(covered * min(1.0, spread / 40.0), 1)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('mesh')
    ap.add_argument('--at', default='')
    ap.add_argument('--cam', default='78,50')
    ap.add_argument('--top', default='', help='walk json: score the best cells from startpick')
    ap.add_argument('--n', type=int, default=12)
    a = ap.parse_args()
    dist, height = [float(x) for x in a.cam.split(',')]
    tri = read_mesh(a.mesh)
    if a.at:
        px, pz = [float(x) for x in a.at.split(',')]
        print(json.dumps(score(tri, px, pz, dist, height)))
        return
    import subprocess
    here = os.path.dirname(os.path.abspath(__file__))
    out = subprocess.run([sys.executable, os.path.join(here, 'startpick.py'), a.top,
                          '--top', str(a.n), '--geom', a.mesh, '--cam', a.cam],
                         capture_output=True, text=True).stdout
    rows = []
    for line in out.splitlines():
        parts = line.split()
        if parts and parts[0].isdigit() and len(parts) >= 3:
            px, pz = float(parts[1]), float(parts[2])
            s = score(tri, px, pz, dist, height)
            rows.append((s['score'], s['tris'], s['mean_dist'], px, pz))
    rows.sort(reverse=True)
    for sc, t, md, px, pz in rows:
        print('score %8.1f  tris %4d  mean distance %6.1f  at %.1f, %.1f' % (sc, t, md, px, pz))


if __name__ == '__main__':
    main()
