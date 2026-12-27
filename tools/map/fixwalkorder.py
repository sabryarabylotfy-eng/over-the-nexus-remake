"""Turn every existing walk grid the right way up.

walkgrid.py wrote its grid indexed [x][z] while every reader - the page, the start
picker, the townsperson builder, the reachability check - indexes [row=z][col=x], the
same order as the ground grid. The collision was therefore at right angles to the map.

Rather than re-extract every map from its model, this transposes the arrays already in
the repository and marks them, so it can be run twice without harm.

    python3 tools/map/fixwalkorder.py [map ...]
"""
import sys, os, json, glob

MAPDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..',
                      'app', 'public', 'map')


def main(argv):
    paths = ([os.path.join(MAPDIR, m + '-walk.json') for m in argv] if argv else
             sorted(glob.glob(os.path.join(MAPDIR, '*-walk.json'))))
    fixed = skipped = 0
    for p in paths:
        d = json.load(open(p))
        if d.get('order') == 'z,x':
            skipped += 1
            continue
        n = d['n']
        assert len(d['walk']) == n and len(d['walk'][0]) == n
        d['walk'] = [list(row) for row in zip(*d['walk'])]
        d['order'] = 'z,x'
        json.dump(d, open(p, 'w'))
        fixed += 1
    print('%d walk grids turned the right way up, %d already were' % (fixed, skipped))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
