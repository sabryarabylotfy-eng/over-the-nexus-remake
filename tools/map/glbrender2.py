"""Higher-quality render of an apicula .glb map: supersampled, bilinear filtered,
lit by the game's own vertex colours with a shadow map on top."""
import sys, os, json, struct, math
import numpy as np
from PIL import Image

CT = {5120: ('i1', 1), 5121: ('u1', 1), 5122: ('i2', 2), 5123: ('u2', 2), 5125: ('u4', 4), 5126: ('f4', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def load_glb(path):
    d = open(path, 'rb').read()
    magic, ver, length = struct.unpack_from('<III', d, 0)
    off, js, bin_ = 12, None, b''
    while off < length:
        clen, ctype = struct.unpack_from('<II', d, off)
        ch = d[off+8:off+8+clen]
        if ctype == 0x4E4F534A: js = json.loads(ch)
        elif ctype == 0x004E4942: bin_ = ch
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
    if stride and stride != size*n:
        raw = np.frombuffer(bin_, dtype=np.uint8, count=count*stride, offset=start).reshape(count, stride)
        arr = np.ascontiguousarray(raw[:, :size*n]).view(np.dtype('<'+dt))
    else:
        arr = np.frombuffer(bin_, dtype=np.dtype('<'+dt), count=count*n, offset=start)
    arr = arr.reshape(count, n) if n > 1 else arr
    if a.get('normalized') and dt in ('u1', 'u2'):
        arr = arr.astype(np.float64) / (255.0 if dt == 'u1' else 65535.0)
    return arr

def bilinear(tex, u, v):
    th, tw = tex.shape[:2]
    x = (u % 1.0) * tw - 0.5
    y = (v % 1.0) * th - 0.5
    x0 = np.floor(x).astype(np.int64); y0 = np.floor(y).astype(np.int64)
    fx = (x - x0)[..., None]; fy = (y - y0)[..., None]
    x0 %= tw; y0 %= th; x1 = (x0+1) % tw; y1 = (y0+1) % th
    c00 = tex[y0, x0]; c10 = tex[y0, x1]; c01 = tex[y1, x0]; c11 = tex[y1, x1]
    return (c00*(1-fx)*(1-fy) + c10*fx*(1-fy) + c01*(1-fx)*fy + c11*fx*fy)

def load_prims(glb):
    js, bin_ = load_glb(glb)
    base = os.path.dirname(glb)
    texcache = {}
    prims = []
    for mesh in js['meshes']:
        for pr in mesh['primitives']:
            at = pr['attributes']
            pos = accessor(js, bin_, at['POSITION']).astype(np.float64)
            uv = accessor(js, bin_, at['TEXCOORD_0']).astype(np.float64) if 'TEXCOORD_0' in at else None
            col = accessor(js, bin_, at['COLOR_0']).astype(np.float64) if 'COLOR_0' in at else None
            idx = accessor(js, bin_, pr['indices']).astype(np.int64).ravel() if 'indices' in pr else None
            tex = None
            mid = pr.get('material')
            if mid is not None:
                pbr = js['materials'][mid].get('pbrMetallicRoughness', {})
                bct = pbr.get('baseColorTexture')
                if bct is not None:
                    uri = js['images'][js['textures'][bct['index']]['source']].get('uri')
                    if uri:
                        if uri not in texcache:
                            path = os.path.join(base, uri)
                            if os.path.exists(path):
                                im = Image.open(path).convert('RGB')
                                # The game's textures are 32-128 px. Upscale them with a
                                # good filter so a 1080p view is not sampling four texels
                                # per screen pixel. Same pixels, no redraw.
                                k = 4 if max(im.size) <= 128 else 2
                                im = im.resize((im.width*k, im.height*k), Image.LANCZOS)
                                texcache[uri] = np.asarray(im, np.float32)/255.0
                            else:
                                texcache[uri] = None
                        tex = texcache[uri]
            prims.append((pos, uv, col, idx, tex))
    return prims

def main(glb, out, W=1280, H=720, SS=2, fov=40.0, light=(-0.45, 0.8, 0.4), bg=(8, 12, 20),
         eye_override=None, target_override=None, f_override=None):
    prims = load_prims(glb)
    allpos = np.vstack([p[0] for p in prims])
    mn, mx = allpos.min(0), allpos.max(0)
    c = (mn+mx)/2; size = float(max(mx-mn))
    eye = np.array(eye_override, float) if eye_override is not None else np.array([c[0]-size*0.40, c[1]+size*0.52, c[2]+size*0.66])
    target = np.array(target_override, float) if target_override is not None else np.array(c)
    fwd = target-eye; fwd /= np.linalg.norm(fwd)
    up0 = np.array([0.0, 1.0, 0.0]); right = np.cross(fwd, up0); right /= np.linalg.norm(right)
    up2 = np.cross(right, fwd)
    f = float(f_override) if f_override is not None else 1.0/math.tan(math.radians(fov)/2)
    L = np.array(light, np.float64); L /= np.linalg.norm(L)
    w, h = W*SS, H*SS
    # ---- shadow map from the light, orthographic over the scene bounds
    SM = 1024
    lright = np.cross(L, np.array([0.0, 1.0, 0.0])); 
    if np.linalg.norm(lright) < 1e-6: lright = np.array([1.0, 0.0, 0.0])
    lright /= np.linalg.norm(lright); lup = np.cross(lright, L)
    lc = (mn+mx)/2; lsize = size*0.75
    def lproj(P):
        d = P - (lc - L*size*2.0)
        x = d @ lright; y = d @ lup; z = d @ L
        return (x/(lsize)+0.5, y/(lsize)+0.5, z)
    smap = np.full((SM, SM), np.inf, np.float32)
    for pos, uv, col, idx, tex in prims:
        tris = idx.reshape(-1, 3) if idx is not None else np.arange(len(pos)).reshape(-1, 3)
        for t in tris:
            P = pos[t]
            sx, sy, sz = lproj(P)
            x0 = np.maximum(0, np.floor(np.minimum(sx[0], np.minimum(sx[1], sx[2]))*SM)).astype(int)
            x1 = np.minimum(SM-1, np.ceil(np.maximum(sx[0], np.maximum(sx[1], sx[2]))*SM)).astype(int)
            y0 = np.maximum(0, np.floor(np.minimum(sy[0], np.minimum(sy[1], sy[2]))*SM)).astype(int)
            y1 = np.minimum(SM-1, np.ceil(np.maximum(sy[0], np.maximum(sy[1], sy[2]))*SM)).astype(int)
            if x1 <= x0 or y1 <= y0: continue
            xs = np.arange(x0, x1+1)+0.5; ys = np.arange(y0, y1+1)+0.5
            X, Y = np.meshgrid(xs/SM, ys/SM)
            ax, ay = sx[0], sy[0]; bx, by = sx[1], sy[1]; cx2, cy2 = sx[2], sy[2]
            den = (by-cy2)*(ax-cx2) + (cx2-bx)*(ay-cy2)
            if abs(den) < 1e-12: continue
            w0 = ((by-cy2)*(X-cx2) + (cx2-bx)*(Y-cy2))/den
            w1 = ((cy2-ay)*(X-cx2) + (ax-cx2)*(Y-cy2))/den
            w2 = 1-w0-w1
            m = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not m.any(): continue
            z = w0*sz[0]+w1*sz[1]+w2*sz[2]
            sub = smap[y0:y1+1, x0:x1+1]
            np.minimum(sub, np.where(m, z, np.inf), out=sub)
    # ---- main pass
    color = np.zeros((h, w, 3), np.float32); color[:] = np.array(bg, np.float32)/255.0
    depth = np.full((h, w), np.inf, np.float32)
    for pos, uv, col, idx, tex in prims:
        tris = idx.reshape(-1, 3) if idx is not None else np.arange(len(pos)).reshape(-1, 3)
        for t in tris:
            P = pos[t]
            d = P - eye
            x = d @ right; y = d @ up2; z = d @ fwd
            if np.any(z <= 1e-6): continue
            sx = w/2 + (x*f/z)*(h/2); sy = h/2 - (y*f/z)*(h/2)
            x0 = max(0, int(np.floor(sx.min()))); x1 = min(w-1, int(np.ceil(sx.max())))
            y0 = max(0, int(np.floor(sy.min()))); y1 = min(h-1, int(np.ceil(sy.max())))
            if x1 <= x0 or y1 <= y0: continue
            ax, ay = sx[0], sy[0]; bx, by = sx[1], sy[1]; cx2, cy2 = sx[2], sy[2]
            den = (by-cy2)*(ax-cx2) + (cx2-bx)*(ay-cy2)
            if abs(den) < 1e-12: continue
            X, Y = np.meshgrid(np.arange(x0, x1+1)+0.5, np.arange(y0, y1+1)+0.5)
            w0 = ((by-cy2)*(X-cx2) + (cx2-bx)*(Y-cy2))/den
            w1 = ((cy2-ay)*(X-cx2) + (ax-cx2)*(Y-cy2))/den
            w2 = 1-w0-w1
            m = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not m.any(): continue
            iz = 1.0/z; izp = w0*iz[0]+w1*iz[1]+w2*iz[2]
            zz = 1.0/np.maximum(izp, 1e-12)
            sub_depth = depth[y0:y1+1, x0:x1+1]
            vis = m & (zz < sub_depth)
            if not vis.any(): continue
            # world position for the shadow lookup
            Pw = (w0[..., None]*P[0] + w1[..., None]*P[1] + w2[..., None]*P[2])
            lx, ly, lz = lproj(Pw.reshape(-1, 3))
            lx = (lx*SM).astype(int).clip(0, SM-1); ly = (ly*SM).astype(int).clip(0, SM-1)
            lz = lz.reshape(Pw.shape[:2])
            occ = smap[ly.reshape(Pw.shape[:2]), lx.reshape(Pw.shape[:2])]
            shadow = np.where(lz > occ + 0.25, 0.72, 1.0)
            if tex is not None and uv is not None:
                u = (w0*uv[t][0, 0]*iz[0] + w1*uv[t][1, 0]*iz[1] + w2*uv[t][2, 0]*iz[2])*zz
                v = (w0*uv[t][0, 1]*iz[0] + w1*uv[t][1, 1]*iz[1] + w2*uv[t][2, 1]*iz[2])*zz
                base = bilinear(tex, u, v)
            else:
                base = np.full(Pw.shape, 0.6)
            if col is not None:
                vc = w0[..., None]*col[t[0]] + w1[..., None]*col[t[1]] + w2[..., None]*col[t[2]]
                base = base * vc
            shade = base * shadow[..., None]
            sub = color[y0:y1+1, x0:x1+1]
            sub[vis] = shade[vis]
            sub_depth[vis] = zz[vis]
    img = Image.fromarray(np.clip(color*255, 0, 255).astype(np.uint8)).resize((W, H), Image.LANCZOS)
    img.save(out)
    return out

if __name__ == '__main__':
    print('saved', main(sys.argv[1], sys.argv[2], SS=int(sys.argv[3]) if len(sys.argv) > 3 else 2))
