# Over the Nexus - PC remake

A PC rebuild of *Yu-Gi-Oh! 5D's World Championship 2011: Over the Nexus*.
The original game's own art, scripts and data are the base; this project is
assembly, decode and refinement around them.

## What runs what

```
OverTheNexus-core.exe     the game. A self-contained Windows (PE32+) server.
                          It serves the web UI and owns the duel engine.
app/public/               the UI it serves
  index.html              duel board and title screen
  app.js                  board rendering, hand/zone clicks, prompt handling
  style.css               layout
  title/                  title screen art decoded from the ROM
  story.html, story.js    story mode, one script line at a time
  story.json              the script: chapter, line, portrait id, background
  story/                  116 backgrounds and portraits (1x PNG)
  story/hd/               the same art at 4x as WebP
  deck.html, deck.js      deck editor
  decks.json              deck presets
  themes.json, music.js   character themes
  themes/                 one mp3 per character
  dw_*/, dwheel*/         3D D-Wheel scenes (model.json + scene.js)
app/assets/cards/         4058 card images, 150x219 JPEG, keyed by passcode
app/data.tar.xz           engine data, unpacked on first run if missing
  app/data/cards.json     4058 cards: name, text, type, atk, def, level
  app/engine/cards.cdb    the card database the engine reads
  app/engine/CardScripts/ per-card Lua scripts
```

The exe serves `app/public` from disk and exposes `/api/cards`,
`/api/events` (server-sent events), `/api/respond` and `/api/restart`.
There is no network access at runtime: every asset is a local file.

## How the assets are built from the ROM

Nothing is redrawn. Every element comes from the user's own copy of the game.

1. **Unpack.** `ygopro/remake/tools/pac.py` extracts the ROM's `.pac`
   archives (the game's own containers) to a working tree.
2. **Sprites and tiles.** `render_cells.py` decodes NCER/NCGR/NCLR sprite
   cells; `render_scr.py` decodes NSCR screens; `nanr.py` decodes NANR
   animations. Sprite positions are not in the sprite data for the title
   screen - they live in ARM9 code - so title layout is measured from a frame
   of the original screen.
3. **3D.** `render_logo3d.py` renders the game's own NSBMD models
   (`title_logo01_en`, `title_main01`) at high resolution.
4. **Story.** `story.json` is generated from the RPG script tables: each line
   is a script display call with a portrait id and a message id, resolved
   against the ROM's message table. Speaker names are not invented - the game
   does not print them, so neither does the build.
5. **Card art.** Fetched once at build time from ygoprodeck by the passcode
   listed in `app/data/cards.json`, downscaled to 150x219 and stored in
   `app/assets/cards/`. The build needs no network after that.
6. **Music.** The user's own audio files, stored byte-identical, never
   re-encoded.

## Rules this project follows

- The game's own art and data are the base. Nothing is redrawn in a new style.
- Nothing on any screen carries a name that is not in the game.
- Quality over file size.
- Every deviation from the original is tracked, not hidden.

## Running it

Run `OverTheNexus-core.exe`. It opens the game in a window; the first run
unpacks `app/data.tar.xz` if the engine data is not already on disk.
