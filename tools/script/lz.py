"""The compression the game's own files use: Nintendo's LZ77, type 0x10.

Every .lzws script begins with this header, and the same stream shows up elsewhere in
the ROM. It went missing from this tree once already, which broke every tool that
imports it, so it lives here now with the format written down.

    0x00  u8   compression type, 0x10 for this variant
    0x01  u24  uncompressed size, little endian
    0x04  ...  flag byte, then eight tokens; a set bit means a back reference of two
               bytes, length = (b1 >> 4) + 3 and distance = ((b1 & 0xF) << 8) | b2,
               copying from that far back plus one; a clear bit is one literal byte.
               The bit that means "compressed" is the set one - my first version had
               this inverted and no stream would decode.

    python3 tools/script/lz.py file.lzws out.bin
"""
import sys, struct

TYPE_LZ10 = 0x10


def stream(data, size, start=0):
    """Decode a 0x10 token stream that carries no header of its own.

    The overlays are stored this way: the size comes from the overlay table, so there
    is no 4-byte header in front of the stream.
    """
    out = bytearray()
    p = start
    n = len(data)
    while len(out) < size:
        if p >= n:
            raise ValueError('truncated stream: got %d of %d bytes' % (len(out), size))
        flags = data[p]
        p += 1
        for i in range(8):
            if len(out) >= size:
                break
            if flags & (0x80 >> i):
                b1, b2 = data[p], data[p + 1]
                p += 2
                length = (b1 >> 4) + 3
                disp = ((b1 & 0xF) << 8) | b2
                s0 = len(out) - disp - 1
                if s0 < 0:
                    raise ValueError('back reference before the start of the stream at %d' % p)
                for _ in range(length):
                    out.append(out[s0])
                    s0 += 1
            else:
                out.append(data[p])
                p += 1
    return bytes(out[:size])


def decompress(data):
    """Decompress a 0x10 LZ77 stream. Returns the input unchanged when it is not one."""
    if len(data) < 4 or data[0] != TYPE_LZ10:
        return data
    size = data[1] | (data[2] << 8) | (data[3] << 16)
    out = bytearray()
    p = 4
    n = len(data)
    while len(out) < size:
        if p >= n:
            raise ValueError('truncated stream: got %d of %d bytes' % (len(out), size))
        flags = data[p]
        p += 1
        for i in range(8):
            if len(out) >= size:
                break
            if flags & (0x80 >> i):
                b1, b2 = data[p], data[p + 1]
                p += 2
                length = (b1 >> 4) + 3
                disp = ((b1 & 0xF) << 8) | b2
                start = len(out) - disp - 1
                if start < 0:
                    raise ValueError('back reference before the start of the stream at %d' % p)
                for _ in range(length):
                    out.append(out[start])
                    start += 1
            else:
                out.append(data[p])
                p += 1
    return bytes(out[:size])


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return
    raw = open(sys.argv[1], 'rb').read()
    out = decompress(raw)
    open(sys.argv[2], 'wb').write(out)
    print('%s: %d bytes in, %d bytes out, head %r' % (sys.argv[1], len(raw), len(out), out[:32]))


if __name__ == '__main__':
    main()
