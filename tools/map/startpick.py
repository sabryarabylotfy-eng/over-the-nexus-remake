"""Pick a map's opening spot by measuring the map, not by guessing.

For every walkable cell this measures how much open walkable ground runs from it
in each of the four directions, and how much room the camera's own view needs
behind and around it before it would see past the edge of the map. The best cell
is the one with the most open ground whose whole view footprint still lands
inside the map.

    python3 startpick.py app/public/map/crs01-walk.json [--top 5] [--cam 78,50]

The numbers printed are what the choice is made on: open ground in cells to the
north, south, east and west, the shortest of the four, and how far the view's
ground footprint reaches past each side of the map (negative means inside).
"""
import sys, json, argparse, math
import numpy as np


def look_at(eye, target, up=(0, 1, 0)):
    eye = np.asarray(eye, float)
    target = np.asarray(target, float)
    z = target - eye
    z /= np.linalg.norm(z)
    x = np.cross(up, z)
    x /= np.linalg.norm(x)
    y = np.cross(z, x)
    m = np.eye(4)
    m[0, :3], m[1, :3], m[2, :3] = x, y, z
    m[0, 3], m[1, 3], m[2, 3] = -x @ eye, -y @ eye, -z @ eye
    return m


def perspective(fovy_deg, aspect, near, far):
    f = 1.0 / math.tan(math.radians(fovy_deg) / 2)
    m = np.zeros((4, 4))
    m[0, 0] = f / aspect
    m[1, 1] = f
    m[2, 2] = (far + near) / (near - far)
    m[2, 3] = (2 * far * near) / (near - far)
    m[3, 2] = -1
    return m


def footprint(px, pz, dist, height, aim, fov=44.0, aspect=1.6):
    """Where the camera's four corner rays meet the ground plane, in world xz."""
    eye = np.array([px, height, pz + dist], float)
    target = np.array([px, aim, pz], float)
    vp = perspective(fov, aspect, 1, 1400) @ look_at(eye, target)
    inv = np.linalg.inv(vp)
    out = []
    for u in (-1, 1):
        for v in (-1, 1):
            p = inv @ np.array([u, v, 1.0, 1.0])
            p /= p[3]
            d = p[:3] - eye
            if abs(d[1]) < 1e-9:
                continue
            t = -eye[1] / d[1]
            out.append((eye[0] + d[0] * t, eye[2] + d[2] * t))
    a = np.array(out)
    return a[:, 0].min(), a[:, 0].max(), a[:, 1].min(), a[:, 1].max()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('walk_json')
    ap.add_argument('--top', type=int, default=5)
    ap.add_argument('--cam', default='78,50', help='dist,height the map uses')
    ap.add_argument('--cells', type=int, default=3, help='clearance needed around the spot')
    ap.add_argument('--geom', default='', help='mesh json to score the spot by the map\'s own geometry')
    ap.add_argument('--geom-radius', type=float, default=60.0)
    ap.add_argument('--clear', action='store_true',
                    help='reject spots where the camera would look through a wall')
    a = ap.parse_args()
    dist, height = [float(x) for x in a.cam.split(',')]

    w = json.load(open(a.walk_json))
    n = w['n']
    x0, z0 = w['min']
    x1, z1 = w['max']
    walk = np.array(w['walk'], bool)
    sx = (x1 - x0) / n
    sz = (z1 - z0) / n

    def cell_xz(c, r):
        return x0 + (c + 0.5) * sx, z0 + (r + 0.5) * sz

    rows = []
    for r in range(a.cells, n - a.cells):
        for c in range(a.cells, n - a.cells):
            if not walk[r, c]:
                continue
            if not walk[r - a.cells:r + a.cells + 1, c - a.cells:c + a.cells + 1].all():
                continue
            open_n = open_s = open_e = open_w = 0
            while r - open_n - 1 >= 0 and walk[r - open_n - 1, c]:
                open_n += 1
            while r + open_s + 1 < n and walk[r + open_s + 1, c]:
                open_s += 1
            while c + open_e + 1 < n and walk[r, c + open_e + 1]:
                open_e += 1
            while c - open_w - 1 >= 0 and walk[r, c - open_w - 1]:
                open_w += 1
            tight = min(open_n, open_s, open_e, open_w)
            px, pz = cell_xz(c, r)
            fx0, fx1, fz0, fz1 = footprint(px, pz, dist, height, 6)
            over_w = x0 - fx0      # positive means the view reaches past the map
            over_e = fx1 - x1
            over_n = z0 - fz0
            over_s = fz1 - z1
            spill = max(over_w, over_e, over_n, over_s)
            rows.append((tight, -spill, c, r, px, pz, open_n, open_s, open_e, open_w, spill))

    # A map with very little geometry - a sparse stage, a wide flat field - can
    # satisfy the open-ground rule in a corner where there is nothing to see. When
    # asked, the spot is scored by how much of the map's own geometry stands near
    # it as well, and that comes before openness, because a spot with nothing
    # around it is a spot with nothing on screen.
    if a.clear:
        import struct
        mesh_json = a.geom
        if mesh_json:
            j = json.load(open(mesh_json))
            b = open(mesh_json.replace('.json', '.bin'), 'rb').read()
            hl, stride = struct.unpack_from('<II', b, 0)
            start_at = 8 + hl
            n_v = j['vertexCount']
            raw = np.frombuffer(b, dtype=np.uint8, count=n_v * stride, offset=start_at).reshape(n_v, stride)
            vp = raw[:, 0:12].copy().view('<f4').reshape(n_v, 3).astype(float)
            ic = j['indexCount']
            idx = np.frombuffer(b, dtype='<u4', count=ic, offset=start_at + n_v * stride).reshape(-1, 3)
            tri = vp[idx]
            ylo = vp[:, 1].min()
            # only triangles that rise above head height can hide the map
            tri = tri[(tri[:, :, 1] - ylo).max(axis=1) > 8.0]
            ax, az = tri[:, 0, 0], tri[:, 0, 2]
            bx, bz = tri[:, 1, 0], tri[:, 1, 2]
            cx, cz = tri[:, 2, 0], tri[:, 2, 2]

            def in_tri(px, pz):
                d1 = (bx - ax) * (pz - az) - (bz - az) * (px - ax)
                d2 = (cx - bx) * (pz - bz) - (cz - bz) * (px - bx)
                d3 = (ax - cx) * (pz - cz) - (az - cz) * (px - cx)
                neg = (d1 < 0) | (d2 < 0) | (d3 < 0)
                pos = (d1 > 0) | (d2 > 0) | (d3 > 0)
                return bool((~neg | ~pos).all())

            def wall_between(px, pz):
                """Does a wall stand between the camera and the spot?"""
                ex, ez = px, pz + dist

                def cr(ox, oz, qx, qz):
                    return ox * qz - oz * qx
                d1 = cr(ex - px, ez - pz, ax - px, az - pz)
                d2 = cr(ex - px, ez - pz, bx - px, bz - pz)
                d3 = cr(ex - px, ez - pz, cx - px, cz - pz)
                e1 = cr(ax - ex, az - ez, px - ex, pz - ez)
                e2 = cr(bx - ex, bz - ez, px - ex, pz - ez)
                e3 = cr(cx - ex, cz - ez, px - ex, pz - ez)
                hit = (((d1 > 0) != (d2 > 0)) & ((d2 > 0) != (d3 > 0)) & ((d3 > 0) != (d1 > 0)) &
                       ((e1 > 0) != (e2 > 0)) & ((e2 > 0) != (e3 > 0)) & ((e3 > 0) != (e1 > 0)))
                return bool(hit.any())

            def wall_ahead(px, pz, near=14.0, far=70.0):
                """Is there a wall straight in front of the camera?

                The camera looks north over the spot, so a wall a few dozen units
                north of it fills the frame with nothing else. That is what nbd03
                and nbd01 did: the spot was inside a room, and no triangle crossed
                the line between the camera and the player because both were in
                the same room.
                """
                for t in np.arange(near, far, 6.0):
                    if in_tri(px, pz - t):
                        return True
                return False

            # One open space, not just a clear line: the camera has to stand on
            # ground the player can walk to. If its cell is in another room, or in
            # a wall, the view is through something even when nothing crosses the
            # straight line between them.
            comp = np.full((n, n), -1, np.int32)
            cur = 0
            for r0 in range(n):
                for c0 in range(n):
                    if not walk[r0, c0] or comp[r0, c0] >= 0:
                        continue
                    stack = [(r0, c0)]
                    comp[r0, c0] = cur
                    while stack:
                        rr, cc = stack.pop()
                        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            r2, c2 = rr + dr, cc + dc
                            if 0 <= r2 < n and 0 <= c2 < n and walk[r2, c2] and comp[r2, c2] < 0:
                                comp[r2, c2] = cur
                                stack.append((r2, c2))
                    cur += 1

            def same_room(px, pz):
                cc0 = int((px - x0) / sx)
                rr0 = int((pz - z0) / sz)
                cc1 = int((px - x0) / sx)
                rr1 = int((pz + dist - z0) / sz)
                if not (0 <= rr0 < n and 0 <= cc0 < n and 0 <= rr1 < n and 0 <= cc1 < n):
                    return False
                if comp[rr0, cc0] < 0 or comp[rr1, cc1] < 0:
                    return False
                return comp[rr0, cc0] == comp[rr1, cc1]

            same = [r for r in rows if same_room(r[4], r[5])]
            if same:
                rows = same

            if len(rows) > 400:
                rows = rows[:400]
            open_spots = [r for r in rows if not wall_between(r[4], r[5]) and not wall_ahead(r[4], r[5])]
            if open_spots:
                rows = open_spots

    if a.geom:
        import struct
        j = json.load(open(a.geom))
        b = open(a.geom.replace('.json', '.bin'), 'rb').read()
        hl, stride = struct.unpack_from('<II', b, 0)
        start_at = 8 + hl
        n_v = j['vertexCount']
        raw = np.frombuffer(b, dtype=np.uint8, count=n_v * stride, offset=start_at).reshape(n_v, stride)
        vp = raw[:, 0:12].copy().view('<f4').reshape(n_v, 3).astype(float)
        scored = []
        for row in rows:
            tight, negspill, c, r, px, pz, on, os_, oe, ow, spill = row
            near = int((np.hypot(vp[:, 0] - px, vp[:, 2] - pz) < a.geom_radius).sum())
            scored.append((near, tight, negspill, row))
        scored.sort(key=lambda t: (t[0], t[1], t[2]), reverse=True)
        rows = [t[3] for t in scored]
    else:
        rows.sort(reverse=True)
    print('cells with clearance %d: %d' % (a.cells, len(rows)))
    print('cam dist %.0f height %.0f' % (dist, height))
    print('%3s %8s %8s %5s %5s %5s %5s %8s' % ('#', 'x', 'z', 'openN', 'openS', 'openE', 'openW', 'spill'))
    for i, row in enumerate(rows[:a.top]):
        tight, negspill, c, r, px, pz, on, os_, oe, ow, spill = row
        print('%3d %8.1f %8.1f %5d %5d %5d %5d %8.1f' % (i + 1, px, pz, on, os_, oe, ow, spill))


if __name__ == '__main__':
    main()
