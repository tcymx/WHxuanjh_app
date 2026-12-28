#!/usr/bin/env python3
"""Generate the PWA / launcher icon set for 江城宣讲汇 (requires Pillow).

Run from the project root: python scripts/generate-icons.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

GREEN_TOP = (17, 116, 86)
GREEN_BOTTOM = (8, 78, 58)
RING = (34, 131, 101)
RING_SOFT = (27, 121, 93)
CREAM = (248, 244, 232)
LIME = (217, 239, 124)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def make_icon(px: int, content_scale: float = 1.0) -> Image.Image:
    """Draw at 4x and downsample. Full-bleed green background for safe masking."""
    ss = 4
    w = px * ss
    base = Image.new("RGB", (w, w), GREEN_BOTTOM)
    draw = ImageDraw.Draw(base)

    # Soft vertical green gradient.
    for y in range(w):
        t = y / max(1, w - 1)
        draw.line([(0, y), (w, y)], fill=lerp(GREEN_TOP, GREEN_BOTTOM, t))

    # Quiet concentric arcs in the bottom-right corner.
    for radius, width, color in ((0.43, 0.030, RING_SOFT), (0.62, 0.024, RING), (0.80, 0.016, RING_SOFT)):
        r = radius * w
        cx, cy = 0.84 * w, 0.88 * w
        draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=color, width=round(width * w))

    def p(x, y):
        """Map a point from a 1024 design grid, scaled about the centre."""
        return (
            w / 2 + (x / 1024 - 0.5) * w * content_scale,
            w / 2 + (y / 1024 - 0.5) * w * content_scale,
        )

    def rect(x1, y1, x2, y2, radius, fill):
        a = p(x1, y1)
        b = p(x2, y2)
        r = radius / 1024 * w * content_scale
        draw.rounded_rectangle([a[0], a[1], b[0], b[1]], radius=r, fill=fill)

    # Brand mark: three warm-paper tiles and a lime dot.
    rect(248, 236, 488, 460, 40, CREAM)
    rect(536, 236, 776, 460, 40, CREAM)
    rect(248, 508, 488, 732, 40, CREAM)
    cx, cy = p(666, 620)
    r = 86 / 1024 * w * content_scale
    draw.ellipse([cx - r, cy - r, cx + r, cy + r], fill=LIME)

    return base.resize((px, px), Image.Resampling.LANCZOS)


ICONS = [
    ("icon-192.png", 192, 1.0),
    ("icon-512.png", 512, 1.0),
    ("icon-maskable-192.png", 192, 0.84),
    ("icon-maskable-512.png", 512, 0.84),
    ("apple-touch-icon.png", 180, 1.0),
]

for name, size, scale in ICONS:
    image = make_icon(size, scale)
    path = OUT / name
    image.save(path, format="PNG", optimize=True)
    print(f"{path.relative_to(ROOT)}  {size}x{size}  {path.stat().st_size:,} bytes")

# A 1024px source is handy for stores / future native wrappers.
source = make_icon(1024, 1.0)
source.save(OUT / "icon-1024.png", format="PNG", optimize=True)
print(f"icons/icon-1024.png  1024x1024  {(OUT / 'icon-1024.png').stat().st_size:,} bytes")
