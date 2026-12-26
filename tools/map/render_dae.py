"""Render apicula's COLLADA conversion of a map. This is the reference path:
the geometry, the index order and the UVs come from apicula, not from our own
NSBMD primitive reader, so anything that differs is our bug."""
import sys, math, xml.etree.ElementTree as ET
import numpy as np
from PIL import Image

NS = {'c': 'http://www.collada.org/2005/11/COLLADASchema'}

def floats(el):
    return np.array([float(x) for x in el.text.split()], dtype=np.float64)

def load(dae):
    root = ET.parse(dae).getroot()
    g = root.find('.//c:geometry', NS)
    pos = tex = None
    for src in g.findall('.//c:source', NS):
        fa = src.find('c:float_array', NS)
        if fa is None: continue
        if src.get('id').endswith('positions'): pos = floats(fa).reshape(-1, 3)
        elif src.get('id').endswith('texcoords'): tex = floats(fa).reshape(-1, 2)
    mats = {}
    for m in root.findall('.//c:library_materials/c:material', NS):
        name = m.get('name') or m.get('id')
        inst = m.find('c:instance_effect', NS)
        eff = inst.get('url').lstrip('#') if inst is not None else ''
        mats[name] = eff
    # effect -> image
    eff_img = {}
    for eff in root.findall('.//c:effect', NS):
        img = eff.find('.//c:image', NS)
        if img is not None:
            eff_img[eff.get('id')] = img.get('init_from')
    matnames = {}
    for m in root.findall('.//c:library_materials/c:material', NS):
        matnames[m.get('id')] = m.get('name')
    prims = []
    for pl in g.findall('.//c:polylist', NS):
        mat = pl.get('material')
        vc = pl.find('c:vcount', NS)
        p = pl.find('c:p', NS)
        counts = [int(x) for x in vc.text.split()]
        idx = [int(x) for x in p.text.split()]
        prims.append((mat, counts, idx))
    return pos, tex, prims, mats, eff_img, matnames

def render(dae, out, W=1280, H=720, eye=None, target=None, fov=40.0, bg=(8, 12, 20)):
    pos, tex, prims, mats, eff_img, matnames = load(dae)
    mn, mx = pos.min(0), pos.max(0)
    c = (mn + mx) / 2
    size = float(max(mx - mn))
    if eye is None: eye = (c[0] - size*0.40, c[1] + size*0.52, c[2] + size*0.66)
    if target is None: target = tuple(c)
    import os
    base = os.path.dirname(dae)
    texcache = {}
    def teximg(name):
        if name in texcache: return texcache[name]
        path = os.path.join(base, name)
        im = Image.open(path).convert('RGB') if os.path.exists(path) else None
        texcache[name] = (np.asarray(im, np.float32)/255.0 if im is not None else None, im.size if im else (1,1))
        return texcache[name]
    eye = np.array(eye); target = np.array(target)
    fwd = target - eye; fwd /= np.linalg.norm(fwd)
    up = np.array([0.0, 1.0, 0.0]); right = np.cross(fwd, up); right /= np.linalg.norm(right)
    up2 = np.cross(right, fwd)
    f = 1.0/math.tan(math.radians(fov)/2)
    def project(p):
        d = p - eye
        x, y, z = d @ right, d @ up2, d @ fwd
        if z <= 1e-6: return None
        return (W/2 + (x*f/z)*(H/2), H/2 - (y*f/z)*(H/2), z)
    color = np.zeros((H, W, 3), np.float32); color[:] = np.array(bg, np.float32)/255.0
    depth = np.full((H, W), np.inf, np.float32)
    for mat, counts, idx in prims:
        # apicula names each material after its texture with _m appended
        # (bad_bu01_m) and writes the texture beside the .dae as bad_bu01.png.
        mname = None
        for k2, v2 in matnames.items():
            if k2 == mat: mname = v2
        imgname = None
        if mname:
            base_name = mname[:-2] if mname.endswith('_m') else mname
            imgname = base_name + '.png'
        tarr, (tw, th) = teximg(imgname) if imgname else (None, (1, 1))
        k = 0
        for n in counts:
            poly = idx[k:k+n]; k += n
            for t in range(1, n-1):
                tri = [poly[0], poly[t], poly[t+1]]
                pts = [pos[i] for i in tri]
                scr = [project(np.array(p)) for p in pts]
                if any(s is None for s in scr): continue
                xs = [s[0] for s in scr]; ys = [s[1] for s in scr]
                if max(xs) < 0 or min(xs) >= W or max(ys) < 0 or min(ys) >= H: continue
                ax, ay = scr[0][0], scr[0][1]; bx, by = scr[1][0], scr[1][1]; cx2, cy2 = scr[2][0], scr[2][1]
                den = (by-cy2)*(ax-cx2) + (cx2-bx)*(ay-cy2)
                if abs(den) < 1e-9: continue
                uv = [tex[i] if tex is not None and i < len(tex) else (0, 0) for i in tri]
                zs = [s[2] for s in scr]
                x0, x1 = max(0, int(min(xs))), min(W-1, int(max(xs))+1)
                y0, y1 = max(0, int(min(ys))), min(H-1, int(max(ys))+1)
                for y in range(y0, y1+1):
                    for x in range(x0, x1+1):
                        w0 = ((by-cy2)*(x-cx2) + (cx2-bx)*(y-cy2))/den
                        w1 = ((cy2-ay)*(x-cx2) + (ax-cx2)*(y-cy2))/den
                        w2 = 1.0-w0-w1
                        if w0 < 0 or w1 < 0 or w2 < 0: continue
                        z = w0*zs[0]+w1*zs[1]+w2*zs[2]
                        if z >= depth[y, x]: continue
                        depth[y, x] = z
                        u = w0*uv[0][0]+w1*uv[1][0]+w2*uv[2][0]
                        v = w0*uv[0][1]+w1*uv[1][1]+w2*uv[2][1]
                        if tarr is not None:
                            tx = int((u % 1.0)*(tw-1)); ty = int((v % 1.0)*(th-1))
                            color[y, x] = tarr[ty, tx]
                        else:
                            color[y, x] = (0.6, 0.6, 0.6)
    Image.fromarray(np.clip(color*255, 0, 255).astype(np.uint8)).save(out)
    return out

if __name__ == '__main__':
    print('saved', render(sys.argv[1], sys.argv[2]))
