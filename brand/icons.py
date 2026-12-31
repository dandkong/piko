# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow>=10", "numpy>=1.26", "scipy>=1.11"]
# ///
"""Generate Piko's product icons from the full portrait: uv run brand/icons.py."""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

BRAND = Path(__file__).resolve().parent
APP = BRAND.parent / 'apps' / 'mobile'
# Cubic curves in the original 1254 px artwork, following the chin above the wings.
CHIN = [
    [(965, 833), (888, 896), (735, 951), (582, 952)],
    [(582, 952), (464, 953), (333, 922), (277, 875)],
]


def extract_head(source: Image.Image) -> Image.Image:
    if source.size != (1254, 1254):
        raise ValueError('Update the chin path and crop for the new source dimensions.')
    rgb = np.array(source.convert('RGB'), dtype=np.float32)
    # The two cream eye discs are enclosed by blue feathers, not background.
    inside = ndimage.binary_fill_holes(rgb[..., 2] - rgb[..., 0] > 10)
    solid = ndimage.binary_erosion(inside, iterations=3)
    edge = ndimage.binary_dilation(inside, iterations=3) & ~solid
    # Unmix the paper colour on the antialiased rim to avoid a halo on dark tabs.
    def nearest(region):
        y, x = ndimage.distance_transform_edt(~region, return_distances=False, return_indices=True)
        return rgb[y[edge], x[edge]]

    fg, bg = nearest(solid), nearest(~(inside | edge))
    delta = fg - bg
    coverage = ((rgb[edge] - bg) * delta).sum(-1) / np.maximum((delta**2).sum(-1), 1)
    alpha = inside.astype(np.float32)
    alpha[edge] = np.clip(coverage, 0, 1)
    a = alpha[edge, None]
    rgb[edge] = np.where(a < 0.24, fg, (rgb[edge] - bg * (1 - a)) / np.maximum(0.24, a))
    rgb[~(inside | edge)] = 0

    mask = Image.new('L', tuple(n * 4 for n in source.size))
    points = [(0, 0), (source.width, 0), (source.width, 840)]
    t = np.linspace(0, 1, 300)[:, None]
    for curve in CHIN:
        p, q, r, s = np.array(curve)
        points.extend(((1-t)**3*p + 3*t*(1-t)**2*q + 3*t*t*(1-t)*r + t**3*s).tolist())
    points.append((0, 857))
    ImageDraw.Draw(mask).polygon([(round(4*x), round(4*y)) for x, y in points], fill=255)
    alpha = np.minimum(alpha * 255, np.asarray(mask.resize(source.size, Image.Resampling.LANCZOS)))
    head = Image.fromarray(np.uint8(np.dstack((rgb.clip(0, 255), alpha)).round()))
    square = Image.new('RGBA', (988, 988))
    square.alpha_composite(head.crop((126, 100, 1114, 967)), (0, 59))
    return square


def main():
    with Image.open(BRAND / 'Piko.png') as source:
        head = extract_head(source)
    background = json.loads((APP / 'app.json').read_text('utf-8'))['expo']['android']['adaptiveIcon']['backgroundColor']

    def export(path, size, scale=1.0, opaque=False):
        side = round(size * scale)
        image = Image.new('RGBA', (size, size), background if opaque else None)
        image.alpha_composite(head.resize((side, side), Image.Resampling.LANCZOS), ((size - side) // 2,) * 2)
        if opaque:
            image = image.convert('RGB')
        image.save(APP / path, optimize=True)

    export('assets/mascot.png', 1024)  # Also the transparent master used by Expo for favicon.ico.
    export('assets/icon.png', 1024, 0.84, opaque=True)
    export('public/apple-touch-icon.png', 180, 0.84, opaque=True)
    for size in (192, 512):
        export(f'public/pwa-{size}.png', size)
    # Keep the entire head, including the tilted ear, in each platform's safe circle.
    export('assets/adaptive-icon.png', 1024, 0.55)
    export('public/pwa-maskable-512.png', 512, 0.72, opaque=True)


if __name__ == '__main__':
    main()
