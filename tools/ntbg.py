"""Decode a Nitro NTBG background (the game's .5bg / .lz5bg files) to a PNG.

The format, as measured on duel2d/card_frame128_back.lz5bg:

  0x00  'NTBG'
  0x04  u16 byte order (0xFFFE), u16 version
  0x08  u32 file size
  0x0C  u16 header size (16), u16 section count

  sections, each magic(4) + u32 size:
    'PALT'  palette: u16 colour count, u16 pad, then count RGB555 entries
    other   graphics: the magic word is not text. After it:
              u32 map size in bytes          (the tile map that follows)
              ... file-specific header fields (see below) ...
              u32 tile data size
            then the tile map (u16 per entry: index | flip bits | palette bank)
            then the tiles (8x8, 4bpp = 32 bytes or 8bpp = 64 bytes)

  The graphics header is not the same length in every file, so the map and
  tile offsets are found by requiring header + map size + tile size to land
  exactly on the file size, which is unambiguous for these files.

card_frame128_back: graphics header 20 bytes, map 408 bytes (17 x 12 u16
entries), tiles 12288 bytes = 192 tiles of 64 bytes -> 8bpp, so the image is
12 x 17 tiles = 96 x 136 pixels with the file's own 256-entry palette.

Usage: python3 tools/ntbg.py <file.5bg|file.lz5bg> <out.png> [cols rows]
"""
import struct
import sys

from PIL import Image


def unlz(data):
    """LZ10 (header 0x10) and LZ11 (header 0x11), 3-byte size, as the game writes them."""
    if len(data) < 4 or data[0] not in (0x10, 0x11):
        return data
    lz11 = data[0] == 0x11
    size = int.from_bytes(data[1:4], "little")
    out = bytearray()
    pos = 4
    while len(out) < size:
        flags = data[pos]
        pos += 1
        for bit in range(7, -1, -1):
            if len(out) == size:
                break
            if not flags & (1 << bit):
                out.append(data[pos])
                pos += 1
                continue
            high = data[pos] >> 4
            if not lz11:
                length = high + 3
            elif high >= 2:
                length = high + 1
            elif high == 0:
                length = 17 + (data[pos] << 4) + (data[pos + 1] >> 4)
                pos += 1
            else:
                length = 273 + ((data[pos] & 15) << 12) + (data[pos + 1] << 4) + (data[pos + 2] >> 4)
                pos += 2
            distance = 1 + ((data[pos] & 15) << 8) + data[pos + 1]
            pos += 2
            start = len(out) - distance
            part = out[start:start + length]
            if length > distance:
                part = (part * ((length + distance - 1) // distance))[:length]
            out.extend(part)
    return bytes(out[:size])


def rgb555(c):
    r = (c & 0x1F) << 3
    g = ((c >> 5) & 0x1F) << 3
    b = ((c >> 10) & 0x1F) << 3
    return (r | r >> 5, g | g >> 5, b | b >> 5, 255)


def parse(d):
    if d[:4] != b"NTBG":
        raise ValueError("not an NTBG file")
    file_size = struct.unpack_from("<I", d, 8)[0]
    header_size, sections = struct.unpack_from("<HH", d, 0xC)
    off = header_size
    palette = []
    graphics = None
    for _ in range(sections):
        magic = d[off:off + 4]
        size = struct.unpack_from("<I", d, off + 4)[0]
        if magic == b"PALT":
            count = struct.unpack_from("<H", d, off + 8)[0]
            palette = [rgb555(struct.unpack_from("<H", d, off + 12 + 2 * i)[0]) for i in range(count)]
            off += 8 + size
        else:
            graphics = off
            break
    if graphics is None:
        raise ValueError("no graphics section")
    map_size = struct.unpack_from("<I", d, graphics + 4)[0]
    for head in range(8, 33):
        for p in range(graphics + 8, graphics + head - 3, 4):
            tiles = struct.unpack_from("<I", d, p)[0]
            if graphics + head + map_size + tiles == file_size:
                return palette, graphics, head, map_size, tiles
    raise ValueError("graphics header does not add up to the file size")


def render(d, palette, graphics, head, map_size, tiles, cols, rows):
    map_off = graphics + head
    tiles_off = map_off + map_size
    # Bit depth comes from the tile data itself: the map indexes 0..max, so the
    # bytes per tile are what is left over, 32 for 4bpp or 64 for 8bpp.
    entries = map_size // 2
    top = max(struct.unpack_from("<H", d, map_off + 2 * i)[0] & 0x3FF for i in range(entries))
    per = tiles // (top + 1) if top + 1 else 32
    per = 64 if per >= 64 else 32
    bpp = 8 if per == 64 else 4
    img = Image.new("RGBA", (cols * 8, rows * 8), (0, 0, 0, 0))
    px = img.load()
    for i in range(cols * rows):
        v = struct.unpack_from("<H", d, map_off + 2 * i)[0]
        ti, hf, vf = v & 0x3FF, (v >> 10) & 1, (v >> 11) & 1
        bank = (v >> 12) & 0xF
        o = tiles_off + ti * per
        if o + per > len(d):
            continue
        ty, tx = divmod(i, cols)
        for y in range(8):
            for x in range(8):
                if bpp == 8:
                    idx = d[o + y * 8 + x]
                else:
                    byte = d[o + y * 4 + x // 2]
                    idx = (byte & 0xF) if x % 2 == 0 else (byte >> 4)
                if idx == 0:
                    continue
                px[tx * 8 + (7 - x if hf else x), ty * 8 + (7 - y if vf else y)] = palette[bank * 16 + idx if bpp == 4 else idx]
    return img


def trim(img):
    """Crop the fully transparent margin the texture pads the art with.

    The margin is measured from the pixels, not assumed: the outer rows and
    columns that are transparent all the way across are padding the sprite cell
    adds, and what is left is the card art itself. Returns the image and the
    number of pixels removed from the left, top, right and bottom.
    """
    w, h = img.size
    px = img.load()

    def clear_row(y):
        return all(px[x, y][3] == 0 for x in range(w))

    def clear_col(x):
        return all(px[x, y][3] == 0 for y in range(h))

    left = 0
    while left < w and clear_col(left):
        left += 1
    right = 0
    while right < w - left and clear_col(w - 1 - right):
        right += 1
    top = 0
    while top < h and clear_row(top):
        top += 1
    bottom = 0
    while bottom < h - top and clear_row(h - 1 - bottom):
        bottom += 1
    return img.crop((left, top, w - right, h - bottom)), (left, top, right, bottom)


def main():
    src, out = sys.argv[1], sys.argv[2]
    cols, rows = (int(sys.argv[3]), int(sys.argv[4])) if len(sys.argv) > 4 else (12, 17)
    d = unlz(open(src, "rb").read())
    palette, graphics, head, map_size, tiles = parse(d)
    img = render(d, palette, graphics, head, map_size, tiles, cols, rows)
    print(f"{src}: header {head}B, map {map_size}B, tiles {tiles}B, "
          f"{len(palette)} colours, {img.width}x{img.height} decoded")
    if "--trim" in sys.argv:
        img, (l, t, r, b) = trim(img)
        print(f"{out}: cropped {l} left, {t} top, {r} right, {b} bottom -> "
              f"{img.width}x{img.height} (aspect {img.width / img.height:.4f})")
    img.save(out)
    print(f"{out}: {img.width}x{img.height}")


if __name__ == "__main__":
    main()
