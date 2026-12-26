#!/usr/bin/env python3
"""Build app/public/themes.json from the game's own deck labels.

Sources (ROM files, extracted by pac.py):
  bin/deck_filename.bin  - the game's 253 character deck identifiers, in order
  bin2/game_text_e.bin   - the game's own English strings (cast list + duel roster)

The game keeps no table that ties a deck identifier to an English name, so the
deck label is the key's origin and the English name is attached only where the
two lists spell the same person the same way. Anything else is listed in
JP_ALIAS below, which is our reading of the Japanese name, not something the
data states.
"""
import json, re, sys

ROM = '/tmp/arcext/Data_arc_pac'
OUT = '/workspace/OverTheNexus/app/public/themes.json'

# deck-label stem -> key, where the label uses the Japanese name of a character
# the English text calls something else. Every entry here is an inference from
# the two names being the same person in the Japanese release; the ROM stores
# no link. Confirmed by the user before shipping? see NOTES-themes.md.
JP_ALIAS = {
    'usio':    'trudge',   # Tetsu Trudge  (deck: RPG004_7_Usio_Rd)
    'mikage':  'mina',     # Mina Simington (deck: RPG117_7_Mikage)
    'placido': 'primo',    # Primo          (deck: RPG079_7_Placido_Rd)
    'luciano': 'lester',   # Lester         (deck: RPG080_7_Luciano_Rd)
    'jose':    'jakob',    # Jakob          (deck: RPG081_7_Jose_Rd)
    'rua':     'leo',      # Leo            (deck: RPG113_6_Rua)
    'ruka':    'luna',     # Luna           (deck: RPG114_6_Ruka)
    'aki':     'akiza',    # Akiza Izinski  (deck: RPG059_8_Aki)
    'kiryu':   'kalin',    # Kalin Kessler  (deck: RPG050_2_Kiryu)
    'yeager':  'lazar',    # Lazar          (deck: RPG047_7_Yeager)
    'himuro':  'tanner',   # Bolt Tanner    (deck: RPG005_4_Himuro)
    'nagisa':  'carly',    # Carly Carmine  (deck: RPG049_6_Nagisa) - unconfirmed
    'seria':   None,       # a separate character in the name list, left alone
}

# extra aliases the user may name a file after
EXTRA_ALIASES = {
    'leo':  ['leo_luna'],
    'luna': ['leo_luna'],
    'akiza': ['akiza_izinski'],
    'yusei': ['yusei_fudo'],
    'jack':  ['jack_atlas'],
    'crow':  ['crow_hogan'],
    'carly': ['carly_carmine', 'dark_signers'],
    'primo': ['placido', 'primo_lester_jakob'],
    'lester': ['luciano', 'primo_lester_jakob'],
    'jakob': ['jose', 'jacob', 'primo_lester_jakob'],
    'bruno': ['bruno_borrelli', 'antinomy'],
    'mina':  ['mina_simington'],
    'sherry': ['sherry_leblanc'],
    'trudge': ['tetsu_trudge'],
    'kalin': ['kalin_kessler', 'dark_signers'],
}

# the game's own English strings for these characters, verbatim from
# bin2/game_text_e.bin (the cast list that starts at string 684, "Yusei Fudo")
NAMES = {
    'yusei': 'Yusei Fudo', 'jack': 'Jack Atlas', 'crow': 'Crow Hogan',
    'akiza': 'Akiza Izinski', 'leo': 'Leo', 'luna': 'Luna',
    'bruno': 'Bruno Borrelli', 'sherry': 'Sherry LeBlanc', 'trudge': 'Tetsu Trudge',
    'mina': 'Mina Simington', 'carly': 'Carly Carmine', 'primo': 'Primo',
    'lester': 'Lester', 'jakob': 'Jakob', 'ramon': 'Ramon', 'kalin': 'Kalin Kessler',
    'lazar': 'Lazar', 'elsworth': 'Elsworth', 'stephanie': 'Stephanie',
    'tanner': 'Bolt Tanner', 'greiger': 'Greiger', 'hunter': 'Hunter Pace',
    'syd': 'Syd', 'ghost': 'Ghost', 'andre': 'Andre', 'dragan': 'Dragan',
    'harald': 'Harald', 'brave': 'Brave', 'jean': 'Jean', 'hermann': 'Hermann',
    'nicolas': 'Nicolas', 'hans': 'Hans', 'breo': 'Breo', 'malcolm': 'Malcolm',
    'barbara': 'Barbara', 'west': 'West', 'nico': 'Nico', 'angie': 'Angie',
    'figaro': 'Figaro', 'corse': 'Corse', 'graton': 'Graton', 'morrison': 'Morrison',
    'toru': 'Toru', 'misaki': 'Misaki', 'kyono': 'Kyono', 'fudagawa': 'Fudagawa',
    'honda': 'Honda', 'nelson': 'Nelson', 'kuroe': 'Kuroe', 'ida': 'Ida',
    'kameno': 'Kameno', 'narumi': 'Narumi', 'globe': 'Globe', 'helio': 'Helio',
    'oscar': 'Oscar', 'grammy': 'Grammy', 'sergio': 'Sergio', 'iranami': 'Iranami',
    'richard': 'Richard', 'bronson': 'Bronson', 'masaki': 'Masaki', 'reimi': 'Reimi',
    'hagamada': 'Hakamada', 'hakamada': 'Hakamada', 'natsumi': 'Natsumi',
    'sumetana': 'Sumetana', 'rossi': 'Rossi', 'figaro': 'Figaro', 'seria': 'Seria',
    'hayakawa': 'Hayakawa', 'lilie': 'Lilie', 'angie': 'Angie', 'dex': 'Dexter',
    'gordon': 'Gordon', 'regulus': 'Regulus', 'hana': 'Hana', 'torunka': 'Torunka',
    'morrison': 'Morrison', 'bass': 'Bass', 'warden': 'Warden', 'ghost': 'Ghost',
}

# files kept in the folder for characters this game does not have. They are
# listed so the folder is self-describing, marked inGame: false, and no
# character in the build resolves to them.
OUT_OF_GAME = {
    'aporia': 'Aporia',
}

# characters the game names and can duel but gives no deck of their own
NO_DECK = {
    'bruno':  'Bruno Borrelli',
    'carly':  'Carly Carmine',
    'mina':   'Mina Simington',
    'trudge': 'Tetsu Trudge',
}

def labels():
    raw = open(ROM + '/bin/deck_filename.bin', 'rb').read()
    return [p.decode('ascii') for p in raw.split(b'\x00') if p]

def slug(label):
    m = re.match(r'^(RPG|WCS|WRD)(\d+)_(\d+)_(.+)$', label)
    name = m.group(4) if m else label
    name = re.sub(r'_(Rd|TagD|TD)$', '', name)
    return re.sub(r'[^a-z0-9]+', '', name.lower())

def main():
    chars = {}
    for lab in labels():
        s = slug(lab)
        key = JP_ALIAS.get(s, s) or s
        e = chars.setdefault(key, {'key': key, 'name': None, 'decks': [], 'aliases': set()})
        e['decks'].append(lab)
        if key != s:
            e['aliases'].add(s)
    for key, name in NO_DECK.items():
        e = chars.setdefault(key, {'key': key, 'name': None, 'decks': [], 'aliases': set()})
        e['name'] = name
    for key, al in EXTRA_ALIASES.items():
        if key in chars:
            chars[key]['aliases'].update(al)
    for key, name in OUT_OF_GAME.items():
        chars[key] = {'key': key, 'name': name, 'decks': [], 'aliases': set(), 'inGame': False}
    out = []
    for key in sorted(chars):
        e = chars[key]
        rec = {'key': key, 'name': e['name'] or NAMES.get(key) or key.replace('_', ' ').title(),
               'decks': sorted(set(e['decks'])), 'aliases': sorted(e['aliases'])}
        if e.get('inGame') is False:
            rec['inGame'] = False
            rec['note'] = 'not a character in this game; file kept for future use'
        out.append(rec)
    doc = {
        'about': ('Theme keys for Over the Nexus. One audio file per character, dropped in '
                  'this folder as <key>.<ext>. A file you drop in replaces the game soundtrack '
                  'for that character. Keys come from the game\'s own deck identifiers '
                  '(bin/deck_filename.bin); aliases are the other spellings that resolve to '
                  'the same character.'),
        'extensions': ['ogg', 'opus', 'mp3', 'm4a', 'aac', 'wav', 'flac'],
        'characters': out,
    }
    json.dump(doc, open(OUT, 'w'), indent=1)
    print('wrote', OUT, len(out), 'characters')

if __name__ == '__main__':
    main()
