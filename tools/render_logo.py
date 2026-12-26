"""Render the game's own NSBMD title logo (title_logo01_en) with its own textures,
bone matrices and render-command list. Nitro GX display lists, software raster."""
import struct, sys
import numpy as np
from PIL import Image
sys.path.insert(0, '/workspace/ygopro/remake/tools')
from nsbmd import NSBMD, namelist
from tex0 import all_textures

FIX = 4096.0

# material name -> texture name, from the model's own material and texture name lists
MAT_TEX = {
    'title_circle_n_m': 'tit_circle_new',
    'title_disc_m': 'tit_disc',
    'title_logo01_E_m': 'tit_logo01_E',
    'title_logo02_E_m': 'tit_logo02_E',
    'title_logo03_E_m': 'tit_logo03_E',
    'title_shineL_m': 'tit_shinL',
}


def mat_texture(name):
    if name in MAT_TEX:
        return MAT_TEX[name]
    if name.startswith('title_shineS'):
        return 'tit_shinS'
    return None


def s16(v):
    return v - 0x10000 if v & 0x8000 else v


def s10(v):
    v &= 0x3FF
    return v - 0x400 if v & 0x200 else v


def parse_bones(data, base):
    elem, dstart, names, count = namelist(data, base)
    bones = []
    for i in range(count):
        off = base + struct.unpack_from('<I', data, dstart + elem * i)[0]
        flags, m0 = struct.unpack_from('<Hh', data, off)
        o = off + 4
        t = not (flags & 1)
        rm = not (flags & 2)
        sc = not (flags & 4)
        rp = (flags >> 3) & 1
        tx = ty = tz = 0.0
        if t:
            tx, ty, tz = struct.unpack_from('<3i', data, o); o += 12
            tx /= FIX; ty /= FIX; tz /= FIX
        rot = np.eye(3)
        if rp:
            a, b = struct.unpack_from('<2h', data, o); o += 4
        elif rm:
            ms = struct.unpack_from('<8h', data, o); o += 16
            rot = np.array([[m0, ms[2], ms[5]],
                            [ms[0], ms[3], ms[6]],
                            [ms[1], ms[4], ms[7]]], dtype=np.float64) / FIX
        else:
            rot = np.array([[m0, 0, 0], [0, m0, 0], [0, 0, m0]], dtype=np.float64) / FIX
        sx = sy = sz = 1.0
        if sc:
            sx, sy, sz = struct.unpack_from('<3i', data, o); o += 12
            sx /= FIX; sy /= FIX; sz /= FIX
        m = np.eye(4)
        m[:3, :3] = rot @ np.diag([sx, sy, sz])
        m[:3, 3] = [tx, ty, tz]
        bones.append((names[i], m))
    return bones


def parse_render(data, off):
    cmds = []
    i = off
    while i < len(data):
        op = data[i]; i += 1
        low = op & 0x1F
        if low == 0x01:
            cmds.append(('end', []))
            break
        if low == 0x00:
            cmds.append(('nop', []))
            continue
        if low == 0x06:
            n = 3 + (1 if op & 0x40 else 0) + (1 if op & 0x20 else 0)
            cmds.append(('bone', op, list(data[i:i+n]))); i += n
        elif low == 0x02:
            cmds.append(('unk2', list(data[i:i+2]))); i += 2
        elif low == 0x03:
            cmds.append(('load', list(data[i:i+1]))); i += 1
        elif low == 0x04:
            cmds.append(('mat', list(data[i:i+1]))); i += 1
        elif low == 0x05:
            cmds.append(('mesh', list(data[i:i+1]))); i += 1
        elif low in (0x0B, 0x2B):
            cmds.append(('scaleup' if low == 0x0B else 'scaledown', []))
        elif low in (0x07, 0x08):
            cmds.append(('unk1', list(data[i:i+1]))); i += 1
        else:
            cmds.append(('unk%d' % low, []))
    return cmds


def parse_mesh(cmds):
    runs = []
    cur = None
    vx = vy = vz = 0
    u = v = 0
    r = g = b = 255
    i = 0
    n = len(cmds)
    while i + 4 <= n:
        ids = cmds[i:i+4]; i += 4
        for cid in ids:
            if cid == 0x40:
                if i + 4 > n: break
                w, = struct.unpack_from('<I', cmds, i); i += 4
                cur = (w & 3, [])
                runs.append(cur)
            elif cid == 0x41:
                cur = None
            elif cid == 0x23:
                if i + 8 > n: break
                w0, w1 = struct.unpack_from('<II', cmds, i); i += 8
                vx, vy, vz = s16(w0 & 0xFFFF), s16(w0 >> 16), s16(w1 & 0xFFFF)
                if cur: cur[1].append((vx, vy, vz, u, v, r, g, b))
            elif cid == 0x24:
                if i + 4 > n: break
                w, = struct.unpack_from('<I', cmds, i); i += 4
                vx, vy, vz = s10(w), s10(w >> 10), s10(w >> 20)
                if cur: cur[1].append((vx, vy, vz, u, v, r, g, b))
            elif cid in (0x25, 0x26, 0x27):
                if i + 4 > n: break
                w, = struct.unpack_from('<I', cmds, i); i += 4
                a, b2 = s16(w & 0xFFFF), s16(w >> 16)
                if cid == 0x25: vx, vy = a, b2
                elif cid == 0x26: vx, vz = a, b2
                else: vy, vz = a, b2
                if cur: cur[1].append((vx, vy, vz, u, v, r, g, b))
            elif cid == 0x22:
                if i + 4 > n: break
                w, = struct.unpack_from('<I', cmds, i); i += 4
                u, v = s16(w & 0xFFFF), s16(w >> 16)
            elif cid == 0x20:
                if i + 4 > n: break
                w, = struct.unpack_from('<I', cmds, i); i += 4
                r = min(255, ((w >> 0) & 0x1F) * 255 // 31)
                g = min(255, ((w >> 5) & 0x1F) * 255 // 31)
                b = min(255, ((w >> 10) & 0x1F) * 255 // 31)
            elif cid in (0x21, 0x29, 0x2A, 0x2B, 0x28, 0x30, 0x31, 0x32, 0x33, 0x34):
                if i + 4 > n: break
                i += 4
    return runs


def prim_triangles(ptype, verts):
    if ptype == 0:
        for k in range(0, len(verts) - 2, 3):
            yield verts[k], verts[k+1], verts[k+2]
    elif ptype == 1:
        for k in range(0, len(verts) - 3, 4):
            a, b, c, d = verts[k:k+4]
            yield a, b, c
            yield a, c, d
    elif ptype == 2:
        for k in range(len(verts) - 2):
            a, b, c = verts[k], verts[k+1], verts[k+2]
            if k % 2:
                a, b = b, a
            yield a, b, c
    else:               # quad strip: quads are (v[k], v[k+1], v[k+3], v[k+2])
        for k in range(0, len(verts) - 3, 2):
            a, b = verts[k], verts[k+1]
            c, d = verts[k+2], verts[k+3]
            yield a, b, d
            yield a, d, c


def uv_texture_mapping(model):
    """mesh index -> texture name, from each mesh's UV extent vs the model's own texture sizes."""
    m = {}
    for i, mesh in enumerate(model.meshes):
        runs = parse_mesh(mesh.cmds)
        us = [p[3] for _, vs in runs for p in vs]
        vs_ = [p[4] for _, vs in runs for p in vs]
        if not us:
            continue
        uw = (max(us) - min(us)) / 16.0
        vh = (max(vs_) - min(vs_)) / 16.0
        m[i] = (uw, vh)
    return m


def build_scene(path):
    ns = NSBMD(path)
    data = ns.data
    model = ns.models[0]
    bones = parse_bones(data, model.off + 0x40)
    cmds = parse_render(data, model.off + model.render_off)
    texdims = {n: (im.width, im.height) for n, im, f, w, h in all_textures(path)}
    uvs = uv_texture_mapping(model)
    # pick texture per mesh by matching UV extent to the model's own texture dimensions
    mesh_tex = {}
    for mi, (uw, vh) in uvs.items():
        best, bd = None, 1e9
        for name, (tw, th) in texdims.items():
            d = abs(uw - tw) + abs(vh - th)
            if d < bd:
                best, bd = name, d
        mesh_tex[mi] = best
    mat_tex = {mt.name: mat_texture(mt.name) for mt in model.materials}
    scene = []
    mat_stack = [np.eye(4) for _ in range(32)]
    cur = np.eye(4)
    mat_idx = None
    for item in cmds:
        kind = item[0]
        if kind == 'bone':
            op, params = item[1], item[2]
            if op & 0x40:
                cur = mat_stack[params[3]].copy()
            cur = cur @ bones[params[0]][1]
            if op & 0x20:
                slot = params[4] if (op & 0x40) else params[3]
                mat_stack[slot] = cur.copy()
            continue
        params = item[1]
        if kind == 'load':
            cur = mat_stack[params[0]].copy()
        elif kind == 'mat':
            mat_idx = params[0]
        elif kind == 'scaleup':
            k = model.up_scale / FIX
            cur = cur @ np.diag([k, k, k, 1.0])
        elif kind == 'scaledown':
            k = model.down_scale / FIX
            cur = cur @ np.diag([k, k, k, 1.0])
        elif kind == 'mesh':
            scene.append((params[0], mat_idx, cur.copy()))
    for mi, mat_idx, M in scene:
        if mat_idx is not None and mat_idx < len(model.materials):
            mesh_tex[mi] = mat_tex.get(model.materials[mat_idx].name) or mesh_tex.get(mi)
    return ns, model, scene, mesh_tex, texdims


def render(path, out, width=1600, bg=(0, 0, 0, 0), supersample=2, crop=True, only=None):
    ns, model, scene, mesh_tex, texdims = build_scene(path)
    texs = {n: np.asarray(im, dtype=np.float32) / 255.0 for n, im, f, w, h in all_textures(path)}
    tris = []
    for mi, mat_idx, M in scene:
        if only is not None and mi not in only:
            continue
        mesh = model.meshes[mi]
        texname = mesh_tex.get(mi)
        for ptype, verts in parse_mesh(mesh.cmds):
            for a, b, c in prim_triangles(ptype, verts):
                pts = []
                for v in (a, b, c):
                    p = M @ np.array([v[0] / FIX, v[1] / FIX, v[2] / FIX, 1.0])
                    pts.append(p)
                tris.append((texname, pts, (a[3], a[4]), (b[3], b[4]), (c[3], c[4])))
    print('draw calls', len(scene), 'triangles', len(tris))
    xs = [p[0] for t in tris for p in t[1]]
    ys = [p[1] for t in tris for p in t[1]]
    x0, x1, y0, y1 = min(xs), max(xs), min(ys), max(ys)
    print('bounds x %.2f..%.2f y %.2f..%.2f' % (x0, x1, y0, y1))
    aspect = (y1 - y0) / (x1 - x0)
    SS = supersample
    W = width * SS
    H = max(1, int(W * aspect))
    img = np.zeros((H, W, 4), dtype=np.float32)
    img[..., :] = np.array(bg, dtype=np.float32) / 255.0
    sx = (W - 1) / (x1 - x0)
    sy = (H - 1) / (y1 - y0)
    for texname, pts, ua, ub, uc in tris:
        p2 = [((p[0] - x0) * sx, (H - 1) - (p[1] - y0) * sy, p[2]) for p in pts]
        pa, pb, pc = p2
        minx = max(0, int(min(pa[0], pb[0], pc[0])))
        maxx = min(W - 1, int(max(pa[0], pb[0], pc[0])) + 1)
        miny = max(0, int(min(pa[1], pb[1], pc[1])))
        maxy = min(H - 1, int(max(pa[1], pb[1], pc[1])) + 1)
        if maxx < minx or maxy < miny:
            continue
        d = (pb[1]-pc[1])*(pa[0]-pc[0]) + (pc[0]-pb[0])*(pa[1]-pc[1])
        if abs(d) < 1e-9:
            continue
        yy, xx = np.mgrid[miny:maxy+1, minx:maxx+1]
        w0 = ((pb[1]-pc[1])*(xx-pc[0]) + (pc[0]-pb[0])*(yy-pc[1])) / d
        w1 = ((pc[1]-pa[1])*(xx-pc[0]) + (pa[0]-pc[0])*(yy-pc[1])) / d
        w2 = 1 - w0 - w1
        mask = (w0 >= -0.002) & (w1 >= -0.002) & (w2 >= -0.002)
        if not mask.any():
            continue
        arr = texs.get(texname)
        if arr is not None and arr[..., 3].max() < 0.02:
            arr = None      # blank texture: the material draws untextured (vertex colour)
        if arr is not None:
            th, tw = arr.shape[0], arr.shape[1]
            u = (w0 * ua[0] + w1 * ub[0] + w2 * uc[0]) / 16.0
            v = (w0 * ua[1] + w1 * ub[1] + w2 * uc[1]) / 16.0
            uu = np.clip(u, 0, tw - 1.001)
            vv = np.clip(v, 0, th - 1.001)
            x0i = uu.astype(int); y0i = vv.astype(int)
            fx = (uu - x0i)[..., None]; fy = (vv - y0i)[..., None]
            c00 = arr[y0i, x0i]; c10 = arr[y0i, np.minimum(x0i + 1, tw - 1)]
            c01 = arr[np.minimum(y0i + 1, th - 1), x0i]
            c11 = arr[np.minimum(y0i + 1, th - 1), np.minimum(x0i + 1, tw - 1)]
            col = (c00 * (1 - fx) * (1 - fy) + c10 * fx * (1 - fy)
                   + c01 * (1 - fx) * fy + c11 * fx * fy)
        else:
            col = np.ones((xx.shape[0], xx.shape[1], 4), dtype=np.float32)
        sub = img[miny:maxy+1, minx:maxx+1]
        sa = col[..., 3:4] * mask[..., None]
        sub[..., :3] = col[..., :3] * sa + sub[..., :3] * (1 - sa)
        sub[..., 3:4] = sa + sub[..., 3:4] * (1 - sa)
    im = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8), 'RGBA')
    if crop:
        bbox = im.getbbox()
        if bbox:
            im = im.crop(bbox)
    im = im.resize((width, max(1, int(width * im.height / im.width))), Image.LANCZOS)
    im.save(out)
    print('saved', out, im.size)
    return im


if __name__ == '__main__':
    render(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 1600)
