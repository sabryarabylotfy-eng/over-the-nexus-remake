# Title screen composition - state at handover

## What is already known

- The 3D logo renders (see NOTES-logo.md). `tools/render_logo.py` is the renderer.
- The title screen background is `RPG2D_TI/title_bg01` as a 2D pair: `.lzncgr` tiles,
  `.lznclr` palette, `.lznscr` screen map. All three decompress with LZ11.
- The menu entries are separate sprite pairs in the same archive (`title-sub00_en`,
  `title_5dsstory_en`, `title_championship_en`, `title_calculator_en`, ...), each with
  NCGR + NCLR + NCER + NANR.
- `title_cam01.lznsbca` is the camera animation for the 3D layer; `title_logo01.lznsbca`
  drives the logo's shine.

## Where the decode stands

Reading `title_bg01` through ndspy's graphics2D gives 1793 image tiles and a 1554-entry screen
map. `renderTilemapTilesAsImage` takes its width in **tiles**, not pixels (width 32 gives a
256-pixel row). Rendering the first 768 tiles at width 32 produces a 256x192 frame, but the
pixels come out as noise, so one of these is still wrong:

- the tile depth (tried I4; the palette has 275 colours, so 8bpp is likely and the map's
  palette bits then mean something else),
- the palette chunk offset inside `TTLP` (I read from `chunk + dataOffset`, which may be
  relative to the NCLR header instead),
- the screen map's size field: the map holds 1554 entries, close to two 768-tile screens.

Next run: settle the depth and the palette offset by testing 4bpp/8bpp against the palette
count, then confirm against a known-good tile (the sky band is a flat colour at the top).

## Then

Compose at 1920x1080: background scaled from 256x192, the game's own entry graphics, the logo
from `render_logo.py` at the position the model's own bone placement puts it (the lockup sits
low and right on the original screen).

## Update at handover (second pass)

- NCLR layout settled: `TTLP` chunk at 0x10, then `u32 chunkSize`, `u32 dataOffset`, and the
  colours start at `chunk + 8 + dataOffset` (not `chunk + dataOffset` - that was 8 bytes off).
- With that fix the palette still reads almost entirely black (271 entries, a handful of
  colours). So this NCLR is not the palette the screen map wants, or the map's palette bits
  select one of the later 16-colour blocks. The tiles are 4bpp (1793 of them, 32 bytes each,
  which matches the CHAR chunk size exactly).
- The NSCR header at 0x18 reads 0x0200 and 0x00C0: a 256x192 screen, one map.
- Next run: check whether `title_bg01` has more than one palette block and whether the map's
  palette bits (12-15) are being honoured, and cross-check against the `5bg`/BGDT path
  (`MainMenu/bg_01.lz5bg` is the menu background and already renders) if the NCGR path stays
  wrong.

## Third pass - the backdrop is 3D, and its textures are 4x4 compressed

- There is no 2D title backdrop in the archive worth using: `RPG2D_TI/title_bg01` decodes to a
  debug-looking palette (a handful of pure colours on black), so it is not the screen's art.
- The title screen's backdrop is the 3D scene `RPG3D_TI/title_main01` (3623 vertices, 16 meshes,
  one bone, bbox 34 x 5 x 40 units) with `title_cam01` / `title_main00_cam` as the camera.
- Every texture in that model is **TEXELED (4x4 block compression)**, which is why they all came
  out as an index error before. `tools/tex0.py` now has `decode_4x4`: 4 bytes of 2-bit indices
  per block plus a 16-bit word holding a palette offset (low 14 bits, in colour pairs) and an
  interpolation mode (top 2 bits). Palette naming is `<texture>_pl`, and the palettes decode to
  plausible colours (the road palette is a light blue-grey ramp, 88 entries).
- `tools/render_logo.py` now also has `render_scene`: a pinhole camera (eye, target, fov) with
  perspective-correct interpolation. The scene geometry projects correctly - the road plane and
  the building blocks read as a street seen from a distance.

Still wrong: the textures sample as speckle at render time even though the decoded palettes look
right. Next things to try, in order: (1) the texel index bit order inside a block (row-major vs
the DS's column-major within a 4x4 block), (2) whether the UVs for these meshes are in the same
1/16 texel units as the logo (a factor-of-16 error would look like this), (3) bilinear sampling
before judging.

## Fourth pass - the speckle was the UV scale

The speckle in the scene render was a UV unit mismatch, not the texture decode. These meshes'
texture coordinates are already in 1/16 texel units, and the renderer was dividing by 16 again.
`render_logo.UV_SCALE = 1/16` fixes it: the scene then renders clean - a road plane, the ground
plane and a city skyline of building blocks. With UV_SCALE left at 1 the textures repeat sixteen
times too often and read as noise.

Camera notes: the model spans 34 x 5 x 40 units. Eye (0, 250, 6000) looking at (0, 400, 0) with a
50 degree field gives the skyline; eye (0, 180, 3500) puts the camera inside the buildings. The
ground plane disappears from some angles, so the scene is probably lit and framed for the
title camera animation in `title_cam01`, which has not been read yet.

Next: read `title_cam01.lznsbca` for the original framing, add lighting (the scene currently
renders unlit, which is why it reads flat), then composite the logo and the entry graphics.

## Fifth pass - composed (build 23)

`tools/compose_title.py` builds the screen: the 3D backdrop from
`RPG3D_TI/title_main01` (UV_SCALE 1/16, eye (0,250,6000), target (0,400,0),
fov 50), graded darker and cooler with a vignette, then the logo lockup and its
two ring arcs from `title_logo01_en`.

- Both logo layers are rendered through the same camera into the same canvas, so
  the scale and offset applied to one is applied to the other: the arcs stay
  exactly where the model puts them relative to the logo. Mesh 9 is the arc at
  upper left, mesh 10 the one at lower right.
- The arcs' material (`title_circle_n_m`) has a dummy texture: `tit_circle_new`
  is a single fully transparent teal texel (0,255,192). The colour lives in the
  geometry, so they are drawn flat in that colour.
- The lockup is scaled to 56% of the screen width, centred, its middle at 44% of
  the screen height, which leaves the lower third for the menu entries. The arcs
  run off the left and right edges, as the game's own framing crops them.

Still open: the backdrop is the raw unlit scene render - flat silhouette
buildings with no lighting pass. The menu entries (`title-sub00_en`,
`title_5dsstory_en`, ...) are not decoded or placed yet. Making the composed
screen the app's opening screen needs a route in the server, which is the
compiled OverTheNexus.exe.
