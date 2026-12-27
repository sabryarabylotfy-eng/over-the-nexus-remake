"""The acceptance test for a map's opening spot, in one place.

Every map is judged by the same five rules, so the sweep cannot drift into 38 separate
judgement calls:

  1. the opening cell is walkable
  2. the map's own floor exists under it
  3. there is open ground on all four sides (MIN_OPEN cells; fewer is reported, not hidden)
  4. a breadth-first search from it reaches every townsperson the map has
  5. the rendered frame holds the player fully, feet on the floor, and is not dark
     (this one needs eyes; --shot passes the frames in and checks the brightness floor)

Rules 1 to 4 run here. Rule 5 is checked by looking at the frame - a score cannot tell you
whether the player is in the picture - and --shot only reports the mean luminance so the
dark ones are worth a look first.

    python3 tools/map/accept.py                 # every map, one line each
    python3 tools/map/accept.py bad01 crs04     # named maps only
"""
import sys, os, json, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import checkreach

MAPDIR = checkreach.MAPDIR
MIN_OPEN = 8
DARK = 0.08          # mean luminance below this is too dark to read the map


def accept(name):
    doc = json.load(open(os.path.join(MAPDIR, name + '-npcs.json')))
    walk = json.load(open(os.path.join(MAPDIR, name + '-walk.json')))
    n = walk['n']
    s = doc.get('start') or {}
    if 'x' not in s:
        return ['no opening spot recorded']
    r, c = checkreach.cell_of(walk, s['x'], s['z'])
    if not (0 <= r < n and 0 <= c < n):
        return ['opening spot is off the grid']
    faults = []
    if not walk['walk'][r][c]:
        faults.append('opening cell is not walkable')
    elif walk['ground'][r][c] < -9000:
        faults.append('no floor under the opening cell')
    if not faults:
        opens = {}
        for side, (dr, dc) in (('north', (-1, 0)), ('south', (1, 0)),
                               ('west', (0, -1)), ('east', (0, 1))):
            k = 0
            while (0 <= r + dr * (k + 1) < n and 0 <= c + dc * (k + 1) < n
                   and walk['walk'][r + dr * (k + 1)][c + dc * (k + 1)]):
                k += 1
            opens[side] = k
        tight = ['only %d to the %s' % (k, side) for side, k in opens.items() if k < MIN_OPEN]
        if tight:
            faults.append('; '.join(tight))
    unreachable = checkreach.check(name)[2]
    if unreachable:
        faults.append('%d of %d townsfolk unreachable' % (
            len(unreachable), len(doc.get('npcs') or [])))
    return faults


def luminance(path):
    try:
        from PIL import Image
        import numpy as np
    except Exception:
        return None
    im = np.asarray(Image.open(path).convert('L')).astype(float)
    return im.mean() / 255.0


def main(argv):
    shots = [a for a in argv if a.startswith('--shot=')]
    names = [a for a in argv if not a.startswith('--')]
    if not names:
        names = sorted(os.path.basename(p)[:-10] for p in glob.glob(
            os.path.join(MAPDIR, '*-npcs.json')))
    passed = failed = 0
    for name in names:
        faults = accept(name)
        lum = ''
        for s in shots:
            p = s.split('=', 1)[1]
            path = os.path.join(p, 'v-%s-0.png' % name)
            if os.path.exists(path):
                v = luminance(path)
                if v is not None:
                    lum = '  luminance %.3f%s' % (v, '  TOO DARK' if v < DARK else '')
        if faults:
            failed += 1
            print('FAIL %-8s %s' % (name, '; '.join(faults)))
        else:
            passed += 1
            print('pass %-8s%s' % (name, lum))
    print('%d pass, %d fail, %d maps' % (passed, failed, len(names)))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
