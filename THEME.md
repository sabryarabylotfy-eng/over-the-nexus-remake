# The board's theme, and what is not the theme

One file is the board's appearance. Everything else on the board is logic and must
not be changed to change how it looks.

## Theme - free to change

| file | what it is |
|---|---|
| `app/public/board-theme.css` | the board's entire appearance: colours, sizes, spacing, fonts, borders, shadows, backgrounds, the title screen's layout and its two hit areas, the zones, the phase button, the result screen, the story overlay, the hand, the piles, the inspector, the log |

Replace it, restyle it, rewrite it. Nothing in it decides what the board does. The
duel looks the same however it is written.

## Logic - not the theme

| file | what it is |
|---|---|
| `app/public/index.html` | the structure: which elements exist, in what order, with what ids and data attributes. Restyling must not need a change here; if it does, the theme is missing a hook and that is worth saying rather than editing this file. |
| `app/public/app.js` | everything the board does: the duel state, clicks, the prompt and its answers, the engine calls, the phase button, the result, the story, the title screen's behaviour |
| `app/public/res.js` | the resolution setting and the panel behind the gear |
| `app/public/music.js` | the character themes |
| `app/public/story.json` | the story's own lines and art references |
| `app/public/res.js`, `app.js` | the small amount of positioning they do at runtime (a menu placed where it was clicked, a life-point bar's width, an animation delay) is behaviour, not appearance |

## Neighbouring screens

Each screen already keeps its own stylesheet, and the same split holds:

| file | screen |
|---|---|
| `app/public/map.css` | the map |
| `app/public/deck.css` | the older deck page |
| `app/public/story.css` | the story page, when opened on its own |
| `app/public/deckeditor/style.css` | the deck editor, already the other developer's |

## How this was checked

The split was made without touching a rule: the stylesheet was renamed, its
content moved whole, and the two title-screen hit areas that had been inline on
their buttons became rules carrying the same numbers. The board at 1024x768 was
captured before and after and the two images are byte-identical, so nothing about
the look changed - only where it lives.
