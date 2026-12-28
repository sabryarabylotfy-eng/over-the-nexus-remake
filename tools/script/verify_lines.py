"""Check every line the game shows against the ROM's own message tables.

The rule is that a line the game displays is the ROM's line, character for character.
This reads every message in every map's English table, then looks up every line we ship -
the townsfolk lines in the map files and the dialogue in story.json - and reports the ones
that are not there exactly.

A line can differ from the ROM in ways that are easy to miss by eye and easy to catch
here: a control code dropped, a "0" left where the game substitutes a number, a range
rewritten because it looked odd.

    python3 tools/script/verify_lines.py            # summary plus every line that differs
    python3 tools/script/verify_lines.py --show-ok  # also count the lines that match
"""
import sys, os, json, glob, argparse, struct, difflib

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, '..', '..')
ROM = '/tmp/romex/Data_arc_pac'
TXT = os.path.join(ROM, 'RPG_SCRIPT_MES_TXT')


def rom_lines(lang='e'):
    """Every message in every English table, as written."""
    out = set()
    for path in glob.glob(os.path.join(TXT, '*_txt_%s.bin' % lang)):
        raw = open(path, 'rb').read()
        for chunk in raw.split(b'\x00'):
            if not chunk:
                continue
            try:
                s = chunk.decode('cp1252')
            except Exception:
                continue
            if s.strip():
                out.add(s)
                out.add(s.replace('\r\n', '\n'))
    return out


def shipped_lines():
    """Every line the game can show, with where it came from."""
    found = []
    for p in sorted(glob.glob(os.path.join(REPO, 'app', 'public', 'map', '*-npcs.json'))):
        name = os.path.basename(p)[:-10]
        d = json.load(open(p))
        for npc in d.get('npcs') or []:
            for line in npc.get('lines') or []:
                found.append((name + ' townsfolk', line))
    story = os.path.join(REPO, 'app', 'public', 'story.json')
    if os.path.exists(story):
        d = json.load(open(story))
        def walk(o, path):
            if isinstance(o, dict):
                for k, v in o.items():
                    if k == 'text' and isinstance(v, str):
                        found.append((path, v))
                    else:
                        walk(v, path)
            elif isinstance(o, list):
                for i, v in enumerate(o):
                    walk(v, path)
        walk(d, 'story')
    return found


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--show-ok', action='store_true')
    a = ap.parse_args()
    rom = rom_lines()
    print('%d distinct messages in the ROM tables' % len(rom))
    lines = shipped_lines()
    bad = []
    for where, line in lines:
        if line in rom:
            if a.show_ok:
                print('ok   %-18s %r' % (where, line[:60]))
            continue
        close = difflib.get_close_matches(line, rom, n=1, cutoff=0.6)
        bad.append((where, line, close[0] if close else None))
    print('%d lines shipped, %d not in the ROM' % (len(lines), len(bad)))
    for where, line, near in bad:
        print('\n%s\n  ours: %r' % (where, line))
        print('  rom : %r' % (near if near else 'no close match'))
    return 1 if bad else 0


if __name__ == '__main__':
    sys.exit(main())
