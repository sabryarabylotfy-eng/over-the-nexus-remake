# The map slice: where every piece comes from

Crash Town, South Gate (`crs01`), walked on the game's own geometry. This note is
the provenance record: what is the game's, what is ours, and what we could not
read out of the ROM.

## The game's

- **Geometry and textures**: `RPG3D_MAP/crs01.lznsbmd` out of his own ROM, LZ
  decompressed, decoded with apicula. The picture in the browser is a render of
  that model, lit by its own vertex colours and shadowed by its own sun.
- **Collision**: the map's own floor triangles. A grid cell is walkable when the
  floor covers it and nothing above the floor does. Derived from geometry, not
  from the scripts.
- **The people's models**: `RPG3D/player01_*` for Yusei and `RPG3D/npc07`,
  `npc17`, `npc22`, `npc24` for the townsfolk. Yusei is not one mesh in the ROM:
  `player01_body`, `player01_head` and `player01_face` are three models the game
  joins at the skeleton's `neck` joint, and `charsprite.py` does the same join
  (neck world position read from the body's own joint chain).
- **The dialogue**: `RPG_SCRIPT_MES_TXT/crs01_txt_e.bin`, this map's own English
  text file, read as NUL-separated entries. Every line on screen is one of those
  entries, verbatim, including its own line breaks. No line is written by us and
  no speaker name is attached, because the text file does not carry one.

## Ours

- **Positions**: which person stands where. The scripts that place actors are
  compiled x86 (`crs01.lzws`); a scan of the whole file for coordinate triples in
  the map's own bounding box found none in the code region, so the positions are
  not literals we can read. The four people are put on walkable ground, spread
  across the town, and the note on screen says so in the words that were approved.
- **Which line goes to which person**: the text file is a flat list; the pairing
  with a body is ours, and each person's three lines are taken in file order.
- **The camera**: it follows him. The map is no longer a picture: the map's own
  mesh and its own 26 textures are drawn live, every frame, with the camera 50
  units up and 78 back at 44 degrees, trailing him so it never snaps. Depth is
  real, so a building hides a person standing behind it.
- **The lighting**: the still render's own sun, at (-0.45, 0.8, 0.4), with a
  2048 shadow map over the whole map, four taps for a soft edge, and the same
  0.72 shadow strength the still render used. Unlit textures times the model's
  own vertex colours, exactly as the game shades its maps.
- **The people's sprites**: rendered from the game's models, one view each, and
  always turned to the camera. The game turns a character to face the way he
  walks; drawing the other directions is the next step for this map.

## A duel from the map

Walking up to one of the four and pressing E talks; when the person has said
everything they have, the same key offers a duel with them, and Esc walks away.
The duel starts on the board the build already has, opened straight past the title
screen (`/index.html?duel=1`), and the person is carried over in sessionStorage so
the result screen offers BACK TO MAP as well as BACK TO TITLE. The duel itself is
the engine's, unchanged: the map chooses who, and nothing else.

## The mesh the browser draws

`tools/map/export_mesh.py` writes `crs01-mesh.bin` (a small header, interleaved
vertices, 32-bit indices; 104 KB after dropping the vertices the ROM pads but
never draws) and the model's own textures into `map/tex/`. Positions, UVs and
vertex colours go out exactly as apicula decoded them; nothing is re-lit or
re-encoded.

## Fixed in this pass

The camera used to be written into `crs01-camera.json` by one piece of code and
applied to the render by another, and the two disagreed: a different eye point and
a different field of view (38 degrees against 46). Sprites drawn by the client
therefore did not land where the geometry put them. `tools/map/render_crs01.py`
now computes the camera once, hands it to the renderer, and writes it out
unchanged.

## Rebuilding it

```
python3 tools/map/convert_maps.sh                  # ROM -> glb, apicula
python3 tools/map/render_crs01.py /tmp/crs/out/crs01.glb app/public/map
python3 tools/map/charsprite.py out.png body.glb head.glb face.glb
```
