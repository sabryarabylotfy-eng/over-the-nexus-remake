"""Upscale a map's own textures, and make a normal map for each.

The textures in the ROM are 8 to 128 pixels square. This runs Real-ESRGAN x4plus
over each one - a detail-synthesising model, not a resample - so the surface reads
as concrete and wood under the light instead of one flat colour. Every pixel of
layout comes from the game's own texture; the fine detail inside it is the model's.

    python3 upscale_textures.py <in dir> <out dir> [--limit N] [--scale 4]

Needs torch, torchvision, basicsr and realesrgan, and the weights at
/tmp/RealESRGAN_x4plus.pth (67 MB, fetched once). After that it runs offline.
"""
import sys, os, types, argparse, time
import numpy as np
from PIL import Image, ImageFilter

# basicsr imports a module newer torchvision dropped; give it the one function it wants.
import torchvision.transforms.functional as TF
_shim = types.ModuleType('torchvision.transforms.functional_tensor')
_shim.rgb_to_grayscale = TF.rgb_to_grayscale
sys.modules['torchvision.transforms.functional_tensor'] = _shim

from basicsr.archs.rrdbnet_arch import RRDBNet            # noqa: E402
from realesrgan import RealESRGANer                        # noqa: E402

WEIGHTS = '/tmp/RealESRGAN_x4plus.pth'


def upscaler():
    model = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=23, num_grow_ch=32, scale=4)
    return RealESRGANer(scale=4, model_path=WEIGHTS, model=model, tile=0, tile_pad=10, pre_pad=0, half=False)


def normal_map(img, strength=2.0):
    """A normal map from the upscaled colour's own luminance, so relief follows the
    texture's own detail rather than an invented pattern."""
    a = np.asarray(img.convert('L'), np.float32) / 255.0
    dx = np.zeros_like(a); dy = np.zeros_like(a)
    dx[:, 1:-1] = (a[:, 2:] - a[:, :-2]) * 0.5
    dy[1:-1, :] = (a[2:, :] - a[:-2, :]) * 0.5
    n = np.dstack([-dx * strength, -dy * strength, np.ones_like(a)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))


def main(src, dst, limit=None, scale=4):
    os.makedirs(dst, exist_ok=True)
    up = upscaler() if scale == 4 else None
    files = sorted(f for f in os.listdir(src) if f.lower().endswith('.png'))
    if limit:
        files = files[:limit]
    t0 = time.time()
    for i, f in enumerate(files):
        im = Image.open(os.path.join(src, f))
        alpha = im.getchannel('A') if im.mode in ('RGBA', 'LA') else None
        rgb = im.convert('RGB')
        if up:
            out, _ = up.enhance(np.array(rgb), outscale=4)
            big = Image.fromarray(out)
        else:
            big = rgb.resize((rgb.width * scale, rgb.height * scale), Image.LANCZOS)
        # A synthesised edge is what makes a cut-out fringe, so the mask is never the
        # model's: it is the game's own mask, scaled nearest, so a hard edge stays hard.
        # The colour is then sharpened back to the contrast the game's own pixels have
        # at the same on-screen size, because a 4x image resampled down is softer.
        big = big.filter(ImageFilter.UnsharpMask(radius=1.6, percent=95, threshold=0))
        if alpha is not None:
            a = alpha.resize(big.size, Image.NEAREST)
            big = big.convert('RGBA')
            big.putalpha(a)
        big.save(os.path.join(dst, f), optimize=True)
        normal_map(big).save(os.path.join(dst, f.replace('.png', '-n.png')), optimize=True)
        if (i + 1) % 10 == 0:
            print('  %d/%d  %.0f s' % (i + 1, len(files), time.time() - t0), flush=True)
    print('upscaled %d textures in %.1f s -> %s' % (len(files), time.time() - t0, dst))


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('src'); ap.add_argument('dst')
    ap.add_argument('--limit', type=int); ap.add_argument('--scale', type=int, default=4)
    a = ap.parse_args()
    main(a.src, a.dst, a.limit, a.scale)
