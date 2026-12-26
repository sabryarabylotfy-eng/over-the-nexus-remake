Board backgrounds

Drop art here and the board uses it. Nothing else to change, no rebuild: the
board asks this folder what is there every time it starts.

Name the file after the character key from themes.json, in one of these forms:

    <key>.webm     a short looping clip (VP9 webm, or mp4 as .mp4)
    <key>.png      a still picture
    <key>.jpg      a still picture
    <key>.webp     a still picture
    default.<ext>  what every key without art of its own gets

Keys and their aliases are the ones the music already uses, so jack.webm,
jack_atlas.webm and jack.png are the same character, and aki.webm works for
akiza. The music list is ../themes.json.

Size: 16:9. 1920x1080 is what the board is built for; 2560x1440 is welcome.
The picture is cropped to fill the window, so keep what matters in the middle.

A clip: keep it short (5-15 seconds), looping seamlessly, no audio track. It is
played muted and paused when the game is not in front.

Choosing one by hand: add ?bg=<key> to the address once (the choice is
remembered), or ?bg=off to go back to the plain board.

If there is no file for a key and no default, the board keeps exactly the look it
has now.
