"""Render one map for the web slice, with one camera used for both the picture and
the client's projection.

The camera used to be written into crs01-camera.json by one piece of code and
applied to the render by another, and the two disagreed (different eye, different
field of view), so a sprite drawn on the picture by the client did not land where
the geometry put it. Here the camera is computed once, handed to the renderer, and
written out unchanged.

    python3 render_crs01.py [glb] [outdir]
"""
import sys, os, json, math
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glbrender2 as G

GLB = sys.argv[1] if len(sys.argv) > 1 else '/tmp/crs/out/crs01.glb'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/OverTheNexus/app/public/map'
W, H, SS, FOV = 1600, 1200, 2, 46.0

prims = G.load_prims(GLB)
allpos = np.vstack([p[0] for p in prims])
mn, mx = allpos.min(0), allpos.max(0)
c = (mn + mx) / 2.0
size = float(max(mx - mn))

# The game's own view of a street: low and looking along it, not down on the town.
eye = np.array([c[0], c[1] + size * 0.42, c[2] + size * 0.95])
target = np.array(c, float)
fwd = target - eye; fwd /= np.linalg.norm(fwd)
up0 = np.array([0.0, 1.0, 0.0])
right = np.cross(fwd, up0); right /= np.linalg.norm(right)
up2 = np.cross(right, fwd)
f = 1.0 / math.tan(math.radians(FOV) / 2)

G.main(GLB, os.path.join(OUT, 'crs01.png'), W=W, H=H, SS=SS, fov=FOV,
       eye_override=eye, target_override=target, f_override=f)

json.dump({'eye': eye.tolist(), 'target': target.tolist(), 'right': right.tolist(),
           'up': up2.tolist(), 'fwd': fwd.tolist(), 'f': f, 'fov': FOV, 'W': W, 'H': H,
           'bbox_min': mn.tolist(), 'bbox_max': mx.tolist()},
          open(os.path.join(OUT, 'crs01-camera.json'), 'w'))
print('rendered', os.path.join(OUT, 'crs01.png'), 'camera written, f =', round(f, 4))
