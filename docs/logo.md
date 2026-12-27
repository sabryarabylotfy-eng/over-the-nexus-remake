# Title logo (title_logo01_en) - decode notes

Source: ROM `Data_arc_pac/RPG3D_TI/title_logo01_en.lznsbmd` (the user's own copy).
The file is LZ11, decompresses to a BMD0 container holding MDL0 (model) + TEX0 (textures).

## What the file holds

- model `title_logo01_EN`: 2737 vertices, 16 meshes, 15 materials, 18 bone matrices.
- 7 textures in the embedded TEX0, all the game's own:
  - `tit_disc` 128x128 - the gold disc that sits behind the wordmark
  - `tit_logo01_E` 128x64 - "YU-GI-OH! 5D's"
  - `tit_logo02_E` 256x128 - "WORLD CHAMPIONSHIP 2011"
  - `tit_logo03_E` 256x32 - "OVER THE NEXUS" with its wing ribbons
  - `tit_shinL` 32x8, `tit_shinS` 32x32 - shine masks (animation)
  - `tit_circle_new` 8x8 - blank (all index 0); used by the two decorative rings

## Decode facts that were not in the earlier notes

1. NSBTX texture data is stored **linear, row-major** (not in 8x8 tiles). Reading it
   tiled scrambles the art into noise.
2. Palettes are **256 colours (512 bytes)** each. The palette dict offsets differ by
   496 bytes, so neighbouring palettes overlap by 8 colours; sizing a palette from
   the offset delta truncates it and loses the gold ramp (the disc renders white).
3. Texture sizes and offsets are consistent: 16 + 16384 + 8192 + 32768 + 8192 + 256
   + 1024 = 66832 = the TEX0 texture-data length, so the layout is confirmed.

## Render

`tools/render_logo.py` walks the model's own render-command list (bind material /
draw mesh / bone matrices / up- and down-scale), transforms the display-list
vertices with the game's bone matrices, and samples the game's textures.

Mesh -> material -> texture comes from the file itself (render list + material and
texture name lists), not from a guess:

| mesh | material | texture |
|------|----------|---------|
| 11 | title_disc_m | tit_disc |
| 12 | title_logo01_E_m | tit_logo01_E |
| 13 | title_logo02_E_m | tit_logo02_E |
| 14 | title_logo03_E_m | tit_logo03_E |
| 0-8 | title_shineS01..09m | tit_shinS |
| 9,10 | title_circle_n_m | tit_circle_new (blank) |
| 15 | title_shineL_m | tit_shinL |

`model.up_scale` = 2.0 and `model.down_scale` = 0.5 bracket every draw, so each
mesh is drawn at twice its stored size; the bone translations stay in the 1/4096
units the file uses.

## Still open

- The two ring meshes (9, 10) are drawn from a blank 8x8 texture; their colour comes
  from the material fields and is not settled yet. They look like title-animation
  effects, not part of the static lockup.
- `title_logo01.lznsbca` (camera) and the shine animation `title_logo01.lznsbca`
  have not been read yet; the shine band (mesh 15) is animated and is left out of
  the still.

## 3D re-render (build 23)
Renderer: `/workspace/ygopro/remake/tools/render_logo3d.py` (same model, same
textures, nothing added). The model is `RPG3D_TI/title_logo01_en.lznsbmd`.

Elements, by mesh index in the model:
  9,10   two ring arcs (744 tris each, 8x8 tit_circle_new texture) - decoration
         that sits outside the lockup; not used in the logo image
  11     the gold disc (128x128 tit_disc)
  12     5D's mark with Yu-Gi-Oh! (128x64 tit_logo01_E)
  13     WORLD CHAMPIONSHIP 2011 (256x128 tit_logo02_E)
  14     OVER THE NEXUS with wings (256x32 tit_logo03_E)
  15     one large flare (32x8 tit_shinL)
  0-8    nine sparkles (32x32 tit_shinS)

What changed from the flat render:
- Each element is extruded from its own alpha mask (18 steps), with a dark side
  that fades with depth and a lit rim where the key light catches the upper-left
  silhouette. Key light from upper-left, fill from lower-right, specular band
  across each face.
- Ambient occlusion where a block sits over the disc.
- The disc's material carries a white diffuse and an empty texture name, so the
  flat render showed its pale outer band as white. It is now graded with the
  gold that is already in its own texture (tint 1.00/0.68/0.18 at mix 0.62).
- Lockup spacing: gaps are measured on each block's *visible* alpha bounds, not
  its mesh bounds. 5D's mark sits 0.55 units above the disc, OVER THE NEXUS 0.60
  below 2011. Block scales are untouched. Lockup height 32.3 -> 16.8 units.

Known limit: the lettering is the game's own 128x64 / 256x128 / 256x32 art, so
at 2000 px wide it is chunky. Anything sharper would be upscaled art, i.e.
invented detail.
