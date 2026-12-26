"""Minimal Nitro NSBMD (BMD0) reader: models, materials, meshes, display lists, embedded NSBTX.

Layout per scurest/nsbmd_docs. Used to read the game's own 3D assets (the title logo).
"""
import struct, sys
from pathlib import Path


def lz(data):
    if data[0] not in (0x10, 0x11):
        return data
    from lz import decompress
    return decompress(data)


def name16(b, o):
    return b[o:o+16].rstrip(b'\0').decode('latin-1')


def namelist(data, off):
    """Return (elem_size, data_off, names, count) for a NameList at off."""
    dummy, count, size = struct.unpack_from('<BBH', data, off)
    o = off + 4
    sub_hdr, unk_size, unk = struct.unpack_from('<HHI', data, o)
    o += 8
    o += 4 * count                     # unknown u32[count]
    elem_size, data_size = struct.unpack_from('<HH', data, o)
    o += 4
    data_off = o
    names = [name16(data, o + elem_size * count + 16 * i) for i in range(count)]
    return elem_size, data_off, names, count


class Material:
    def __init__(self, data, off, name=''):
        self.off = off
        self.name = name
        self.dummy, self.size = struct.unpack_from('<HH', data, off)
        self.dif_amb, self.spe_emi, self.polygon_attr, self.unk10 = struct.unpack_from('<4I', data, off + 4)
        self.teximage_params = struct.unpack_from('<I', data, off + 20)[0]
        self.texture_name = ''
        self.palette_name = ''

    @property
    def light_enabled(self):
        return not (self.polygon_attr & 1)

    @property
    def cull_mode(self):
        return (self.polygon_attr >> 6) & 3

    @property
    def alpha(self):
        return (self.polygon_attr >> 16) & 0x1F

    @property
    def repeat_s(self):
        return (self.teximage_params >> 16) & 1

    @property
    def repeat_t(self):
        return (self.teximage_params >> 17) & 1

    @property
    def flip_s(self):
        return (self.teximage_params >> 18) & 1

    @property
    def flip_t(self):
        return (self.teximage_params >> 19) & 1

    @property
    def texcoord_mode(self):
        return (self.teximage_params >> 30) & 3


class Mesh:
    def __init__(self, data, off, name=''):
        self.off = off
        self.name = name
        self.unk0, self.unk4, cmds_off, cmds_len = struct.unpack_from('<4I', data, off)
        self.cmds = data[off + cmds_off: off + cmds_off + cmds_len]


class Model:
    def __init__(self, data, model_off, name=''):
        self.off = model_off
        self.name = name
        (self.size, self.render_off, self.materials_off, self.polys_begin,
         self.polys_end) = struct.unpack_from('<5I', data, model_off)
        o = model_off + 20
        b = data[o:o+16]
        self.num_bone_mats = b[3]
        self.num_materials = b[4]
        self.num_meshes = b[5]
        self.up_scale, self.down_scale = struct.unpack_from('<II', data, o + 8)
        self.num_verts, self.num_polys, self.num_tris, self.num_quads = \
            struct.unpack_from('<4H', data, o + 16)
        self.bbox = struct.unpack_from('<6h', data, o + 24)
        self.materials, self.meshes, self.render_cmds = [], [], []
        self._parse(data, model_off)

    def _parse(self, data, model_off):
        moff = model_off + self.materials_off
        self.tex_pairings_off, self.pal_pairings_off = struct.unpack_from('<HH', data, moff)
        elem, mdata, mnames, mcount = namelist(data, moff + 4)
        for i in range(mcount):
            mrel = struct.unpack_from('<I', data, mdata + elem * i)[0]
            self.materials.append(Material(data, moff + mrel, mnames[i]))
        for rel, attr in ((self.tex_pairings_off, 'texture_name'),
                          (self.pal_pairings_off, 'palette_name')):
            base = moff + rel
            if rel == 0:
                continue
            e2, d2, pnames, pcount = namelist(data, base)
            for i in range(pcount):
                idx_off, cnt, _ = struct.unpack_from('<HBB', data, d2 + e2 * i)
                for k in range(cnt):
                    mi = data[base + idx_off + k]
                    if mi < len(self.materials):
                        setattr(self.materials[mi], attr, pnames[i])
        poff = model_off + self.polys_begin
        elem, pdata, pnames, pcount = namelist(data, poff)
        for i in range(pcount):
            mrel = struct.unpack_from('<I', data, pdata + elem * i)[0]
            self.meshes.append(Mesh(data, poff + mrel, pnames[i]))
        self.render_cmds = self._render_list(model_off + self.render_off, data)

    def _render_list(self, off, data):
        cmds = []
        i = off
        while i < len(data):
            op = data[i]; i += 1
            low = op & 0x1F
            if low == 0x01:
                break
            if low == 0x00:
                continue
            n = {0x03: 1, 0x04: 1, 0x05: 1, 0x0B: 0, 0x2B: 0}.get(low)
            if low == 0x06:
                n = 3 + (1 if op & 0x40 else 0) + (1 if op & 0x20 else 0)
            if n is None:
                cmds.append((low, None))
                break
            cmds.append((low, list(data[i:i + n])))
            i += n
        return cmds


class NSBMD:
    def __init__(self, path):
        data = lz(Path(path).read_bytes())
        assert data[:4] == b'BMD0', data[:4]
        magic, bom, ver, size, hdr, nblocks = struct.unpack_from('<4sHHIHH', data, 0)
        self.data = data
        self.models = []
        self.tex0 = None
        offs = struct.unpack_from('<%dI' % nblocks, data, 0x10)
        for off in offs:
            m = data[off:off+4]
            if m == b'MDL0':
                self.mdl_off = off
                blen = struct.unpack_from('<I', data, off + 4)[0]
                self.mdl = data[off:off+blen]
                self._parse_mdl(off)
            elif m == b'TEX0':
                blen = struct.unpack_from('<I', data, off + 4)[0]
                self.tex0 = data[off:off+blen]

    def _parse_mdl(self, mdl_off):
        d = self.data
        elem, mdata, mnames, mcount = namelist(d, mdl_off + 8)
        for i in range(mcount):
            mo = struct.unpack_from('<I', d, mdata + 4 * i)[0]
            self.models.append(Model(d, mdl_off + mo, mnames[i]))

    def nsbtx(self):
        from ndspy import texture
        t = self.tex0
        hdr = b'BTX0' + struct.pack('<HHIHH', 0xFEFF, 1, 0x14 + len(t), 0x10, 1) + struct.pack('<I', 0x14)
        return texture.NSBTX(hdr + t)


def dump(path):
    m = NSBMD(path)
    print('file', path)
    for mo in m.models:
        print('model %r verts=%d tris=%d quads=%d meshes=%d mats=%d bones=%d bbox=%s' % (
            mo.name, mo.num_verts, mo.num_tris, mo.num_quads,
            len(mo.meshes), len(mo.materials), mo.num_bone_mats, mo.bbox))
        for i, mat in enumerate(mo.materials):
            print('  mat%-2d %-16s tex=%-18s pal=%-18s attr=%08x alpha=%2d cull=%d' % (
                i, mat.name, mat.texture_name, mat.palette_name,
                mat.polygon_attr, mat.alpha, mat.cull_mode))
        for i, mesh in enumerate(mo.meshes):
            print('  mesh%-2d %-16s cmds=%d' % (i, mesh.name, len(mesh.cmds)))
        print('  render cmds', mo.render_cmds)
    if m.tex0:
        tx = m.nsbtx()
        print('textures:', [(t.name, t.width, t.height) for t in tx.textures])
        print('palettes:', [(p.name, len(p.palette)) for p in tx.palettes])


if __name__ == '__main__':
    dump(sys.argv[1])
