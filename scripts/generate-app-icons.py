#!/usr/bin/env python3
"""Generate Mode Floorplan app icons from the Plan Grid + Light geometry.

Writes:
  - assets/icon.png (1024) and assets/icon.ico (16–256) for electron-builder
  - Android adaptive foreground + legacy launcher / round mipmaps
  - Optional reference exports when --ref-dir is set

Requires: Pillow
"""

from __future__ import annotations

import argparse
import io
import math
import struct
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

# Geometry matches assets/app-icon.svg (viewBox 0–1024).
# M-shaped floorplan: shared hall on top, three bays open downward (reads as M).
CANVAS = 1024
WALL_STROKE = 48.0
LIGHT_CX, LIGHT_CY = 300, 700
LIGHT_R = 26
GLOW_R = 64
# Warm lamp yellow — reads as “on” at 16–32px (not cyan).
LIGHT = (245, 197, 66, 255)  # #F5C542
LIGHT_GLOW = (245, 197, 66, 110)
WALL = (255, 255, 255, 255)
BG_CENTER = (42, 42, 44)
BG_EDGE = (14, 14, 16)


def m_outer(expand: float = 0.0) -> list[tuple[float, float]]:
    """Outer M silhouette; expand > 0 grows walls outward into the field / valleys."""
    e = expand
    return [
        (220 - e, 220 - e),  # hall TL
        (804 + e, 220 - e),  # hall TR
        (804 + e, 804 + e),  # right bay BR
        (644 - e, 804 + e),  # right bay BL
        (644 - e, 614 + e),  # valley 2 right (up into hall)
        (592 + e, 614 + e),  # valley 2 left
        (592 + e, 804 + e),  # center bay BR
        (432 - e, 804 + e),  # center bay BL
        (432 - e, 614 + e),  # valley 1 right
        (380 + e, 614 + e),  # valley 1 left
        (380 + e, 804 + e),  # left bay BR
        (220 - e, 804 + e),  # left bay BL
    ]


def m_inner(stroke: float) -> list[tuple[float, float]]:
    """Inner hole for even-odd walls; larger stroke → thicker walls."""
    s = stroke
    return [
        (220 + s, 220 + s),
        (804 - s, 220 + s),
        (804 - s, 804 - s),
        (644 + s, 804 - s),
        (644 + s, 614 - s),
        (592 - s, 614 - s),
        (592 - s, 804 - s),
        (432 + s, 804 - s),
        (432 + s, 614 - s),
        (380 - s, 614 - s),
        (380 - s, 804 - s),
        (220 + s, 804 - s),
    ]

ANDROID_LAUNCHER = {
    "mdpi": 48,
    "hdpi": 72,
    "xhdpi": 96,
    "xxhdpi": 144,
    "xxxhdpi": 192,
}
# Adaptive foreground canvas is 108dp; legacy density scale = launcher/48.
ANDROID_FOREGROUND = {name: int(size * 108 / 48) for name, size in ANDROID_LAUNCHER.items()}

ICO_SIZES = (16, 24, 32, 48, 64, 128, 256)


def _lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def paint_background(size: int) -> Image.Image:
    """Subtle charcoal radial fill (flat enough for tiny .ico sizes)."""
    img = Image.new("RGBA", (size, size))
    px = img.load()
    cx = size * 0.48
    cy = size * 0.42
    max_r = math.hypot(size, size) * 0.68
    for y in range(size):
        for x in range(size):
            t = min(1.0, math.hypot(x - cx, y - cy) / max_r)
            # Two-stop ease: bright centre → mid → deep edge
            if t < 0.55:
                u = t / 0.55
                mid = (26, 26, 28)
                r = int(_lerp(BG_CENTER[0], mid[0], u))
                g = int(_lerp(BG_CENTER[1], mid[1], u))
                b = int(_lerp(BG_CENTER[2], mid[2], u))
            else:
                u = (t - 0.55) / 0.45
                mid = (26, 26, 28)
                r = int(_lerp(mid[0], BG_EDGE[0], u))
                g = int(_lerp(mid[1], BG_EDGE[1], u))
                b = int(_lerp(mid[2], BG_EDGE[2], u))
            px[x, y] = (r, g, b, 255)
    return img


def _scale_points(points: list[tuple[int, int]], size: int, pad: float = 0.0) -> list[tuple[float, float]]:
    """Map 1024-space points into a size×size canvas; optional inset pad (0–0.5)."""
    usable = size * (1.0 - 2.0 * pad)
    origin = size * pad
    s = usable / CANVAS
    return [(origin + x * s, origin + y * s) for x, y in points]


def draw_mark(
    size: int,
    *,
    transparent_bg: bool = False,
    safe_pad: float = 0.0,
    thicken: float = 1.0,
    with_glow: bool = True,
) -> Image.Image:
    """Draw plan + light. thicken > 1 grows wall width for tiny raster sizes."""
    if transparent_bg:
        base = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    else:
        base = paint_background(size)

    # Optical thickening: expand outer + grow stroke so tiny .ico sizes hold.
    expand = (thicken - 1.0) * 10.0
    stroke = WALL_STROKE * thicken
    outer = m_outer(expand)
    inner = m_inner(stroke)

    # Even-odd wall ring via mask (outer filled, inner punched).
    mask = Image.new("L", (size, size), 0)
    md = ImageDraw.Draw(mask)
    md.polygon(_scale_points(outer, size, safe_pad), fill=255)
    md.polygon(_scale_points(inner, size, safe_pad), fill=0)
    wall_layer = Image.new("RGBA", (size, size), WALL)
    mark = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    mark.paste(wall_layer, (0, 0), mask)

    # Light + glow
    usable = size * (1.0 - 2.0 * safe_pad)
    origin = size * safe_pad
    s = usable / CANVAS
    cx = origin + LIGHT_CX * s
    cy = origin + LIGHT_CY * s
    core_r = max(1.0, LIGHT_R * s * (0.85 + 0.15 * thicken))
    glow_r = max(core_r * 2.0, GLOW_R * s)

    if with_glow and glow_r >= 2:
        glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        # Soft disc then blur
        gd.ellipse(
            (cx - glow_r, cy - glow_r, cx + glow_r, cy + glow_r),
            fill=LIGHT_GLOW,
        )
        blur = max(1, int(glow_r * 0.35))
        glow = glow.filter(ImageFilter.GaussianBlur(radius=blur))
        mark = Image.alpha_composite(mark, glow)

    ld = ImageDraw.Draw(mark)
    ld.ellipse(
        (cx - core_r, cy - core_r, cx + core_r, cy + core_r),
        fill=LIGHT,
    )

    return Image.alpha_composite(base, mark) if base.mode == "RGBA" else mark


def save_ico(dest: Path) -> None:
    """Write a multi-resolution .ico with per-size optical thickening (PNG frames)."""
    frames: list[Image.Image] = []
    for s in ICO_SIZES:
        # Thicken walls a bit under 48px so the plan doesn't collapse.
        thicken = 1.35 if s <= 16 else 1.2 if s <= 32 else 1.05 if s <= 48 else 1.0
        with_glow = s >= 48
        frames.append(draw_mark(s, thicken=thicken, with_glow=with_glow))

    payloads: list[bytes] = []
    for frame in frames:
        buf = io.BytesIO()
        frame.save(buf, format="PNG")
        payloads.append(buf.getvalue())

    offset = 6 + 16 * len(frames)
    out = bytearray()
    out += struct.pack("<HHH", 0, 1, len(frames))
    for frame, payload in zip(frames, payloads):
        w, h = frame.size
        out += struct.pack(
            "<BBBBHHII",
            0 if w >= 256 else w,
            0 if h >= 256 else h,
            0,
            0,
            1,
            32,
            len(payload),
            offset,
        )
        offset += len(payload)
    for payload in payloads:
        out += payload
    dest.write_bytes(out)


def round_mask(img: Image.Image) -> Image.Image:
    size = img.size[0]
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
    out = img.copy()
    out.putalpha(mask)
    return out


def squircle_mask(img: Image.Image, radius_ratio: float = 0.22) -> Image.Image:
    size = img.size[0]
    r = int(size * radius_ratio)
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    out = img.copy()
    out.putalpha(mask)
    return out


def write_android(repo: Path) -> None:
    res = repo / "android" / "app" / "src" / "main" / "res"
    bg_xml = res / "values" / "ic_launcher_background.xml"
    bg_xml.write_text(
        '<?xml version="1.0" encoding="utf-8"?>\n'
        "<resources>\n"
        "    <color name=\"ic_launcher_background\">#1A1A1C</color>\n"
        "</resources>\n",
        encoding="utf-8",
    )

    for density, fg_size in ANDROID_FOREGROUND.items():
        launcher_size = ANDROID_LAUNCHER[density]
        # Foreground: mark only, full 108dp canvas (safe zone is inherent in geometry).
        fg = draw_mark(fg_size, transparent_bg=True, with_glow=True)
        fg_path = res / f"mipmap-{density}" / "ic_launcher_foreground.png"
        fg.save(fg_path, format="PNG", optimize=True)

        # Legacy full icons (background + mark), square and circular.
        full = draw_mark(launcher_size, with_glow=launcher_size >= 72)
        full_path = res / f"mipmap-{density}" / "ic_launcher.png"
        full.save(full_path, format="PNG", optimize=True)
        round_mask(full).save(res / f"mipmap-{density}" / "ic_launcher_round.png", format="PNG", optimize=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--repo",
        type=Path,
        default=Path(__file__).resolve().parents[1],
        help="FloorplanV2 repo root",
    )
    parser.add_argument(
        "--ref-dir",
        type=Path,
        default=None,
        help="Also write SVG copy + 1024 PNG / previews for project media store",
    )
    args = parser.parse_args()
    repo: Path = args.repo
    assets = repo / "assets"
    assets.mkdir(parents=True, exist_ok=True)

    master = draw_mark(1024, with_glow=True)
    master.save(assets / "icon.png", format="PNG", optimize=True)
    save_ico(assets / "icon.ico")

    # Keep the SVG as the vector source of truth alongside raster masters.
    svg_src = assets / "app-icon.svg"
    if not svg_src.exists():
        raise SystemExit(f"Missing SVG master: {svg_src}")

    write_android(repo)

    if args.ref_dir:
        ref: Path = args.ref_dir
        ref.mkdir(parents=True, exist_ok=True)
        (ref / "plan-grid-light.svg").write_text(svg_src.read_text(encoding="utf-8"), encoding="utf-8")
        master.save(ref / "plan-grid-light-1024.png", format="PNG", optimize=True)
        fg = draw_mark(1024, transparent_bg=True, with_glow=True)
        fg.save(ref / "plan-grid-light-foreground-1024.png", format="PNG", optimize=True)
        # Flat background swatch for adaptive reference
        Image.new("RGBA", (1024, 1024), (26, 26, 28, 255)).save(
            ref / "plan-grid-light-background-1024.png", format="PNG", optimize=True
        )
        squircle_mask(master).save(ref / "plan-grid-light-squircle.png", format="PNG", optimize=True)
        # Small preview strip: 256 square, 256 circle, 32 taskbar upscaled
        square = master.resize((256, 256), Image.Resampling.LANCZOS)
        circle = round_mask(square)
        tiny = draw_mark(32, thicken=1.2, with_glow=False).resize((256, 256), Image.Resampling.NEAREST)
        strip = Image.new("RGBA", (256 * 3 + 32, 280), (24, 24, 28, 255))
        strip.paste(square, (8, 12))
        strip.paste(circle, (8 + 256 + 8, 12), circle)
        strip.paste(tiny, (8 + 2 * (256 + 8), 12))
        strip.save(ref / "plan-grid-light-previews.png", format="PNG", optimize=True)

    print(f"Wrote Electron icons → {assets / 'icon.png'}, {assets / 'icon.ico'}")
    print("Wrote Android mipmaps + ic_launcher_background")
    if args.ref_dir:
        print(f"Wrote reference masters → {args.ref_dir}")


if __name__ == "__main__":
    main()
