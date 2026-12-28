#!/usr/bin/env python3
"""Brand the generated Capacitor Android project with 江城宣讲汇 icons and splash images.

Run after `npx cap add android`; requires Pillow and a Windows Chinese font.
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

MOBILE = Path(__file__).resolve().parent.parent
RES = MOBILE / "android" / "app" / "src" / "main" / "res"
SOURCE = MOBILE.parent / "public" / "icons" / "icon-1024.png"
MASKABLE = MOBILE.parent / "public" / "icons" / "icon-maskable-512.png"

PAPER_TOP = (249, 246, 238)
PAPER_BOTTOM = (240, 234, 220)
INK = (16, 42, 32)
GREEN = (14, 107, 76)
RING = (220, 233, 211)
FONT_BOLD = "C:/Windows/Fonts/msyhbd.ttc"
FONT_REGULAR = "C:/Windows/Fonts/msyh.ttc"


def rounded_icon(source: Image.Image, size: int, radius_ratio: float = 0.22) -> Image.Image:
    icon = source.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, size - 1, size - 1], radius=round(size * radius_ratio), fill=255)
    icon.putalpha(mask)
    return icon


def circular_icon(source: Image.Image, size: int) -> Image.Image:
    icon = source.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
    icon.putalpha(mask)
    return icon


def make_splash(width: int, height: int, icon_source: Image.Image) -> Image.Image:
    image = Image.new("RGB", (width, height), PAPER_TOP)
    draw = ImageDraw.Draw(image)
    for y in range(height):
        t = y / max(1, height - 1)
        draw.line([(0, y), (width, y)], fill=tuple(round(PAPER_TOP[i] + (PAPER_BOTTOM[i] - PAPER_TOP[i]) * t) for i in range(3)))

    # Soft rings in the corners.
    short = min(width, height)
    draw.ellipse([width - short * 0.62, -short * 0.34, width + short * 0.34, short * 0.62], outline=RING, width=max(2, round(short * 0.018)))
    draw.ellipse([-short * 0.4, height - short * 0.52, short * 0.52, height + short * 0.4], outline=(233, 239, 218), width=max(2, round(short * 0.014)))

    icon_size = round(short * (0.24 if height >= width else 0.26))
    icon = rounded_icon(icon_source, icon_size)
    icon_x = (width - icon_size) // 2
    icon_y = round(height * (0.36 if height >= width else 0.27))

    # Soft drop shadow behind the icon.
    shadow = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    shadow_alpha = Image.new("L", (width, height), 0)
    ImageDraw.Draw(shadow_alpha).rounded_rectangle(
        [icon_x + round(short * 0.008), icon_y + round(short * 0.025), icon_x + icon_size + round(short * 0.008), icon_y + icon_size + round(short * 0.025)],
        radius=round(icon_size * 0.22), fill=70,
    )
    shadow.putalpha(shadow_alpha.filter(ImageFilter.GaussianBlur(max(3, round(short * 0.018)))))
    image = Image.alpha_composite(image.convert("RGBA"), shadow).convert("RGB")
    image.paste(icon, (icon_x, icon_y), icon)

    title = "江城宣讲汇"
    subtitle = "武汉高校宣讲会聚合"
    title_size = max(16, round(short * 0.062))
    subtitle_size = max(10, round(short * 0.028))
    title_font = ImageFont.truetype(FONT_BOLD, title_size)
    subtitle_font = ImageFont.truetype(FONT_REGULAR, subtitle_size)
    draw = ImageDraw.Draw(image)
    title_box = draw.textbbox((0, 0), title, font=title_font)
    subtitle_box = draw.textbbox((0, 0), subtitle, font=subtitle_font)
    title_y = round(icon_y + icon_size + short * 0.065)
    draw.text(((width - (title_box[2] - title_box[0])) / 2, title_y), title, font=title_font, fill=INK)
    subtitle_y = title_y + (title_box[3] - title_box[1]) + round(short * 0.035)
    draw.text(((width - (subtitle_box[2] - subtitle_box[0])) / 2, subtitle_y), subtitle, font=subtitle_font, fill=(83, 106, 95))
    return image


def main() -> None:
    icon = Image.open(SOURCE).convert("RGBA")
    maskable = Image.open(MASKABLE).convert("RGBA")

    # Legacy launcher PNGs in all densities.
    for folder in sorted(RES.glob("mipmap-*")):
        if not folder.is_dir():
            continue
        for name in ("ic_launcher.png", "ic_launcher_round.png", "ic_launcher_foreground.png"):
            target = folder / name
            if not target.exists():
                continue
            with Image.open(target) as old:
                size = old.size[0]
            if name == "ic_launcher_foreground.png":
                maskable.resize((size, size), Image.Resampling.LANCZOS).save(target, optimize=True)
            elif name == "ic_launcher_round.png":
                circular_icon(icon, size).save(target, optimize=True)
            else:
                icon.resize((size, size), Image.Resampling.LANCZOS).save(target, optimize=True)
            print("icon", target.relative_to(RES), size)

    background = RES / "values" / "ic_launcher_background.xml"
    background.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0E6B4C</color>\n</resources>\n',
        encoding="utf-8",
    )

    # Replace every generated splash bitmap with branded artwork.
    for target in sorted(RES.glob("drawable*/splash.png")):
        with Image.open(target) as old:
            width, height = old.size
        make_splash(width, height, icon).save(target, optimize=True)
        print("splash", target.relative_to(RES), f"{width}x{height}")


if __name__ == "__main__":
    main()
