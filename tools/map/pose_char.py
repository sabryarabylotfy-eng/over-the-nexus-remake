"""Bake one character model into a posed, skinned mesh the browser can draw.

A character out of RPG3D is a skinned NSBMD: apicula gives us the mesh with its
bind pose, a joint list and the inverse bind matrices, but no animation (its
glTF animation writer panics on these files). The map only needs a standing
person, so this applies the model's own skeleton to its own vertices and, where
asked, turns one joint before it does: the rig is the game's, nothing is
remodelled, and the texture, UVs and colours come out exactly as apicula read
them.

    python3 pose_char.py npc07.glb app/public/map npc07 \
        --rot armL1:z:-62 --rot armR1:z:62 --rot armL2:z:-8 --rot armR2:z:8

--rot joint:axis:degrees turns that joint about its own origin, in the frame of
its parent, before the skin is computed. Children follow, the way a bone does.

The output is the same layout export_mesh.py writes for the maps, so map.js
reads both with the same code.
"""
import sys, os, json, struct
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from export_mesh import load_glb, accessor, NC

NC['MAT4'] = 16          # export_mesh only reads meshes; the skin needs a matrix


def quat_matrix(q):
    x, y, z, w = q
    return np.array([
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ], np.float64)


def node_local(node):
    m = np.eye(4)
    if 'matrix' in node:
        return np.array(node['matrix'], np.float64).reshape(4, 4).T
    if 'scale' in node:
        m = np.diag(list(node['scale']) + [1.0])
    if 'rotation' in node:
        r = np.eye(4)
        r[:3, :3] = quat_matrix(node['rotation'])
        m = m @ r
    if 'translation' in node:
        t = np.eye(4)
        t[:3, 3] = node['translation']
        m = t @ m
    return m


def axis_rotation(axis, deg):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    m = np.eye(4)
    if axis == 'x':
        m[1, 1], m[1, 2], m[2, 1], m[2, 2] = c, -s, s, c
    elif axis == 'y':
        m[0, 0], m[0, 2], m[2, 0], m[2, 2] = c, s, -s, c
    else:
        m[0, 0], m[0, 1], m[1, 0], m[1, 1] = c, -s, s, c
    return m


import math


def main(glb, outdir, name, rots):
    js, bin_ = load_glb(glb)
    nodes = js['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for ch in n.get('children', []):
            parent[ch] = i

    # extra joint turns, by node name
    extra = {}
    for spec in rots:
        jname, axis, deg = spec.split(':')
        hits = [i for i, n in enumerate(nodes) if n.get('name') == jname]
        if not hits:
            raise SystemExit('no joint named %r' % jname)
        for i in hits:
            extra[i] = extra.get(i, np.eye(4)) @ axis_rotation(axis, float(deg))

    # world matrix of every node, from the scene's own roots
    world = {}

    def walk(i, pmat):
        world[i] = pmat @ node_local(nodes[i]) @ extra.get(i, np.eye(4))
        for ch in nodes[i].get('children', []):
            walk(ch, world[i])

    for root in js['scenes'][js.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))

    skin = js['skins'][0]
    joints = skin['joints']
    ibms = accessor(js, bin_, skin['inverseBindMatrices']).astype(np.float64).reshape(-1, 4, 4)
    # glTF matrices are column-major in the buffer
    ibms = np.transpose(ibms, (0, 2, 1))
    skinmats = np.array([world[joints[k]] @ ibms[k] for k in range(len(joints))])

    # textures, written beside the mesh exactly as export_mesh.py does
    texdir = os.path.join(outdir, 'tex')
    os.makedirs(texdir, exist_ok=True)
    glbdir = os.path.dirname(os.path.abspath(glb))
    written, tex_files = {}, []
    for i, im in enumerate(js.get('images', [])):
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
        pbr = js['materials'][mi].get('pbrMetallicRoughness', {})
        if 'baseColorTexture' in pbr:
            return written[js['textures'][pbr['baseColorTexture']['index']]['source']]
        return None

    verts, indices, prims = [], [], []
    vbase = 0
    for mesh in js['meshes']:
        for pr in mesh['primitives']:
            attrs = pr['attributes']
            pos = accessor(js, bin_, attrs['POSITION']).astype(np.float64)
            uv = accessor(js, bin_, attrs['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in attrs else np.zeros((len(pos), 2), np.float32)
            col = np.asarray(accessor(js, bin_, attrs['COLOR_0']), np.float32) if 'COLOR_0' in attrs else np.ones((len(pos), 3), np.float32)
            if col.max() > 1.0001:
                col = col / 255.0
            if col.shape[1] == 4:
                col = col[:, :3]
            # the skin: four joint indices and four weights per vertex, exactly as
            # the game's own model carries them
            jidx = accessor(js, bin_, attrs['JOINTS_0']).reshape(len(pos), -1).astype(np.int64)
            wts = np.asarray(accessor(js, bin_, attrs['WEIGHTS_0']), np.float64).reshape(len(pos), -1)
            if wts.max() > 1.0001:
                wts = wts / 255.0
            out = np.zeros((len(pos), 3))
            for k in range(jidx.shape[1]):
                m = skinmats[jidx[:, k]]
                v = np.concatenate([pos, np.ones((len(pos), 1))], 1)
                out += wts[:, k:k + 1] * np.einsum('nij,nj->ni', m, v)[:, :3]
            block = np.zeros(len(pos), dtype=[('pos', '<f4', 3), ('uv', '<f4', 2), ('col', 'u1', 4)])
            block['pos'] = out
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
    main(sys.argv[1], sys.argv[2], sys.argv[3], [a for a in sys.argv[4:] if a != '--rot'])
