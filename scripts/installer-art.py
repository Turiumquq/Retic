"""Installer artwork (NSIS sidebar + header), "Harbor dawn" gradient with a ring-halftone grid.

Run: python scripts/installer-art.py  → resources/installer/*.bmp
Rendered at 1.5x (the installer is DPI aware and fits bitmaps to their controls).
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "resources" / "installer"
LOGO = ROOT / "resources" / "icon" / "icon-256.png"
FONT = Path("C:/Windows/Fonts/seguisb.ttf")

SCALE = 1.5  # output pixels per installer unit
SS = 4  # supersampling for smooth rings

# Harbor dawn: navy → slate → mauve-grey → dusty rose → peach.
STOPS = [
    (0.00, (0x0F, 0x1A, 0x30)),
    (0.25, (0x25, 0x39, 0x52)),
    (0.50, (0x61, 0x68, 0x7B)),
    (0.75, (0xB1, 0x88, 0x86)),
    (1.00, (0xD9, 0xAB, 0x9E)),
]
INK = (0x0B, 0x12, 0x22)  # texture ink
CELL = 8  # grid cell, installer units


def gradient_at(t: float) -> tuple[int, int, int]:
    t = min(max(t, 0.0), 1.0)
    for (t0, c0), (t1, c1) in zip(STOPS, STOPS[1:]):
        if t <= t1:
            f = (t - t0) / (t1 - t0)
            return tuple(round(a + (b - a) * f) for a, b in zip(c0, c1))
    return STOPS[-1][1]


def textured(w: int, h: int, along) -> Image.Image:
    """Gradient (position → 0..1 via `along`) with a grid of rings + center dots."""
    W, H = round(w * SCALE * SS), round(h * SCALE * SS)
    unit = SCALE * SS
    base = Image.new("RGB", (W, H))
    px = base.load()
    for y in range(H):
        for x in range(W):
            px[x, y] = gradient_at(along(x / W, y / H))

    ink = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(ink)
    cell = CELL * unit
    line = max(1, round(0.5 * unit))
    ring_r = 2.6 * unit
    ring_w = max(1, round(0.7 * unit))
    dot_r = 0.8 * unit
    # Faint grid lines, then a ring and a dot in each cell.
    gx = 0.0
    while gx < W:
        d.rectangle([gx, 0, gx + line - 1, H], fill=70)
        gx += cell
    gy = 0.0
    while gy < H:
        d.rectangle([0, gy, W, gy + line - 1], fill=70)
        gy += cell
    cy = cell / 2
    while cy < H + cell:
        cx = cell / 2
        while cx < W + cell:
            d.ellipse([cx - ring_r, cy - ring_r, cx + ring_r, cy + ring_r], outline=95, width=ring_w)
            d.ellipse([cx - dot_r, cy - dot_r, cx + dot_r, cy + dot_r], fill=95)
            cx += cell
        cy += cell
    ink_layer = Image.new("RGB", (W, H), INK)
    img = Image.composite(ink_layer, base, ink.point(lambda v: round(v * 0.55)))
    return img.resize((round(w * SCALE), round(h * SCALE)), Image.LANCZOS)


def paste_logo(img: Image.Image, x: float, y: float, size: float) -> None:
    s = round(size * SCALE)
    logo = Image.open(LOGO).convert("RGBA").resize((s, s), Image.LANCZOS)
    img.paste(logo, (round(x * SCALE), round(y * SCALE)), logo)


def sidebar() -> Image.Image:
    w, h = 164, 314
    img = textured(w, h, lambda fx, fy: fy)
    paste_logo(img, 20, 24, 30)
    d = ImageDraw.Draw(img)
    font = ImageFont.truetype(str(FONT), round(19 * SCALE))
    # Center the wordmark on the logo.
    top, bottom = font.getbbox("Retic")[1], font.getbbox("Retic")[3]
    ty = 24 * SCALE + (30 * SCALE - (bottom - top)) / 2 - top
    d.text((60 * SCALE, ty), "Retic", font=font, fill=(0xF4, 0xF1, 0xEE))
    return img


def header() -> Image.Image:
    w, h = 150, 57
    # Diagonal sweep through the upper (navy → slate → mauve) part of the gradient.
    img = textured(w, h, lambda fx, fy: 0.1 + 0.55 * (0.75 * fx + 0.25 * fy))
    paste_logo(img, w - 16 - 28, (h - 28) / 2, 28)
    return img


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    side = sidebar()
    side.save(OUT / "sidebar.bmp")
    head = header()
    head.save(OUT / "header.bmp")
    # PNG previews for reviewing the art (not shipped).
    preview = ROOT / ".cache"
    preview.mkdir(exist_ok=True)
    side.save(preview / "installer-sidebar.png")
    head.save(preview / "installer-header.png")
    print("sidebar", side.size, "header", head.size)


if __name__ == "__main__":
    main()
