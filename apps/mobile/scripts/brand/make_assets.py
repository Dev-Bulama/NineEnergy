"""
App icons, splash screens and store graphics for Android and iOS, from the high-resolution
logo (run superres.py first if design/brand/emblem-hd.png or wordmark-hd.png change).

On the app's dark background the emblem's black stripe would vanish, so wherever it sits on
dark it gets a light contour that follows its exact outline (flame tip included).

Writes (all git-tracked):
  Android  android/app/src/main/res/
    mipmap-*/ic_launcher.png, ic_launcher_round.png     launcher icon (Android 7)
    mipmap-*/ic_launcher_foreground|background|monochrome.png + mipmap-anydpi-v26/*.xml
                                                        adaptive + themed icon (Android 8+, 13+)
    drawable-*/ic_notification.png                      status-bar icon for pushes
    drawable-*/splash_icon.png, splash_branding.png     splash screen
  iOS      ios/NineEnergy/Images.xcassets/
    AppIcon.appiconset (light, dark, tinted), SplashEmblem.imageset, SplashWordmark.imageset
  App      src/assets/emblem.png (@2x, @3x)             the emblem the app's Logo shows
  Stores   fastlane/metadata/android/en-US/images/icon.png, featureGraphic.png
  Preview  docs/screenshots/stage-13-mobile/60-app-icons.png, 61-splash-android.png,
           62-splash-ios.png

Usage (from the repo root): python3 apps/mobile/scripts/brand/make_assets.py
Needs: Python 3, Pillow, numpy. (The preview sheets use the Inter font if it is installed.)
"""
import json
import os

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../../../..'))
MOBILE = os.path.join(ROOT, 'apps/mobile')
BRAND = os.path.join(ROOT, 'design/brand')
RES = os.path.join(MOBILE, 'android/app/src/main/res')
XCASSETS = os.path.join(MOBILE, 'ios/NineEnergy/Images.xcassets')
SHOTS = os.path.join(ROOT, 'docs/screenshots/stage-13-mobile')

BG = (5, 5, 5)  # app background (packages/shared tokens: bg #050505)
SURFACE = (14, 14, 14)
YELLOW = (251, 188, 4)
CONTOUR = (245, 245, 245)  # the white of the "9"
DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

EMBLEM = Image.open(os.path.join(BRAND, 'emblem-hd.png')).convert('RGBA')
WORDMARK = Image.open(os.path.join(BRAND, 'wordmark-hd.png')).convert('RGBA')


# ── building blocks ──────────────────────────────────────────────────────────────────────


def contoured(width=0.03, colour=CONTOUR):
    """The emblem with a contour of `width` (share of its height) hugging its outline."""
    pad = round(EMBLEM.height * width) + 4
    src = Image.new('RGBA', (EMBLEM.width + 2 * pad, EMBLEM.height + 2 * pad), (0, 0, 0, 0))
    src.alpha_composite(EMBLEM, (pad, pad))
    alpha = src.getchannel('A')
    r = EMBLEM.height * width
    # Round dilation: blur the silhouette, keep everything within r of it. Anti-aliased edge.
    blurred = np.array(alpha.filter(ImageFilter.GaussianBlur(r / 2)), np.float32) / 255
    edge = 0.0228  # where a straight edge's blur falls to at distance r (sigma = r/2)
    ring = np.clip((blurred - edge) / (edge * 0.9) + 0.5, 0, 1)
    out = Image.new('RGBA', src.size, colour + (0,))
    out.putalpha(Image.fromarray((ring * 255).astype(np.uint8)))
    out.alpha_composite(src)
    return out.crop(out.getchannel('A').getbbox())


def silhouette(holes=('white', 'yellow', 'lightblue')):
    """One-colour emblem for themed icons and the status bar. The "9", the bolt and the wave
    are cut out so it still reads as the logo in a single colour."""
    a = np.array(EMBLEM).astype(int)
    rgb, alpha = a[..., :3], a[..., 3]
    near = lambda c, tol=60: ((rgb - np.array(c)) ** 2).sum(-1) < tol * tol  # noqa: E731
    cut = np.zeros(alpha.shape, bool)
    h, w = alpha.shape
    ys, xs = np.mgrid[0:h, 0:w]
    flame = (xs < w * 0.42) & (ys > h * 0.36) & (ys < h * 0.74)  # the small flame stays solid
    if 'white' in holes:
        cut |= near((245, 245, 245)) & ~flame
    if 'yellow' in holes:  # the bolt only (right half), not the small flame
        right = np.arange(alpha.shape[1])[None, :] > alpha.shape[1] * 0.5
        cut |= near((249, 223, 52), 70) & right
    if 'lightblue' in holes:
        cut |= near((80, 194, 242))
    m = Image.fromarray(np.where(cut, 0, alpha).astype(np.uint8))
    m = m.filter(ImageFilter.MedianFilter(5))
    out = Image.new('RGBA', EMBLEM.size, (255, 255, 255, 0))
    out.putalpha(m)
    return out


def fit(img, box_w, box_h):
    s = min(box_w / img.width, box_h / img.height)
    return img.resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.LANCZOS)


def place(canvas, img, cx, cy):
    canvas.alpha_composite(img, (round(cx - img.width / 2), round(cy - img.height / 2)))


def glow(size, strength=0.16):
    """Dark tile with a faint warm glow behind the emblem."""
    w, h = size
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d = np.sqrt(((xx - w / 2) / w) ** 2 + ((yy - h * 0.46) / h) ** 2)
    k = np.clip(1 - d / 0.55, 0, 1) ** 2 * strength
    base = np.array(BG, np.float32)
    col = base * (1 - k[..., None]) + np.array(YELLOW, np.float32) * k[..., None] * 0.55
    return Image.fromarray(col.astype(np.uint8), 'RGB').convert('RGBA')


def mask_shape(size, shape):
    m = Image.new('L', (size * 4, size * 4), 0)
    d = ImageDraw.Draw(m)
    if shape == 'circle':
        d.ellipse((0, 0, size * 4 - 1, size * 4 - 1), fill=255)
    else:  # rounded square
        d.rounded_rectangle((0, 0, size * 4 - 1, size * 4 - 1), radius=size * 4 * 0.2, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def save(img, *parts):
    path = os.path.join(*parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, optimize=True)
    return path


# ── the designs, at any pixel size ───────────────────────────────────────────────────────

MARK = contoured()
# On the white launcher tile the "9" would merge into the background at the top of the
# emblem, so there the emblem gets a thin light-grey outline instead of the white contour.
ICON_BG = (255, 255, 255)
ICON_MARK = contoured(0.012, (206, 206, 206))


def white_tile(size):
    return Image.new('RGBA', size, ICON_BG + (255,))


def icon_tile(px):
    """Full-bleed square app icon on white (iOS, Play Store, the adaptive icon's look)."""
    tile = white_tile((px, px))
    place(tile, fit(ICON_MARK, px * 0.62, px * 0.66), px / 2, px * 0.5)
    return tile


def adaptive_foreground(px):
    """108dp layer; the launcher shows the middle 72dp and may mask it to any shape. The mark
    stays inside the 66dp safe circle, so the flame tip is never cut off."""
    layer = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    place(layer, fit(ICON_MARK, px * 0.5, px * 0.56), px / 2, px / 2)
    return layer


def monochrome(px):
    layer = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    place(layer, fit(silhouette(), px * 0.46, px * 0.52), px / 2, px / 2)
    return layer


def legacy(px, shape):
    tile = icon_tile(px)
    out = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    out.paste(tile, (0, 0), mask_shape(px, shape))
    return out


def splash_icon(px):
    """Android 12+ splash icon: 288dp canvas, shown inside a 192dp circle."""
    layer = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    place(layer, fit(MARK, px * 0.5, px * 0.6), px / 2, px / 2)
    return layer


def white_wordmark():
    w = Image.new('RGBA', WORDMARK.size, CONTOUR + (0,))
    w.putalpha(WORDMARK.getchannel('A'))
    return w


def branding(px_w, px_h):
    layer = Image.new('RGBA', (px_w, px_h), (0, 0, 0, 0))
    place(layer, fit(white_wordmark(), px_w * 0.9, px_h), px_w / 2, px_h / 2)
    return layer


# ── Android ───────────────────────────────────────────────────────────────────────────────


def android():
    for name, d in DENSITIES.items():
        mip = os.path.join(RES, f'mipmap-{name}')
        save(legacy(round(48 * d), 'rounded'), mip, 'ic_launcher.png')
        save(legacy(round(48 * d), 'circle'), mip, 'ic_launcher_round.png')
        save(adaptive_foreground(round(108 * d)), mip, 'ic_launcher_foreground.png')
        save(white_tile((round(108 * d),) * 2), mip, 'ic_launcher_background.png')
        save(monochrome(round(108 * d)), mip, 'ic_launcher_monochrome.png')
        draw = os.path.join(RES, f'drawable-{name}')
        note = Image.new('RGBA', (round(24 * d),) * 2, (0, 0, 0, 0))
        place(note, fit(silhouette(('white',)), 24 * d * 0.92, 24 * d * 0.92), note.width / 2, note.height / 2)
        save(note, draw, 'ic_notification.png')
        save(splash_icon(round(288 * d)), draw, 'splash_icon.png')
        save(branding(round(200 * d), round(80 * d)), draw, 'splash_branding.png')
    xml = """<?xml version="1.0" encoding="utf-8"?>
<!-- Generated by scripts/brand/make_assets.py -->
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />
</adaptive-icon>
"""
    for f in ('ic_launcher.xml', 'ic_launcher_round.xml'):
        path = os.path.join(RES, 'mipmap-anydpi-v26', f)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        open(path, 'w').write(xml)


# ── iOS ───────────────────────────────────────────────────────────────────────────────────


def ios():
    icon = os.path.join(XCASSETS, 'AppIcon.appiconset')
    save(icon_tile(1024).convert('RGB'), icon, 'AppIcon-1024.png')  # no transparency allowed
    dark = Image.new('RGBA', (1024, 1024), (0, 0, 0, 0))  # iOS 18 dark: system adds the backdrop
    place(dark, fit(MARK, 1024 * 0.62, 1024 * 0.66), 512, 512)
    save(dark, icon, 'AppIcon-1024-dark.png')
    tinted = Image.new('RGBA', (1024, 1024), (0, 0, 0, 255))  # iOS 18 tinted: greyscale
    place(tinted, fit(silhouette(), 1024 * 0.58, 1024 * 0.62), 512, 512)
    save(tinted.convert('L'), icon, 'AppIcon-1024-tinted.png')
    entry = lambda f, look=None: {  # noqa: E731
        'filename': f,
        'idiom': 'universal',
        'platform': 'ios',
        'size': '1024x1024',
        **({'appearances': [{'appearance': 'luminosity', 'value': look}]} if look else {}),
    }
    contents = {
        'images': [
            entry('AppIcon-1024.png'),
            entry('AppIcon-1024-dark.png', 'dark'),
            entry('AppIcon-1024-tinted.png', 'tinted'),
        ],
        'info': {'author': 'xcode', 'version': 1},
    }
    json.dump(contents, open(os.path.join(icon, 'Contents.json'), 'w'), indent=2)

    def imageset(name, make, pt_w, pt_h):
        folder = os.path.join(XCASSETS, f'{name}.imageset')
        images = []
        for scale in (1, 2, 3):
            f = f'{name}@{scale}x.png' if scale > 1 else f'{name}.png'
            save(make(pt_w * scale, pt_h * scale), folder, f)
            images.append({'filename': f, 'idiom': 'universal', 'scale': f'{scale}x'})
        json.dump({'images': images, 'info': {'author': 'xcode', 'version': 1}},
                  open(os.path.join(folder, 'Contents.json'), 'w'), indent=2)

    def emblem_img(w, h):
        layer = Image.new('RGBA', (w, h), (0, 0, 0, 0))
        place(layer, fit(MARK, w, h), w / 2, h / 2)
        return layer

    imageset('SplashEmblem', emblem_img, 128, 160)
    imageset('SplashWordmark', branding, 200, 80)


# ── the app's own logo, store graphics ───────────────────────────────────────────────────


def app_and_store():
    assets = os.path.join(MOBILE, 'src/assets')
    # 160 pt: big enough for the startup screen (src/components/ui.js Startup), sharp in the header.
    for scale, suffix in ((1, ''), (2, '@2x'), (3, '@3x')):
        px = 160 * scale
        layer = Image.new('RGBA', (px, px), (0, 0, 0, 0))
        place(layer, fit(MARK, px, px), px / 2, px / 2)
        save(layer, assets, f'emblem{suffix}.png')

    play = os.path.join(MOBILE, 'fastlane/metadata/android/en-US/images')
    save(icon_tile(512).convert('RGB'), play, 'icon.png')
    fg = glow((1024, 500), 0.2).convert('RGBA')
    place(fg, fit(MARK, 300, 330), 250, 250)
    place(fg, fit(white_wordmark(), 520, 300), 690, 250)
    save(fg.convert('RGB'), play, 'featureGraphic.png')


# ── preview sheets (what the user sees) ──────────────────────────────────────────────────


def font(size, bold=False):
    for f in ('/usr/share/fonts/opentype/inter/Inter-Bold.otf' if bold else
              '/usr/share/fonts/opentype/inter/Inter-Regular.otf',
              '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else
              '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'):
        if os.path.exists(f):
            return ImageFont.truetype(f, size)
    return ImageFont.load_default()


def label(d, xy, text, size=26, fill=(200, 200, 200), bold=False):
    f = font(size, bold)
    w = d.textlength(text, font=f)
    d.text((xy[0] - w / 2, xy[1]), text, font=f, fill=fill)


def previews():
    W, H = 1560, 980
    sheet = Image.new('RGBA', (W, H), (24, 24, 27, 255))
    d = ImageDraw.Draw(sheet)
    label(d, (W / 2, 36), 'App icons', 40, (255, 255, 255), True)
    S = 220  # icon size on the sheet

    def put(img, cx, cy, caption, sub=None):
        place(sheet, img, cx, cy)
        label(d, (cx, cy + S / 2 + 22), caption, 24, (235, 235, 235), True)
        if sub:
            label(d, (cx, cy + S / 2 + 54), sub, 20, (160, 160, 165))

    row1, row2 = 250, 650
    xs = [W * (i + 0.5) / 5 for i in range(5)]
    # Android: the adaptive icon as launchers mask it, then themed and legacy.
    fgbg = Image.alpha_composite(white_tile((432, 432)), adaptive_foreground(432)).crop((72, 72, 360, 360))
    circle = fgbg.resize((S, S), Image.LANCZOS)
    c = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    c.paste(circle, (0, 0), mask_shape(S, 'circle'))
    put(c, xs[0], row1, 'Android', 'adaptive, circle')
    sq = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sq.paste(circle, (0, 0), mask_shape(S, 'rounded'))
    put(sq, xs[1], row1, 'Android', 'adaptive, rounded')
    themed = Image.new('RGBA', (432, 432), (225, 232, 210, 255))
    mono = monochrome(432)
    tint = Image.new('RGBA', mono.size, (50, 62, 36, 255))
    tint.putalpha(mono.getchannel('A'))
    themed.alpha_composite(tint)
    th = themed.crop((72, 72, 360, 360)).resize((S, S), Image.LANCZOS)
    t2 = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    t2.paste(th, (0, 0), mask_shape(S, 'circle'))
    put(t2, xs[2], row1, 'Android 13+', 'themed icon')
    put(legacy(S, 'rounded'), xs[3], row1, 'Android 7', 'legacy icon')
    bar = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(bar).rounded_rectangle((0, S * 0.3, S, S * 0.7), radius=24, fill=(40, 40, 44, 255))
    note = Image.new('RGBA', (96, 96), (0, 0, 0, 0))
    place(note, fit(silhouette(('white',)), 88, 88), 48, 48)
    place(bar, note.resize((64, 64), Image.LANCZOS), S * 0.22, S / 2)
    ImageDraw.Draw(bar).text((S * 0.42, S * 0.42), '9:41', font=font(30, True), fill=(240, 240, 240))
    put(bar, xs[4], row1, 'Status bar', 'push notification icon')
    # iOS: light, dark and tinted, with the system's rounded corners.
    ios_mask = mask_shape(S, 'rounded')
    light = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    light.paste(icon_tile(S), (0, 0), ios_mask)
    put(light, xs[0], row2, 'iPhone', 'home screen')
    darkbg = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    db = Image.new('RGBA', (S, S), (28, 28, 30, 255))
    place(db, fit(MARK, S * 0.62, S * 0.66), S / 2, S / 2)
    darkbg.paste(db, (0, 0), ios_mask)
    put(darkbg, xs[1], row2, 'iPhone', 'dark icons (iOS 18)')
    tb = Image.new('RGBA', (S, S), (16, 20, 34, 255))
    tm = fit(silhouette(), S * 0.58, S * 0.62)
    tcol = Image.new('RGBA', tm.size, (150, 190, 255, 255))
    tcol.putalpha(tm.getchannel('A'))
    place(tb, tcol, S / 2, S / 2)
    t3 = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    t3.paste(tb, (0, 0), ios_mask)
    put(t3, xs[2], row2, 'iPhone', 'tinted icons (iOS 18)')
    play = icon_tile(S)
    p2 = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    p2.paste(play, (0, 0), mask_shape(S, 'rounded'))
    put(p2, xs[3], row2, 'Play Store', '512 × 512')
    put(fit(MARK, S * 0.8, S), xs[4], row2, 'In the app', 'header logo')
    save(sheet.convert('RGB'), SHOTS, '60-app-icons.png')

    # Splash screens at phone size (390 × 844 pt, drawn at 2x).
    pw, ph = 780, 1688
    a = Image.new('RGBA', (pw, ph), BG + (255,))
    place(a, fit(MARK, 2 * 288 * 0.5, 2 * 288 * 0.6), pw / 2, ph / 2)
    place(a, branding(2 * 200, 2 * 80), pw / 2, ph - 2 * 40 - 80)
    save(a.convert('RGB'), SHOTS, '61-splash-android.png')
    i = Image.new('RGBA', (pw, ph), BG + (255,))
    place(i, fit(MARK, 2 * 128, 2 * 160), pw / 2, ph / 2)
    place(i, branding(2 * 200, 2 * 80), pw / 2, ph - 2 * 34 - 2 * 48 - 80)
    save(i.convert('RGB'), SHOTS, '62-splash-ios.png')


if __name__ == '__main__':
    android()
    ios()
    app_and_store()
    previews()
    print('done')
