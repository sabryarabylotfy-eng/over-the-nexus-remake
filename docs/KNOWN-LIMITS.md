
## What decides which dialogue runs: flags, not scene numbers

Probe run against crs01 and then across all 97 scripts. The question was whether a
script carries a story-scene id (one of the 163 entries in the game's Select Scene
list) that we could use to name a chapter.

It does not. The scripts gate dialogue on **flags**, and the flag ids they use are the
ones the save format already documents (`rom-extract/save.md`: 80 signed variables,
then flags 10000-11279). Two runtime entries carry those ids, and their use differs:

| entry | call sites | ids under 100 | ids 10000-11279 | ids above 11279 | result tested by caller |
| --- | --- | --- | --- | --- | --- |
| `call 0x1d65` | 4,483 | 1,188 | 3,334 | 151 | yes - `test ax,ax` and a branch follow at 93 sites |
| `call 0x1d41` | 2,631 | 680 | 1,444 | 358 | no |

The one whose result is tested is the reader; the other is the writer. That is a
measurement of the call sites, not an identification from the engine, so the two are
recorded here as reader/writer by usage and not by name.

`call 0x1da3` takes a small id (the values seen most often are 30, 60, 92 and 427;
1,290 sites across the 97 scripts) and sits immediately before a dialogue display, so
it reads as a marker written when a block runs.

The dialogue display itself is confirmed again here by its full argument setup:
`mov ax,<portrait id, 33068 in crs01>; mov bx,<message id>; xor cx,cx; xor dx,dx;
call 0x1afd`.

Consequence for the chapter list: a chapter cannot be tied to a Select Scene entry
from script data. Which dialogue block runs is decided by flag tests, and the scene
select in the game must seed those flags directly from the game binary, which is not
in the scripts. This is the same limit already recorded for progression gating, and
it is why the 74 chapters carry no names rather than borrowed ones.

## Townsfolk on the maps are placed by a rule, not by the game

This one is a deviation and belongs on the list of them, not in a later fix.

`tools/map/build_map_npcs.py` puts up to four townsfolk on each built map by walking
the four points of the compass from the opening spot (28, 36, 20, 44 and 52 units out,
whichever lands on walkable ground) and giving each one a line from the map's message
table in order. The models come from a fixed four-name list (`npc07`, `npc17`, `npc22`,
`npc24`) cycled by position. None of that is the game's own arrangement: the positions,
the count, the models and the line-to-person pairing are all our rule.

Across the 68 built maps this produces 234 townsfolk entries. Their records carry only
a model name, x, z and lines - no name, no id, no script binding - so nothing in our
current map data can be matched back to the game's own NPC records or to a deck.

Where the real placement lives is not yet established. The extracted tree has no actor
table: `RPG2D` holds 898 sprite and background files, `RPG3D_MAP` the meshes, and `RPG`
a single font file. The per-map actor data is either inside the script files' own data
section or in a pac entry that was not extracted here.

The deck files do carry duelist names (`rpg003_4_uryu`, `rpg005_4_himuro`,
`rpg009_6_kuroe` and so on, 113 story decks, the middle field an enum from 0 to 8), so
once the actors are found there is a name to match them against.
