"""Export a map model for the browser: one binary mesh plus its own textures.

apicula's glTF keeps the map as a handful of small primitives, each with its own
texture and its own vertex colours. That is all the browser needs to draw the map
live, so this writes the smallest thing that keeps it exact:

    crs01-mesh.bin     a small header, then one vertex block and one index block
    crs01-mesh.json    how to read it: vertex stride, per-primitive ranges, textures
    tex/crs01-<n>.png  the textures, straight out of the glb

Nothing is re-encoded or re-lit: positions, UVs and vertex colours go out exactly
as apicula decoded them.

    python3 export_mesh.py /tmp/crs/out/crs01.glb app/public/map crs01
"""
import sys, os, json, struct
import numpy as np

CT = {5120: ('i1', 1), 5121: ('u1', 1), 5122: ('i2', 2), 5123: ('u2', 2), 5125: ('u4', 4), 5126: ('f4', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def load_glb(path):
    d = open(path, 'rb').read()
    _, _, length = struct.unpack_from('<III', d, 0)
    off, js, bin_ = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', d, off)
        ch = d[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(ch)
        elif ctype == 0x004E4942:
            bin_ = ch
        off += 8 + clen
    return js, bin_


def accessor(js, bin_, i):
    a = js['accessors'][i]
    bv = js['bufferViews'][a['bufferView']]
    dt, size = CT[a['componentType']]
    n = NC[a['type']]
    start = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    count = a['count']
    stride = bv.get('byteStride')
    if stride and stride != size * n:
        raw = np.frombuffer(bin_, dtype=np.uint8, count=count * stride, offset=start).reshape(count, stride)
        arr = np.ascontiguousarray(raw[:, :size * n]).view(np.dtype('<' + dt))
    else:
        arr = np.frombuffer(bin_, dtype=np.dtype('<' + dt), count=count * n, offset=start)
    return arr.reshape(count, n) if n > 1 else arr


def main(glb, outdir, name):
    js, bin_ = load_glb(glb)
    texdir = os.path.join(outdir, 'tex')
    os.makedirs(texdir, exist_ok=True)

    # textures: material -> image bytes, written out once each
    images = js.get('images', [])
    textures = js.get('textures', [])
    materials = js.get('materials', [])
    written = {}
    tex_files = []
    glbdir = os.path.dirname(os.path.abspath(glb))
    for i, im in enumerate(images):
        # apicula writes the textures beside the glb and points at them by name;
        # if a glb ever carries them inline, read them out of the buffer instead.
        if 'uri' in im:
            data = open(os.path.join(glbdir, im['uri']), 'rb').read()
        else:
            bv = js['bufferViews'][im['bufferView']]
            start = bv.get('byteOffset', 0)
            data = bin_[start:start + bv['byteLength']]
        fname = im.get('uri') or ('%s-%02d.png' % (name, i))
        open(os.path.join(texdir, fname), 'wb').write(data)
        written[i] = fname
        tex_files.append(fname)

    def material_texture(mi):
        m = materials[mi]
        pbr = m.get('pbrMetallicRoughness', {})
        if 'baseColorTexture' in pbr:
            return written[textures[pbr['baseColorTexture']['index']]['source']]
        return None

    verts, indices, prims = [], [], []
    vbase = 0
    for mesh in js['meshes']:
        for pr in mesh['primitives']:
            attrs = pr['attributes']
            pos = accessor(js, bin_, attrs['POSITION']).astype(np.float32)
            uv = accessor(js, bin_, attrs['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in attrs else np.zeros((len(pos), 2), np.float32)
            col = accessor(js, bin_, attrs['COLOR_0']) if 'COLOR_0' in attrs else np.ones((len(pos), 3), np.float32)
            col = np.asarray(col, np.float32)
            if col.max() > 1.0001:                      # u8 colours
                col = col / 255.0
            if col.shape[1] == 4:
                col = col[:, :3]
            block = np.zeros(len(pos), dtype=[('pos', '<f4', 3), ('uv', '<f4', 2), ('col', 'u1', 4)])
            block['pos'] = pos
            block['uv'] = uv
            block['col'][:, :3] = np.clip(col * 255.0 + 0.5, 0, 255).astype(np.uint8)
            block['col'][:, 3] = 255
            idx = accessor(js, bin_, pr['indices']).astype(np.uint32).ravel() if 'indices' in pr else np.arange(len(pos), dtype=np.uint32)
            prims.append({'tex': material_texture(pr['material']) if 'material' in pr else None,
                          'vstart': vbase, 'vcount': len(pos),
                          'istart': int(sum(p['icount'] for p in prims)), 'icount': len(idx)})
            verts.append(block)
            indices.append(idx + vbase)
            vbase += len(pos)

    vbuf = np.concatenate(verts)
    ibuf = np.concatenate(indices).astype(np.uint32)
    # keep only the vertices the indices actually use: the ROM's vertex arrays are
    # padded, and most of those vertices are never drawn
    used = np.unique(ibuf)
    remap = np.full(len(vbuf), -1, np.int64)
    remap[used] = np.arange(len(used))
    for p in prims:
        lo, hi = p['vstart'], p['vstart'] + p['vcount']
        mask = (used >= lo) & (used < hi)
        p['vstart'] = int(remap[used[mask][0]]) if mask.any() else 0
        p['vcount'] = int(mask.sum())
    vbuf = vbuf[used]
    ibuf = remap[ibuf].astype(np.uint32)
    allpos = vbuf['pos']
    header = json.dumps({'name': name, 'stride': vbuf.dtype.itemsize,
                         'bboxMin': [float(x) for x in allpos.min(0)],
                         'bboxMax': [float(x) for x in allpos.max(0)],
                         'vertexCount': int(len(vbuf)), 'indexCount': int(len(ibuf)),
                         'prims': prims, 'textures': tex_files}, indent=1).encode()

    # the browser reads the index block straight out of the buffer as 32-bit
    # words, so the header is padded to keep it 4-byte aligned
    if len(header) % 4:
        header = header + b' ' * (4 - len(header) % 4)

    with open(os.path.join(outdir, name + '-mesh.bin'), 'wb') as f:
        f.write(struct.pack('<II', len(header), vbuf.dtype.itemsize))
        f.write(header)
        f.write(vbuf.tobytes())
        f.write(ibuf.tobytes())
    open(os.path.join(outdir, name + '-mesh.json'), 'w').write(header.decode())
    print('wrote', len(vbuf), 'vertices,', len(ibuf), 'indices,', len(tex_files), 'textures')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'crs01')
