# Character themes - where every name comes from

## The folder
`app/public/themes/` holds one audio file per character. `app/public/themes.json`
lists the keys. `app/public/music.js` is the loader: it reads themes.json, looks
for `<key>.<ext>` (then each alias) and plays it looped. A file the user drops in
replaces whatever the build would play for that character, with no rebuild.
Order of extensions: ogg, opus, mp3, m4a, aac, wav, flac.

## Files in the folder (build 23)
| file | covers | note |
|---|---|---|
| yusei.mp3 | Yusei Fudo | supplied |
| jack.mp3 | Jack Atlas | supplied |
| crow.mp3 | Crow Hogan | supplied |
| akiza.mp3 | Akiza Izinski | supplied |
| leo_luna.mp3 | Leo, Luna | one track, both keys alias to it |
| trudge.mp3 | Tetsu Trudge | supplied |
| kalin.mp3 | Kalin Kessler | his own track, wins over dark_signers |
| carly.mp3 | Carly Carmine | her own track, wins over dark_signers |
| bruno.mp3 | Bruno Borrelli | supplied as "antinomy"; the game has no Antinomy |
| dark_signers.mp3 | Kalin, Carly | shared fallback; both have their own file |
| primo_lester_jakob.mp3 | Primo, Lester, Jakob | shared, none of the three has an own file |
| aporia.mp3 | nothing | **Aporia is not a character in this game.** No character entry resolves to it; it is kept only so the file is not lost. |

Order of resolution for a character: its own key first, then each alias, then
each extension. So `kalin.mp3` beats `dark_signers.mp3`, and a `primo.mp3`
dropped in later would beat `primo_lester_jakob.mp3`.

## Keys
Keys are built by `tools/make_themes.py` from the game's own deck identifiers in
`bin/deck_filename.bin` (253 entries, NUL-terminated): strip the RPG/WCS/WRD
prefix, the rank digit and a trailing `_Rd`, lowercase. `RPG055_2_Yusei` becomes
`yusei`. `RPG073_8_Yusei_Rd` is the same character, so both decks sit under one
key. The English display name comes from `bin2/game_text_e.bin`, the string table
the game itself prints.

## What the data does not say
The game keeps three separate lists and never cross-references them:
1. the cast list - `game_text_e.bin` strings 684-789, "Yusei Fudo" through "Torunka"
2. the duel roster - strings 2711-2758, 48 short names
3. the deck roster - `bin/deck_filename.bin`, 253 romaji identifiers

So a deck identifier and an English name are only tied together here where the
two spell the same person the same way (Sherry, Ramon, Yusei, Jack, Crow, Leo,
Luna, Lazar, Stephanie, Angie, Figaro, Corse, Graton, Morrison, Bass, Warden).
Where the deck identifier uses the Japanese name and the text table uses the
English one, the pairing in `tools/make_themes.py` (JP_ALIAS) is our reading of
the two names, not something the ROM states:

| deck identifier | key | English name in game_text_e.bin |
|---|---|---|
| RPG004_7_Usio_Rd | trudge | Tetsu Trudge (691) |
| RPG117_7_Mikage | mina | Mina Simington (788) |
| RPG079_7_Placido_Rd | primo | Primo (712) |
| RPG080_7_Luciano_Rd | lester | Lester (711) |
| RPG081_7_Jose_Rd | jakob | Jakob (713) |
| RPG113_6_Rua | leo | Leo (695) |
| RPG114_6_Ruka | luna | Luna (696) |
| RPG059_8_Aki / RPG060_6_Aki_Rd | akiza | Akiza Izinski (697) |
| RPG050_2_Kiryu / RPG082_5_Kiryu | kalin | Kalin Kessler (782) |
| RPG047_7_Yeager | lazar | Lazar (779) |
| RPG005_4_Himuro | tanner | Bolt Tanner (692) |
| RPG049_6_Nagisa | carly | Carly Carmine (780) - unconfirmed |

Bruno Borrelli (686) has no deck under any spelling.

## The 3D/2D character data carries no names
`bin/character.bin` is 301 bytes, one byte per character, values 0-6.
`bin/enemystatus.bin` is 301 records of 12 bytes (index, flag, two bytes of
offset, a 0-11 field, then stats). Neither has a name field or a deck index.
Portraits are numbered (`story/bu248.png` for speaker 248). So nothing in the
character tables can be used to name a character.
