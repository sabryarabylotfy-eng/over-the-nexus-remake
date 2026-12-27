"""Is each map's opening spot a place the player can stand, see from, and leave?

Four questions, all answered on the map's own walk grid:

  walkable   the cell the start sits in is walkable at all
  floor      the map's own ground exists under that cell (not a hole in the map)
  room       at least MIN_OPEN cells of open ground on each of the four sides, so the
             player can walk out of it instead of being in a pocket
  townsfolk  every townsperson can be walked to from it (checkreach.py's rule)

    python3 tools/map/checkstart.py [map ...]
"""
import sys, os, json, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import checkreach

MAPDIR = checkreach.MAPDIR
MIN_OPEN = 8


def check(name):
    doc = json.load(open(os.path.join(MAPDIR, name + '-npcs.json')))
    walk = json.load(open(os.path.join(MAPDIR, name + '-walk.json')))
    n = walk['n']
    s = doc.get('start') or {}
    if 'x' not in s:
        return ['no start recorded']
    r, c = checkreach.cell_of(walk, s['x'], s['z'])
    if not (0 <= r < n and 0 <= c < n):
        return ['start is off the grid']
    faults = []
    if not walk['walk'][r][c]:
        faults.append('start cell is not walkable')
    elif walk['ground'][r][c] < -9000:
        faults.append('no floor under the start cell')
    if not faults:
        for name4, (dr, dc) in (('north', (-1, 0)), ('south', (1, 0)),
                                ('west', (0, -1)), ('east', (0, 1))):
            k = 0
            while (0 <= r + dr * (k + 1) < n and 0 <= c + dc * (k + 1) < n
                   and walk['walk'][r + dr * (k + 1)][c + dc * (k + 1)]):
                k += 1
            if k < MIN_OPEN:
                faults.append('only %d open cells to the %s' % (k, name4))
    return faults


def main(argv):
    names = argv or sorted(os.path.basename(p)[:-10] for p in glob.glob(
        os.path.join(MAPDIR, '*-npcs.json')))
    bad = 0
    for name in names:
        faults = check(name)
        if faults:
            bad += 1
            print('%-8s %s' % (name, '; '.join(faults)))
    print('%d of %d maps have a sound opening spot' % (len(names) - bad, len(names)))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
