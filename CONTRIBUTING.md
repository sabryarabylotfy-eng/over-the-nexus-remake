# Working on this repo

## Branches

Work on a branch, never on `main`:

```
git checkout -b map/lighting
# ... work ...
git push -u origin map/lighting
```

`main` is what the build is cut from. A broken `main` means a broken build for
everyone, so `main` only takes merges that build.

## What is safe to touch in parallel

| Area | Files | Who |
| --- | --- | --- |
| Story translation | `translations/**`, `tools/check_translations.py` | a translator, alone |
| Map pipeline | `tools/map/**` | map work |
| Duel screen | `app/public/app.js`, `style.css`, `index.html` | duel work |
| Build | `tools/make_build.sh`, `READ-ME.txt` | whoever cuts a build |

The translation tree is deliberately one file per scene plus one index, so a
translator never edits a file that any other work touches.

## Rules this project does not bend

- The art, the meshes, the models and the text are the game's own. Nothing is
  redrawn, invented or replaced to look better. Quality comes from how they are
  rendered, never from new art.
- Nothing is fetched at runtime. The build runs offline.
- A name that is not in the game does not appear on any screen.
- If something is derived rather than original (for example a walkable area taken
  from the map's own floor mesh), it is labelled as derived in the code and in
  the README.

## Before you push

```
python3 tools/check_translations.py     # if you touched translations
sh tools/make_build.sh 99               # if you touched the app; delete the zip after
```
