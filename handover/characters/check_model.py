#!/usr/bin/env python3
"""Measure a character .glb against the handover contract.

    python3 check_model.py your-model.glb

Reports height, where the feet sit, the origin, the joint names and the textures.
It cannot judge how a model looks; it catches the things that make one float,
sink, or arrive at the wrong size.
"""
import sys, json, struct
import numpy as np

CT = {5120: ('i1', 1), 5121: ('u1', 1), 5122: ('i2', 2), 5123: ('u2', 2), 5125: ('u4', 4), 5126: ('f4', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
JOINTS = ['root', 'hip', 'spine', 'neck', 'neck_spine', 'armL1', 'armL2', 'handL', 'armR1', 'armR2',
          'handR', 'legL1', 'legL2', 'footL', 'legR1', 'legR2', 'footR']


def load(path):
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
    stride = bv.get('byteStride')
    if stride and stride != size * n:
        raw = np.frombuffer(bin_, dtype=np.uint8, count=a['count'] * stride, offset=start).reshape(a['count'], stride)
        return np.ascontiguousarray(raw[:, :size * n]).view(np.dtype('<' + dt)).reshape(a['count'], n)
    return np.frombuffer(bin_, dtype=np.dtype('<' + dt), count=a['count'] * n, offset=start).reshape(a['count'], n)


def main(path):
    js, bin_ = load(path)
    pos = np.vstack([accessor(js, bin_, pr['attributes']['POSITION'])
                     for m in js['meshes'] for pr in m['primitives']])
    mn, mx = pos.min(0), pos.max(0)
    height = float(mx[1] - mn[1])
    names = [n.get('name', '') for n in js.get('nodes', [])]
    found = [j for j in JOINTS if j in names]
    textures = [i.get('uri', '(embedded)') for i in js.get('images', [])]

    print('file      ', path)
    print('height    ', round(height, 2), 'units   (contract: 13.5 to 15.5)')
    print('feet at y ', round(float(mn[1]), 3), '        (contract: about 0.0)')
    print('origin    ', 'x %.2f  z %.2f' % (-(mn[0] + mx[0]) / 2, -(mn[2] + mx[2]) / 2),
          '  (0 means centred over the feet)')
    print('joints    ', '%d of the %d the game animates: %s' % (len(found), len(JOINTS), ', '.join(found) or 'none'))
    print('textures  ', ', '.join(textures) or 'none')

    bad = []
    if not (13.5 <= height <= 15.5):
        bad.append('height is outside the contract range')
    if abs(float(mn[1])) > 0.3:
        bad.append('feet are not on y = 0')
    if abs((mn[0] + mx[0]) / 2) > 0.5 or abs((mn[2] + mx[2]) / 2) > 0.5:
        bad.append('not centred over the origin')
    if len(found) < len(JOINTS) // 2:
        bad.append('most of the game joint names are missing, so it cannot be animated by the game data')
    print()
    if bad:
        print('FAILED:')
        for b in bad:
            print('  -', b)
        return 1
    print('OK: this model meets the contract on every measurement here.')
    return 0


if __name__ == '__main__':
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
