# Map pipeline

The overworld maps are 3D models in `Data_arc_pac/RPG3D_MAP.pac` (460 `.lznsbmd`
files, 402 distinct maps plus their sub-parts: `_sea`, `_door`, `_obsta`,
`_gate_xx`). This folder turns them into something the client can draw.

## The decoder question, settled

We have two paths and only one of them is correct.

- `convert_maps.sh` + apicula. **This is the path in use.** apicula
  (https://github.com/scurest/apicula) is the standard Nitro model converter. It
  writes a `.glb` per map plus the map's own PNG textures, and `render_map.py`
  draws that with the map's own meshes, textures and vertex colours.
- `render_map_own_decoder.py`. Our own NSBMD reader. **It is wrong and it is kept
  only as a record.** Its vertices match apicula's (3,398 for bad01) but its
  primitive assembly does not: material0 holds 12 polygons in apicula's export
  while our reader produces 146 triangles from the same file, and the result is
  stray triangles across the map. Do not build on it; fix it against apicula's
  index lists if you want that path back.

## Building the maps

apicula is a Rust program and is not vendored here. Build it once:

```
git clone --depth 1 https://github.com/scurest/apicula.git
cd apicula && cargo build --release        # needs a Rust toolchain
```

Then convert every map from an extracted ROM tree:

```
tools/map/convert_maps.sh                  # reads /tmp/romex, writes tools/map/out
```

Output: one `.glb` (about 130 KB) and its textures per map. 460 files, about
15 MB of `.glb` plus the shared texture set.

## Drawing one

```
python3 tools/map/render_map.py tools/map/out/bad01.glb /tmp/bad01.png 2
```

The third argument is the supersampling factor. The renderer does bilinear
texture sampling, uses the model's own vertex colours as its lighting, and casts
a shadow map from one directional light.

## What is not done

- The lighting is a directional light plus the game's vertex colours, not the
  game's own light setup. Close, not identical.
- Nothing is placed on a map yet: no player, no NPC, no walking. Placement is
  not in the map model (every map has exactly one node, `world_root`, at 0,0,0)
  and not in a data table; it is inside the compiled script, so the walkable area
  will be derived from the map's own floor geometry and labelled as derived.
