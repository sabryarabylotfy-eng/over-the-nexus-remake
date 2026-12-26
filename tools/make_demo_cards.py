"""Write the small card table the demo board runs on.

The demo has no engine, so it cannot ask the game for its card table. This takes
a handful of cards straight out of the game's own card database (app/engine/
cards.cdb) - real names, real ATK/DEF, real effect text - and writes the same
shape the engine sends, so nothing on the demo board is a name we made up.

    python3 tools/make_demo_cards.py /tmp/cdbx/app/engine/cards.cdb app/public/demo-cards.json
"""
import json
import sqlite3
import sys

# one card for each thing the board has to show: a normal monster to summon, a
# second to summon, one to set, one already in defence, spells and a trap for the
# spell/trap zone and the graveyard, and a synchro for the extra deck
WANTED = [
    'Junk Synchron', 'Quickdraw Synchron', 'Guldfaxe of the Nordic Beasts',
    'Gravekeeper\'s Guard', 'Mystical Space Typhoon', 'Monster Reborn',
    'Junk Warrior', 'Scrap-Iron Scarecrow', 'Speed Warrior', 'Sonic Chick',
]


def main(cdb, out):
    c = sqlite3.connect(cdb)
    rows = {}
    for name in WANTED:
        r = c.execute(
            "select d.id, t.name, d.atk, d.def, d.type, d.level, t.desc, t.str1 "
            "from datas d join texts t on t.id = d.id where t.name = ? limit 1", (name,)).fetchone()
        if r:
            rows[str(r[0])] = {'n': r[1], 'a': r[2], 'f': r[3], 't': r[4], 'l': r[5],
                               's': [r[7] or r[6] or '']}
    # fill up from the database itself if a name above is not in this build
    for r in c.execute("select d.id, t.name, d.atk, d.def, d.type, d.level, t.str1 "
                       "from datas d join texts t on t.id = d.id where d.atk > 0 limit 12"):
        if len(rows) >= 10:
            break
        rows.setdefault(str(r[0]), {'n': r[1], 'a': r[2], 'f': r[3], 't': r[4], 'l': r[5], 's': [r[6] or '']})
    doc = {'source': 'app/engine/cards.cdb (the game\'s own card database)',
           'note': 'the demo board\'s card table; real ids, real names, real stats',
           'cards': rows}
    open(out, 'w', encoding='utf-8').write(json.dumps(doc, ensure_ascii=False, indent=1) + '\n')
    print('wrote %d cards to %s' % (len(rows), out))
    for k, v in rows.items():
        print(' ', k, v['n'], v['a'], v['f'])


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
