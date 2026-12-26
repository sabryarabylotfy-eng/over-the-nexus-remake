# Changelog

One entry per build, newest first. Each line is a change, not a task.

## Build 32
- The game opens on Crash Town, South Gate (crs01), the map a new game writes into the save. It is drawn from the map's own geometry and textures through apicula, with 4x upscaled textures, 2x supersampling and a shadow map.
- Walking on that map with the arrow keys or WASD, with collision taken from the map's own floor geometry. The screen says in words that the walkable area is derived, not from the game's scripts.
- The player is one of the game's own character models, drawn where he stands.
- Textures: the game's own textures upscaled 4x with a Lanczos filter. Nothing redrawn.

## Build 31
- Battle Phase: the phase button advances to Main Phase 2 when the engine offers it, instead of ending the turn and skipping that phase.
- Duel over: the phase button says the duel is over and how to start another, instead of claiming the engine has not asked for a move.

## Build 30
- Title is the game's own frame again: title-rest.png drawn at 1024x768, whole multiples only, nearest neighbour, letterboxed beyond that. The Wi-Fi row and the copyright lines are the frame's own.
- NEW GAME now opens the story inside the game page instead of navigating to a second HTML file, which is what failed to load on his machine.
- Every move prints what the engine answered: taken, or the engine's own refusal text. It used to be thrown away, so a refused move looked like a dead button.
- The prompt is no longer discarded when the engine's player field is not what we assumed; that one check could silence the whole command path.
- End Turn and the phase button always do something: send the move, or say what the engine is waiting for.
- The i button reopens the card inspector instead of doing nothing.

## Build 29
- All 13 character tracks in `app/public/themes/` under their keys, copied byte for byte.
- Removed `ramon.mp3`, which was his Dark Signers track sitting on an NPC's key.
- Corner buttons: one circle each. The older resolution button that drew a second shape under the gear is gone.
- Hand centred on the board's play column, 6px of air under the board.
- Field zone card always face up, and no SET chip on it.
- Side boxes per player: field above extra on our left, grave above deck on our right, and the far player is that rotated 180 degrees.
- Two panels instead of one mat, 10px seam, no divider.
- README, KNOWN-LIMITS and CHANGELOG added.

## Build 28
- Side boxes corrected: the opponent's side had been a copy of ours.
- Two-panel split.
- Hand and field-card fixes.

## Build 27
- Card art: all 4058 images bundled, 150x219 q86.
- Offline audit: nothing leaves the machine at runtime.
- Title screen no longer lets the board bleed through.
- One phase button in place of the eight-step rail; it sends the only two phase answers the engine offers.

## Build 26
- Story mode and deck editor screens added.
- Title screen rebuilt on the ROM's own title art.

## Build 25
- Icon patched into the exe; no-icon fallback kept.

## Build 24
- First build with the real card table and the engine wrapper.
