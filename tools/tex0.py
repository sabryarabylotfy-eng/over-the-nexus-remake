"""Decode Nitro NSBTX (TEX0) textures to PNG. Own implementation (no ndspy render path)."""
import struct
from PIL import Image


def parse_tex0(t):
    (unk08, tex_len, tex_dict, unk10, tex_data_off, unk18, comp1_len, comp_info,
     unk20, comp1_off, comp2_off, unk2C, pal_len, unk32, pal_dict, pal_data_off) = \
        struct.unpack_from('<IHH3IHH4IHH2I', t, 0x8)
    tex_len <<= 3
    pal_len <<= 3
    return dict(tex_dict=tex_dict, tex_data_off=tex_data_off, pal_dict=pal_dict,
                pal_data_off=pal_data_off, tex_len=tex_len, pal_len=pal_len)


def read_namelist(data, off, entry_size):
    dummy, count, size = struct.unpack_from('<BBH', data, off)
    o = off + 4
    sub, unk_size, unk = struct.unpack_from('<HHI', data, o)
    o += 8 + 4 * count
    elem, dsize = struct.unpack_from('<HH', data, o)
    o += 4
    data_off = o
    names = []
    for i in range(count):
        names.append(data[data_off + elem * count + 16 * i:
                         data_off + elem * count + 16 * i + 16].rstrip(b'\0').decode('latin-1'))
    return elem, data_off, names, count


def rgb555(c):
    r = (c & 0x1F) << 3
    g = ((c >> 5) & 0x1F) << 3
    b = ((c >> 10) & 0x1F) << 3
    return (r | r >> 5, g | g >> 5, b | b >> 5)


def decode(data, w, h, fmt, pal):
    """fmt: 1=A3I5, 2=I2, 3=I4, 4=I8, 5=I4x4, 6=A5I3"""
    bpp = {1: 8, 2: 2, 3: 4, 4: 8, 5: 4, 6: 8}[fmt]
    out = Image.new('RGBA', (w, h))
    px = out.load()
    idx = 0
    for ty in range(h // 8):
        for tx in range(w // 8):
            tile = data[idx: idx + 64 * bpp // 8]
            idx += 64 * bpp // 8
            for y in range(8):
                for x in range(8):
                    pass
    # linear (row-major) layout: the game's NSBTX textures are stored linear
    for y in range(h):
        for x in range(w):
            if True:
                    o = y * (w * bpp // 8) + x * bpp // 8
                    if bpp == 2:
                        v = (data[o] >> ((x % 4) * 2)) & 3
                        a, ci = (0 if v == 0 else 255), v
                    elif bpp == 4:
                        v = (data[o] >> ((x % 2) * 4)) & 0xF
                        a, ci = (0 if v == 0 else 255), v
                    else:
                        v = data[o]
                        if fmt == 1:      # A3I5
                            a = (v >> 5) * 255 // 7
                            ci = v & 0x1F
                        elif fmt == 6:    # A5I3
                            a = (v >> 3) * 255 // 31
                            ci = v & 0x7
                        else:             # I8
                            a, ci = (0 if v == 0 else 255), v
                    if ci < len(pal):
                        c = pal[ci]
                        if isinstance(c, int):
                            r, g, b = rgb555(c)
                        else:
                            r = min(255, c[0] * 8); g = min(255, c[1] * 8); b = min(255, c[2] * 8)
                    else:
                        r = g = b = 0
                    px[x, y] = (r, g, b, a)
    return out


def textures(path_or_nsbmd):
    from nsbmd import NSBMD
    m = path_or_nsbmd if isinstance(path_or_nsbmd, NSBMD) else NSBMD(path_or_nsbmd)
    t = m.tex0
    h = parse_tex0(t)
    e, d, tnames, tcount = read_namelist(t, h['tex_dict'], 8)
    e2, d2, pnames, pcount = read_namelist(t, h['pal_dict'], 4)
    out = []
    for i, name in enumerate(tnames):
        ofs, params, unk04 = struct.unpack_from('<HHI', t, d + e * i)
        ofs <<= 3
        fmt = params & 0xF
        w = 8 << ((params >> 4) & 0xF) if False else 8 << ((params >> 10) & 7)
        hh = 8 << ((params >> 13) & 7)
        if fmt == 0:
            fmt = 4
        size = w * hh * {1: 8, 2: 2, 3: 4, 4: 8, 5: 4, 6: 8}[fmt] // 8
        raw = t[h['tex_data_off'] + ofs: h['tex_data_off'] + ofs + size]
        out.append(dict(name=name, w=w, h=hh, fmt=fmt, raw=raw))
    entries = []
    for i, name in enumerate(pnames):
        ofs, params = struct.unpack_from('<HH', t, d2 + e2 * i)
        entries.append((name, ofs << 3, params))
    total = h['pal_len']
    pals = []
    for i, (name, off, params) in enumerate(entries):
        nxt = entries[i + 1][1] if i + 1 < len(entries) else total
        nbytes = max(0, nxt - off) if nxt > off else total - off
        ncol = min(256, nbytes // 2)
        raw = t[h['pal_data_off'] + off: h['pal_data_off'] + off + ncol * 2]
        colors = list(struct.unpack('<%dH' % ncol, raw)) if ncol else []
        pals.append(dict(name=name, colors=colors, off=off))
    return out, pals


def palettes(path):
    """Palette list with correct sizes: offset deltas from the model's own palette dict."""
    from nsbmd import NSBMD
    m = NSBMD(path)
    t = m.tex0
    h = parse_tex0(t)
    e2, d2, pnames, pcount = read_namelist(t, h['pal_dict'], 4)
    entries = []
    for i, name in enumerate(pnames):
        ofs, params = struct.unpack_from('<HH', t, d2 + e2 * i)
        entries.append((name, ofs << 3))
    total = h['pal_len']
    out = []
    for i, (name, off) in enumerate(entries):
        nxt = entries[i + 1][1] if i + 1 < len(entries) else total
        nbytes = (nxt - off) if nxt > off else (total - off)
        ncol = max(1, min(256, nbytes // 2))
        raw = t[h['pal_data_off'] + off: h['pal_data_off'] + off + ncol * 2]
        cols = list(struct.unpack('<%dH' % ncol, raw))
        out.append(dict(name=name, colors=[rgb555(c) for c in cols], off=off, n=ncol))
    return out


def all_textures(path):
    """Return [(name, RGBA Image, format, w, h)] using ndspy metadata + local decode."""
    from nsbmd import NSBMD
    m = NSBMD(path)
    tx = m.nsbtx()
    palraw = {p['name']: p for p in palettes(path)}
    t0 = m.tex0
    h = parse_tex0(t0)
    NCOL = {2: 4, 3: 16, 4: 256, 1: 32, 6: 8, 5: 16}
    out = []
    for name, t in tx.textures:
        fmt = t.format.value
        p = palraw.get(name + '_pl') or palraw.get(name + '_p')
        if p is None:
            pal = list(palraw.values())[0]['colors']
        else:
            n = NCOL.get(fmt, 256)
            raw = t0[h['pal_data_off'] + p['off']: h['pal_data_off'] + p['off'] + n * 2]
            pal = [rgb555(c) for c in struct.unpack('<%dH' % (len(raw) // 2), raw)]
        im = decode(t.data1, t.width, t.height, fmt, pal)
        out.append((name, im, fmt, t.width, t.height))
    return out
