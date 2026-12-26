# Character handover: what a replacement model has to be

This is the package for building new character models for the Over the Nexus remake.
It carries the game's own models as the reference, and the contract our renderer
holds a model to, so a replacement drops in without anyone reading our code.

## What this project is

A remake, not a port. New engine, new models, the game's own story, names and
designs. Nothing on any screen is invented: a name, a place, a line or a design
that is not in the game does not appear in the build.

That makes the models in `originals/` the **reference**, not the target. They are
the DS models, decoded from the ROM exactly as the game holds them. A replacement
should be a better 3D model of the same character, built from the same design:
same silhouette, same clothes, same colours, same face. The originals are here so
nothing has to be guessed at, especially the faces.

## What the current build does, so you know what you are replacing

The characters on the map today are the DS models, and they are drawn as **one
camera-facing sprite each**: the model is rendered once, from the front, and that
picture is turned to face the camera every frame. There is no turning as a
character walks, no animation, and no shadow under him. That is the thing this
handover exists to replace.

## The files here

```
originals/
  yusei/            player01_body, player01_head, player01_face
  npc07/ npc17/ npc22/ npc24/     the four townsfolk on the first map
```

Each folder holds, per part:

- `<part>.lznsbmd` - the file exactly as it sits in the ROM, LZ-compressed.
- `<part>.nsbmd` - the same file decompressed, which is what the converters read.
- `<part>/` - that part converted by apicula: a `.glb`, its `.dae`, and its textures
  at native size (`npc01_b_cmp4.png` is the body, `_h_` the head, `_f_` the face).

Yusei is not one mesh in the game. The body, the head and the face are three
models the game joins at the skeleton's neck joint; `example/` shows that join.

## The contract

### Format

glTF 2.0 binary (`.glb`), one model per character, or the same three-part split
the game uses if you are rebuilding from its own head and face. apicula's output
is the reference implementation; anything that produces a valid `.glb` is fine.

### Units and scale

The map's world units, unchanged. Measured from the game's own models:

| | height (units) | notes |
|---|---|---|
| full standing character | **14.3 to 14.9** | feet at y = 0.04, head top at 14.3-14.9 |
| Yusei's body alone | 11.57 | shoulders/neck top at 11.61 |
| Yusei's head | 3.85 | own origin at the neck |
| Yusei's face | 1.82 | own origin at the neck |

A replacement is expected at the same height, within a few percent: a character
taller than 15.5 or shorter than 13.5 will read as wrong next to the map's own
doors and walls.

### Axes and origin

- **Y up**, right-handed, as glTF specifies and as the map's own geometry uses.
- **Origin between the feet, on the ground**: y = 0 is the floor the character
  stands on. A model whose origin is at its centre will float or sink.
- **Facing +Z at rest**, so it looks at the camera in the default view. The camera
  sits at +Z looking towards -Z.

### The skeleton

A replacement that is meant to be animated must keep the game's own joint names,
because the game's animation files drive them by name:

```
root  hip  spine  neck  neck_spine
armL1  armL2  handL  sys_hand_L  sys_disc_L
armR1  armR2  handR  sys_hand_R  sys_disc_R
legL1  legL2  footL  footL_ro
legR1  legR2  footR  footR_ro
sys_f  sys_h  sys_b
```

Joint positions in the game's own rest pose, from `player01_body` (units):

```
root    y +6.937   hip  y +0.428, z +0.079   spine y +0.921, z +0.1
neck    y +2.895, z -0.659 (from spine)      -> neck sits at y = 11.18
armL1   x +1.456, y +1.901 (from spine)      armR1 mirrored
legL1   x +0.78,  y -0.59  (from hip)        legR1 mirrored
```

The head's own joint is `npc02_h` and the face's is `npc02_f` in the game's files;
their origin is the neck joint, which is why the three parts can be joined by
placing the head and the face at the neck's world position.

### Textures

- One texture per part, bound by UV, in glTF's convention (0,0 top-left of the
  image).
- Native size, no resampling: the body's is `npc01_b_cmp4.png`, the head's
  `npc01_h_cmp4.png`, the face's `npc01_f_cmp4.png`.
- Cut-outs use the alpha channel with a mask threshold of 0.5; a texture that
  needs transparency must carry real alpha.
- A replacement's textures can be any size you like - that is the point of new
  models - but the face must be recognisably the same face.

### How the build uses a model today

The page renders each character to a PNG sprite from the front and draws that as a
camera-facing quad, 13 world units tall on screen, with the figure occupying
roughly 85% of the quad. There is no shadow and no turning. When a real 3D model
replaces it, that sprite path is what goes away.

## The example

`example/` is one character put through the same path the build uses:

- `npc07.png` - the sprite the build draws for npc07 today.
- `yusei.png` - Yusei assembled from his three parts at the neck joint.
- `COMMAND.txt` - the exact commands that produced both, from the ROM file to the
  PNG, so you can prove your own model drops in before doing the other five.

## Checking a replacement

`check_model.py` measures a `.glb` against the contract:

```
python3 check_model.py your-model.glb
```

It reports height, where the feet are, the origin, the joint names it found and
the textures it binds. It does not judge how it looks - that is a person's job -
but it catches the things that would make a model float, sink, or arrive sideways.
