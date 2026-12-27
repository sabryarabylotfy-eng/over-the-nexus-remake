"""Can the player actually walk from a map's opening cell to each townsperson?

The four-direction capture test only proves the opening frame looks right. It does not
prove the player can get anywhere: an opening spot inside a pocket passes that test and
still traps him. This walks the map's own walk grid instead of the rendered frame, so it
answers the question exactly and in a second, for every map at once.

    python3 tools/map/checkreach.py [map ...]      # no arguments: every map

Prints one line per map and exits non-zero if any townsperson is unreachable.
"""
import sys, os, json, glob
from collections import deque

MAPDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..',
                      'app', 'public', 'map')


def cell_of(walk, x, z):
    (x0, z0), (x1, z1) = walk['min'], walk['max']
    n = walk['n']
    return (int((z - z0) / (z1 - z0) * n), int((x - x0) / (x1 - x0) * n))


def reachable(walk, start):
    """Cells reachable from start by four-way steps on the walk grid, as {cell: steps}."""
    n = walk['n']
    walk_bits = walk['walk']
    if not walk_bits[start[0]][start[1]]:
        return None
    seen = [[-1] * n for _ in range(n)]
    seen[start[0]][start[1]] = 0
    q = deque([start])
    while q:
        r, c = q.popleft()
        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            rr, cc = r + dr, c + dc
            if 0 <= rr < n and 0 <= cc < n and seen[rr][cc] < 0 and walk_bits[rr][cc]:
                seen[rr][cc] = seen[r][c] + 1
                q.append((rr, cc))
    return seen


def start_cell(walk, doc):
    # The same rule the page uses: the map's own start if it names one, otherwise the
    # walkable cell nearest the middle.
    if isinstance(doc.get('start'), dict) and 'x' in doc['start']:
        return cell_of(walk, doc['start']['x'], doc['start']['z'])
    n = walk['n']
    for r in range(n // 2, n):
        for c in range(n // 2, n):
            if walk['walk'][r][c]:
                return (r, c)
    return (0, 0)


def check(name):
    doc = json.load(open(os.path.join(MAPDIR, name + '-npcs.json')))
    walk = json.load(open(os.path.join(MAPDIR, name + '-walk.json')))
    start = start_cell(walk, doc)
    n = walk['n']
    seen = reachable(walk, start)
    if seen is None:
        return name, 0, [('start', start, 'the opening cell is not walkable')]
    bad = []
    for i, npc in enumerate(doc.get('npcs') or []):
        r, c = cell_of(walk, npc['x'], npc['z'])
        # Standing on the townsperson's own cell is not required - the game talks to
        # whoever is within 16 units - so any reachable cell touching theirs counts.
        ok = False
        for dr in (-1, 0, 1):
            for dc in (-1, 0, 1):
                rr, cc = r + dr, c + dc
                if 0 <= rr < n and 0 <= cc < n and seen[rr][cc] >= 0:
                    ok = True
        if not ok:
            bad.append((i, (r, c), 'no reachable cell within one step'))
    return name, len(doc.get('npcs') or []), bad


def main(argv):
    names = argv or sorted(os.path.basename(p)[:-10] for p in glob.glob(
        os.path.join(MAPDIR, '*-npcs.json')))
    worst = 0
    for name in names:
        name, total, bad = check(name)
        if bad:
            worst = 1
            print('%-8s %d/%d reachable  BAD %s' % (name, total - len(bad), total, bad))
        else:
            print('%-8s %d/%d reachable' % (name, total, total))
    return worst


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
