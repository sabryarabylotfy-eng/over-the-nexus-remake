"""Read a Nitro NSBCA animation and pose a model with it.

apicula decodes the model files but panics on these, so this is our own reader.
The format was taken from apicula's own parser (src/nitro/animation.rs and
rotation.rs), which reads them correctly before failing to write them out; the
layout below is that parser, ported to Python.

    from nsbca import read, pose
    anim = read(open('cha_m01.nsbca','rb').read())
    anim.num_frames, len(anim.objects)
    trs = pose(anim, 30)          # frame 30: per-object translation/rotation/scale

A rotation is a 3x3 matrix stored as either a "pivot" (an axis plus a cos/sin
pair) or a "basis" (an orthonormal basis packed into five u16s); both are decoded
here exactly as apicula does, so nothing about the pose is invented.
"""
import struct

import numpy as np


def _bits(x, a, b):
    return (x >> a) & ((1 << (b - a)) - 1)


def _fix16(x, sign_bits, int_bits, frac_bits=12):
    # 1 sign bit, int_bits integer bits, frac_bits fractional bits, two's complement
    total = 1 + int_bits + frac_bits
    if x & (1 << (total - 1)):
        x -= 1 << total
    return x / float(1 << frac_bits)


def _fix32(x, sign_bits, int_bits, frac_bits=12):
    total = 1 + int_bits + frac_bits
    if x & (1 << (total - 1)):
        x -= 1 << total
    return x / float(1 << frac_bits)


def pivot_mat(select, neg, a, b):
    if select >= 9:
        return np.array([[-a, 0, 0], [0, 0, 0], [0, 0, 0]], float)
    o = 1.0 if _bits(neg, 0, 1) == 0 else -1.0
    c = b if _bits(neg, 1, 2) == 0 else -b
    d = a if _bits(neg, 2, 3) == 0 else -a
    rows = {
        0: [[o, 0, 0], [0, a, b], [0, c, d]],
        1: [[0, o, 0], [a, 0, b], [c, 0, d]],
        2: [[0, 0, o], [a, b, 0], [c, d, 0]],
        3: [[0, a, b], [o, 0, 0], [0, c, d]],
        4: [[a, 0, b], [0, o, 0], [c, 0, d]],
        5: [[a, b, 0], [0, 0, o], [c, d, 0]],
        6: [[0, a, b], [0, c, d], [o, 0, 0]],
        7: [[a, 0, b], [c, 0, d], [0, o, 0]],
        8: [[a, b, 0], [c, d, 0], [0, 0, o]],
    }
    return np.array(rows[select], float)


def basis_mat(v):
    input_ = [v[4], v[0], v[1], v[2], v[3]]
    out = [0] * 6
    for i in range(5):
        out[i] = _bits(input_[i], 3, 16)
        out[5] = (out[5] << 3) | _bits(input_[i], 0, 3)
    f = lambda x: _fix16(x, 1, 0, 12)
    a = np.array([f(out[1]), f(out[2]), f(out[3])])
    b = np.array([f(out[4]), f(out[0]), f(out[5])])
    c = np.cross(a, b)
    return np.array([a, b, c]).T      # columns a, b, c


class Curve:
    """One channel: constant, a list of samples, or nothing at all."""

    def __init__(self, kind, value=None, start=0, end=0, rate=0, values=None):
        self.kind = kind
        self.value = value
        self.start = start
        self.end = end
        self.rate = rate
        self.values = values or []

    def at(self, frame):
        if self.kind == "none":
            return None
        if self.kind == "const":
            return self.value
        # samples sit every 2**rate frames from start; a frame outside the range
        # takes the nearest end, which is what the DS does
        if frame <= self.start:
            return self.values[0]
        if frame >= self.end:
            return self.values[-1]
        idx = (frame - self.start) >> self.rate
        if idx >= len(self.values) - 1:
            return self.values[-1]
        return self.values[idx]


class TRS:
    def __init__(self):
        self.trans = [Curve("none")] * 3
        self.rotation = Curve("none")
        self.scale = [Curve("none")] * 3


class Animation:
    def __init__(self, name, num_frames, objects):
        self.name = name
        self.num_frames = num_frames
        self.objects = objects


def read(data, name=""):
    assert data[:4] == b"BCA0", "not an NSBCA"
    header_size = struct.unpack_from("<H", data, 12)[0]
    num_anims = struct.unpack_from("<H", data, 14)[0]
    offsets = [struct.unpack_from("<I", data, header_size + 4 * i)[0] for i in range(num_anims)]
    return _read_jnt0(data, offsets[0], name)


def _read_jnt0(data, base, name):
    stamp = data[base:base + 4]
    assert stamp == b"J\0AC", "expected a J0AC chunk, got %r" % stamp
    num_frames, num_objects = struct.unpack_from("<HH", data, base + 4)
    unknown, pivot_off, basis_off = struct.unpack_from("<III", data, base + 8)
    object_offs = struct.unpack_from("<%dH" % num_objects, data, base + 20)
    pivot_data = base + pivot_off
    basis_data = base + basis_off

    def fetch_matrix(x):
        mode = _bits(x, 15, 16)
        idx = _bits(x, 0, 15)
        if mode == 1:
            selneg, a, b = struct.unpack_from("<HHH", data, pivot_data + idx * 6)
            return pivot_mat(_bits(selneg, 0, 4), _bits(selneg, 4, 8),
                             _fix16(a, 1, 3, 12), _fix16(b, 1, 3, 12))
        v = struct.unpack_from("<5H", data, basis_data + idx * 10)
        return basis_mat(v)

    objects = []
    for off in object_offs:
        cur = base + off
        flags, dummy, index = struct.unpack_from("<HBB", data, cur)
        cur += 4
        trs = TRS()
        animated = _bits(flags, 0, 1) == 0
        if not animated:
            objects.append(trs)
            continue

        trans_animated = _bits(flags, 1, 3) == 0
        trans_const = [_bits(flags, 3, 4) != 0, _bits(flags, 4, 5) != 0, _bits(flags, 5, 6) != 0]
        rot_animated = _bits(flags, 6, 8) == 0
        rot_const = _bits(flags, 8, 9) != 0
        scale_animated = _bits(flags, 9, 11) == 0
        scale_const = [_bits(flags, 11, 12) != 0, _bits(flags, 12, 13) != 0, _bits(flags, 13, 14) != 0]

        if trans_animated:
            for i in range(3):
                if trans_const[i]:
                    v = struct.unpack_from("<I", data, cur)[0]; cur += 4
                    trs.trans[i] = Curve("const", _fix32(v, 1, 19, 12))
                else:
                    info = struct.unpack_from("<I", data, cur)[0]; cur += 4
                    off2 = struct.unpack_from("<I", data, cur)[0]; cur += 4
                    start, end, rate, width = _curve_info(info)
                    n = (end - start) >> rate
                    p = base + off2
                    if width == 0:
                        vals = [_fix32(struct.unpack_from("<I", data, p + 4 * k)[0], 1, 19, 12) for k in range(n)]
                    else:
                        vals = [_fix16(struct.unpack_from("<H", data, p + 2 * k)[0], 1, 3, 12) for k in range(n)]
                    trs.trans[i] = Curve("samples", start=start, end=end, rate=rate, values=vals)

        if rot_animated:
            if rot_const:
                v = struct.unpack_from("<H", data, cur)[0]; cur += 4
                trs.rotation = Curve("const", fetch_matrix(v))
            else:
                info = struct.unpack_from("<I", data, cur)[0]; cur += 4
                off2 = struct.unpack_from("<I", data, cur)[0]; cur += 4
                start, end, rate, width = _curve_info(info)
                n = (end - start) >> rate
                p = base + off2
                vals = [fetch_matrix(struct.unpack_from("<H", data, p + 2 * k)[0]) for k in range(n)]
                trs.rotation = Curve("samples", start=start, end=end, rate=rate, values=vals)

        if scale_animated:
            for i in range(3):
                if scale_const[i]:
                    v = struct.unpack_from("<I", data, cur)[0]; cur += 8
                    trs.scale[i] = Curve("const", _fix32(v, 1, 19, 12))
                else:
                    info = struct.unpack_from("<I", data, cur)[0]; cur += 4
                    off2 = struct.unpack_from("<I", data, cur)[0]; cur += 4
                    start, end, rate, width = _curve_info(info)
                    n = (end - start) >> rate
                    p = base + off2
                    if width == 0:
                        vals = [_fix32(struct.unpack_from("<I", data, p + 8 * k)[0], 1, 19, 12) for k in range(n)]
                    else:
                        vals = [_fix16(struct.unpack_from("<H", data, p + 4 * k)[0], 1, 3, 12) for k in range(n)]
                    trs.scale[i] = Curve("samples", start=start, end=end, rate=rate, values=vals)

        objects.append(trs)
    return Animation(name, num_frames, objects)


def _curve_info(x):
    start = _bits(x, 0, 16)
    end = _bits(x, 16, 28)
    width = _bits(x, 28, 30)
    rate = _bits(x, 30, 32)
    return start, end, rate, width


def pose(anim, frame):
    """Per-object (translation, 3x3 rotation, scale) at one frame."""
    out = []
    for o in anim.objects:
        t = [c.at(frame) if c.kind != "none" else None for c in o.trans]
        r = o.rotation.at(frame)
        s = [c.at(frame) if c.kind != "none" else None for c in o.scale]
        out.append((t, r, s))
    return out
