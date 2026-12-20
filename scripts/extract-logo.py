"""
Extract brand assets from design/reference/00-logo.jpg.

Outputs (design/brand/ and apps/web/public/brand/):
  emblem.png        512px transparent emblem (flame + 9 + lightning + wave)
  emblem@1024.png   1024px transparent emblem
  emblem.svg        colour vector trace of the emblem (vtracer)
  logo-full.png     emblem + wordmark, transparent (for light backgrounds)
  favicon-32.png, apple-touch-icon.png, icon-192.png, icon-512.png (black bg, for PWA/app)

Background removal is a flood-fill from the image border so that the white "9"
inside the emblem is preserved.

Usage: python3 scripts/extract-logo.py   (vtracer optional: pip install vtracer)
"""
import os
import shutil
import sys
from collections import deque

from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'design/reference/00-logo.jpg')
OUT = os.path.join(ROOT, 'design/brand')
WEB = os.path.join(ROOT, 'apps/web/public/brand')

EMBLEM_BOX = (125, 70, 462, 494)   # measured from colour bbox (135..451, 80..483) + padding
FULL_BOX = (125, 70, 925, 494)
# Emblem disc in source coordinates (centre, radius) — protects the white "9".
DISC = (293, 325, 152)


def disc_protect(offset_x, offset_y):
    cx, cy, r = DISC
    return lambda x, y: (x + offset_x - cx) ** 2 + (y + offset_y - cy) ** 2 < r * r


def remove_bg(img, tol=40, protect=None):
    """Flood-fill near-white pixels connected to the border -> transparent.

    `protect(x, y)` returns True for pixels the fill must never enter (the white
    "9" touches the emblem's outline, so the disc interior is protected).
    """
    img = img.convert('RGBA')
    w, h = img.size
    px = img.load()
    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        q.append((x, 0)); q.append((x, h - 1))
    for y in range(h):
        q.append((0, y)); q.append((w - 1, y))

    def is_bg(p):
        r, g, b, _ = p
        return r > 255 - tol and g > 255 - tol and b > 255 - tol

    while q:
        x, y = q.popleft()
        i = y * w + x
        if seen[i]:
            continue
        seen[i] = 1
        if not is_bg(px[x, y]) or (protect and protect(x, y)):
            continue
        px[x, y] = (0, 0, 0, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx]:
                q.append((nx, ny))

    # Soften the JPEG fringe: shrink alpha by 1px and feather it.
    alpha = img.getchannel('A').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.6))
    img.putalpha(alpha)
    return img


def square(img, size, bg=None, pad=0.0):
    canvas = Image.new('RGBA', (size, size), bg or (0, 0, 0, 0))
    inner = int(size * (1 - 2 * pad))
    im = img.copy()
    im.thumbnail((inner, inner), Image.LANCZOS)
    canvas.alpha_composite(im, ((size - im.width) // 2, (size - im.height) // 2))
    return canvas


def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(WEB, exist_ok=True)
    src = Image.open(SRC).convert('RGB')

    emblem = remove_bg(src.crop(EMBLEM_BOX), protect=disc_protect(*EMBLEM_BOX[:2]))
    emblem = emblem.crop(emblem.getbbox())
    square(emblem, 1024).save(os.path.join(OUT, 'emblem@1024.png'), optimize=True)
    square(emblem, 512).save(os.path.join(OUT, 'emblem.png'), optimize=True)

    full = remove_bg(src.crop(FULL_BOX), protect=disc_protect(*FULL_BOX[:2]))
    full = full.crop(full.getbbox())
    full.save(os.path.join(OUT, 'logo-full.png'), optimize=True)

    black = (10, 10, 10, 255)
    square(emblem, 32, black, 0.04).save(os.path.join(OUT, 'favicon-32.png'))
    square(emblem, 180, black, 0.1).save(os.path.join(OUT, 'apple-touch-icon.png'))
    square(emblem, 192, black, 0.1).save(os.path.join(OUT, 'icon-192.png'))
    square(emblem, 512, black, 0.1).save(os.path.join(OUT, 'icon-512.png'))

    try:
        import vtracer
        tmp = os.path.join(OUT, '_trace_src.png')
        square(emblem, 512).save(tmp)
        cfg = vtracer.Config(
            hierarchical='stacked', mode='spline', filter_speckle=6, color_precision=6,
            layer_difference=24, corner_threshold=60, length_threshold=4.0,
            splice_threshold=45, path_precision=2,
        )
        cfg.convert_file(tmp, os.path.join(OUT, 'emblem.svg'))
        os.remove(tmp)
    except ImportError:
        print('vtracer not installed; skipping SVG (pip install vtracer)', file=sys.stderr)

    for f in os.listdir(OUT):
        shutil.copy(os.path.join(OUT, f), os.path.join(WEB, f))
    print('Brand assets written to', OUT, 'and', WEB)


if __name__ == '__main__':
    main()
