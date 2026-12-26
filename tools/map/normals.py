"""Write a tangent-space normal map from a map texture, at the texture's own size.

Nothing is invented: the slopes come from the texture's own luminance, so the
normal map adds relief that the pixels already describe and nothing else.

    python3 normals.py <tex dir> <out dir> <name.png> [--strength 2.0]
"""
import sys, os, argparse
import numpy as np
from PIL import Image


def normal_map(path, out, strength=2.0):
    img = Image.open(path).convert('RGB')
    a = np.asarray(img, float) / 255.0
    lum = a @ np.array([0.299, 0.587, 0.114])
    # sobel slopes, wrapped so a tiling texture stays seamless
    gx = (np.roll(lum, -1, 1) - np.roll(lum, 1, 1)) * 0.5
    gy = (np.roll(lum, -1, 0) - np.roll(lum, 1, 0)) * 0.5
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(lum)
    ln = np.sqrt(nx * nx + ny * ny + nz * nz)
    rgb = np.stack([nx / ln, ny / ln, nz / ln], -1)
    rgb = ((rgb * 0.5 + 0.5) * 255.0).round().clip(0, 255).astype(np.uint8)
    Image.fromarray(rgb, 'RGB').save(out)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('texdir')
    ap.add_argument('outdir')
    ap.add_argument('names', nargs='+')
    ap.add_argument('--strength', type=float, default=2.0)
    a = ap.parse_args()
    os.makedirs(a.outdir, exist_ok=True)
    for n in a.names:
        src = os.path.join(a.texdir, n)
        out = os.path.join(a.outdir, n.replace('.png', '-n.png'))
        normal_map(src, out, a.strength)
        print('wrote', out, Image.open(out).size)


if __name__ == '__main__':
    main()
