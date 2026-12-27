"""Decide whether a map is an interior, from the map's own geometry.

An interior is a place with something over your head: a ceiling, a roof, the
underside of the floor above. That is a fact about the map's own mesh, so it is
measured rather than guessed - a vertical ray is cast upward from the map's own
opening spot, and the answer is whether it meets the map at all, and how far up.

    python3 indoor.py app/public/map            # every map, say which are interiors
    python3 indoor.py app/public/map --write    # put time:"indoor" in their npcs json

Only maps that already have no time of their own are written; a map that names its
own hour keeps it.
"""
import sys, os, json, glob, struct, argparse
import numpy as np


def read_mesh(path):
    j = json.load(open(path + '.json'))
    b = open(path + '.bin', 'rb').read()
    hl, stride = struct.unpack_from('<II', b, 0)
    start = 8 + hl
    n, ic = j['vertexCount'], j['indexCount']
    v = np.frombuffer(b, dtype=np.uint8, count=n * stride, offset=start)
    pos = v.reshape(n, stride)[:, 0:12].copy().view('<f4').reshape(n, 3).astype(np.float64)
    idx = np.frombuffer(b, dtype='<u4', count=ic, offset=start + n * stride)
    return pos, idx.reshape(-1, 3), j


def overhead(path, x, z, reach=40.0, above=22.0):
    """Does a vertical line from above head height meet the map, near this spot?

    Returns the height of the lowest thing over that spot, or None if the sky is
    open there. Triangles are only considered if the spot falls inside them in the
    ground plane, so walls beside the spot do not count.
    """
    pos, tri, _ = read_mesh(path)
    a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    # 2D point-in-triangle, on the ground plane
    v0, v1 = b - a, c - a
    den = v0[:, 0] * v1[:, 2] - v1[:, 0] * v0[:, 2]
    keep = np.abs(den) > 1e-6
    a, b, c, v0, v1, den = a[keep], b[keep], c[keep], v0[keep], v1[keep], den[keep]
    px, pz = x - a[:, 0], z - a[:, 2]
    u = (px * v1[:, 2] - v1[:, 0] * pz) / den
    w = (v0[:, 0] * pz - px * v0[:, 2]) / den
    inside = (u >= -1e-6) & (w >= -1e-6) & (u + w <= 1 + 1e-6)
    if not inside.any():
        return None
    y = a[:, 1] + u * v0[:, 1] + w * v1[:, 1]
    y = y[inside]
    y = y[(y > above) & (y < above + reach)]
    return float(y.min()) if len(y) else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('root', nargs='?', default='app/public/map')
    ap.add_argument('--write', action='store_true')
    a = ap.parse_args()
    rows = []
    for nf in sorted(glob.glob(os.path.join(a.root, '*-npcs.json'))):
        mid = os.path.basename(nf)[:-len('-npcs.json')]
        doc = json.load(open(nf))
        st = doc.get('start')
        if not st:
            continue
        mpath = os.path.join(a.root, mid + '-mesh')
        if not os.path.exists(mpath + '.json'):
            continue
        try:
            h = overhead(mpath, st['x'], st['z'])
        except Exception as e:
            rows.append((mid, None, 'read failed: %s' % str(e)[:40], doc.get('time')))
            continue
        rows.append((mid, h, 'ceiling' if h is not None else 'open sky', doc.get('time')))
        if a.write and h is not None and 'time' not in doc:
            doc['time'] = 'indoor'
            open(nf, 'w').write(json.dumps(doc, indent=1) + '\n')
    inside = [r for r in rows if r[1] is not None]
    print('interiors: %d of %d' % (len(inside), len(rows)))
    for mid, h, why, t in inside:
        print('  %-6s ceiling at %6.1f  time %s' % (mid, h, t))
    print('open sky: %d' % (len(rows) - len(inside)))
    for mid, h, why, t in rows:
        if h is None and t:
            print('  %-6s already set time %s' % (mid, t))


if __name__ == '__main__':
    main()
