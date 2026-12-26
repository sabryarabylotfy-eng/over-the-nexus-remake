Character themes
================

One audio file per character, in this folder. Drop a file in and the build
plays it for that character instead of the game's own music. No rebuild, no
code change: the loader looks in this folder every time the game starts.
A file named for a character beats a shared file that also covers them.

File name = <key>.<ext>. Keys are in ../themes.json.

  yusei.mp3                Yusei Fudo
  jack.mp3                 Jack Atlas
  crow.mp3                 Crow Hogan
  akiza.mp3                Akiza Izinski
  leo_luna.mp3             Leo and Luna, one track for both
  trudge.mp3               Tetsu Trudge
  sherry.mp3               Sherry LeBlanc (her own deck RPG083_7_Sherry_Rd)
  kalin.mp3                Kalin Kessler (his own track, so it beats dark_signers)
  carly.mp3                Carly Carmine (her own track, beats dark_signers)
  bruno.mp3                Bruno Borrelli (he labelled it Antinomy; the game
                           only has Bruno, so it lives here)
  dark_signers.mp3         shared: Kalin, Carly. Both have their own track, so
                           this one only plays if theirs is removed.
  primo_lester_jakob.mp3   shared: Primo, Lester and Jakob
  aporia.mp3               kept, but Aporia is NOT a character in this game.
                           Nothing in the build plays it. See NOTES-themes.md.

Other spellings that also work, because themes.json lists them as aliases:
  yusei_fudo, jack_atlas, crow_hogan, akiza_izinski, aki, rua, ruka,
  mikage, usio, placido, luciano, jose, jacob, kiryu, kalin_kessler,
  nagisa, carly_carmine, dark_signers, bruno_borrelli, antinomy,
  mina_simington, tetsu_trudge, sherry_leblanc, primo_lester_jakob

Formats, first match wins: ogg, opus, mp3, m4a, aac, wav, flac.
Use .ogg or .opus if you can: same quality, a third of the size of mp3.
Files loop. For a loop point, add "loopStart" and "loopEnd" (seconds) to that
character's entry in ../themes.json.
