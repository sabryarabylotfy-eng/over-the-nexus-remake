"""Bake one game character, assembled from every part the ROM holds, into a mesh
the browser can draw.

A character in this game is not one mesh. The player is four files - body, head,
face and Duel Disk - and the game joins them at the skeleton's own joints: the
head and the face sit on the body's neck, the disk on the wrist. Each part is a
skinned NSBMD with its own skeleton and its own bind pose, so this applies each
part's own skeleton to its own vertices and then moves it onto the joint of the
body it belongs to. Nothing is modelled, repainted or repositioned by eye: every
part comes from the ROM and every offset comes from the game's own joint chain.

    python3 assemble_char.py <outdir> <name> \
        --body  player01_body.glb \
        --part  player01_head.glb:neck \
        --part  player01_face.glb:neck \
        --part  player01_disc.glb:sys_disc_L

--body is the part everything else is placed against; --part takes <glb>:<joint>
where the joint is named in the body. The output is the same layout
export_mesh.py writes for the maps, so map.js reads both with one code path.
"""
import sys, os, json, struct, math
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
    if 'matrix' in node:
        return np.array(node['matrix'], np.float64).reshape(4, 4).T
    m = np.eye(4)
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
    """A turn about one axis, in the frame of the joint's parent."""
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


def extra_turns(js, rots):
    """The joints named in rots, each turned about its own origin.

    A joint a model does not have is left alone and said so, because the batch
    runs over every character the ROM holds and their rigs are not identical.
    """
    out = {}
    nodes = js['nodes']
    for spec in rots or ():
        jname, axis, deg = spec.split(':')
        hits = [i for i, n in enumerate(nodes) if (n.get('name') or '').lower() == jname.lower()]
        if not hits:
            print('  no joint named %r in this model, left alone' % jname)
            continue
        for i in hits:
            out[i] = out.get(i, np.eye(4)) @ axis_rotation(axis, float(deg))
    return out


def worlds(js, rots=None):
    """World matrix of every node in the part's own rest pose, with any asked-for
    joint turns applied on the way down, so children follow the way a bone does."""
    nodes = js['nodes']
    extra = extra_turns(js, rots)
    out = {}

    def walk(i, parent):
        out[i] = parent @ node_local(nodes[i]) @ extra.get(i, np.eye(4))
        for ch in nodes[i].get('children', []):
            walk(ch, out[i])

    for root in js['scenes'][js.get('scene', 0)]['nodes']:
        walk(root, np.eye(4))
    return out


def joint_position(js, name, rots=None):
    """Where a named joint sits, in the model's own space."""
    for i, n in enumerate(js['nodes']):
        if (n.get('name') or '').lower() == name.lower():
            return worlds(js, rots)[i][:3, 3]
    raise KeyError('no joint named %r' % name)


def skinned(glb, rots=None):
    """Every primitive of a part, with its own skeleton applied - its bind pose,
    and any joint turns asked for on top of it."""
    js, bin_ = load_glb(glb)
    w = worlds(js, rots)
    skin = js['skins'][0]
    joints = skin['joints']
    ibm = accessor(js, bin_, skin['inverseBindMatrices']).astype(np.float64).reshape(-1, 4, 4)
    ibm = np.transpose(ibm, (0, 2, 1))          # glTF stores them column-major
    mats = np.array([w[joints[k]] @ ibm[k] for k in range(len(joints))])

    out = []
    for mesh in js['meshes']:
        for pr in mesh['primitives']:
            a = pr['attributes']
            pos = accessor(js, bin_, a['POSITION']).astype(np.float64)
            uv = accessor(js, bin_, a['TEXCOORD_0']).astype(np.float32) if 'TEXCOORD_0' in a else np.zeros((len(pos), 2), np.float32)
            col = np.asarray(accessor(js, bin_, a['COLOR_0']), np.float32) if 'COLOR_0' in a else np.ones((len(pos), 3), np.float32)
            if col.max() > 1.0001:
                col = col / 255.0
            if col.shape[1] == 4:
                col = col[:, :3]
            if 'JOINTS_0' in a and 'WEIGHTS_0' in a:
                ji = accessor(js, bin_, a['JOINTS_0']).reshape(len(pos), -1).astype(np.int64)
                wt = np.asarray(accessor(js, bin_, a['WEIGHTS_0']), np.float64).reshape(len(pos), -1)
                if wt.max() > 1.0001:
                    wt = wt / 255.0
                v = np.concatenate([pos, np.ones((len(pos), 1))], 1)
                baked = np.zeros((len(pos), 3))
                for k in range(ji.shape[1]):
                    baked += wt[:, k:k + 1] * np.einsum('nij,nj->ni', mats[ji[:, k]], v)[:, :3]
                pos = baked
            idx = accessor(js, bin_, pr['indices']).astype(np.uint32).ravel() if 'indices' in pr else np.arange(len(pos), dtype=np.uint32)
            mat = pr.get('material')
            out.append({'pos': pos, 'uv': uv, 'col': col, 'idx': idx,
                        'mat': mat, 'js': js, 'glb': glb})
    return js, out


def main(argv):
    outdir, name = argv[0], argv[1]
    body = None
    parts = []
    rots = []
    i = 2
    while i < len(argv):
        k = argv[i]
        if k == '--body':
            body = argv[i + 1]
            i += 2
        elif k == '--rot':
            # joint:axis:degrees, the same form pose_char.py takes, so a character
            # can be given the same standing pose whether it is one part or four
            rots.append(argv[i + 1])
            i += 2
        elif k == '--part':
            path, joint = argv[i + 1].split(':')
            parts.append((path, joint))
            i += 2
        else:
            raise SystemExit('unexpected argument %r' % k)

    texdir = os.path.join(outdir, 'tex')
    os.makedirs(texdir, exist_ok=True)
    written, tex_files = {}, []

    def textures_for(js, glb):
        """Copy a part's textures out beside the mesh, once each."""
        glbdir = os.path.dirname(os.path.abspath(glb))
        mapping = {}
        for k, im in enumerate(js.get('images', [])):
            if 'uri' in im:
                data = open(os.path.join(glbdir, im['uri']), 'rb').read()
                fname = im['uri']
            else:
                bv = js['bufferViews'][im['bufferView']]
                start = bv.get('byteOffset', 0)
                data = open(glb, 'rb').read()[0:0]
                fname = '%s-%02d.png' % (name, k)
            if fname not in written:
                open(os.path.join(texdir, fname), 'wb').write(data)
                written[fname] = True
                tex_files.append(fname)
            mapping[k] = fname
        return mapping

    verts, indices, prims = [], [], []

    def add(glb, offset, part_rots=None):
        nonlocal vbase
        js, prims_out = skinned(glb, part_rots)
        mapping = textures_for(js, glb)
        materials = js.get('materials', [])
        textures = js.get('textures', [])

        def material_texture(mi):
            if mi is None or mi >= len(materials):
                return None
            pbr = materials[mi].get('pbrMetallicRoughness', {})
            if 'baseColorTexture' in pbr:
                return mapping.get(textures[pbr['baseColorTexture']['index']]['source'])
            return None

        for pr in prims_out:
            pos = pr['pos'] + offset
            block = np.zeros(len(pos), dtype=[('pos', '<f4', 3), ('uv', '<f4', 2), ('col', 'u1', 4)])
            block['pos'] = pos
            block['uv'] = pr['uv']
            block['col'][:, :3] = np.clip(pr['col'] * 255.0 + 0.5, 0, 255).astype(np.uint8)
            block['col'][:, 3] = 255
            prims.append({'tex': material_texture(pr['mat']),
                          'vstart': vbase, 'vcount': len(pos),
                          'istart': int(sum(p['icount'] for p in prims)), 'icount': len(pr['idx'])})
            verts.append(block)
            indices.append(pr['idx'] + vbase)
            vbase += len(pos)

    vbase = 0
    body_js, _ = skinned(body, rots)
    add(body, np.zeros(3), rots)
    for path, joint in parts:
        off = joint_position(body_js, joint, rots)
        add(path, off)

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
    main(sys.argv[1:])
