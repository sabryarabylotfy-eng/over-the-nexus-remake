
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

## The ROM image is here, and the script decompressor was missing from the tree

Two corrections, both mine.

The ROM image is on this machine after all:
`/tmp/rom/Yu-Gi-Oh! 5D's - World Championship 2011 - Over the Nexus (USA) (En,Ja,Fr,De,Es,It).nds`,
128 MB, md5 3443aabea824e720d6cd6f4bf39c8f9a, with two identical copies in `/tmp/romx` and
`/tmp/romdl/x`. Everything earlier that said the original archive was not available was
wrong, including the note that the ROM's scene-name offsets could not be checked.

Correction to what this file said an hour ago: the LZ decoder was never missing. It is
`tools/lz.py`, committed since 702083a, and it handles both LZ10 and LZ11. What broke was
my own reading of the error - `import lz` fails from the repo root because the module lives
in `tools/`, and every tool that worked did so because it put `tools/` on the path first.
The .lzws files are indeed LZ77 type 0x10 streams (one type byte, a 24-bit size, and a set
flag bit means a back reference), and with the existing module all 97 scripts decode:
2,899,423 bytes of code. No new decoder was needed and the duplicate I added has been
removed.

`tools/rom/nds.py` is also new and reads the image directly. It reports the header, dumps
arm9 (552,652 bytes, RAM base 0x02000000, entry 0x02000800, stored uncompressed) and lists
the 50 arm9 overlays from the table at 0x8b000. Two format facts it settled:

- FAT entries are (start, end) pairs, not (offset, size). Treating them as offset and size
  made every file look wrong.
- The first 50 FAT entries are the overlays; the .pac archives follow. The overlay table's
  file id indexes the FAT, and its flags word carries the compressed size in the low 24 bits
  (0x010035e0 for overlay 0, whose file is 13,792 bytes for 19,584 bytes of RAM).

What is still unread: the overlays are compressed by a scheme that is not LZ77 0x10, not
BLZ, not zlib, gzip or lzma, and does not decode under any of the LZSS variants tried
(set/clear flag bit, ±1 distance, start offsets 0-7). Until that is cracked, the overlay
code - which is where the script VM and the per-map actor records most likely live - cannot
be read. That is an open item, not a wall.

## The overlays are not compressed after all

The note above said the 50 arm9 overlays were compressed by an unidentified scheme and
that the overlay code was therefore unreadable. That was wrong, and the way it was wrong
matters: I had taken the overlay table's last word as "compressed size in the low 24 bits,
compressed flag in bit 24", and since all 50 have that bit set I concluded all 50 were
compressed. They are not.

The files themselves say so:

- Overlay 41 opens with `push {r4, lr}; ldr r4, [pc, #0x18]; ldr r4, [r4]`, which is a
  textbook Thumb function prologue, not a token stream.
- Overlay 3 holds 961 32-bit words that point inside its own RAM range, overlay 41 holds
  19, overlay 0 holds 3. Literal pools in relocated code look exactly like that; the
  chance rate for a random 32-bit word landing in a one-megabyte window is about one in
  four thousand.
- None of the 50 starts with a compression type byte: no 0x10 or 0x11 (LZ77), no 0x2X
  (Huffman), no 0x30 (RLE). The first bytes are 0x00, 0x01, 0x05, 0x08, 0x10, 0x11, 0x15
  and so on, the values you get from code.

So the overlays are plain code, loaded at the RAM address in the table with the rest of
the region zeroed. The last word's bit 24 is not a compression flag in this title, and
the gap between file size and RAM size is uninitialized tail, not decompression.

The lesson to keep: a flag that matches a documented meaning on all fifty files still is
not evidence about the bytes. Look at the bytes.

## Per-map cameras stop at the townsfolk, not at the camera

The plan was to give each map the tightest camera on the ladder that keeps its own
geometry inside the view. That was run over all 68 maps and it does not hold up once the
people are counted: the tighter cameras crop the townsfolk standing near the opening spot,
and a townsman half out of frame is worse than a wide view.

The measurement: overlay 0's tur01 with its own camera (distance 66, height 42) and the
two townsfolk at the compass points are cut off at the left and right edges of the frame -
only their legs are in view. Adding one condition to the rule, that every townsman must
also stay inside the view with a six-unit margin, leaves **0 of 68** maps with a camera
tighter than the default. Every map keeps the default 78/50, except the three whose
cameras were chosen by hand (bad02, bad03, man01).

So the camera ladder is not the limit; the townsfolk placement is. They are placed by our
own compass rule rather than at the game's own positions, and they sit 20 to 52 units out
from the opening spot, which is exactly where a tighter camera cannot reach. This is the
same deviation recorded above, showing up as a second symptom: fix the placement and the
cameras can follow.

`tools/map/pick_cam.py` now carries the people condition and reports "no tighter camera
keeps the map and the people in view" instead of silently taking the least overrun.

## Where the per-map actor records are not

The townsfolk are placed by our own compass rule, and that is the last invented thing on
the maps: it decides where they stand, how many there are and which line each one speaks.
The game's own record would fix all three, and would also give the duelist id that the
deck filenames could be matched against. A pass was made over every place those records
could plausibly live. None of them holds them:

- **The map's mesh.** crs01's `lznsbmd` decompresses to 105,749 bytes and contains exactly
  three sections: BMD0, MDL0 and TEX0. There is no actor, node or spawn section.
- **The extracted data tree.** `RPG3D` holds 1,089 model and animation files, `RPG3D_MAP`
  460 meshes, `RPG2D` 898 sprite and background files, `RPG_SCRIPT_*` the 97 scripts and
  their message tables. No folder holds a per-map actor or entity list, and searching the
  whole tree for a map id turns up only its meshes and its script.
- **The script as coordinate immediates.** No call site in crs01 has the shape a spawn
  call would need - the four instructions before the call setting distinct registers with
  two of the values inside the map's own coordinate range. With a looser window there are
  764 candidate sites, which is noise, not a table.
- **The script as a float table.** 343 aligned float32 values fall inside crs01's bbox,
  scattered through the code with no cluster. An actor table would cluster.
- **A pointer table in the engine.** Neither arm9 nor any of the 50 overlays contains a run
  of even 16 consecutive words pointing into the code range, so there is no dispatch or
  resource table of that shape to follow.
- **The arm9 string fragments.** " RPG_" at 0x80118 and "/crs01.w" at 0x80123, with binary
  between them, are the only trace of a script path in the binaries. That region is not an
  LZ10 or BLZ stream at any start offset in the 4 KB around it, is not a length-prefixed
  string table, and is not a single-byte XOR of one.

One positive lead, not a claim: crs01's script holds a run of 1,635 signed 16-bit values
starting at 0x8806 whose values sit in a coordinate-like range. It has not been tied to
anything and is recorded only so the next pass does not have to find it again.

What is left is the engine's own code: the RPG module must build the script path at run
time and read the actor list from somewhere, and finding that needs a real disassembly of
the overlays - an entry-point-aware recursive pass, not a linear sweep from offset zero,
which is what produced the garbage in this attempt.

### The script interpreter is in overlay 31

One thing did come out of the pass: overlay 31 (RAM 0x0215cb20, 178,720 bytes) is the RPG
module. At 0x16c40 it holds the path string "/RPG/", and around 0x16dd6 the text of its own
error message, "Illegal operation code", with the pieces split across 0x16dca-0x16de5.

Those strings are not stored as clean runs. Every string in that region is broken by two
bytes between fragments - "peration" then 01 0a then 79 0e then "lligal" then 02 20 then
" op code" - the same fragmentation seen in arm9 around 0x80118. So the interpreter's
string area uses a layout that has not been worked out yet, and that is the thing to settle
first: read it as a table with a two-byte field before each string, not as plain ASCII.

Overlay 31 is where the next pass starts, and the question it has to answer is how that
table is laid out, because the same layout is almost certainly what hides the map's actor
records and the script path list.

### Two things the interpreter pass established, and one caveat about the scripts

First the caveat, because it has been assumed for days: **a 100% round-trip does not show
that the script bodies are 16-bit x86.** x86 decodes almost any byte sequence into
*something*, so a decoder that never fails proves only that the decoder is deterministic.
What the scripts really are is a bytecode whose encoding follows x86 closely - the display
call is always `mov ax,<portrait>; mov bx,<message>; xor cx,cx; xor dx,dx; call 0x1afd`,
which is far too regular to be accidental, but the same regularity would come from a
bytecode designed to look like x86. Everything measured about call targets and arguments
stands; the name "x86" is an interpretation.

Second, what overlay 31 looks like from the inside, measured rather than guessed:

- Its strings are not fragmented or encoded. They are plain ASCII sitting between Thumb
  instructions - the bytes between "lligal" and " op code" are `02 20`, which is Thumb
  `movs r0, #2`. The earlier note calling this an unsettled layout was wrong.
- Code does reference those strings PC-relatively: 39 `adr` instructions in the 0x02172b20
  - 0x02173f20 range point into the string area.
- There is no dispatch table to follow. No run of even 16 consecutive words in overlay 31
  or in any other overlay points into the code range, and the densest cluster of
  compare-immediate instructions in the whole overlay is 15 within 256 bytes. So whatever
  the interpreter's dispatch looks like, it is not a 256-entry table and not a long
  comparison chain - which is itself a constraint worth having: a small opcode set, or a
  dispatcher reached some other way.

One more measurement about the overlay files themselves: most of them do not begin with a
function prologue, so the file's first byte is not an entry point - overlay 0 starts with
`b9 1e`, overlay 2 with `f8 81`, overlay 31 with `f0 29`. Overlay 41 does begin with one
(`10 b5` = Thumb `push {r4, lr}`). That fits code with data or a relocation table ahead of
it rather than a compressed stream, and it means any disassembly has to find entry points
from the call sites rather than from offset zero.

## How a script talks to the engine: a syscall number at 0x000c

This is the most useful thing found about the scripts so far, and it came out of reading the
first eighty instructions of crs01 instead of hunting for a dispatch table.

The script bodies are compiled x86-style code with real function prologues and stack frames,
and every call into the engine goes through a fixed set of globals in the script's own low
memory:

    0x000c  the syscall number (and 0x000e, always 0 in what has been read)
    0x0010  argument 1 (with 0x0012 as its high half)
    0x0014  argument 2 (with 0x0016 as its high half)

A wrapper looks like this, and there are hundreds of them:

    push dx
    cwd
    mov [0x0010], ax          ; argument
    mov word [0x0012], dx
    mov word [0x000c], 2185   ; syscall number
    mov word [0x000e], 0
    mov ax, [0x0110]          ; the result comes back here
    pop dx
    ret

Counted across all 97 scripts: **185 distinct syscall numbers at 3,763 call sites.** Syscall 0
is the most common by far at 1,686 sites and reads as a yield; the rest range from single
digits to 65535.

Two consequences. First, the interface can be mapped by number instead of guessed at: for any
behaviour we care about, find the wrapper, read the number, and collect every site that uses
it. Second, it settles the actor question in the negative for the scripts: no syscall site in
any map passes two coordinate-range immediates, so the townsfolk are not spawned by script
code with a position - their placement is engine data, which is still unlocated.

## The map edge is visible, and the camera cannot be pulled in to hide it

A claim in this file said the camera pulls in so the map's edge is never in frame. At
1024x768 it is: crs01 shows a hard diagonal boundary with black beyond it across the top
left, and bad01 shows black past the geometry at the top left and a wedge at the bottom
right. The claim was wrong and is corrected here.

The camera is not the fix. Pulling the view in far enough to hide the edge crops the
townsfolk standing near the opening spot - measured on tur01, where the tighter camera left
two of them cut off at the frame edges - and the townsfolk are there because our compass
rule put them there. So the honest state is: the edge is visible on maps whose geometry is
smaller than the default view, and hiding it needs either the game's own NPC placement or a
decision to trade a wide view for a full one.

## The normal maps are ours, not the ROM's

A review asked whether the 758 missing normal-map references were assets that exist in the
ROM and were never extracted. They are not. Normal maps are generated by
`tools/map/normals.py` from the upscaled textures, and the upscaled set exists for one map:
`map/tex-hd` holds 52 files and `map/texn` 50, against 576 textures in `map/tex`. So the
relief is our derived data, it exists only where an upscale pass ran, and every other map
renders the game's own pixels flat. Nothing is missing from the ROM; something was never
generated, and generating it means upscaling first, which the build has off by default
because the upscaled set lost the floor.

## The portrait number in a display call is a bust id, and it is not always the speaker

Counted across all 97 scripts, the display call (`call 0x1afd`) carries 141 distinct values
in ax. Most are small - 7 up to 390, which is the range of the bust archive's own numbering
(`duel2d/BustupR` holds `bu000` to `bu390`-odd) - and 12 are large, with 33068 appearing
1,254 times on calls whose message text is empty. So ax is a bust id for the ordinary
dialogue calls, with a large sentinel for the others.

The ids do agree with the art where the text names the character: 206 says "Kneel before the
King!" and "I heard there was a fake me running around", and `bu206` is Jack in his purple
coat.

They do not always agree with the speaker. In lan03 the lines "Jack! Are you okay?!",
"What the heck is this...?! A robot?!" and "Jack?!" all carry id 202, and `bu202` is Jack in
his red coat - Jack asking whether Jack is all right. That is not a broken extraction and not
a wrong plate; it is the game's own script showing Jack's bust on those lines. The reading
that fits is that the bust on screen is the person in the scene rather than the one talking,
but that is an inference and the engine's rule is not readable yet.

Consequence for our data: story.json's `speaker` field is really "the bust on screen", and
should be treated and named that way until the engine says otherwise.

## Two maps had no ground to walk on: lan02 and pss02

Both opened with the player frozen at the origin, and both walk grids came out with 0
walkable cells of 9,216. Two separate causes, both in the grid derivation.

pss02 - the rule compared every cell's ceiling against the map-wide median floor height, so
any map whose ground is not flat rejected itself. The test is local now: a cell is walkable
when the surface over it has nothing within 0.5 units above it. pss02 went from 0 to 1,907
walkable cells.

lan02 - it draws the sea as four full-size planes of the game's water texture (`bad_wt01`)
stacked between y=-135 and y=-100, and they covered every cell, so every cell had two
surfaces and the ceiling test rejected it. Water is not ground; the grid now skips that
texture. lan02 went from 0 to 576 walkable cells, all on the road at y=-57.6.

Cells reachable only as decoration are dropped too: lan02's flame rings float 1,300 units
over the road and had left four cells of floor in the air.

Both maps now name an opening spot on their own ground (lan02 201.98,-127.45; pss02
-51.85,-414.29) instead of {x:0,z:0}. Verified by loading each map and pressing all four
directions: the player moves, and stands on the road in both captures.

## lan02 is a Turbo Duel lane, not a town

Its own textures are the sky, the road and the ring gates, and its 80 message entries are
the Start Dash tutorial ("When the second to last signal lights up, just press and hold the
A button"). Nothing in the map's data places a standing person, so it draws no townsfolk.
Its walk grid now covers the road, so it can be walked, but it is a track and not a place.

## The nine maps with no townsfolk, and why

The reason is different per map, so each map's own note now says which it is instead of the
old blanket line that implied lines were being shown:

- kry01, man01, man02, man04 - the game's message table is 4 bytes: two offsets with no
  text between them.
- pss02, scd01, scd02 - the game ships no message table for these maps at all.
- pop04 - 5 lines exist, none placed yet.
- lan02 - 80 entries, none placed yet (see above).

The note under the map now prints the map's own explanation instead of "Character positions
on this map are placed by the remake" when there is nobody on the map.

## The font probe string, counted across every table

Scanning all 83 English message tables in `RPG_SCRIPT_MES_TXT` for the alphabet probe, 11
tables carry it (bar01, crt01, dok02, dok03, dok04, dok05, lan02, lan04, sta05, tur01,
wht01), one line each, 11 lines in all. `tools/map/build_map_npcs.py` rejects all of them.

## The dark maps were opening on the wrong spot, not graded wrong

Measured as mean luminance over the picture, the eight worst maps sat at 0.012 to 0.091
while working maps sit at 0.40 to 0.52. nbd03 was the worst at 0.012, and it turned out to
be drawing a black frame: 1,064 drawElements per frame, no GL error, all 21 of its textures
present and normal (mean 0.47, brighter than bad01's 0.28), vertex colours normal, mesh
bounds and indices valid. Raising exposure to 4, ambient to 1, culling off and shadows off
changed nothing, and moving the camera to the map's own floor (-30.9) changed nothing. The
map was fine; the opening spot was in a place with no map around it.

The opening spot is now chosen from the map's own geometry: the walkable cell nearest the
centre of mass of the map's vertices, at least three cells from any wall. That fixed the
worst of them:

    nbd03   0.012 -> 0.370      nbd01   0.033 -> 0.509
    dae04   0.038 -> 0.297      spi07   0.019 -> 0.141
    man02   0.045 -> 0.114      und02   0.054 -> 0.076

Two were put back where they were, because the new spot measured no better and looked
worse: man01 (0.064 at the new spot against 0.091 at the old one) and bad03, whose new spot
put the camera inside a wall and, with its indoor exposure of 1.9, blew the picture out to
0.80.

Still dim and still to do, honestly: spi07 0.141, man02 0.114, bad03 0.092, man01 0.090 and
und02 0.076. Those are interiors and shaded streets, so some of it is the map being dark;
the next pass should look at each and decide whether it is a grade (per-map exposure in that
map's own npcs json) or another spot with nothing around it, rather than applying one
number to all five.

## The five that stayed dim: a grade per map, chosen by looking

With the opening spots fixed, five maps were still dark. Each was rendered at four exposures
and looked at rather than judged by one number, because brightness alone rewards a bright
wall: mean luminance is noisy here (the camera eases into place, so the same setting measured
0.096 and 0.126 on two runs of man01), so the picture decided.

    spi07   1.4   a green pond and trees; 1.9 already loses the greens
    man02   1.9   a lit doorway in a dark room; 2.5 blows the light into a white blob
    und02   1.4   tables and floor tiles; 2.5 turns the tiles into white
    man01   1.4   a lit wall in a small room; 1.9 starts to hotspot the floor
    bad03   1.9   unchanged - the room reads at its existing 1.9

These are the same kind of setting the maps already carry: a display gain in that map's own
npcs json, not new art and not a relight. Nothing was raised past the point where the map's
own textures start to wash out.

Still open on bad03: the camera pulls in tight behind the player in that spot, so he fills
the frame. That is the camera's wall-avoidance, not the grade, and it is not fixed here.

## The next five: three graded, two that were showing the wrong thing

Re-measured with the current build, the fourteen maps left on the dark list sat between 0.065
and 0.151, which is dim rather than black. Rendered and looked at:

- kry01 1.3, krm01 1.3, min02 1.3 - dark rooms that keep their mood at 1.3; 1.7 starts to
  flatten them.
- crs04 and pop03 were not dark, they were showing the wrong place: the player was not in the
  picture at all. Both moved to the opening spot rule (walkable cell nearest the geometry
  centre). crs04 0.101 -> 0.315, pop03 0.143 -> 0.209.
- min02 also moved its spot, because its old one put a rock face across most of the frame;
  it now opens in the cavern.

Still open, and the same fault on three maps: bad03, crs04 and pop03 open with the camera
pulled in tight, so the player sits low in the frame. That is the camera's wall-avoidance
(camBack shrinking to its 22-unit floor when the cell behind is not walkable), not a grade,
and it needs its own fix rather than a per-map number.

Untouched from the list and still to look at: und01, lan03, bad10, sta01, bar01, man03,
bad02, crs02, skb01.

## The camera climbs instead of closing in

bad03, crs04 and pop03 opened as a close-up of the player's back, or with him out of the
picture, because the cell behind the camera was not walkable and camBack cut the distance to
its 22-unit floor. The camera now keeps its distance by climbing instead: when the retreat is
cut by a wall, the eye rises by three quarters of what it lost, so the player stays the same
size in frame and the picture does not jump to a close-up. Maps with room behind them are
unchanged (cut is zero, so the eye does not move), which is why crs01 and nbd03 look exactly
as before.

The three maps also moved to a spot with room behind it for the camera, chosen the same way
as the other opening spots but requiring the cell about 46 units behind him to be walkable
too.

bad03's exposure went back to 1.0: its 1.9 was compensating for the dark spot it used to open
on, and at the new one it measured 0.428, in the same range as crs01.

Still not right: crs04 opens with the player behind a raised ledge, so his legs are hidden by
the map's own step. That is a spot problem in a map built on terraces, and it is not fixed
here.

## The camera climb was too much, and the real fault is elsewhere

The first version climbed by three quarters of the distance the wall took away, and that was
wrong. Measured off the picture by hiding the player and diffing the two frames, with the
climb at 0 / 0.25 / 0.75 (shadow off so only the character counts):

    crs04   eye y 50 / 64 / 92     player 87 / 63 / 58 px tall
    pop03   eye y 50 / 64 / 92     player 148 / 100 / 58 px tall
    baseline (crs01, camera not cut): eye y 58.8, player 122 px tall

At three quarters the character loses a third to three fifths of his size, because a steep
look-down foreshortens him. The climb is capped at a quarter now, which keeps the eye near
its normal height (64 against 92) and the character nearer his normal size.

That still does not make crs04 or pop03 right, and the reason is not the climb: the camera's
height and aim are absolute world numbers (50 and 6) while the maps do not share a floor.
crs04's floor is at -8.8, bad03's at -30, pop03's at -48.8 and nbd03's at -30.9, against
crs01's -2.0. On pop03 the camera therefore sits about 99 units over the player's ground
instead of 44, which is what makes him a small figure in a big frame. The fix is to put the
camera's height and aim on the map's own ground, not at world zero; that is the next change
and it is not attempted here.

Two more things found while measuring, both recorded rather than fixed:

- The opening-spot picker in my earlier passes had x and z swapped (the walk grid is
  [z][x], the picker read it as [x][z]). The spots it chose are still walkable, but the
  position it aimed for was the mirror of the one it scored. The corrected picker picks the
  cell with the most camera room behind it, nearest the map's geometry centre.
- Even with the corrected picker, both maps have spots that look worse than the ones they
  had: crs04 opens as a wide shot with the player small, pop03 with him barely in frame. Both
  were put back to their committed spots rather than shipped as an unverified change.

## The map's own ground, and what it did and did not fix

Each walk grid now carries "ground": the height of the lowest upward-facing surface in every
cell, in the map's own units (tools/map/groundgrid.py, 68 maps, water excluded). The camera's
height and aim are measured from that instead of from world zero, and the player and the
townsfolk are placed on it, so nobody floats or sinks on a map whose floor is not at zero.

Measured on the player alone, shadows off, central band of the frame so a townsperson cannot
join the measurement, in a 600-pixel frame:

    crs01   camera not cut, 66.3 of 78 back, eye 52.9    105 px tall, feet at 0.547
    pop03   cut to 22 back, eye 64 (climb 0.25)           53 px tall, feet at 0.502
    crs04   cut to 22 back, eye 64                        63 px tall, feet at 0.498
    nbd03   cut to 22 back, eye 64                        68 px tall, feet at 0.517

    the same two at climb 0 (eye 50): crs04 87 px, feet 0.49; pop03 148 px, feet 0.595

So the climb trades size for position: it centres him and halves him. Not climbing keeps his
size and leaves him low, which is what he looked like before. The ground fix does not touch
either case, because both maps' opening spots sit on a floor at zero (their maps reach -48.8
and -8.8 elsewhere); it matters for maps whose floor is not zero, and there it is right.

The fault left on these two is that the camera has only 22 units of room behind the player.
The honest options are a spot with more room behind it (the corrected picker finds cells with
78, but the two spots it chose framed worse and were put back) or a camera that does not
depend on room behind the player at all. Neither is decided here.

## The two spots that were still wrong, and bad01's start

nbd01 opened with the player cut off at the bottom edge and nbd03 with him small down a
corridor. Both were moved by rendering three candidates per map and looking at them, not by
trusting a score: on nbd01 two of the three candidates put the camera facing a wall with no
player in the picture at all, and on nbd03 the first candidate was the good one. pop03 needed
the same treatment - its first spot showed a dark wall and no player.

All three now open with the whole player in frame, feet included, verified by capture. bad01
had no start at all and fell back to the default; it has a real one now, on a walkable cell
with room behind it for the camera, nearest its geometry.

The camera's aim point is now the player's own ground rather than the ground under the
camera. Where those two differ the player sat off-centre; on these maps both are zero, so
nothing moved here.

## Every map has a spot with room behind it, so the side-swing camera is not needed

Checked all 68 walk grids for the best camera room any cell on the map offers: no map lacks
a spot with at least 60% of the camera's distance clear behind it, and eight maps top out at
62 to 74 units rather than the full 78 (bad10, dae05, dok01, flw01, hom01, hom03, scd01,
scd02). That is 79% to 95% of the distance, which the quarter climb covers without any
sideways swing.

So the branch camera-side-swing is deleted rather than merged. A camera that turns a narrow
alley into a side view is worse than a small player, and there is no map that needs it.

## The end-to-end check found three more things a four-direction test could not

Pressing the four directions at the opening spot is not enough. Walking out of it and trying
to reach a townsperson turned up three faults:

1. Some opening spots sat in a pocket only a few cells wide, so the player moved a step or
   two and stopped. crs04 had one cell open to its east and west, dae04 none to its west.
   Seven maps were re-picked requiring at least eight cells of open ground on every side
   (bad03, crs04, dae04, min02, pit01, spi07, und02). lan02 has no such cell - it is a road -
   so it keeps its spot.
2. Moving the opening spot left the townsfolk behind: on bad03, crs04, dae04, min02, nbd03
   and pit01 the nearest of them was 94 to 226 units away, out of sight of where the player
   now starts. They are re-placed with the same rule the build uses - the four points of the
   compass, 20 to 52 units out, on walkable ground - and only on cells the player can
   actually walk to from the opening spot.
3. dae04's new spot rendered a black frame: walkable, with room behind it, and nothing to
   see. It went back to the courtyard spot it had, which was picked by rendering candidates
   and looking, and its townsfolk moved with it.

Verified by walking to a townsperson and pressing E, which opens their line: crs04 ("Y-you
want to duel?"), nbd03, min02, bad03 and spi07 all talk. dae04 and und02 could not be walked
that far in the headless renderer, which runs those two maps at about 2 frames a second, so
their talk path is checked only as far as "the townsperson is on ground the player can walk
to from the opening spot" - not by actually reaching one.

## Reachability is checked on the walk grid, not by watching the player walk

The walk check left two maps unconfirmed, dae04 and und02, because the headless renderer
runs them at about 2 frames a second and the steering could not cover the distance. That was
a test problem, not a map problem, and it is answered exactly by splitting the question:

1. Can the player reach the townsperson at all? That is a path question. tools/map/checkreach.py
   runs a breadth-first search on each map's own walk grid from the opening cell, and counts a
   townsperson reachable when any cell touching theirs is reachable, because the game talks to
   whoever is within 16 units. Result: every townsperson on all 68 maps is reachable from that
   map's opening cell, dae04 and und02 included.
2. Does the interaction work once he is there? tools/map/checktalk.js puts the player on a
   walkable cell beside the townsperson and presses E, the key a player presses. Every
   townsperson on dae04 and und02 opens their line and the text matches their line data.

Together those cover what walking there was meant to prove, and neither depends on the frame
rate. The one thing they do not cover is the walk itself - that the keyboard moves the player
the way the path assumes - which the five maps walked end to end already show.

## The walk grids were stored at right angles to the maps

Found by looking at lan03, one of the dark maps: it rendered almost black with the player
and four townsfolk hanging in empty space. The model has no triangle anywhere near his
position - the spot was simply off the map.

The cause is one line in tools/map/walkgrid.py. The grid it builds is indexed [x][z],
because the barycentric test is built that way, and it wrote that array straight out. Every
reader - map.js, startpick.py, build_map_npcs.py, checkreach.py - indexes the grid
[row=z][col=x], the same order as the ground grid. So collision was consulted at right
angles to the map.

The measurement: across all 68 maps, 34,030 walkable cells have no floor under them when
the grid is read the way the readers read it, and 0 when it is read the other way. An
independent ground recompute on lan03 agrees.

Why it stayed invisible: the ground grid (added for the camera work) was always in the
correct order, so heights, camera and framing looked right, and most maps are broad and
roughly square, so a transposed read still lands on walkable cells most of the time. It
bites hardest where the ground is long and thin. lan03's ground is 693 units across in x
and 9,600 in z.

What was affected, and only this: the player's own movement (walkableAt), the camera's
back-off test, which asks whether there is a wall behind him (camBack), the opening spot
(findStart), and every townsperson's placement. Nothing else reads the walk grid. There are
no duel or quest trigger zones in the data to be affected, and the talk radius is a plain
16-unit distance, not a grid lookup.

Fixed by writing the grid [z][x] and turning the 68 existing grids the right way up
(tools/map/fixwalkorder.py, which marks the file so it cannot run twice). After that no
walkable cell on any map lacks floor.

Consequence: every opening spot and townsperson position had been picked against the wrong
bits, so they had to be re-picked. 17 maps had an opening cell that was not walkable at
all; lan02's road was cut into four pieces by the ceiling rule (see below); the rest were
re-spotted with tools/map/respot.py.

## The ceiling rule counted a road's own overpass as a wall

A cell was walkable only if the highest surface above its floor was within half a unit, so
anything overhead - a sign, an overpass, a canopy - made the cell unwalkable. On lan02, a
highway, this cut the road into four quadrants at the junction and left the player stuck in
one of them.

walkgrid.py now takes --ceiling, the height above the floor at which a surface stops
blocking. lan02 is built at 80 units, which is what it takes to walk under its own junction,
and at 192 cells a side instead of 96, because 96 cells over 7,756 units made a cell 81
units wide - wider than the road. Every other map keeps the half-unit rule until there is
evidence it needs otherwise.

## The acceptance test for an opening spot, and where the sweep stands

tools/map/accept.py is the whole test in one place, applied to every map the same way: the
opening cell is walkable, the map's own floor is under it, there is open ground on all four
sides, a breadth-first search from it reaches every townsperson, and the frame is not dark.
The last one still needs eyes - a score cannot tell you whether the player is in the
picture - so the frame is rendered and looked at for every map that passes the rest.

Standing at this point: 39 of 68 maps pass, 29 fail. The failures are opening spots in a
pocket (lan01, man04, min01, nbd01, pit02, pit03, pop03, por01, scg01, sta02, tow04, und01),
townsfolk that cannot be walked to (lan01, min01, pit03, pop03, por01, scg01, skb01, spi07,
sta02, und01, und02), or both. The sweep continues map by map.

## Handover: work paused here

The owner paused work on this repository. Nothing below is finished; it is where the work
stops, written down so it can be picked up without guessing.

- The walk grids were stored transposed - [x][z] written out, [row=z][col=x] read by
  everything that uses them - so collision, the camera's back-off test, every opening spot
  and every townsperson position were all being worked out at right angles to the maps.
  That is fixed: walkgrid.py writes [z][x] and tools/map/fixwalkorder.py turned the 68
  existing grids over. No walkable cell on any map lacks floor now.
- The opening spots are re-picked only as far as batch 1: 17 maps whose opening cell was
  not walkable at all, plus lan02 rebuilt at 192 cells with a ceiling of 80. On the
  acceptance test in tools/map/accept.py, 39 of 68 maps pass and 29 fail - opening spots in
  a pocket, or townsfolk that cannot be walked to, or both. Those 29 are the remaining work.
  The 17 re-spotted maps pass the mechanical test but only six of them have had their
  frames rendered, and none has been looked at yet.
- lan03 is the worked example: before, the player hung in empty space over nothing, mean
  luminance 0.066; after, he stands on the road with his shadow under him, 0.422.
- Build 36 (release v36) contains the transposed collision. It must not be given to anyone
  as the current build. No build has been cut since.

## The names, checked against the ROM's own place list

The game's place names are a list in its own system text (system_txt_e.bin, entries 474 to
485), and it is short: Satisfaction Town, Mine, Stadium, Mountain Pass, DAIMON Area,
Satellite, Port, Outer Rim, Bay Parking, Fountain Plaza, New Satellite.

Three names we were printing are not in it. Fountain Square is Fountain Plaza. Daidalos is
spelled Daedalus, as the game writes it in its own sign text ("This is Daedalus Bridge built
by a legendary man"). And Crash Town is not a place name at all: the game's sign text says
the town's entrance sign used to read Crash Town and now reads Satisfaction Town. Every map
opened with "Crash Town" in the browser tab, because map.html had it written into the title
tag; the tab now carries the map's own name, or the game's own map id where the game does
not name the map. bad03 was titled Crash Town and its own text is someone's living room, so
it now carries no title.

## Twelve lines were not the game's lines

tools/script/verify_lines.py checks every line the game can show against every message in
the ROM's own tables. It found twelve townsfolk lines whose text had been collapsed onto one
line - the game's own line breaks are part of what the text box shows - and
tools/script/restore_lines.py put the ROM's exact text back on all twelve (eleven on bad03,
one on bar01).

It also finds 56 story lines that differ from the ROM by colour and italic tags (\\coNN,
\\ItNN) that the story screen does not implement, so they are stripped. Restoring them is
not a text fix: the story renderer has to draw the colours first, which is not done.

## The prompts that needed two clicks could never be answered

The audit said the counter, sortCard and sortChain prompts had no answer path. The screens
and the send path were there; the defect was one line in the state handler. The engine
streams its state continuously, and every message emptied the picks:

    picked = []; counterPut = {}; orderPick = [];

Any prompt that takes more than one click - order the chain, choose tributes, place
counters - was cleared before the second click landed. On screen the buttons looked alive
and the CONFIRM button never became enabled, which reads exactly like "no answer path".

The picks are now kept while the same prompt stays on screen and dropped only when the
prompt itself changes, keyed on its kind, its message and the cards it offers.

Checked against tools/test/mock_engine.py, which now stands in for those three prompts
(MOCK_PENDING=sortChain|sortCard|counter), so this can be re-run without the engine:

- sortChain: clicking both cards gives "1. Blue-Eyes White Dragon", "2. Dark Magician",
  CONFIRM (2/2) enabled, and the engine receives {"order": [0, 1]}.
- counter: clicking the card gives "(1)", CONFIRM (1/1) enabled, and the engine receives
  {"counter": 1}.

Not checked: the same prompts against the real engine, which is his to bring in.

## Batch 2, in progress

Eleven maps had townsfolk the player could not walk to, with the opening spot left as it
was: lan01, min01, pit03, pop03, por01, scg01, skb01, spi07, sta02, und01, und02. Their
townsfolk are re-placed around the existing spot, so nothing that had been looked at moved.

pop03 is re-spotted as well. It passed the mechanical test but its frame was nearly black
with the player cut off at the right edge, because its spot had been chosen against the
transposed grid. Candidates were rendered and looked at; (12.8, 10.0) shows him centred on
the lit floor with his shadow under him and three townsfolk in frame, mean luminance 0.148.

Standing now: 41 of 68 maps pass, 27 fail - opening spots in a pocket (the room rule) and
maps still to look at. The pocket spots are being judged by rendering them and looking, not
by the rule alone: dae04's courtyard is the case where the rule and the eye disagree, and
the eye wins.

## Two unknowns about the character models

Written down so they are not rediscovered as surprises.

1. It is not verified file by file that all 212 built character folders were baked with
   --pose. tools/map/batch_characters.py applies the four arm-joint turns only when it is
   run with --pose, and that is how tools/make_build.sh runs it, but nothing checks the
   folders already in the tree. A folder baked without it keeps the bind pose, which reads
   as arms held out from the body.

2. No character has been compared against the real game's screen. The materials have been
   inspected only as far as "the texture comes from the ROM, is upscaled 4x, and a normal
   map is generated from the upscaled pixels". Whether the result matches what the game
   draws - colour, specular, the order the parts draw in - is unmeasured.

## Handover: paused again, mid-sweep

State of the opening-spot sweep when work stopped.

Done and pushed earlier today: the transposed walk grids fixed and migrated; the ROM place
names corrected; twelve townsfolk lines restored verbatim; the prompt answer path fixed and
proved against the mock engine; the build's missing inputs documented and checked.

Done in this last stretch, not yet pushed to main: the townsperson placer now requires a
townsperson to be reachable from the opening spot by breadth-first search, not merely to
stand on walkable ground. That one change fixed eleven maps whose townsfolk stood behind a
railing: bad03, bad04, bad10, bik01, car01, dae05, dok01, flw01, hom01, hom02, hom03, skb01.
The acceptance test went from 41 of 68 maps passing to 52.

Half done: the 16 maps that still fail are all "opening spot in a pocket" - crs01, dae03,
dae04, lan01, man04, min01, nbd01, pit02, pit03, por01, scg01, sta02, tow04, und01, plus
bad03 and bad04, which fail the room rule on one side each. Candidates were rendered for
crs01, dae03, lan01 and man04 but not looked at; the frames are scratch and will be gone, so
re-render them. The candidates were:
  crs01 (163.6, -151.9)  dae03 (-82.2, 165.1)  lan01 (-14.4, -1135.0)  man04 (-0.6, 15.6)

What I would do first on return: render those four candidates, look at them, take the one
that holds the player fully in frame with his feet on the floor, and then go map by map
through the remaining twelve the same way - render candidates, look, pick, re-run
tools/map/accept.py. Do not trust the room rule alone: dae04's courtyard is the case where
the rule and the eye disagree.
