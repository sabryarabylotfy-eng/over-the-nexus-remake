# Deck editor - data and decode notes

## The game's own decks

`Data_arc_pac/deck` holds 305 `.ydc` files: the decks every opponent and story duel uses, plus
`default_jf.ydc`. Format, confirmed against the decompilation's own description and against the
files:

- 8-byte header (the loader ignores it),
- then three lists, each a `u16` count followed by that many `u16` card ids,
- the three lists are main, extra and side, in that order.

A card id in a `.ydc` is a CID, not a card number. Two tables in `bin2.pac` convert it:

- `card_intid.bin`: `u16` per CID at index `cid - 0xD48`; bits 0-13 are the internal id.
- `card_pass.bin`: `u32` card number per internal id.

Every one of the 305 decks converts with no gaps: all card numbers resolve in the engine's own
card database (`app/engine/cards.cdb`). `app/public/decks.json` is the result: 305 decks, each
main/extra/side as card numbers, 140 KB.

The deck names are the file stems (`rpg001_0_syoki`). The game itself does not store a display
name for these - the player types their own - so nothing on screen invents one.

## The editor

`app/public/deck.html`, `deck.css`, `deck.js`, reachable from the board's `EDIT DECK` link and
from `/deck.html`.

- Card pool from `/api/cards` (the same table the duel uses), search by name, filters for
  monster/spell/trap and extra-deck cards.
- Main 40-60, extra 0-15, side 0-15, three copies across all three lists.
- Load any of the game's 305 decks (`/deck.html?deck=rpg001_0_syoki` or the dropdown), import a
  `.ydk`, export a `.ydk` in the format `app/decks/human.ydk` already uses.
- The deck under construction is kept in `localStorage` between visits.

Verified in headless Chrome against a stub server: pool renders all 4058 cards, a game deck loads
as 40/4/15 and the legality line reports it legal, and the engine's own `human.ydk` imports as
40 main / 6 extra / 0 side.

## Not done yet

- Saving straight into `app/decks/human.ydk` needs a write endpoint in the launcher; today the
  editor downloads the file and the player drops it in `app/decks`. Worth adding to the server.
- The preset decks are labelled by their file stem; mapping each to the game's own character
  name needs the deck filename index (`bin/deck_filename.bin`) plus the character table.
