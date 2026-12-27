# Changelog

One entry per build, newest first. Each line is a change, not a task.

## Build 36
- Four townsfolk were saying the font's own width probe, "ABCDEFGHIJKLMNOPQRSTUVWXYZ1234567890", and four more were saying a run of digits. Both are probe strings the game keeps at the end of its text block to measure glyph widths, and the message extractor was reading them as dialogue. The extractor now rejects them, and the eight maps that carried one no longer have a person standing there with nothing to say.
- Pressing space or clicking while the story file was still loading threw "Cannot read properties of null (reading 'chapters')" and the story stopped. The overlay now waits for its own data before it reads it, and the same guard covers the whole story path.

## Build 35
- The world is whole: all 68 maps are built from the game's own geometry and textures, up from one.
- Every person in that world stands on the game's own character model, posed by the same batch that poses the protagonist, so the townsfolk and the player stand the same way.
- The protagonist is drawn from that same batch. The file he was drawn from before held his elbows 4.9 units out from his body where the game holds them at 2.5, which is why his arms read wrong next to everyone else.
- Walking into a chapter and back out of it works: a map leads into its story scene and the scene returns to the map, and a save resumes the chapter it was left in.
- The story only puts the player into the world where the world exists. Thirteen of the scenes are background and text with no map mesh, and they now play without pretending to be a place.
- Opening spots are chosen by measurement rather than by walking out from the middle: crt01 and std04 were opening in empty corners, pit01 on its own wall, and man01 needed a camera that fits its own size.
- The board's rail stops above the phase button instead of running under it, and gives 46px back to the field when the stage is short.
- The 74 invented chapter titles are gone. The game's own list of 163 scene names is in the repository and the chapters show their number until a name can be established from the game, because a wrong name is worse than a number.
- The build refuses to finish if the character meshes are missing, so no build can ship a world drawn with flat pictures.

## Build 34
- Clicking a card in your hand always opens the command menu now, even when only one move is legal. It used to play the card straight away in that case, so a click meant to look at the options summoned the monster or activated the spell instead.
- The board writes a log next to the exe: what the engine answered, how many cards its card table held, when the duel stream dropped, and any error in the page itself. A duel that breaks now leaves a file to read instead of a description to ask for.
- The board says so on screen when the engine's card table or its duel state could not be read, instead of leaving an empty or frozen board.

## Build 33
- The game opens in its own window. OverTheNexus.exe starts the server and the deck writer itself, then shows the game with no browser involved: no address bar, no tabs, no menu. Closing the window stops both processes, so there is one thing to start and one thing to close.
- The window is drawn by Chromium carried inside the game in `runtime/`. Nothing has to be installed on the machine, no runtime is downloaded, and the game makes no network request at runtime: every path it opens is inside its own folder.
- OverTheNexus.vbs still works and is now the fallback as well: if the carried renderer is missing or will not start, the launcher opens the game in Microsoft Edge app mode, and failing that in the default browser.
- A monster in defence lies on its side, keyed off the engine's own position byte, and keeps the card's 110:154 shape inside its zone instead of stretching. Spell and trap cards stay upright, and the SET badge no longer turns with the card.
- Board backgrounds: a still or a short looping clip behind the board, chosen by the same character key the music uses, with `default.<ext>` for keys without art and `?bg=<key>` to choose one by hand. A build with no art in `themes/bg/` looks exactly as it did before.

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
