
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
