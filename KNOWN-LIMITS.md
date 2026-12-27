# Known limits

Things this build does not do, and why. Newest first. Anything here was hit while
building it, not guessed.

## The title screen is the game's own frame, and a modern one is wanted later

The title is `title/title-rest.png`: the handheld's own 256x192 screen at 4x, drawn
at exactly 1024x768 and scaled only in whole multiples, nearest neighbour, letterboxed
in black beyond that. Nothing is drawn over it and nothing is redrawn. It is the frame
the game ships with, road, D-Wheels, wing banner, Wi-Fi row and copyright lines
included.

The user has asked for a modern title in his own words once the original has been
studied properly ("حتي تتعلم اكثر تعمل واحده بستايل حديث"). That is a later piece of
work, not started: it needs the original's composition measured first - where the
logo lockup sits, how the rows are placed, what the wing banner does on selection -
so that a new one can be built on the same layout instead of an invented one.

## Open question: a click on a card in hand

Clicking a card in the player's hand did not open the action menu against the
recorded duel view, and we could not establish whether that is the shape of the
recorded prompt or a real break in the click path.

What was tried: a synthetic pointerdown, mousedown, mouseup and click on the first
hand card; the same on a real capture run; reading the menu element before and
after; and calling the app's own `openMenu` directly, which does render the menu
correctly. The hand-click handler is wired (`onHandClick` on every hand card) and
its action list is built from the pending prompt, so the failure is either that the
recorded view's prompt does not list a summonable card in the shape the handler
looks for, or that the handler is reached and produces nothing.

Why it cannot be settled here: the engine that produces the real prompt is a
Windows executable and does not run in this environment. The first thing to check
on a real machine is whether clicking a card in hand opens Normal Summon / Set.

## The opponent has no identity

The engine's view says what is on the board, never who is across it. Its HTTP
surface is `/api/cards`, `/api/events`, `/api/respond`, `/api/restart`, and its
view carries `snapshot`, `mzone`, `szone`, `handCount`, `deckCount`, `banished`,
`pending` and `turnPlayer`. There is no deck id, no character, no name. The engine
also takes no deck argument: it reads `app/decks/human.ydk` and
`app/decks/ai.ydk` from disk.

Consequence: one theme plays, Jack's, because the board was built around him.
Twelve of the thirteen character tracks sit in `themes/` with no trigger that can
find them. The wiring is ready (`keyForDeck` maps a deck identifier to a key), the
data is not there. Writing `ai.ydk` as one of the game's 305 presets would make the
opponent knowable, but that decides who he duels, so it is a product decision.

## Story scenes name their speakers by number

`story.json` gives each line a portrait id (202, 203, 300...). We can only prove
what two of those numbers are, because the only two we have matched to a character
are 123 (Yusei) and 202 (Jack). Everything else in the story is a number with no
name we can defend, which is why the story screen never prints a name and why
themes cannot follow the story.

## The field spell is not a board zone in the DS original

In the original, the field spell is a two-slot status panel at the top left of the
board, labelled A and B, not a zone on the grid. Tag Force and the GX remaster do
draw it as a zone. We draw it as a zone because the user asked for it above the
extra deck, and the side-box order follows that instruction rather than the DS
frame.

## The opponent's side boxes had to be derived

The DS original draws both field spell slots in one corner panel, so its four
corner piles are the only side boxes it shows. The order for the far player was
derived from the near player's, rotated 180 degrees, because all three references
agree on where the decks sit (near deck bottom right, far deck top left). If a
reference ever shows otherwise, the far column is the one line to change.

## The duel flow is unverified here

The engine is a Windows executable. Nothing in this environment can run it, so
every rule-side behaviour (drawing, summoning, setting, positions, battle, life
points, phase answers, a duel to the end) is untested on this side. The UI was
tested against a recorded view only. Clicking a card in hand opened no action menu
against that recorded view, and we could not establish whether that is the shape of
the recorded prompt or a real break in the click path.

## Story names and order

The names that used to be on these 74 chapters were ours, not the game's, and they
are gone: every chapter now carries no title rather than a plausible one.

The game's own names ARE readable, and this was wrong before. The retail ROM keeps
the developer's scene select in its system text
(RPG_SCRIPT_MES_TXT/system_txt_e.bin, from the label "Select Scene" onward): a flat
run of NUL-terminated ASCII strings, no pointers and no compression, giving 163
scenes numbered 1-1 to 8-26 across 8 chapters, monotonic with no gap and no
duplicate - "1-1 Prologue", "1-5 Duel with West", "8-25 The Real Final" and so on.
`tools/script/scenes.py` reads it and `app/public/story-scenes.json` holds it. The
French, German, Italian and Spanish builds carry 162 of the 163 and differ by one
entry in the last chapter; English is the complete list.

What is still not readable is the progression gating: which of those scenes the
retail game puts behind which story flag lives in the save and the compiled scripts,
and the scene select itself says nothing about it. So the order the chapters are
played in is still the remake's, and no chapter borrows a name from the scene list,
because nothing readable links a scene of that list to the dialogue block a chapter
was taken from. The Japanese label each chapter carries is the game's own text and
stays as it is.

## Card art comes from outside the ROM

Card images are downloaded once at build time, keyed by passcode. They are not
from his copy of the game. Everything else visual is.
## The deck writer is a second small exe

The game's server is a compiled binary whose routes we cannot add to, so the route
that saves a deck into app/decks/<name>.ydk lives in a companion,
OverTheNexus-decks.exe, started hidden by OverTheNexus.vbs on 127.0.0.1:8788. It
only answers the game's own page, refuses any other origin, and exits after three
hours with no request. If it is missing or the port is taken, the deck editor says
so and exports the .ydk instead, so nothing else breaks.
## The map's own mesh ends where the game's map ends

The camera follows him and the old letterboxed picture is gone, but the map is a
bounded mesh: walk to its northern edge and there is dark beyond the last building.
The game's own camera never shows that because the town is enclosed where it ends
in the data we have. Filling it would mean adding geometry the game does not have.

## The people on the map are one picture each

The camera now follows him on the game's own mesh, but every person is a single
camera-facing sprite: he does not turn as he walks, and there is no shadow under
him. The game turns a character to face the way he walks and draws his shadow on
the ground. Drawing the other directions from the game's own models is the next
step for the map slice.

The four people on the map are placed by us, on walkable ground, and each speaks
three lines from this map's own text file. Which person says which line is ours:
the text file is a flat list with no speaker attached.

## The game's sys_<map>_wa file is not the walkable area, and it was tested

Every map model has three companion files beside it, sys_<map>_fl, sys_<map>_lk
and sys_<map>_wa. They are LZ11-compressed NSBMD models and they do decode: on
bad01, sys_bad01_wa is 552 vertices and 184 triangles covering the same footprint
as the map. It looked like it might be the game's own walkable area, which would
have let us drop the derived grid and the caveat that goes with it. It was tested
against the map's own geometry on both maps, cell by cell, and it is not.

On bad01's 96x96 grid: wa covers 4022 cells, the derived grid walks 2616, they
agree on 56%. Of the 2731 cells wa allows and the derived grid refuses, 2253
(82%) are cells with a roof or an overhang above them. Of the 1325 cells the
derived grid walks and wa refuses, 1323 (99.8%) are open ground. On crs01 the
split is cleaner still: wa allows 3025 cells, 1474 of its 1578 extra cells are
roofed, none of them is open ground, and all 4793 cells the derived grid walks
and wa refuses are open ground.

So wa marks built volume, roofs and structures, not ground a character can walk
on. Where the two can be compared directly they do not conflict: the derived grid
already refuses every roofed cell wa marks, except 2 cells on bad01 out of 3054.
The derived grid stays, and the note on screen stays.

lk is a small patch, 32 triangles on bad01 and 80 cells on the grid, sitting at
street entrances and barriers. It is not the wall set either, so it is not used.
`tools/map/wa_test.py` reproduces all of the numbers above; do not repeat this
work.

## Two map rules that every map depends on

Both came out of building bad02, and both are here so the next map does not
rediscover them.

A map can name its own opening spot. bad02's middle sits inside a building, and
the rule "start on the walkable cell nearest the middle" put the camera inside a
wall there. So a map's npcs json may carry `start: {x, z}`, and map.js uses it
when it is present. bad01 does not need one and keeps the old rule.

The camera pulls itself in rather than sitting inside a wall. The camera looks
north from behind him, so before each frame map.js walks that line back and stops
short of the first cell that is not walkable. It changes the framing on every
map, which is why bad01 was re-captured after the change and checked again.

The people on each map are placed by us, on walkable ground, around that map's
start, and each speaks lines from that map's own text file. Which person says
which line is ours: the text files are flat lists with no speaker attached.

## The camera is set per map, not once for all of them

The framing is a map's own business. One set of numbers does not suit every map:
bad02's street reads best close and low, bad01's square reads best further back
and higher, and a single number gave one of them a fault - either the walkable
floor's own edge came into frame with black beyond it, or a piece of near
geometry hung over the street.

So a map's npcs json may carry `cam: {dist, height, aim}`, and map.js applies it
when the map loads. The default, used by any map that does not name one, is 78
back, 50 up, aiming 6 units above the ground - that is what bad01 and crs01 use.
bad02 names 72 back and 34 up, which is the closer over-the-shoulder view the
game itself uses, without either fault.

Every capture in the notes was re-taken after this and checked for the two faults
by eye: an edge of the map visible in frame, and near geometry hanging into the
frame. Putting a map back to the default is one deleted key in its npcs json.

## How a map's opening spot is chosen

Not by walking out from the middle of the grid: that put crs01's start near the
map's own boundary, so its edge sat in frame with black beyond it at every
framing that also showed the street. It is measured. `tools/map/startpick.py`
reports, for every walkable cell with clearance, how much open walkable ground
runs north, south, east and west of it, how far it sits from the map's boundary,
and how far the camera's own view footprint reaches past each side of the map.
The start is the cell with the most room that is not against the boundary, and it
is checked on a capture for the two faults before it is kept.

crs01's chosen spot is (-148.6, 111.9): 15 cells open north, 16 south, 44 east,
16 west, 69 units from the nearest boundary. Its four townsfolk are placed around
it the same way as on bad01 and bad02.

## The duel board's card back is the game's own texture

The hand, the face-down cards and the set cards draw `app/assets/cardback.png`,
decoded from the game's own `Data_arc_pac/duel2d/card_frame128_back.lz5bg` at
its native 96x136 pixels. Nothing is drawn or upscaled.

The format is Nitro `NTBG`, and `tools/ntbg.py` decodes it:

- header: `NTBG`, byte order, version, file size, header size (16), section count
- `PALT` section: colour count, then that many RGB555 entries (index 0 is the
  magenta transparency key)
- a second, unnamed graphics section: map size in bytes, file-specific fields,
  tile data size, then the tile map (`u16` per entry: index, flip bits, palette
  bank), then the tiles

In `card_frame128_back` the graphics header is 20 bytes, the map is 408 bytes
(17 x 12 entries), the tiles are 12288 bytes, and the map's top index is 191, so
each tile is 64 bytes: 8bpp. Twelve tiles across by seventeen down is 96 x 136.

The decoded 96x136 sprite cell keeps the texture's own transparent margin (4
pixels left, 6 top, 4 right, 2 bottom); the art is 88x128 inside it, which is
the real card's proportion (0.6875 against 59:86 = 0.686). `tools/ntbg.py` can
measure and crop that margin with `--trim`, but the shipped asset is the art
uncropped, as decoded.

`card_frame48_back.lz5bg` is not decoded. Its graphics header is 24 bytes, its
map is 128 bytes and its tiles are 2048 bytes, so it is 4bpp; but every offset
that adds up to the file size renders black, which means its palette bank or
palette location is not the same as the 128 variant's. It is not needed: the 128
variant is the same art at the size the hand already draws.

## The hand under the real engine is unverified

The board renders both hands from the engine's own state, and with a state
supplied the near hand shows its five cards and the far hand five backs. The
empty hands seen in earlier captures were the test harness, which stood in for
the engine without serving its event stream, not a fault in the board. The
engine itself is a Windows binary and cannot be run here, so this is checked
against a supplied state only.

## Character animation (NSBCA) - open

The game's characters are animated by 761 skeletal animation files in RPG3D
(`.lznsbca`). Nothing plays them yet.

Why apicula panics on all of them: its animation parser (`src/nitro/animation.rs`)
requires each animation chunk to begin with the bytes `J\0AC`. Every animation in
this ROM begins with `JNT0` instead - the same family, a different chunk header,
and a different field layout behind it. apicula therefore fails a stamp check on a
variant it was not written for, rather than failing to understand the data.

Our own reader is `tools/map/nsbca.py`, ported from apicula's parser. It reads the
BCA0 header correctly and decodes the per-object TRS curve formats the same way
apicula does, including both rotation encodings (pivot and basis). What is NOT
solved is the layout of the `JNT0` body.

What is measured, over all 992 `.lznsbca` in the tree:

- 876 decode to exactly one section, stamped `JNT0`, at the section offset the
  BCA0 header names. There is no `J\0AC` chunk anywhere in this ROM, so the whole
  animation is inside `JNT0`.
- 91 more carry a single `0x10` byte before the stamp at that same offset, and 23
  are empty or do not decode to a chunk at all.
- The apicula struct - num_frames, num_objects, unknown, pivot offset, basis
  offset, then the per-object offsets - is NOT at any byte offset in the first 68
  bytes of a `JNT0` body. A scan over 109 files tested every offset in that range
  and accepted a reading only when the object-offset array that follows was
  increasing, inside the chunk, and the right length: no offset qualified once.
- The bodies come in two variants that differ by single inserted bytes, and the
  candidate object table in `cha_m01` sits at an odd byte offset. A fixed struct
  cannot do either.

That points at the body being packed rather than a plain struct, and that is
where the next attempt goes, not another hunt for a struct offset.

### Attempts made against the JNT0 body, and what the bytes did

1. Struct at every byte offset 0..68 of the body, 109 files, accepting a reading
   only when the object-offset array that follows is increasing, inside the chunk
   and the right length. Nothing qualified once.
2. The body read as an LZ10 or LZ11 stream starting at every offset 0..64
   (`cha_m01`, `cam_loop_ani`, `arrow`, `cha_dami`): no offset decompresses to
   anything that starts with a chunk magic, so the body is not LZ.
3. The one plausible object table - increasing u16 offsets in `cha_m01` at chunk
   offset 0x51 (an odd offset, which a fixed struct cannot produce) - parsed with
   apicula's per-object curve layout: every record overran or undershot the next
   entry (object 0 at 0x5c parsed to 0x98 against a next entry of 0x6c), so that
   table is either not the object table or the per-object layout differs too.
4. What the bytes contain: fragments of the strings that belong in an animation -
   `cha_m01` and `arrow` appear at odd offsets in their own bodies, and the byte
   pairs of `J\0AC` and `JNT0` recur inside the data. That is what a packed body
   holding literals looks like, and it is why reading it as a struct cannot work.

So the next attempt is a packed reader - dictionary plus token stream, the NNS G3D
chunk form - and the test for success is simple: the body decompresses to
something that starts with a chunk magic. Until then nothing is sampled and no
character animates.

## Character models - what is built

`tools/map/batch_characters.py` runs the whole character set through one pipeline:
decompress, apicula, the game's own skeleton applied, parts joined at the joints
the game joins them at, textures upscaled 4x with the same model the map textures
used, and a normal map from each upscaled texture. 324 model files plus the
protagonist (four parts, no file of his own) account for 212 characters; 110 are
not characters (105 effects, cameras, shadows, logos and cutscene pieces, 6 part
files folded into their character, 2 disc models held back). The run list and any
failure is written to `app/public/map/characters-report.json`.

The disc models (`player01_disc`, `npc02_disc`) are 656 and ~600 bytes containing
BMD0 and MDL0 only - no TEX0 chunk, so no texture exists in the file - with white
vertex colours and 20 triangles. The only other disc art in the ROM is the
character-maker's 2D menu icons in CharaMake/disc. What the game does with the 3D
disc is decided in the compiled map scripts, which cannot be read here, so the
disc is left off rather than coloured by guesswork.

## The people - what stands on a map

Every person on a map is the game's own mesh from `app/public/map/chars/<model>/`,
drawn with the map's program, the map's sun and the map's shadow map. The loader
and the body routine are shared with the protagonist, so the two cannot drift
apart, and a model that is missing keeps its flat picture rather than stopping the
map. All 235 townsfolk across the 68 maps have a mesh.

They stand in the protagonist's own pose: `tools/map/assemble_char.py` takes the
same `--rot joint:axis:degrees` that `pose_char.py` takes, and
`batch_characters.py --pose` gives every character the four turns he wears
(armL1 -62, armR1 62, armL2 -8, armR2 8). 84 of the 212 characters carry a rig
with no arm joint at all - body parts and riders - so the pose cannot reach them;
none of them is placed on any map.

A townsman turns to face the camera, which is what the picture that stood in his
place did. The facing the game gives each person is decided in its compiled map
scripts, so it is not read and not guessed.

## What each map still gets wrong

A sweep of all 68 maps at their opening spot, captured at 640x360 and measured for
mean luminance, found eight maps whose own baked colours are so dark that the
place cannot be read on screen. Mean luminance out of 255, with the fraction of
the frame below 12:

    nbd03   7.0   95%      nbd01  10.7   93%
    spi07   8.6   88%      pit01  10.7   95%
    crt01  10.4   95%      std04  10.7   95%
                           man02  11.9   75%
                           man01  13.6   73%

These are the game's night and interior maps. The game draws them with its own
lighting, which lives in the compiled map scripts; our outdoor sun and the `day`
grade cannot lift colours the ROM baked near-black, and `ambient` multiplies them
rather than adding to them. The lever that can is `exposure`, which is a display
gain on the map's own colours and not a light of our invention, and `time` already
has `night` and `indoor` presets per map. Choosing them per map is the next piece
of work, and the rule has to be measured - the map's own colours against a target
brightness - not picked by eye, or it becomes a look of ours instead of the game's.

The camera is the other open question. A sweep for "the camera's whole view
footprint stays inside the map" finds that no map passes at any distance: at the
opening camera the top of the frame meets the ground hundreds of units away, so
the test can never hold and the measure is useless. What can be measured is where
the camera's eye sits: on 28 maps it stands 6 to 44 units past the north edge of
the map's own geometry, which is small against map depths of 75 to 400 units and
does not by itself look wrong (crs01 is one of the 28 and reads correctly). So
per-map cameras need a criterion tied to what is wrong on screen - clipping into a
wall, a map that reads too close or too far - and not a geometric rule that cannot
be satisfied.

## The dark maps, one at a time

Sorted by looking at each capture rather than by a rule, because the eight turned
out not to be one problem.

`man01` is a night alley, not an interior: a vertical ray from its opening spot
finds nothing overhead even reaching 400 units up, so the dark is the map's own.
Its map is 69 by 119 units, smaller than the camera's own 78-unit distance, so the
default camera stood outside it; with `cam` at 26/16 the player and the alley read
on screen (mean luminance 15.8 against 13.6 at the default). Kept.

`man02` has a ceiling at 30 units and `spi07` at 28.6, so both are interiors by
measurement. Both were tried with `time: "indoor"` and both were reverted after
their captures: man02's frame fills with the underside of the ceiling slab and no
one is in it (17.4 mean, but the place is unreadable), and spi07 came out darker
than before (6.8 against 8.6). A ceiling over the opening spot is not by itself a
reason to change the lighting - what the camera sees from that spot is, and on
these two the preset made it worse.

`crt01` and `std04` were the same problem, and it was not lighting at all: their
opening spots sat in empty corners of sparse maps. crt01 is 422 vertices over a
1195-unit square with nothing within 100 units of the spot it opened on; std04 is
1454 vertices over 3057 by 6482 with nothing within 300. `startpick.py` now takes
`--geom`, which scores a spot by how much of the map's own geometry stands near it
before it scores openness, and `build_map_npcs.py --geom` passes it through. Both
maps were re-placed with it and both now render their own places: crt01 from a mean
luminance of 10.4 to 61.2, std04 from 10.7 to 92.2. The geometry was always there;
the camera was standing in a field with nothing in it.

The same sweep found a second thing worth recording: the protagonist's textures
were being read from `/map/tex-hd/`, which is where a one-off run had once put them
and which no build step reproduces. They are read from
`app/public/map/chars/player01/` now, beside the mesh that uses them, so the batch
that builds the characters builds his textures too.

`nbd03`, `nbd01`, `pit01` are still unsorted.

`pit01` was the same placement problem a third time: nothing within 150 units of
its opening spot. Re-placed with `--geom` it renders its own blue floor and
railings, 10.7 to 47.3 mean luminance.

`nbd03` and `nbd01` are not. They do have geometry near their spots (15 and 32
vertices within 60 units) and they do render - standing at the centre of nbd03
shows a pale green bridge underfoot - but `--geom` moved both into a structure
where the camera sits inside the geometry, so both were put back. What they need
is a spot rule that also rejects a cell enclosed by the map's own walls, which is
not what `--geom` measures. Still open.

## The protagonist's arms

He read as a model holding his arms off his body next to townsfolk who stood
normally, and it was not the pose. Measured with `tools/map/armpose.py`, the arm
direction from shoulder to hand is 19.6 degrees from straight down on npc07 and
20.2 on player01's own body at the same four turns - already the same within
0.6 degrees. The vectors, so this is not re-litigated: npc07 (-0.333, -0.942,
0.036), player01 (-0.345, -0.938, 0). The width came from the file map.js drew: the old hand-posed
`/map/player01-mesh` held 74 vertices out to 4.94 units at elbow height, width over
height 0.66, where the batch's build of the same 680 vertices holds them at 2.52,
0.34. He is drawn from `app/public/map/chars/player01/` now, beside the townsfolk,
and stands at 0.34 against their 0.25 to 0.30.

Solving the turn that lands his arm exactly on the townsfolk's gives armL1 -68,
armR1 68, armL2 +8, armR2 -8, which moves the joint direction to 19.5 degrees
against their 19.6 - and changes the rendered width not at all, because the
silhouette at that point is his jacket, not his arm. The batch's shared pose is
kept rather than adding a per-character override for 0.6 degrees.

The enclosure rule is written and not yet enough. `startpick.py --clear` rejects a
spot when a wall stands between the camera and the spot, or when a wall rises a few
dozen units in front of it - the second case is what nbd03 and nbd01 needed,
because both the camera and the player were inside the same room and no triangle
crossed the line between them. Applied to those two maps it lifts nbd01 from 10.7
to 44.1 mean luminance and nbd03 from 7.0 to 13.4, but neither capture is a good
opening view: nbd01 shows a building wall with the player hidden behind it and
nbd03 is still nearly black. Both maps were put back to the spots they had, since
a brighter frame with the player behind a wall is not an improvement, and the rule
stays in the tool for the next attempt, which has to require the player and the
view to be in the same open space rather than only an unobstructed line.

A second attempt at nbd03 and nbd01 was tried and also put back. Two more rules were
written - the camera must stand on ground in the same walkable component as the
player, and `build_map_npcs.py --start=x,z` can take a spot chosen from a capture -
and six candidate spots per map were rendered and measured. Both rules still
landed on spots that render as a wall, and the brightness measure is not a fit
criterion: the brightest candidate on nbd03 (84.0 mean) is a flat blue wall filling
the whole frame with no character in it. Brightness says a wall is lit, not that
the map can be seen.

What these two maps need is a criterion of coverage, not brightness - how much of
the frame is map geometry at a range, with the player and a townsman in it - and
then the spot is chosen against that. Both maps keep the spots they had until that
exists; nothing else was touched.

## Coverage, the criterion that was asked for, and where it stops

`tools/map/coverage.py` scores a spot by what the camera can see from it: the map's
own vertices are projected into the camera's frustum, the frame is divided into
32 by 18 screen cells, each cell keeps its nearest sample, and the score is the
cells whose nearest thing is at a readable distance, weighted by how much the
distances spread. It reports the sample count, the mean distance, the number of
cells covered, the nearest distance and the spread.

Its numbers on the two maps, against what the captures actually show:

    nbd03  at  36.7, -46.3   105 cells, nearest  44.6, spread 48.2  -> black frame
    nbd03  at  -0.1, -26.7   110 cells, nearest  52.4, spread 59.7  -> bright wall
    nbd03  at  42.0, -41.4   104 cells, nearest  50.4, spread 40.7
    nbd01  at  44.8,-169.1    69 cells, nearest  41.6, spread 40.2  -> wall in frame
    nbd01  at   2.4, -35.5    86 cells, nearest  78.9, spread 45.5  -> bright wall

The two spots that render worst and best on nbd03 score 105 and 110. So on these
maps coverage does not separate a wall filling the frame from a place you can see
into, and the spread does not either: a flat wall and an open corner come out
within 20 per cent of each other. Both maps are parked on the spots they had, with
these numbers written down, and the tool stays for the maps that come after it -
it is a measurement anyone can run and check, which the guesses before it were not.

The criterion that would settle these two is not geometric: it is whether the
frame shows a place rather than a surface, and the honest way to get it is to
render the candidates and look, which is what the captures already do. Two maps of
68 do not justify more of today.

## Story navigation, and the one link the game does not give us

A chapter's own data names the map it happens on - its `scene` - and the order of
the chapters is the order the game's own scripts call them in, which is how
story.json was built. Both of those are the game's, not ours.

What the game does not give us in anything readable is what STARTS a chapter. The
trigger is compiled x86 inside each map's `.lzws`, so no flag, position or duel
result can be read out of it. Nothing therefore starts by itself: the map offers a
STORY button that lists the chapters the game places on that map, in script order,
and the player picks one. That is the whole of the remake's rule, and it is a list
rather than an invented trigger on purpose.

The rest of the path is the game's own data: when a chapter ends, the next chapter
in the data either happens on the same map, in which case the story continues in
place, or on another map, in which case the player is put into the world on that
map. At the end of the last chapter the player is returned to that chapter's own
map. Progress is kept in `ovn.story.seen` so a chapter already played is marked.

Thirteen of the game's story scenes have no 3D place at all: bik02, car02, dok02,
dok03, dok04, dok05, man05, man07, man09, man10, skb02, sta05, std03. Each has a
script in RPG_SCRIPT_J and a painted background in the ROM, and no map mesh in
RPG3D_MAP - they are scenes that happen on their background. So the player is only
put into the world when the place the story is going to exists:
`app/public/map/index.json` lists the 68 built maps, and a chapter whose scene is
not in it simply carries on to the next chapter where it is. Tested both ways:
lan02's chapter runs into std03's without leaving the overlay, and from there
through sta05 to pit03, where the player is put into the world.

A last look for a readable trigger, so the gap is not just an assumption: the ROM
holds ReplaySave, SavedataMenu, Structure and RPG_SCRIPT_MES_IDX. MES_IDX is a
table of message offsets into each map's text file - the same thing story.json
already uses for its lines - and the others are menus and 2D art. There is no
story-progress or flag table among them. The trigger stays in the compiled .lzws.

## The WILL script container and its code

A map's script, `RPG_SCRIPT_J/<map>.lzws`, is WILL's own container:

    0x00  32 bytes  "(C)2005 WILL CO.LTD. SCRIPT DATA" and padding
    0x20  32 bytes  header words; 0x20 holds the file size (47872 for crs01)
    0x37  ...       the source path the script was compiled from, "src\crs01.ws"
          ...       zero padding out to the code
    0x200 ...       16-bit x86

`tools/script/lzws.py` splits those three parts. The code is not a bytecode that
would need an invented opcode set: it is real 16-bit x86, which is why the earlier
note about "mov ax = portrait id, call 0x1afd" was able to read anything at all.

`tools/script/disasm.py` decodes it and re-emits every instruction from what it
parsed, comparing against the original bytes; an instruction whose re-emission
differs is counted as a gap, not as decoded. There are 97 scripts (the 194 files in
RPG_SCRIPT_J are 97 .lzws and their 97 .lzmes), all 97 open, and between them they
hold 2,899,472 bytes of code of which **100.00% round-trips**. 93 of the 97 call the
display at 0x1afd.

Getting there took two corrections, both worth recording because both were wrong
answers that looked right. The first sweep reported 93.6% with the gaps spread over
opcodes 0x61, 0x6e, 0x2f and friends - which were not the missing opcodes but the
decoder desyncing and reading fill as code. Adding the 186/286 odds and ends
(daa/das/aaa/aas, pusha/popa, imul, ins/outs, bound, arpl, push/pop seg, and the
0F 20-23 control-register moves) took it to 99.96%, and what was left was runs of
0xFF at the end of each code section: fill, not instructions. Counting a run of
four or more identical 0x00 or 0xFF as fill took it to 100.00%. So every byte of
every script is now decoded and re-emitted exactly, and the scripts can be read
rather than guessed at. The 6.4% is the work left: the gaps are concentrated
in the longest scripts and are where an opcode or an addressing form this decoder
does not yet cover appears.

What is established about the code, from the data rather than from a name:

- The scripts share one runtime at fixed addresses - the same targets appear at the
  same addresses in every file - so a call target means the same thing everywhere.
- `call 0x1afd` is the message display. It is always set up the same way: a
  constant in ax (0x812c in crs01), the message id in bx, then cx and dx zeroed.
  That is where story.json's lines come from.
- `tools/script/calls.py` lists every target a script uses with the immediates
  loaded into a register just before the call, so each entry point can be identified
  by the shape of its arguments across many maps.

Not established, and not guessed: which target starts a duel, and where the deck
number comes from. No script mentions a deck file by name - the 305 deck files are
never referenced as strings in any of the 97 scripts - so the duel is started with
a number, and that number has to be identified from the call's behaviour across
maps. That is the next probe, and until it lands no townsman is given a deck.

### One call, verified end to end

`tools/script/messages.py` reads a map's own message table
(RPG_SCRIPT_MES_IDX offsets into RPG_SCRIPT_MES_TXT). With it, the display call is
no longer just a shape: crs01's chapter "Crash Town, South Gate" opens on the line
"Leave this one to me! Hurry up and get to the kids!", and that line is message 186
in crs01's table. The script at 0x34f1 loads ax=205 (the portrait), bx=186 (the
message), cx=0, dx=1 and calls 0x1afd, and the text it puts on screen is that line.
So the whole chain - script, call convention, message table, line - is confirmed
against the game's own data rather than inferred.

### What is still missing

The duel. No script names a deck file, and the first probes did not find it: the
call targets that appear in ten or more maps take arguments that are not in the
range of the 305 deck ids, and the calls made just after a message display are
library routines used everywhere (0x1d27, 0x32c1, 0x314b and friends), not duels.
The next probe is a systematic one: identify each shared runtime entry point by the
range and pattern of its arguments across all 97 scripts, then look for the one
whose argument matches a duelist. Until that lands, no townsman is given a deck.

The systematic probe has been run once, with a negative result worth recording: of
the 56 shared targets that take small immediate arguments, none takes values
spanning a deck-like range. The widest are 0x16ba (values to 180) and 0x16e8 (to
120), both of which look like timers, and the rest top out between 3 and 99 with a
dense low run that reads as a mode or an index into a small table. So the duelist
number is probably not passed as an immediate to a shared entry point at all: it is
either set in a global the engine reads, or read from a table in the script's own
data. That is where the next probe starts.
