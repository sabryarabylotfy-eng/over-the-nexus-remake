"""The game's own scene list, read out of the ROM's system text.

The retail ROM keeps the developer's scene select. Its labels and its per-chapter
scene names sit as a flat run of NUL-terminated ASCII strings at the end of the
system text member, right after the menu labels "Select Scene" and "Back" and the
chapter-range labels, with no pointers and no compression. Every scene is written
"<chapter>-<scene> <name>", the run is monotonic and has no gaps or duplicates.

    python3 tools/script/scenes.py --check          # verify the copies agree
    python3 tools/script/scenes.py --write app/public/story-scenes.json

The list gives the game's names and its own chapter numbering. It does NOT say
which scene the retail game gates behind which story flag - that is in the save
and the compiled scripts, and is not readable here.
"""
import os, re, json, argparse, hashlib

MES = '/tmp/romex/Data_arc_pac/RPG_SCRIPT_MES_TXT'
LANGS = ['e', 'f', 'g', 'i', 's']
SCENE = re.compile(r'^(\d+)-(\d+)\s+(.+)$')


def strings(path):
    d = open(path, 'rb').read()
    i = d.find(b'Select Scene')
    if i < 0:
        return None, []
    out = []
    for raw in d[i:].split(b'\x00'):
        s = raw.decode('cp1252', 'replace').strip()
        if s:
            out.append(s)
    return i, out


def scenes(lang='e'):
    path = os.path.join(MES, 'system_txt_%s.bin' % lang)
    at, ss = strings(path)
    if at is None:
        return None
    rows = []
    for s in ss:
        m = SCENE.match(s)
        if m:
            rows.append({'chapter': int(m.group(1)), 'scene': int(m.group(2)),
                         'number': '%s-%s' % (m.group(1), m.group(2)),
                         'name': m.group(3), 'label': s})
    return {'lang': lang, 'offset': at, 'labels': [s for s in ss if not SCENE.match(s)][:20],
            'scenes': rows}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--check', action='store_true')
    ap.add_argument('--write', default='')
    a = ap.parse_args()
    base = scenes('e')
    if not base:
        raise SystemExit('no scene list in the English system text')
    rows = base['scenes']
    nums = [(r['chapter'], r['scene']) for r in rows]
    print('English: %d scenes, chapters %s, %s..%s, monotonic %s, duplicates %d'
          % (len(rows), sorted({c for c, _ in nums}), rows[0]['number'], rows[-1]['number'],
             nums == sorted(nums), len(nums) - len(set(nums))))
    if a.check:
        for lang in LANGS[1:]:
            other = scenes(lang)
            if not other:
                print('%-2s no scene list' % lang)
                continue
            same = [r['label'] for r in other['scenes']] == [r['label'] for r in rows]
            diff = [(x['number'], x['name'], y['name']) for x, y in zip(rows, other['scenes'])
                    if x['name'] != y['name']]
            print('%-2s %d scenes, identical to English: %s%s'
                  % (lang, len(other['scenes']), same,
                     '' if not diff else ', %d differ: %s' % (len(diff), diff[:3])))
    if a.write:
        doc = {'source': 'RPG_SCRIPT_MES_TXT/system_txt_e.bin, the developer scene select',
               'note': ('The game\'s own scene names and chapter numbering. This does not say '
                        'which scene the retail game gates behind which story flag.'),
               'count': len(rows), 'scenes': rows}
        open(a.write, 'w').write(json.dumps(doc, indent=1) + '\n')
        print('wrote', a.write)


if __name__ == '__main__':
    main()
