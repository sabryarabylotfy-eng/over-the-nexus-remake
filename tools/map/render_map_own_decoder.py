"""Render a map's own NSBMD with its own textures, without the render-command list.

Map models in RPG3D_MAP stop the command-list parser early (they use an opcode the
logo model does not), so every mesh is drawn directly with the material that owns
it: mesh order and material order come from the file's own name lists, and the
texture for a mesh is picked by matching its UV extent to the model's texture sizes.
"""
import sys, math
import numpy as np
from PIL import Image
sys.path.insert(0, '/workspace/ygopro/remake/tools')
from nsbmd import NSBMD
from tex0 import all_textures
import render_logo as R

FIX = 4096.0
UV_SCALE = 16.0  # UVs are in 1/16 texel units, as everywhere else in this engine

def mesh_tex_map(model, texdims):
    uvs = R.uv_texture_mapping(model)
    out = {}
    for mi, (uw, vh) in uvs.items():
        best, bd = None, 1e9
        for name, (tw, th) in texdims.items():
            d = abs(uw - tw) + abs(vh - th)
            if d < bd:
                best, bd = name, d
        out[mi] = best
    return out

def render(path, out, W=1280, H=720, eye=None, target=None, fov=40.0, bg=(8,12,20,255)):
    ns = NSBMD(path)
    model = ns.models[0]
    texs = all_textures(path)
    texdims = {n: (im.width, im.height) for n, im, f, w, h in texs}
    teximg = {n: im.convert('RGBA') for n, im, f, w, h in texs}
    # A map model's meshes are named polygon0..N and its materials carry the
    # texture's own name with _m appended (bad_fl01_m -> bad_fl01). That pairing
    # comes from the file, not from a guess.
    mt = {}
    for i, mat in enumerate(model.materials):
        base = mat.name[:-2] if mat.name.endswith('_m') else mat.name
        mt[i] = base if base in texdims else None
    b = [v / FIX for v in model.bbox]
    cx, cy, cz = (b[0]+b[3])/2, (b[1]+b[4])/2, (b[2]+b[5])/2
    size = max(b[3]-b[0], b[4]-b[1], b[5]-b[2])
    if target is None: target = (cx, cy, cz)
    if eye is None: eye = (cx - size*0.40, cy + size*0.52, cz + size*0.66)
    color = np.zeros((H, W, 3), np.float32)
    color[:] = np.array(bg[:3], np.float32) / 255.0
    depth = np.full((H, W), np.inf, np.float32)
    up_scale = model.up_scale / FIX if model.up_scale else 1.0
    for mi, mesh in enumerate(model.meshes):
        tname = mt.get(mi)
        tex = teximg.get(tname)
        tw, th = (tex.width, tex.height) if tex else (1, 1)
        tarr = np.asarray(tex, np.float32) / 255.0 if tex else None
        for run in R.parse_mesh(mesh.cmds):
            if not isinstance(run, (list, tuple)) or len(run) != 2:
                continue
            ptype, verts = run
            if not verts:
                continue
            # The run's own primitive type decides how vertices become triangles:
            # list, strip, fan or quad strip. Passing None here made every run a
            # quad strip, which is where the stray triangles came from.
            for tri in R.prim_triangles(ptype, verts):
                # The model's bbox is in the same 1/4096 units as its vertices, so
                # both are divided by FIX and nothing else: scaling the vertices by
                # up_scale as well put the camera inside the geometry, which is what
                # produced the horizon and the dithered band.
                pts = [(v[0]/FIX, v[1]/FIX, v[2]/FIX) for v in tri]
                uv = [(v[3]/UV_SCALE, v[4]/UV_SCALE) for v in tri]
                scr = R.perspective(pts, eye, target, fov, W, H)
                if not scr or any(q is None for q in scr): continue
                xs = [p[0] for p in scr]; ys = [p[1] for p in scr]
                if max(xs) < 0 or min(xs) >= W or max(ys) < 0 or min(ys) >= H: continue
                x0, x1 = max(0, int(min(xs))), min(W-1, int(max(xs))+1)
                y0, y1 = max(0, int(min(ys))), min(H-1, int(max(ys))+1)
                if x1 <= x0 or y1 <= y0: continue
                ax, ay = scr[0][0], scr[0][1]; bx, by = scr[1][0], scr[1][1]; cx2, cy2 = scr[2][0], scr[2][1]
                # texels per pixel for this triangle, for a box filter: without it a
                # tiled floor at a distance turns into noise, which is what the first
                # captures showed.
                scr_area = abs((bx-ax)*(cy2-ay)-(cx2-ax)*(by-ay)) * 0.5
                uv_area = abs((uv[1][0]-uv[0][0])*(uv[2][1]-uv[0][1])-(uv[2][0]-uv[0][0])*(uv[1][1]-uv[0][1])) * 0.5
                tpp = ((uv_area * tw * th) / scr_area) ** 0.5 if scr_area > 1e-6 else 1.0
                box = max(1, int(round(tpp)))
                den = (by-cy2)*(ax-cx2) + (cx2-bx)*(ay-cy2)
                if abs(den) < 1e-9: continue
                zs = [p[2] for p in scr]
                iz = [1.0/max(z, 1e-6) for z in zs]
                uz = [uv[i][0]*iz[i] for i in range(3)]
                vz = [uv[i][1]*iz[i] for i in range(3)]
                for y in range(y0, y1+1):
                    for x in range(x0, x1+1):
                        w0 = ((by-cy2)*(x-cx2) + (cx2-bx)*(y-cy2)) / den
                        w1 = ((cy2-ay)*(x-cx2) + (ax-cx2)*(y-cy2)) / den
                        w2 = 1.0 - w0 - w1
                        if w0 < 0 or w1 < 0 or w2 < 0: continue
                        # Perspective-correct: interpolate 1/z, u/z and v/z, not u and v.
                        # Linear u,v in screen space is what turned the surfaces into noise.
                        izp = w0*iz[0] + w1*iz[1] + w2*iz[2]
                        if izp <= 0: continue
                        z = 1.0/izp
                        if z >= depth[y, x]: continue
                        depth[y, x] = z
                        u = (w0*uz[0] + w1*uz[1] + w2*uz[2]) * z
                        v = (w0*vz[0] + w1*vz[1] + w2*vz[2]) * z
                        if tarr is not None:
                            tx = int((u % 1.0) * (tw-1)); ty = int((v % 1.0) * (th-1))
                            if box <= 1:
                                c = tarr[ty, tx]
                            else:
                                h2 = box // 2
                                acc = tarr[max(0,ty-h2):ty+h2+1, max(0,tx-h2):tx+h2+1]
                                c = acc.reshape(-1, acc.shape[-1]).mean(axis=0)
                            # Map materials are opaque: a paletted texture's entry 0
                            # is transparent in the DS sense, but on a floor or a wall
                            # it is a colour, not a hole. Skipping it punched the
                            # dithered black bands through the whole frame.
                            color[y, x] = c[:3]
                        else:
                            color[y, x] = (0.7, 0.75, 0.8)
    Image.fromarray(np.clip(color*255, 0, 255).astype(np.uint8)).save(out)
    return out

if __name__ == '__main__':
    p = sys.argv[1]; out = sys.argv[2]
    render(p, out)
    print('saved', out)
