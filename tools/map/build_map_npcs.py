"""Fill in a built map's own name and townsfolk from the map's own dialogue.

The model carries no name and no people, so both come from the game's text for
that map (RPG_SCRIPT_MES_TXT/<map>_txt_e.bin). Two rules, both from the work on
bad01 and bad02:

  - a line that carries a script placeholder (\\Na####), a colour tag (\\coNN) or a
    gender tag is skipped, never substituted: the name it inserts is the player's,
    and we do not have one to put there
  - nothing is invented: a line is used exactly as the game wrote it, and a map
    with no usable line gets no townsfolk rather than a made-up one

The name comes from the ROM's own place list, and only when that map's text names
it; a map that does not name itself keeps no title.

    python3 tools/map/build_map_npcs.py crs02 [crs03 ...]
"""
import json
import os
import re
import sys

ROM = '/tmp/romex/Data_arc_pac/RPG_SCRIPT_MES_TXT'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'app', 'public', 'map')

# the names the game itself uses for its areas, from the warp list in
# RPG_SCRIPT_MES_TXT/system_txt_e.bin
PLACES = ['Satisfaction Town', 'Crash Town', 'Fountain Plaza', 'Mine', 'Stadium',
          'Mountain Pass', 'DAIMON Area', 'Satellite', 'Port', 'Outer Rim',
          'Bay Parking', 'New Satellite', 'Daedalus Bridge']

BAD = re.compile(r'\\[A-Za-z]{2}\d{2,4}|\\N[a-z]\d{4}|\\co\d\d|\\It\d\d')

# The text block ends with the font's own probe strings - an alphabet run and a run of
# digits, both used to measure glyph widths. They are not dialogue and one of them
# reached four maps' townsfolk before this filter existed. A probe is a run of digits,
# a run of 20+ letters and digits with no spaces, or anything containing the alphabet
# in order; every real line in the game has a lowercase letter or a space, and none of
# the 29 strings this rejects across 18 maps has one.
PROBE = re.compile(r'^(?:[0-9]+|[A-Za-z0-9]{20,})$')
ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'


def is_probe(line):
    t = line.strip()
    if not t:
        return False
    if PROBE.match(t):
        return True
    return ALPHABET in t.upper()


def messages(map_id):
    path = os.path.join(ROM, '%s_txt_e.bin' % map_id)
    if not os.path.exists(path):
        return []
    raw = open(path, 'rb').read()
    return [p.decode('cp1252', 'replace') for p in raw.split(b'\x00')]


def clean(line):
    if not line.strip():
        return None
    if BAD.search(line):
        return None
    if is_probe(line):
        return None
    if line.count('\n') > 3:          # too long for a speech box
        return None
    return line.strip()


# maps whose own text states their name, taken from that text; everything else
# keeps no title rather than borrowing one from a passing mention
TITLES = {
    'crs01': 'Satisfaction Town',
}


def place_start(m, lines, geom=False, clear=False, forced=None):
    """The opening spot from startpick, and one townsfolk per line on open ground."""
    import subprocess
    here = os.path.dirname(os.path.abspath(__file__))
    walk = os.path.join(OUT, '%s-walk.json' % m)
    start = {'x': 0, 'z': 0}
    if forced:
        # a spot chosen by looking at the capture, for maps where the rules below
        # landed somewhere the map cannot be seen from
        start = {'x': forced[0], 'z': forced[1]}
    try:
        if forced:
            raise RuntimeError('forced')
        cmd = [sys.executable, os.path.join(here, 'startpick.py'), walk, '--top', '1']
        if geom:
            mesh = os.path.join(OUT, '%s-mesh.json' % m)
            if os.path.exists(mesh):
                cmd += ['--geom', mesh]
                if clear:
                    cmd += ['--clear']
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=120).stdout
        for line in out.splitlines():
            parts = line.split()
            if parts and parts[0] == '1' and len(parts) >= 3:
                start = {'x': float(parts[1]), 'z': float(parts[2])}
    except Exception as e:
        print('  startpick failed for %s: %s' % (m, e))
    # townsfolk stand on walkable ground a short walk from the opening spot, at
    # the four points of the compass; a cell that is not walkable is skipped
    doc = json.load(open(walk))
    n = doc['n']
    x0, z0 = doc['min'][0], doc['min'][1]
    x1, z1 = doc['max'][0], doc['max'][1]
    sx, sz = (x1 - x0) / n, (z1 - z0) / n
    grid = doc['walk']
    # A cell being walkable is not enough: the townsperson has to be reachable from
    # where the player starts, or he stands behind a railing and can never be talked
    # to. This is the same breadth-first search the reachability check uses.
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import checkreach
    start_cell = checkreach.cell_of(doc, start['x'], start['z'])
    reach = checkreach.reachable(doc, start_cell) or [[-1] * n for _ in range(n)]

    def walkable(x, z):
        i = int((x - x0) / sx); j = int((z - z0) / sz)
        if 0 <= i < n and 0 <= j < n:
            return bool(grid[j][i])
        return False

    def reachable(x, z):
        i = int((x - x0) / sx); j = int((z - z0) / sz)
        if not (0 <= i < n and 0 <= j < n):
            return False
        # any cell touching theirs counts: the game talks to whoever is within 16 units
        for dj in (-1, 0, 1):
            for di in (-1, 0, 1):
                jj, ii = j + dj, i + di
                if 0 <= jj < n and 0 <= ii < n and reach[jj][ii] >= 0:
                    return True
        return False
    out_npcs = []
    models = ['npc07', 'npc17', 'npc22', 'npc24']
    for k, line in enumerate(lines[:4]):
        for step in (28, 36, 20, 44, 52):
            dx, dz = [(step, 0), (0, step), (-step, 0), (0, -step)][k % 4]
            x, z = start['x'] + dx, start['z'] + dz
            if walkable(x, z) and reachable(x, z):
                out_npcs.append({'model': models[k], 'x': round(x, 1), 'z': round(z, 1),
                                 'lines': [line]})
                break
    return start, out_npcs


def main(maps, geom=False, clear=False, forced=None):
    for m in maps:
        msgs = messages(m)
        lines = []
        for msg in msgs:
            c = clean(msg)
            if c and c not in lines:
                lines.append(c)
            if len(lines) >= 4:
                break
        # A mention is not a name: most maps name other places in their dialogue,
        # so a title is only taken where the map's own text states it, and left
        # empty otherwise rather than guessed.
        title = TITLES.get(m, '')
        start, cells = place_start(m, lines, geom, clear, forced)
        # Keep whatever the map already says about itself - its light, exposure, time
        # of day, camera - so re-placing the townsfolk does not quietly undo the
        # lighting or camera work done by looking at the map's own capture.
        keep = {}
        old_path = os.path.join(OUT, '%s-npcs.json' % m)
        if os.path.exists(old_path):
            try:
                prev = json.load(open(old_path))
                keep = {k: v for k, v in prev.items()
                        if k not in ('map', 'title', 'note', 'start', 'npcs')}
            except Exception:
                keep = {}
        doc = {
            'map': m,
            'title': title,
            'note': ('Lines are the game\'s own, from %s_txt_e.bin, used exactly as written; '
                     'lines carrying a player-name or colour tag were skipped rather than '
                     'substituted. Positions are the remake\'s.' % m),
            'start': start,
            'npcs': cells,
        }
        doc.update(keep)
        print('%s: title %r, %d usable lines' % (m, title, len(lines)))
        json.dump(doc, open(os.path.join(OUT, '%s-npcs.json' % m), 'w'), indent=1)


if __name__ == '__main__':
    # --geom scores the opening spot by the map's own geometry as well, for maps
    # with so little of it that open ground alone can land on an empty corner
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    start_at = None
    for a in sys.argv[1:]:
        if a.startswith('--start='):
            start_at = [float(v) for v in a.split('=', 1)[1].split(',')]
    main(args, geom='--geom' in sys.argv[1:], clear='--clear' in sys.argv[1:], forced=start_at)
