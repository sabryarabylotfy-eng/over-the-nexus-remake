# Story translation files

One file per scene, one `ar` field per line. Nothing else is edited here, so a
translator can work without touching the app, the maps or the engine.

## Layout

| Path | What it is |
| --- | --- |
| `translations/index.json` | the scene list: id, order, title, file, line count. 74 scenes, 798 lines. |
| `translations/ar/<scene>.json` | one scene, one file, named after the scene id from the game (`bad01.json`, `s_0010.json`). |
| `tools/check_translations.py` | checks every line has an `ar` value, ids match, nothing else changed. |

## One scene file

```json
{
  "scene": "bad01",
  "order": 2,
  "title": "The Boost Output Program",
  "background": "/story/hd/bg73.webp",
  "lines": [
    { "id": "bad01-001", "speaker": 202, "en": "Did you forget something, Misaki?", "ar": "" }
  ]
}
```

Rules:
- Fill only `ar`. Never change `id`, `speaker`, `en`, the order of `lines`, or the file name.
- One `ar` string per `en` string. Keep `\n` inside a line if the English has one.
- UTF-8, no BOM, no HTML, no escape sequences other than JSON's own.
- A line that should stay in English keeps an empty `ar`.
- Do not touch `app/public/story.json`: it is generated from the ROM, and the
  translator's work lives beside it, not inside it.

## Checking your work

```
python3 tools/check_translations.py
```

It prints the counts per scene and exits non-zero if any `id` is missing, any file
has a line added or removed, or any `en` text differs from the source.
