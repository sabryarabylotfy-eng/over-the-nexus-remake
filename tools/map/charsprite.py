"""Render a game character assembled from its own parts.

The player and the story characters are not one mesh in the ROM: the body, the
head and the face are three separate models that the game puts together at the
skeleton's neck joint. This loads each part, moves the head and the face onto the
neck position taken from the body's own joint chain, and renders the result with
the same renderer the map uses.

    python3 charsprite.py out.png <body.glb> <head.glb> [face.glb]
"""
import sys, os, json, struct, math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import spriterender as sr


def gltf_json(path):
    d = open(path, 'rb').read()
    _, _, length = struct.unpack_from('<III', d, 0)
    off = 12
    while off < length:
        clen, ctype = struct.unpack_from('<II', d, off)
        ch = d[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            return json.loads(ch)
        off += 8 + clen
    raise ValueError('no JSON chunk in ' + path)


def joint_world(glb, wanted):
    """World translation of a named joint in the rest pose, summed down its chain."""
    js = gltf_json(glb)
    nodes = js['nodes']
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i

    def find(name):
        for i, n in enumerate(nodes):
            if (n.get('name') or '').lower() == name:
                return i
        for i, n in enumerate(nodes):
            if name in (n.get('name') or '').lower():
                return i
        return None

    idx = find(wanted)
    if idx is None:
        raise KeyError('no joint named %r in %s' % (wanted, os.path.basename(glb)))
    total = np.zeros(3)
    while idx is not None:
        total += np.array(nodes[idx].get('translation', [0.0, 0.0, 0.0]), float)
        idx = parent.get(idx)
    return total


def render(out, body, head=None, face=None, W=360, H=620, SS=3, fov=34.0):
    parts = [(body, np.zeros(3))]
    neck = joint_world(body, 'neck')
    if head:
        parts.append((head, neck))
    if face:
        parts.append((face, neck))
    merged = []
    for path, off in parts:
        for pos, uv, col, idx, tex in sr.load_prims(path):
            merged.append((pos + off, uv, col, idx, tex))
    sr.load_prims = lambda _: merged  # main() asks for one file; hand it the assembly
    sr.main('assembled', out, W=W, H=H, SS=SS, fov=fov, sprite=True)
    return neck


if __name__ == '__main__':
    out = sys.argv[1]
    rest = sys.argv[2:]
    neck = render(out, rest[0], rest[1] if len(rest) > 1 else None, rest[2] if len(rest) > 2 else None)
    print('saved', out, 'neck at', np.round(neck, 3))
