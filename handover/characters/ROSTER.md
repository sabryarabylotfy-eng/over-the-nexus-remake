# Character model roster

Every character model the game ships, by the ROM's own file name, in `RPG3D`
(`.lznsbmd`, LZ-compressed). This is the list to work down.

Two things to know before using it:

- **The names come from the game, not from us.** The game keeps its own character
  names in `RPG_SCRIPT_MES_TXT/system_txt_e.bin` (its name table) and speaks them in
  its dialogue files. The list of names is at the bottom, with where each one was
  found.
- **A name cannot be tied to a model file from the readable data.** The scripts
  that place a character on a map are compiled x86 (`RPG_SCRIPT_J/*.lzws`); nothing
  in them survives as readable text, so "this file is Kalin" is not something this
  project can prove. The roster therefore lists the files the game has, and the
  names the game uses, and does not invent a pairing between them.

## Counts
| group | models | what it is |
|---|---|---|
| the player character | 4 | `player01_*` - the protagonist's own body, head, face and disc |
| characters with their own faces | 4 | `npcNN_*` split into body, head and face like the player, so each has a face of its own |
| single-mesh characters | 101 | `npcNNN` - one mesh each, the town and story cast that share a face build |
| Duel Runner riders | 16 | `dwNN_npcMMM` - the rider models that sit on the bikes |
| player-character parts | 90 | `pc[mf][bfh]NN` - the build-your-own-character body, face and head sets |
| not characters | 109 | cards, arrows, cameras, shadows and effects that live in the same folder |

Total in `RPG3D`: **324** `.lznsbmd` files.

## 1. The player character (4 files)

  player01_body  player01_disc  player01_face  player01_head

The protagonist's model is the only one the game splits into body, head, face
and disc with a named root. The game's own text calls the player `\Na0001`, a
placeholder, and the protagonist of this game is Yusei, whose name the game itself
uses in its dialogue (25 map text files). This is the model in `originals/yusei/`.

## 2. Characters with their own faces (4 files)

  npc02_body  npc02_disc  npc02_face  npc02_head

One character besides the player is built the same way, in parts, so it has a
face of its own rather than a shared town face.

## 3. Single-mesh characters (101 files)

  npc02  npc07  npc08  npc09  npc10  npc103
  npc104  npc105  npc107  npc108  npc110  npc111
  npc120  npc123  npc124  npc125  npc128  npc129
  npc132  npc134  npc138  npc143  npc144  npc148
  npc15  npc16  npc17  npc18  npc19  npc20
  npc201  npc202  npc203  npc204  npc205  npc206
  npc207  npc208  npc209  npc21  npc210  npc211
  npc212  npc213  npc214  npc215  npc216  npc217
  npc218  npc219  npc22  npc220  npc221  npc222
  npc223  npc224  npc225  npc226  npc227  npc23
  npc231  npc232  npc233  npc234  npc235  npc236
  npc237  npc238  npc239  npc24  npc240  npc241
  npc242  npc245  npc246  npc247  npc248  npc249
  npc25  npc250  npc26  npc27  npc28  npc29
  npc30  npc31  npc32  npc33  npc34  npc40
  npc41  npc43  npc46  npc47  npc56  npc57
  npc58  npc62  npc67  npc68  npc69

The story cast and the town cast are both in here, one mesh each. Which is which
is not readable from the files: every one of them carries a body texture, a head
texture and a face texture, and nothing in the name says who they are. The four on
the first map (`npc07`, `npc17`, `npc22`, `npc24`) are from this group.

## 4. Duel Runner riders (16 files)

  dw03_npc08  dw03_npc18  dw04_npc15  dw05_npc16  dw06_npc00  dw06_npc21
  dw11_npc129  dw13_npc208  dw14_npc209  dw15_npc210  dw17_npc213  dw18_npc214
  dw23_npc204  dw24_npc203  dw25_npc202  dw27_npc247

## 5. Player-character parts (90 files)

`pc` + `m`/`f` (male/female) + `b`/`f`/`h` (body/face/head) + a number, fifteen
of each, which is the game's own build-your-character set:

```
pcmb  pcmb01 pcmb02 pcmb03 pcmb04 pcmb05 pcmb06 pcmb07 pcmb08 pcmb09 pcmb10 pcmb11 pcmb12 pcmb13 pcmb14 pcmb15
pcmf  pcmf01 pcmf02 pcmf03 pcmf04 pcmf05 pcmf06 pcmf07 pcmf08 pcmf09 pcmf10 pcmf11 pcmf12 pcmf13 pcmf14 pcmf15
pcmh  pcmh01 pcmh02 pcmh03 pcmh04 pcmh05 pcmh06 pcmh07 pcmh08 pcmh09 pcmh10 pcmh11 pcmh12 pcmh13 pcmh14 pcmh15
pcfb  pcfb01 pcfb02 pcfb03 pcfb04 pcfb05 pcfb06 pcfb07 pcfb08 pcfb09 pcfb10 pcfb11 pcfb12 pcfb13 pcfb14 pcfb15
pcff  pcff01 pcff02 pcff03 pcff04 pcff05 pcff06 pcff07 pcff08 pcff09 pcff10 pcff11 pcff12 pcff13 pcff14 pcff15
pcfh  pcfh01 pcfh02 pcfh03 pcfh04 pcfh05 pcfh06 pcfh07 pcfh08 pcfh09 pcfh10 pcfh11 pcfh12 pcfh13 pcfh14 pcfh15
```

## The game's own names

Its name table, `system_txt_e.bin`, entries 0 to 24:

```
\Na0001, Lenny, Trudge, Bolt, Chief, Hunter, Greiger, Kuroe, Hakamada, Lug, Larry, Blister, Owner, Randsborg, Hayakawa, Reimi, Kyono, Kazuhiro, Seria, Figaro, Rossi, Narumi, Globe, Masaki, MC
```

Entry 0 is the placeholder the dialogue uses for the player. The rest are the
characters this game names in its own text. Names also appear directly in the map
dialogue files: Yusei in 25 of them, Toru in 30, Nico in 23, Jack in 23, West in 21,
Kalin in 19, Crow in 18, Akiza in 9.

What this roster will not do is say which file is which person. If that matters
before the other developer starts, the honest way to settle it is to open the game
on a map, look at a character, and note the model the map loads - which needs the
game running, not the data.
