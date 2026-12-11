#!/usr/bin/env python3
"""
Generates 12 expression preview PNGs in assets/character/expressions/
and a combined 4x3 visual sheet in assets/character/previews/mika-expressions-sheet.png.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets/character/mika-full-transparent.png"
OUT_DIR = ROOT / "assets/character/expressions"
PREVIEW_OUT = ROOT / "assets/character/previews/mika-expressions-sheet.png"
OUT_DIR.mkdir(parents=True, exist_ok=True)

EXPRESSIONS = [
    ("neutral",     {"eye_open": 1.0, "laugh_arc": False, "angry": False, "mouth_open": 0.14, "mouth_form": 0.55, "blush": 0.25, "brow_y": 0.0,  "brow_ang": 0.0}),
    ("happy",       {"eye_open": 0.92,"laugh_arc": False, "angry": False, "mouth_open": 0.45, "mouth_form": 1.0,  "blush": 0.55, "brow_y": 0.30, "brow_ang": 0.12}),
    ("excited",     {"eye_open": 1.15,"laugh_arc": False, "angry": False, "mouth_open": 0.72, "mouth_form": 1.0,  "blush": 0.65, "brow_y": 0.65, "brow_ang": 0.20}),
    ("curious",     {"eye_open": 1.08,"laugh_arc": False, "angry": False, "mouth_open": 0.25, "mouth_form": 0.15, "blush": 0.22, "brow_y": 0.40, "brow_ang": 0.15}),
    ("surprised",   {"eye_open": 1.2, "laugh_arc": False, "angry": False, "mouth_open": 0.82, "mouth_form": -0.1, "blush": 0.35, "brow_y": 0.85, "brow_ang": 0.15}),
    ("sad",         {"eye_open": 0.70,"laugh_arc": False, "angry": False, "mouth_open": 0.04, "mouth_form": -0.75,"blush": 0.18, "brow_y": -0.45,"brow_ang": -0.60}),
    ("confused",    {"eye_open": 0.90,"laugh_arc": False, "angry": False, "mouth_open": 0.16, "mouth_form": -0.35,"blush": 0.18, "brow_y": 0.35, "brow_ang": -0.45}),
    ("embarrassed", {"eye_open": 0.82,"laugh_arc": False, "angry": False, "mouth_open": 0.05, "mouth_form": 0.35, "blush": 0.95, "brow_y": -0.18,"brow_ang": -0.35}),
    ("sleepy",      {"eye_open": 0.40,"laugh_arc": False, "angry": False, "mouth_open": 0.22, "mouth_form": 0.05, "blush": 0.38, "brow_y": -0.25,"brow_ang": -0.20}),
    ("thinking",    {"eye_open": 0.88,"laugh_arc": False, "angry": False, "mouth_open": 0.05, "mouth_form": 0.05, "blush": 0.20, "brow_y": 0.20, "brow_ang": -0.15}),
    ("laughing",    {"eye_open": 0.05,"laugh_arc": True,  "angry": False, "mouth_open": 0.85, "mouth_form": 1.0,  "blush": 0.78, "brow_y": 0.45, "brow_ang": 0.20}),
    ("angry",       {"eye_open": 0.68,"laugh_arc": False, "angry": True,  "mouth_open": 0.14, "mouth_form": -0.85,"blush": 0.42, "brow_y": -0.55,"brow_ang": 0.75}),
]


def render_face_preview(base_im: Image.Image, cfg: dict) -> Image.Image:
    w, h = base_im.size
    canvas = Image.new("RGBA", (w, h), (18, 14, 34, 255))
    canvas.alpha_composite(base_im)
    overlay = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # Blush
    blush = max(0.0, cfg["blush"] - 0.2)
    if blush > 0.02:
        b_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        bd = ImageDraw.Draw(b_layer)
        alpha = int(min(180, blush * 170))
        for cx, cy, rx, ry in [(0.422, 0.180, 0.036, 0.015), (0.542, 0.188, 0.032, 0.014)]:
            bd.ellipse([int((cx-rx)*w), int((cy-ry)*h), int((cx+rx)*w), int((cy+ry)*h)], fill=(255, 130, 165, alpha))
        b_layer = b_layer.filter(ImageFilter.GaussianBlur(8))
        canvas.alpha_composite(b_layer)

    # Eyelids / Laughing arcs / Angry narrowed lids
    skin = (252, 232, 221, 255)
    lash = (51, 37, 44, 255)
    close_r = max(0.0, min(1.0, 1.0 - cfg["eye_open"]))
    for idx, (cx, cy, rx, ry) in enumerate([(0.432, 0.156, 0.026, 0.015), (0.540, 0.165, 0.022, 0.015)]):
        ex, ey, erx, ery = int(cx*w), int(cy*h), int(rx*w), int(ry*h)
        if close_r > 0.04:
            ch = int(ery * 2.2 * close_r)
            d.ellipse([ex - erx - 2, ey - ery - 3, ex + erx + 2, ey - ery + ch + 2], fill=skin)
            if cfg["laugh_arc"]:
                d.arc([ex - erx, ey - int(ery*0.3), ex + erx, ey + int(ery*1.1)], start=190, end=350, fill=lash, width=4)
            elif cfg["angry"]:
                slope = 5 if idx == 0 else -5
                d.line([ex - erx, ey - ery + ch - slope, ex + erx, ey - ery + ch + slope], fill=lash, width=4)
            else:
                d.line([ex - erx, ey - ery + ch, ex + erx, ey - ery + ch], fill=lash, width=3)

    # Brows
    if abs(cfg["brow_y"]) > 0.12 or abs(cfg["brow_ang"]) > 0.12:
        for idx, (cx, cy, hw) in enumerate([(0.432, 0.125, 0.032), (0.542, 0.135, 0.025)]):
            bx, by, bhw = int(cx*w), int((cy - cfg["brow_y"]*0.008)*h), int(hw*w)
            tilt = int(cfg["brow_ang"] * 8) * (1 if idx == 0 else -1)
            d.line([bx - bhw, by - tilt, bx + bhw, by + tilt], fill=(58, 42, 49, 210), width=3)

    # Mouth
    mx, my, mrx, mry = int(0.4785*w), int(0.2075*h), int(0.021*w), int(0.0105*h)
    d.ellipse([mx - mrx - 3, my - mry - 3, mx + mrx + 3, my + mry + 3], fill=skin)
    if cfg["mouth_open"] < 0.12:
        if cfg["mouth_form"] >= 0:
            d.arc([mx - mrx, my - mry, mx + mrx, my + mry], start=15, end=165, fill=lash, width=3)
        else:
            d.arc([mx - mrx, my, mx + mrx, my + mry*2], start=195, end=345, fill=lash, width=3)
    else:
        mh = max(5, int(mry * cfg["mouth_open"] * 1.25))
        mw = int(mrx * (0.78 if cfg["mouth_form"] < 0 else 1.0))
        d.ellipse([mx - mw, my - mh, mx + mw, my + mh], fill=(231, 158, 150, 255), outline=lash, width=2)

    canvas.alpha_composite(overlay)
    # Crop bust portrait for clean expression card
    crop = canvas.crop((int(w*0.18), int(h*0.02), int(w*0.82), int(h*0.38)))
    return crop.resize((320, 300), Image.Resampling.LANCZOS)


def main() -> None:
    base_im = Image.open(SRC).convert("RGBA")
    cols, rows = 4, 3
    cw, ch, pad = 320, 332, 16
    sheet = Image.new("RGBA", (cols*cw + (cols+1)*pad, rows*ch + (rows+1)*pad + 52), (12, 10, 22, 255))
    sd = ImageDraw.Draw(sheet)
    sd.text((pad, 14), "PROJECT MIKA — Milestone 02 Expression Reference Sheet (12 Expressions)", fill=(216, 194, 255, 255))

    for i, (name, cfg) in enumerate(EXPRESSIONS):
        card = render_face_preview(base_im, cfg)
        card.save(OUT_DIR / f"{name}.png", optimize=True)
        r, c = divmod(i, cols)
        x0 = pad + c * (cw + pad)
        y0 = 52 + pad + r * (ch + pad)
        sd.rounded_rectangle([x0-2, y0-2, x0+cw+2, y0+ch+2], radius=12, fill=(24, 19, 44, 255), outline=(120, 96, 180, 255), width=1)
        sheet.paste(card, (x0, y0))
        sd.text((x0 + 12, y0 + 306), name.upper(), fill=(238, 230, 255, 255))

    sheet.save(PREVIEW_OUT, optimize=True)
    print("GENERATED 12 expression PNGs + mika-expressions-sheet.png")


if __name__ == "__main__":
    main()
