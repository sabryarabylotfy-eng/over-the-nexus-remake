"""Re-pick a map's opening spot on the corrected walk grid, then re-place its townsfolk.

The walk grids were stored at right angles until fixwalkorder.py turned them the right
way up, so every spot picked before that was picked against the wrong bits. This asks
startpick for its best candidates, takes the first one that passes the opening-spot test
(walkable, floor under it, room on all four sides), and hands it to build_map_npcs so the
townsfolk are placed around it.

A map with no spot that passes gets its best-scoring candidate anyway, and says so, so the
choice is visible rather than silently the best of a bad set.

    python3 tools/map/respot.py bad01 bad02 ...      # no arguments: every map that fails
"""
import sys, os, json, subprocess, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import checkstart, checkreach

HERE = os.path.dirname(os.path.abspath(__file__))
MAPDIR = checkreach.MAPDIR


def candidates(name, top=12):
    out = subprocess.run([sys.executable, os.path.join(HERE, 'startpick.py'),
                          os.path.join(MAPDIR, name + '-walk.json'), '--top', str(top)],
                         capture_output=True, text=True, timeout=180).stdout
    rows = []
    for line in out.splitlines():
        parts = line.split()
        if parts and parts[0].isdigit() and len(parts) >= 3:
            rows.append((float(parts[1]), float(parts[2]), [int(v) for v in parts[3:7]]))
    return rows


def try_start(name, x, z):
    """Write the spot, then run the opening-spot test on it."""
    subprocess.run([sys.executable, os.path.join(HERE, 'build_map_npcs.py'), name,
                    '--start=%s,%s' % (x, z)], capture_output=True, text=True, timeout=180)
    return checkstart.check(name)


def main(argv):
    names = argv or [n.split('/')[-1][:-10] for n in sorted(glob.glob(
        os.path.join(MAPDIR, '*-npcs.json'))) if checkstart.check(n.split('/')[-1][:-10])]
    for name in names:
        rows = candidates(name)
        if not rows:
            print('%-8s no candidates' % name)
            continue
        chosen = None
        for x, z, opens in rows:
            faults = try_start(name, x, z)
            if not faults:
                chosen = (x, z, opens, 'passes')
                break
        if chosen is None:
            x, z, opens = rows[0]
            faults = try_start(name, x, z)
            chosen = (x, z, opens, 'best of %d, still %s' % (len(rows), '; '.join(faults)))
        x, z, opens, why = chosen
        unreachable = checkreach.check(name)[2]
        print('%-8s %8.1f %8.1f  open %s  %s%s' % (
            name, x, z, '/'.join(str(v) for v in opens), why,
            '' if not unreachable else '  TOWNSFOLK UNREACHABLE %s' % unreachable))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
