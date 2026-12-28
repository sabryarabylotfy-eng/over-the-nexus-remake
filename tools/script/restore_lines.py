"""Put the ROM's own line back wherever ours differs only in its whitespace.

A message in the game's table carries its own line breaks, and those breaks are part of
what the screen shows: "Come on now...\\nCan you be any more stereotypical?" is three
lines in the game's text box, and collapsing it to one long line is a change to what the
player reads.

This finds every shipped line that matches a ROM line once whitespace is normalised, and
replaces it with the ROM's exact text. Lines that differ in anything other than whitespace
are left alone and reported, because those need a decision, not a rewrite.

    python3 tools/script/restore_lines.py [--dry]
"""
import sys, os, json, glob, argparse, re

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.join(HERE, '..', '..')
ROM = '/tmp/romex/Data_arc_pac'
TXT = os.path.join(ROM, 'RPG_SCRIPT_MES_TXT')


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


def rom_lines():
    out = {}
    for path in glob.glob(os.path.join(TXT, '*_txt_e.bin')):
        raw = open(path, 'rb').read()
        for chunk in raw.split(b'\x00'):
            if not chunk:
                continue
            try:
                s = chunk.decode('cp1252')
            except Exception:
                continue
            if s.strip():
                out.setdefault(norm(s), s)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dry', action='store_true')
    a = ap.parse_args()
    rom = rom_lines()
    fixed = left = 0
    for p in sorted(glob.glob(os.path.join(REPO, 'app', 'public', 'map', '*-npcs.json'))):
        name = os.path.basename(p)[:-10]
        d = json.load(open(p))
        changed = False
        for npc in d.get('npcs') or []:
            lines = npc.get('lines') or []
            for i, line in enumerate(lines):
                if line in rom.values():
                    continue
                exact = rom.get(norm(line))
                if exact is not None:
                    lines[i] = exact
                    changed = True
                    fixed += 1
                    print('%-8s restored: %r' % (name, exact[:60]))
                else:
                    left += 1
                    print('%-8s LEFT (differs by more than whitespace): %r' % (name, line[:60]))
        if changed and not a.dry:
            json.dump(d, open(p, 'w'), indent=1, ensure_ascii=False)
    print('\n%d lines restored to the ROM text, %d left for a decision' % (fixed, left))
    return 0


if __name__ == '__main__':
    sys.exit(main())
