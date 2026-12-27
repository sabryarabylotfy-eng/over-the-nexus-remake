"""Read the game's own .nds image: header, file table, arm9 and the overlays.

The extraction that fed this project stopped at the unpacked contents of the game's
archive folders. That is why the script VM's opcode table, the per-map actor records
and the scene-to-flag seeding have all been unreachable: they live in arm9 and the
overlays, which are still inside the ROM image on this machine.

    python3 tools/rom/nds.py --list            # every file in the image, with size
    python3 tools/rom/nds.py --header          # arm9/arm7/fnt/fat/overlay figures
    python3 tools/rom/nds.py --extract-arm9 /tmp/rombin
    python3 tools/rom/nds.py --extract-overlays /tmp/rombin
"""
import sys, os, struct, argparse

ROM = '/tmp/rom/Yu-Gi-Oh! 5D\'s - World Championship 2011 - Over the Nexus (USA) (En,Ja,Fr,De,Es,It).nds'


def blz(data):
    """Nintendo's backwards LZ (the 0x11 variant). None when the payload is not BLZ.

    Layout: 'BLZ', one byte of header length, three bytes of uncompressed size, then a
    stream that is read from the last byte backwards. My first version took byte 4 as
    the header length, which is part of the size, and every compressed overlay came back
    empty - the reason the overlay dumps were untrustworthy.
    """
    if len(data) < 8 or data[:3] != b'BLZ':
        return None
    dec_len = int.from_bytes(data[4:7], 'big')
    if dec_len <= 0 or dec_len > 64 * 1024 * 1024:
        return None
    out = bytearray(dec_len)
    dst = dec_len
    src = len(data) - 1
    flags = 0
    n = 0
    while dst > 0:
        if n == 0:
            if src < 8:
                return None
            flags = data[src]
            src -= 1
            n = 8
        n -= 1
        if flags & 0x80:
            dst -= 1
            out[dst] = data[src]
            src -= 1
        else:
            if src < 9:
                return None
            b1, b2 = data[src - 1], data[src]
            src -= 2
            length = (b1 >> 4) + 3
            disp = ((b1 & 0xF) << 8) | b2
            for _ in range(length):
                dst -= 1
                out[dst] = out[dst + disp + 1]
        flags = (flags << 1) & 0xFF
    return bytes(out)


class Image:
    def __init__(self, path=ROM):
        self.path = path
        self.f = open(path, 'rb')
        h = self.f.read(0x200)
        self.arm9_rom, = struct.unpack_from('<I', h, 0x20)
        self.arm9_entry, = struct.unpack_from('<I', h, 0x24)
        self.arm9_ram, = struct.unpack_from('<I', h, 0x28)
        self.arm9_size, = struct.unpack_from('<I', h, 0x2C)
        self.arm7_rom, self.arm7_entry, self.arm7_ram, self.arm7_size = struct.unpack_from('<4I', h, 0x30)
        self.fnt, self.fnt_size, self.fat, self.fat_size = struct.unpack_from('<4I', h, 0x40)
        self.ov9, self.ov9_size = struct.unpack_from('<2I', h, 0x50)
        self.ov7, self.ov7_size = struct.unpack_from('<2I', h, 0x58)
        self.total, = struct.unpack_from('<I', h, 0x80)
        self.header = h

    def read(self, off, size):
        self.f.seek(off)
        return self.f.read(size)

    def arm9(self):
        raw = self.read(self.arm9_rom, self.arm9_size)
        return blz(raw) or raw

    def fat_entries(self):
        """(rom offset, size) per file id, straight from the FAT."""
        fat = self.read(self.fat, self.fat_size)
        return [struct.unpack_from('<2I', fat, i * 8) for i in range(len(fat) // 8)]

    def overlays(self):
        """(id, ram address, ram size, file id) for each arm9 overlay."""
        n = self.ov9_size // 32
        raw = self.read(self.ov9, self.ov9_size)
        out = []
        for i in range(n):
            oid, ram, size, bss, i0, i1, fid, flags = struct.unpack_from('<8I', raw, i * 32)
            out.append({'id': oid, 'ram': ram, 'size': size, 'file_id': fid, 'flags': flags})
        return out

    def files(self):
        """(path, rom offset, size) for every file in the image, from the FAT and FNT."""
        fat = self.fat_entries()
        fnt = self.read(self.fnt, self.fnt_size)

        def u16(p):
            return struct.unpack_from('<H', fnt, p)[0]

        root = u16(6)
        out = []
        queue = [(root, '')]
        guard = 0
        while queue:
            guard += 1
            if guard > 5000:
                break
            off, prefix = queue.pop(0)
            p = off
            sub_count = u16(p)
            first_id = u16(p + 2)
            p += 6
            fid = first_id
            sub_names = []
            while p < len(fnt):
                b = fnt[p]
                if b == 0:
                    p += 1
                    break
                l = b & 0x7F
                name = fnt[p + 1:p + 1 + l].decode('ascii', 'replace')
                p += 1 + l
                if b & 0x80:
                    sub_names.append(name)
                else:
                    if fid < len(fat):
                        out.append((prefix + name, fat[fid][0], fat[fid][1]))
                    fid += 1
            for k in range(sub_count):
                if p + k * 2 + 2 > len(fnt):
                    break
                o = u16(p + k * 2)
                nm = sub_names[k] if k < len(sub_names) else ''
                queue.append((o, prefix + nm + '/'))
        return out

    def dump_overlay(self, ov):
        """The overlay's bytes, as stored.

        The table's file id indexes the FAT, not a ROM offset. The last word looks like
        "compressed size | 0x01000000 when compressed", and every one of the 50 overlays
        has that bit set - but the files are not compressed. They carry hundreds of
        32-bit pointers into their own RAM range (overlay 3 has 961 of them, against a
        chance rate of a fraction of one), overlay 41 opens with a textbook Thumb
        prologue (`push {r4, lr}; ldr r4, [pc, #0x18]; ldr r4, [r4]`), and none of them
        starts with a compression type byte. So the bit is not a compression flag in
        this title and the file is the code, loaded at the RAM address in the table with
        the rest of the region zeroed."""
        off, size = self.fat_entries()[ov['file_id']]
        return self.read(off, size)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--header', action='store_true')
    ap.add_argument('--extract-arm9', metavar='DIR')
    ap.add_argument('--extract-overlays', metavar='DIR')
    a = ap.parse_args()
    im = Image()
    if a.header:
        print('arm9  rom 0x%x entry 0x%08x ram 0x%08x size %d' % (im.arm9_rom, im.arm9_entry, im.arm9_ram, im.arm9_size))
        print('arm7  rom 0x%x entry 0x%08x ram 0x%08x size %d' % (im.arm7_rom, im.arm7_entry, im.arm7_ram, im.arm7_size))
        print('fnt 0x%x (%d)  fat 0x%x (%d)  ov9 0x%x (%d)  total %d' % (im.fnt, im.fnt_size, im.fat, im.fat_size, im.ov9, im.ov9_size, im.total))
        d = im.arm9()
        print('arm9 decompressed %d bytes, first word %s' % (len(d), d[:4].hex()))
        ovs = im.overlays()
        print('arm9 overlays: %d' % len(ovs))
    if a.list:
        fs = im.files()
        print('%d files' % len(fs))
        for p, o, s in fs:
            print('%-60s %9d  @0x%x' % (p, s, o))
    if a.extract_arm9:
        os.makedirs(a.extract_arm9, exist_ok=True)
        d = im.arm9()
        p = os.path.join(a.extract_arm9, 'arm9.bin')
        open(p, 'wb').write(d)
        print('wrote %s (%d bytes, ram base 0x%08x)' % (p, len(d), im.arm9_ram))
    if a.extract_overlays:
        os.makedirs(a.extract_overlays, exist_ok=True)
        for ov in im.overlays():
            d = im.dump_overlay(ov)
            p = os.path.join(a.extract_overlays, 'ov%03d.bin' % ov['id'])
            open(p, 'wb').write(d)
            print('ov%03d ram 0x%08x size %7d -> %s' % (ov['id'], ov['ram'], len(d), p))


if __name__ == '__main__':
    main()
