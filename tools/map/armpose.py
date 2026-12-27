"""Measure how a character's arms hang, and solve the turn that matches another.

The pose is four joint turns on the game's own skeleton. What matters is not the
number of degrees but the direction the arm actually points in the world once the
skin is computed, so this measures that direction - shoulder joint to hand joint,
in the model's own space - for two models and solves the turns that put the second
where the first already is.

    python3 armpose.py arm npc07.glb --rot armL1:z:-62 --rot armR1:z:62 \
        --rot armL2:z:-8 --rot armR2:z:8
    python3 armpose.py solve player01_body.glb --target-from npc07.glb

Nothing here changes a model; it prints what it measured and what it solved.
"""
import sys, os, json, math, argparse
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from export_mesh import load_glb
from assemble_char import worlds


def joint_world(js, rots, name):
    for i, n in enumerate(js['nodes']):
        if (n.get('name') or '').lower() == name.lower():
            return worlds(js, rots)[i][:3, 3]
    return None


def arm_dirs(glb, rots):
    """Unit direction of each arm, shoulder to hand, in the model's own space."""
    js, _ = load_glb(glb)
    out = {}
    for side, sh, hd in (('L', 'armL1', 'handL'), ('R', 'armR1', 'handR')):
        a = joint_world(js, rots, sh)
        b = joint_world(js, rots, hd)
        if a is None or b is None:
            continue
        v = b - a
        n = np.linalg.norm(v)
        if n > 1e-6:
            out[side] = v / n
    return out


def angle_from_vertical(v):
    """How far the arm is from hanging straight down, in degrees."""
    down = np.array([0.0, -1.0, 0.0])
    c = float(np.clip(np.dot(v, down), -1.0, 1.0))
    return math.degrees(math.acos(c))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['arm', 'solve'])
    ap.add_argument('glb')
    ap.add_argument('--rot', action='append', default=[])
    ap.add_argument('--target-from', default='')
    ap.add_argument('--target-rot', action='append', default=[])
    a = ap.parse_args()

    if a.cmd == 'arm':
        for side, v in arm_dirs(a.glb, a.rot).items():
            print('%s arm direction %s  %.1f degrees from straight down'
                  % (side, np.round(v, 3), angle_from_vertical(v)))
        return

    target = arm_dirs(a.target_from, a.target_rot)
    js, _ = load_glb(a.glb)
    best = None
    # the same two joints the pose uses, solved over a grid: the upper arm's turn
    # does nearly all of it, the forearm's trims the elbow
    for upper in range(-120, -9, 1):
        for fore in range(-30, 11, 2):
            rots = ['armL1:z:%d' % upper, 'armR1:z:%d' % -upper,
                    'armL2:z:%d' % fore, 'armR2:z:%d' % -fore]
            got = arm_dirs(a.glb, rots)
            if 'L' not in got or 'L' not in target:
                continue
            err = float(np.linalg.norm(got['L'] - target['L']))
            if best is None or err < best[0]:
                best = (err, upper, fore, got)
    if not best:
        print('no joint named armL1 in this model: it carries no arm rig')
        return
    err, upper, fore, got = best
    print('target  L %s (%.1f deg from down)' % (np.round(target['L'], 3), angle_from_vertical(target['L'])))
    print('solved  armL1:z:%d  armR1:z:%d  armL2:z:%d  armR2:z:%d' % (upper, -upper, fore, -fore))
    print('result  L %s (%.1f deg from down)  error %.4f'
          % (np.round(got['L'], 3), angle_from_vertical(got['L']), err))
    if 'R' in got and 'R' in target:
        print('        R %s against target %s' % (np.round(got['R'], 3), np.round(target['R'], 3)))


if __name__ == '__main__':
    main()
