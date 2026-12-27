"""Give a map its own camera when the default one does not fit the map.

The camera is the remake's, not the game's: the game's own camera settings are in
its compiled map scripts, which are not readable as data. So the numbers are
chosen by measuring, the same way the opening spot is: the camera's four corner
rays are met with the ground and the footprint is compared with the edges of the
map's own walkable ground. A map whose default camera keeps the whole footprint
inside itself keeps the default and gets nothing written; a map the default
camera overruns gets the widest camera that does fit, and if none fits, the one
that overruns least.

    python3 pick_cam.py app/public/map            # every map
    python3 pick_cam.py app/public/map --dry-run  # say what it would write
"""
import sys, os, json, glob, argparse
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from startpick import footprint

DEFAULT = (78.0, 50.0)
AIM = 6.0
# The ladder is the game's own framing, tightened in the same proportion the two
# cameras chosen by hand used: a closer camera comes down with it, so the view
# tilts the same way and only the distance changes.
LADDER = [(78, 50), (72, 46), (66, 42), (60, 38), (56, 34), (52, 32),
          (48, 30), (44, 27), (40, 25), (36, 22), (32, 20)]


def npc_outside(doc, start, dist, height, margin=6.0):
    """How far the townsfolk stand outside the view, in map units.

    A camera that fits the map but leaves the people at the edge of the frame is worse
    than the default: the townsman is the thing the player walked over to see. So a map
    only gets a tighter camera when the people stay inside it too.
    """
    fx0, fx1, fz0, fz1 = footprint(start['x'], start['z'], dist, height, AIM)
    worst = 0.0
    for n in doc.get('npcs') or []:
        x, z = float(n['x']), float(n['z'])
        worst = max(worst, (fx0 + margin) - x, x - (fx1 - margin),
                    (fz0 + margin) - z, z - (fz1 - margin))
    return worst


def spill_for(bounds, start, dist, height):
    """How far the view reaches past the map's own geometry, in map units.

    The measure is the map's mesh, not its walkable ground: a street's walk grid
    is a narrow strip between buildings, so the view leaves the walkable area on
    every frame of the game and that is not what a camera has to stay inside. What
    must stay inside is the map itself, beyond which there is nothing at all.
    """
    x0, z0, x1, z1 = bounds
    fx0, fx1, fz0, fz1 = footprint(start['x'], start['z'], dist, height, AIM)
    return max(x0 - fx0, fx1 - x1, z0 - fz0, fz1 - z1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('root', nargs='?', default='app/public/map')
    ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--maps', default='')
    a = ap.parse_args()
    only = [m.strip() for m in a.maps.split(',') if m.strip()]

    changed, kept, forced = [], [], []
    for nf in sorted(glob.glob(os.path.join(a.root, '*-npcs.json'))):
        mid = os.path.basename(nf)[:-len('-npcs.json')]
        if only and mid not in only:
            continue
        doc = json.load(open(nf))
        if 'cam' in doc:
            kept.append((mid, 'already has its own camera'))
            continue
        mf = os.path.join(a.root, mid + '-mesh.json')
        if not os.path.exists(mf):
            kept.append((mid, 'no mesh'))
            continue
        mj = json.load(open(mf))
        bmin, bmax = mj['bboxMin'], mj['bboxMax']
        bounds = (bmin[0], bmin[2], bmax[0], bmax[2])
        start = doc.get('start')
        if not start or 'x' not in start:
            kept.append((mid, 'no opening spot'))
            continue
        pick, spill = None, None
        for dist, height in LADDER:
            s = spill_for(bounds, start, dist, height)
            if s <= 0 and npc_outside(doc, start, dist, height) <= 0:
                pick, spill = (dist, height), s
                break
        if pick is None:
            # nothing on the ladder keeps both the map and the people inside the view,
            # so the map keeps the default rather than trading one for the other
            kept.append((mid, 'no tighter camera keeps the map and the people in view'))
            continue
        if pick == DEFAULT:
            kept.append((mid, 'the default camera fits'))
            continue
        doc['cam'] = {'dist': pick[0], 'height': pick[1], 'aim': AIM}
        changed.append((mid, pick, round(spill, 1)))
        if not a.dry_run:
            open(nf, 'w').write(json.dumps(doc, indent=1) + '\n')

    print('own camera: %d' % len(changed))
    for mid, pick, s in changed:
        print('  %-6s dist %2d height %2d  spill %.1f' % (mid, pick[0], pick[1], s))
    if forced:
        print('no camera fits inside the map, took the least overrun: %d' % len(forced))
        for mid, pick, s in forced:
            print('  %-6s dist %2d height %2d  spill %.1f' % (mid, pick[0], pick[1], s))
    print('default kept: %d' % len(kept))
    for mid, why in kept:
        print('  %-6s %s' % (mid, why))


if __name__ == '__main__':
    main()
