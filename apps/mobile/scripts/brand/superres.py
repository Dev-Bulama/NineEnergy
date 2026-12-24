"""
Rebuild the logo at high resolution from the original artwork (design/reference/00-logo.jpg).

The original is small: the emblem is ~320 px wide, too small for a 1024 px app icon. Enlarging
it directly gives soft edges; tracing it gives wobbly ones. Instead, every pixel gets a soft
"how much is this pixel each brand colour" score (the JPG's in-between edge pixels say where
an edge falls inside a pixel). Those scores are enlarged 8x and each enlarged pixel takes the
colour that scores highest. Every part keeps its exact outline (contour), sharp at any size.
The small flame keeps its yellow-to-orange gradient.

Outputs (git-tracked, inputs to make_assets.py):
  design/brand/emblem-hd.png     emblem, transparent, 1600 px tall
  design/brand/wordmark-hd.png   "THE NINE ENERGY / OIL GAS ELECTRICITY", black ink, transparent

Usage (from the repo root): python3 apps/mobile/scripts/brand/superres.py
Needs: Python 3, Pillow, numpy.
"""
import os

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
SRC = os.path.join(ROOT, 'design/reference/00-logo.jpg')
BRAND = os.path.join(ROOT, 'design/brand')
SCALE = 8

EMBLEM_BOX = (125, 70, 462, 494)  # same box as scripts/extract-logo.py
DISC = (293, 325, 152)  # emblem disc (centre x, centre y, radius) in the JPG
WORD_BOX = (462, 120, 930, 494)

# Brand colours of the emblem, sampled from the logo. "paper" is the background.
PALETTE = [
    ('paper', (247, 247, 247)),
    ('red', (220, 67, 22)),
    ('white', (245, 245, 245)),
    ('black', (0, 0, 0)),
    ('yellow', (249, 223, 52)),
    ('blue', (14, 128, 199)),
    ('lightblue', (80, 194, 242)),
]


def soften(a):
    """3x3 binomial blur (numpy only): evens out JPG noise before enlarging."""
    p = np.pad(a, 1, mode='edge')
    a = (p[:-2, 1:-1] + 2 * p[1:-1, 1:-1] + p[2:, 1:-1]) / 4
    p = np.pad(a, 1, mode='edge')
    return (p[1:-1, :-2] + 2 * p[1:-1, 1:-1] + p[1:-1, 2:]) / 4


def up(a, scale):
    h, w = a.shape
    return np.array(Image.fromarray(a.astype(np.float32), 'F').resize((w * scale, h * scale), Image.BICUBIC))


def emblem():
    src = Image.open(SRC).convert('RGB').crop(EMBLEM_BOX)
    rgb = np.array(src).astype(np.float32)
    h, w = rgb.shape[:2]
    ys, xs = np.mgrid[0:h, 0:w].astype(np.float32)

    # Inside the disc, near-white is the "9"; outside, it is the paper. (Both are white-ish.)
    cx, cy, r = DISC
    dist = np.sqrt((xs + EMBLEM_BOX[0] - cx) ** 2 + (ys + EMBLEM_BOX[1] - cy) ** 2)
    inside = np.clip(r - dist + 0.5, 0, 1)

    # Each pixel is explained as a mix of two brand colours (edge pixels are part one, part
    # the other); the mix decides how much each colour scores there. "pale" stands for both
    # the white "9" and the paper; the disc tells them apart afterwards.
    R, G, B = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    area = (xs > w * 0.1) & (xs < w * 0.42) & (ys > h * 0.36) & (ys < h * 0.74)
    colours = [  # (class index, rgb, allowed where)
        (None, (246, 246, 246), None),  # pale: paper (0) or white (2)
        (1, PALETTE[1][1], None),
        (3, PALETTE[3][1], None),
        (4, PALETTE[4][1], None),
        (5, PALETTE[5][1], None),
        (6, PALETTE[6][1], None),
        # the small flame's gradient, light top to orange bottom, only in its own area
        (len(PALETTE), (252, 232, 170), area),
        (len(PALETTE), (246, 176, 52), area),
    ]
    best = np.full((h, w), np.inf, np.float32)
    pick_i = np.zeros((h, w), np.int8)
    pick_j = np.zeros((h, w), np.int8)
    pick_t = np.zeros((h, w), np.float32)
    for i, (_, ci, ai) in enumerate(colours):
        for j, (_, cj, aj) in enumerate(colours):
            if j < i:
                continue
            ci_, cj_ = np.array(ci, np.float32), np.array(cj, np.float32)
            dv = ci_ - cj_
            n2 = float((dv**2).sum()) or 1.0
            t = np.clip(((rgb - cj_) * dv).sum(-1) / n2, 0, 1)
            res = ((rgb - (t[..., None] * ci_ + (1 - t[..., None]) * cj_)) ** 2).sum(-1)
            for a in (ai, aj):
                if a is not None:
                    res = np.where(a, res, np.inf)
            better = res < best
            best = np.where(better, res, best)
            pick_i = np.where(better, i, pick_i)
            pick_j = np.where(better, j, pick_j)
            pick_t = np.where(better, t, pick_t)
    n_cls = len(PALETTE) + 1
    scores = [np.zeros((h, w), np.float32) for _ in range(n_cls)]
    for k, (cls, _, _) in enumerate(colours):
        part = np.where(pick_i == k, pick_t, 0) + np.where(pick_j == k, 1 - pick_t, 0)
        if pick_i is not None and k == 0:
            scores[0] += part * (1 - inside)  # paper outside the disc
            scores[2] += part * inside  # the "9" inside it
        else:
            scores[cls] += part
    scores = [soften(s) for s in scores]

    big = [up(s, SCALE) for s in scores]
    labels = np.argmax(np.stack(big), 0).astype(np.uint8)
    H, W = labels.shape
    out = np.zeros((H, W, 4), np.uint8)
    for i, (_name, col) in enumerate(PALETTE):
        out[labels == i, :3] = col
    smooth = np.array(src.resize((W, H), Image.BICUBIC))
    f = labels == len(PALETTE)
    out[f, :3] = smooth[f]
    out[..., 3] = np.where(labels == 0, 0, 255)  # paper -> transparent

    img = Image.fromarray(out, 'RGBA')
    img = img.crop(img.getchannel('A').getbbox())
    img = img.resize((round(img.width * 1600 / img.height), 1600), Image.LANCZOS)
    img.save(os.path.join(BRAND, 'emblem-hd.png'), optimize=True)
    print('emblem-hd.png', img.size)


def wordmark():
    src = Image.open(SRC).convert('L').crop(WORD_BOX)
    lum = np.array(src).astype(np.float32)
    ink = np.clip((235 - lum) / 200, 0, 1)  # 1 = black ink, 0 = paper
    big = up(soften(ink), SCALE)
    out = np.zeros(big.shape + (4,), np.uint8)
    out[..., 3] = np.where(big > 0.5, 255, 0)
    img = Image.fromarray(out, 'RGBA')
    img = img.crop(img.getchannel('A').getbbox())
    img = img.resize((2000, round(img.height * 2000 / img.width)), Image.LANCZOS)
    img.save(os.path.join(BRAND, 'wordmark-hd.png'), optimize=True)
    print('wordmark-hd.png', img.size)


if __name__ == '__main__':
    emblem()
    wordmark()
