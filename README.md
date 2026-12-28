# Over the Nexus - PC remake

A PC remake of *Yu-Gi-Oh! 5D's World Championship 2011: Over the Nexus*.

This is a remake, not a port: a new engine, and the models are being replaced by
new 3D models built from the game's own designs. The game's own art, scripts, data,
story, names and designs are the base and the reference; this project is assembly,
decode and refinement around them, and nothing on any screen is invented - a name,
a place, a line or a design that is not in the game does not appear in the build.

`handover/characters/` carries the game's own character models, and the contract a
replacement model has to meet, for the work on new character models.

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

## Running it from the repo

The exe is a Windows program. From a Windows machine, in the repo root:

    tar -xf app/data.tar.xz        (once: this is what creates app/data and app/engine)
    OverTheNexus-core.exe --no-browser --port 8787

Then open http://127.0.0.1:8787/index.html. The exe serves `app/public` from the
folder it sits in, reads the two decks in `app/decks/` (human.ydk and ai.ydk) and
writes nothing outside the folder except its log.

On Linux or macOS there is no engine: the exe will not run, and the UI alone
cannot duel. `tools/start.bat` and `tools/diagnose.bat` are the Windows helpers.

## Making the build zip

    tools/make_build.sh 30        # the number is the build
    tools/make_build.sh --check   # only say whether a build could be made here

A clean clone of this repository cannot make the zip on its own, and this is the
whole list of why:

- `OverTheNexus-core.exe`, the duel engine, is built around the ygopro core and its
  source is not in this repository. It has to be supplied.
- `runtime/electron.exe`, the window the game is drawn in, is not in git either;
  `tools/fetch_runtime.sh` downloads it once.
- `OverTheNexus.exe` is built from `tools/launcher` by `tools/build_launcher.sh`.

Everything else a build needs - `OverTheNexus.vbs`, `READ-ME.txt`, `app/data.tar.xz`
- is tracked here. `--check` names whichever of these is missing and stops before
anything is copied.

It copies the exe, the vbs, the icon, `tools/`, `app/` (with `data.tar.xz`
unpacked into `app/data` and `app/engine`) and the README into a staging folder,
stamps the build number into READ-ME.txt, and writes
`OverTheNexus-build<N>.zip` plus its md5 and sha256. Nothing else is added and
nothing is downloaded at build time.

## Where every asset comes from, and what it is licensed as

| asset | where it comes from | licence position |
|---|---|---|
| Card images, `app/assets/cards/` | downloaded once at build time from ygoprodeck, keyed by passcode, 150x219 JPEG q86 | Konami's card art. Third-party site, not ours, not licensed to us. Ships only inside his private build. |
| Card text and stats, `app/data/cards.json` | decoded from his own ROM copy | Konami's data |
| Card scripts, `app/engine/CardScripts/` | the ygopro project's Lua scripts | ygopro is open source; the scripts carry their own notices. Check them before any redistribution. |
| Duel engine, `OverTheNexus-core.exe` | built around the ygopro core, wrapped as a Windows server | the wrapper is ours; the core's licence travels with it |
| Backgrounds and bust art, `app/public/story/`, `story/hd/` | decoded from his ROM copy (the game's own BG and character art) | Konami and NAS. Not licensed to us. |
| Title art and logo, `app/public/title/` | the ROM's own title screen and the `title_logo01_en` model, decoded and re-composed | Konami and NAS |
| Character music, `app/public/themes/` | his own mp3 files, copied byte for byte, never re-encoded | his files, his call |
| Font, `app/public/fonts/BarlowCondensed-Bold.ttf` | Barlow Condensed, bundled with its OFL.txt | SIL Open Font License 1.1, redistribution allowed with the licence file |
| The UI code (`app.js`, `style.css`, the HTML) | written for this project | ours |

The short version: the code and the layout are ours, the font is open, the music
is his, and everything visual is Konami's, taken from his own copy of the game.
That is why this stays a private build for him and is not published.

## Architecture, and where the seam is

The engine and the UI meet at one place: the view JSON the server pushes over
`/api/events`, and the answers the UI posts to `/api/respond`. Nothing else.

- `OverTheNexus-core.exe` owns the rules, the card database and the scripts. It
  holds two deck files and plays them against each other. It never sends a card
  face the player should not see, and it never says who the opponent is.
- `app/public/app.js` is the board client. It knows nothing about the rules: it
  renders the view, and every legal option comes from the pending prompt inside
  that view. A click becomes one of the answers the prompt offers, or nothing.
- The view carries `snapshot` (both sides: life, hand count, deck and extra
  counts, grave, banished, mzone, szone), `pending` (what the engine will accept
  right now), `turnPlayer`, `turn` and `phase`, plus a log.
- `app/public/music.js` and `themes.json` map a character key to a file in
  `themes/`. The key comes from the game's own deck identifiers. The board asks
  for one key, which is the hard-coded opponent.
- `app/public/story.html` and `story.json` are a player for the game's own story
  scenes: 74 chapters, each with a background, a portrait set and lines. The
  speaker is a portrait id, not a name.
- `app/public/deck.html` is the deck editor. It reads the card table from
  `/api/cards`, loads the game's 305 preset decks out of `decks.json`, checks the
  deck rules and writes a .ydk into `app/decks/`.
- `app/public/res.js` sets the stage size and is the only thing that touches
  layout on resize.

The seam is deliberately thin. Anything that needs to know a rule lives in the
engine; anything that needs to know a pixel lives in the browser.

## Current state (Dec 26, 8:45pm)

Honest status, so nobody has to guess:

| Area | State |
| --- | --- |
| Duel screen | Playable. Board, hand, zones, piles, life points, phase button, End Turn, result screen. The prompt line prints the engine's own refusal text when it refuses a move. |
| Duel command path | Sends `{"answer":{...}}` to `/api/respond`; the engine's reply is shown. Untested against the real engine from here - it is a Windows binary. |
| Story | Plays inside the page from `story.json` (74 scenes, 798 lines) as an overlay. |
| Deck editor | Working: 306 presets, save, add. |
| Overworld maps | The pipeline works: apicula converts every map to `.glb`, `tools/map/render_map.py` draws it with the map's own meshes, textures and vertex colours. See `tools/map/README.md`. |
| Map lighting | A directional light plus the game's own vertex colours. Not the game's own light setup yet. |
| Walking, collision, NPCs | Not built. Placement is not in the map model (one node, `world_root`, at 0,0,0) and not in a data table; the compiled script holds it. The walkable area will be derived from the map's own floor geometry and labelled as derived. |
| Native client | Not started. A Go + Win32 hello-world window was proven to cross-compile from Linux (PE32+ GUI, 1.3 MB). |

## Working on this repo

- Work on a branch. Never push straight to `main`.
- One change per commit, and the message says what changed and why.
- `main` is what the build is cut from; a broken `main` breaks the build.
- Story translation lives in `translations/` and is deliberately isolated: one
  file per scene plus `translations/index.json`. A translator only ever touches
  those files, and `tools/check_translations.py` verifies them. See
  `translations/README.md`.
