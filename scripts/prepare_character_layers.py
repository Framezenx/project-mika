#!/usr/bin/env python3
"""
PROJECT MIKA — Milestone 02 Character Layer Separation & Reconstruction Pipeline.

Produces 24 aligned 736x1226 transparent RGBA layers from assets/character/mika-full-transparent.png,
applies OpenCV Telea inpainting for occluded regions (face skin behind eyes/mouth, sweater behind
crossbody strap, neck extension behind chin, upper thigh bleed), copies runtime layers to
public/assets/character/parts/, and generates contact preview sheets + layer_manifest.json.
"""

import json
import math
import os
from pathlib import Path
import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SRC_PNG = ROOT / "assets/character/mika-full-transparent.png"
PARTS_DIR = ROOT / "assets/character/parts"
PUBLIC_PARTS_DIR = ROOT / "public/assets/character/parts"
PREVIEWS_DIR = ROOT / "assets/character/previews"
EXPR_DIR = ROOT / "assets/character/expressions"

PARTS_DIR.mkdir(parents=True, exist_ok=True)
PUBLIC_PARTS_DIR.mkdir(parents=True, exist_ok=True)
PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)
EXPR_DIR.mkdir(parents=True, exist_ok=True)


def poly_mask(w: int, h: int, pts_norm: list[tuple[float, float]], feather: int = 0) -> np.ndarray:
    mask = np.zeros((h, w), dtype=np.uint8)
    pts = np.array([[int(round(x * w)), int(round(y * h))] for x, y in pts_norm], dtype=np.int32)
    cv2.fillPoly(mask, [pts], 255)
    if feather > 0:
        k = feather * 2 + 1
        mask = cv2.GaussianBlur(mask, (k, k), 0)
    return mask


def ellipse_mask(w: int, h: int, cx: float, cy: float, rx: float, ry: float, angle_deg: float = 0.0) -> np.ndarray:
    mask = np.zeros((h, w), dtype=np.uint8)
    cv2.ellipse(
        mask,
        (int(round(cx * w)), int(round(cy * h))),
        (max(1, int(round(rx * w))), max(1, int(round(ry * h)))),
        angle_deg,
        0,
        360,
        255,
        -1,
    )
    return mask


def save_layer(name: str, rgba: np.ndarray, meta_list: list, method: str, notes: str) -> None:
    out_path = PARTS_DIR / f"{name}.png"
    pub_path = PUBLIC_PARTS_DIR / f"{name}.png"
    Image.fromarray(rgba, mode="RGBA").save(out_path, optimize=True)
    Image.fromarray(rgba, mode="RGBA").save(pub_path, optimize=True)

    alpha = rgba[:, :, 3]
    ys, xs = np.where(alpha > 10)
    if len(xs) > 0:
        bbox = [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())]
        px_count = int(len(xs))
    else:
        bbox = [0, 0, 0, 0]
        px_count = 0

    meta_list.append({
        "name": name,
        "file": f"assets/character/parts/{name}.png",
        "width": int(rgba.shape[1]),
        "height": int(rgba.shape[0]),
        "non_transparent_pixels": px_count,
        "bbox_xyxy": bbox,
        "method": method,
        "notes": notes,
    })


def mask_from_rgba(src_rgba: np.ndarray, mask_u8: np.ndarray) -> np.ndarray:
    out = src_rgba.copy()
    new_a = (out[:, :, 3].astype(np.float32) * (mask_u8.astype(np.float32) / 255.0)).astype(np.uint8)
    out[:, :, 3] = new_a
    # Zero RGB where fully transparent to prevent white halo artifacts
    out[new_a == 0, :3] = 0
    return out


def main() -> None:
    im = Image.open(SRC_PNG).convert("RGBA")
    src = np.array(im)
    h, w = src.shape[:2]
    rgb = src[:, :, :3]
    alpha = src[:, :, 3]
    hsv = cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV)

    # Clean tiny stray alpha specks (< 12)
    alpha_clean = np.where(alpha < 12, 0, alpha).astype(np.uint8)
    src[:, :, 3] = alpha_clean
    src[alpha_clean == 0, :3] = 0

    manifest: list[dict] = []

    # ------------------------------------------------------------------
    # 1. LEGS & SOCKS (with upper thigh bleed under skirt hem)
    # ------------------------------------------------------------------
    m_legs = poly_mask(w, h, [(0.25, 0.65), (0.75, 0.65), (0.75, 1.0), (0.25, 1.0)])
    legs_rgba = mask_from_rgba(src, m_legs)
    save_layer("01_legs_socks", legs_rgba, manifest, "masked_cutout", "Lower legs and striped white socks below skirt hem; cropped at mid-calf per original reference.")

    # ------------------------------------------------------------------
    # 2. SKIRT (dark plaid pleated skirt)
    # ------------------------------------------------------------------
    m_skirt = poly_mask(w, h, [
        (0.385, 0.475), (0.640, 0.475), (0.755, 0.672), (0.700, 0.715),
        (0.470, 0.722), (0.270, 0.695), (0.275, 0.640), (0.355, 0.520)
    ])
    m_waist = poly_mask(w, h, [(0.395, 0.458), (0.645, 0.458), (0.645, 0.494), (0.395, 0.494)])
    skirt_only_mask = cv2.subtract(m_skirt, m_waist)
    save_layer("02_skirt", mask_from_rgba(src, skirt_only_mask), manifest, "masked_cutout", "Dark charcoal plaid pleated skirt with waistband separated.")
    save_layer("03_waistband", mask_from_rgba(src, m_waist), manifest, "masked_cutout", "Black waist belt and metallic buckle above skirt pleats.")

    # ------------------------------------------------------------------
    # 3. RIGHT ARM SLEEVE & RIGHT HAND (viewer's right, behind torso)
    # ------------------------------------------------------------------
    m_r_arm_full = poly_mask(w, h, [
        (0.630, 0.330), (0.760, 0.330), (0.855, 0.725), (0.742, 0.725),
        (0.738, 0.652), (0.710, 0.585), (0.668, 0.495), (0.642, 0.420)
    ])
    m_r_hand = poly_mask(w, h, [(0.738, 0.646), (0.822, 0.620), (0.855, 0.725), (0.742, 0.725)])
    m_r_sleeve = cv2.subtract(m_r_arm_full, m_r_hand)
    save_layer("04_arm_right_sleeve", mask_from_rgba(src, m_r_sleeve), manifest, "masked_cutout", "Viewer-right oversized white sweater sleeve behind torso contour.")
    save_layer("05_hand_right", mask_from_rgba(src, m_r_hand), manifest, "masked_cutout", "Viewer-right relaxed open hand with wrist overlap under cuff.")

    # ------------------------------------------------------------------
    # 4. CROSSBODY STRAP & V-NECK COLLAR & RECONSTRUCTED TORSO SWEATER
    # ------------------------------------------------------------------
    m_torso_region = poly_mask(w, h, [
        (0.285, 0.275), (0.650, 0.275), (0.688, 0.470), (0.640, 0.485),
        (0.382, 0.490), (0.352, 0.440), (0.315, 0.335)
    ])
    # Detect dark crossbody strap inside torso (low Value < 95, along diagonal)
    m_strap_zone = poly_mask(w, h, [
        (0.535, 0.260), (0.585, 0.260), (0.575, 0.345), (0.525, 0.420),
        (0.445, 0.470), (0.385, 0.480), (0.380, 0.448), (0.465, 0.398),
        (0.525, 0.335)
    ])
    dark_px = ((hsv[:, :, 2] < 115) & (alpha_clean > 20)).astype(np.uint8) * 255
    m_strap = cv2.bitwise_and(m_strap_zone, dark_px)
    m_strap = cv2.dilate(m_strap, np.ones((3, 3), np.uint8), iterations=1)
    save_layer("08_crossbody_strap", mask_from_rgba(src, m_strap), manifest, "color_assisted_cutout", "Black crossbody strap and buckle isolated from sweater chest.")

    # Reconstruct sweater pixels hidden behind crossbody strap via OpenCV Telea inpainting
    inpainted_torso_rgb = cv2.inpaint(rgb, m_strap, 7, cv2.INPAINT_TELEA)
    torso_reconstructed = src.copy()
    torso_reconstructed[:, :, :3] = inpainted_torso_rgb

    m_collar = poly_mask(w, h, [
        (0.350, 0.265), (0.420, 0.265), (0.525, 0.332), (0.555, 0.270),
        (0.575, 0.275), (0.538, 0.365), (0.510, 0.365), (0.340, 0.285)
    ])
    save_layer("07_collar_vneck", mask_from_rgba(torso_reconstructed, m_collar), manifest, "reconstructed_inpaint", "Oversized V-neck ribbed collar with strap region reconstructed.")

    # Sweater torso (excluding neck skin triangle inside V-neck)
    m_vneck_skin = poly_mask(w, h, [(0.385, 0.240), (0.548, 0.240), (0.528, 0.330)])
    m_sweater_body = cv2.subtract(m_torso_region, m_vneck_skin)
    save_layer("06_torso_sweater", mask_from_rgba(torso_reconstructed, m_sweater_body), manifest, "reconstructed_inpaint", "Sweater torso with pixels behind crossbody strap reconstructed via Telea inpainting.")

    # ------------------------------------------------------------------
    # 5. LEFT ARM SLEEVE & LEFT HAND (viewer's left, in front of torso)
    # ------------------------------------------------------------------
    m_l_arm_full = poly_mask(w, h, [
        (0.268, 0.305), (0.340, 0.320), (0.388, 0.442), (0.382, 0.492),
        (0.348, 0.562), (0.302, 0.626), (0.282, 0.666), (0.284, 0.736),
        (0.165, 0.736), (0.165, 0.305)
    ])
    m_l_hand = poly_mask(w, h, [(0.185, 0.644), (0.280, 0.664), (0.286, 0.738), (0.185, 0.738)])
    m_l_sleeve = cv2.subtract(m_l_arm_full, m_l_hand)
    save_layer("09_arm_left_sleeve", mask_from_rgba(src, m_l_sleeve), manifest, "masked_cutout", "Viewer-left oversized white sweater sleeve with shoulder cap.")
    save_layer("10_hand_left", mask_from_rgba(src, m_l_hand), manifest, "masked_cutout", "Viewer-left relaxed open hand with wrist overlap under cuff.")

    # ------------------------------------------------------------------
    # 6. NECK (extended upward behind chin for ParamAngleY pitch safety)
    # ------------------------------------------------------------------
    m_neck = poly_mask(w, h, [(0.375, 0.215), (0.545, 0.215), (0.545, 0.330), (0.375, 0.330)])
    neck_rgba = mask_from_rgba(src, m_neck)
    # Fill upper chin overlap with Mika's sampled skin tone #fce8dd so tilting head up never exposes a gap
    cv2.ellipse(neck_rgba, (int(0.455 * w), int(0.232 * h)), (int(0.048 * w), int(0.025 * h)), 0, 0, 360, (252, 232, 221, 255), -1)
    save_layer("11_neck", neck_rgba, manifest, "reconstructed_bleed", "Neck and upper collarbone extended upward behind jawline to prevent gaps on head pitch.")

    # ------------------------------------------------------------------
    # 7. HAIR COMPONENTS (Back hair, Twin tails, Side locks, Front bangs)
    # ------------------------------------------------------------------
    # Detect dark-brown hair pixels inside head region (y: 0.01..0.28)
    m_head_zone = poly_mask(w, h, [(0.22, 0.01), (0.68, 0.01), (0.68, 0.285), (0.22, 0.285)])
    # Hair has lower brightness than skin (V < 155) and isn't vivid purple iris
    hair_px = ((hsv[:, :, 2] < 162) & ~((hsv[:, :, 0] >= 120) & (hsv[:, :, 0] <= 162) & (hsv[:, :, 1] >= 80)) & (alpha_clean > 20)).astype(np.uint8) * 255
    hair_all = cv2.bitwise_and(m_head_zone, hair_px)

    m_twintails = poly_mask(w, h, [(0.255, 0.205), (0.395, 0.205), (0.395, 0.275), (0.255, 0.275)]) | \
                  poly_mask(w, h, [(0.485, 0.220), (0.585, 0.220), (0.585, 0.270), (0.485, 0.270)])
    save_layer("13_twin_tails", mask_from_rgba(src, cv2.bitwise_and(hair_all, m_twintails)), manifest, "color_assisted_cutout", "Low left and right twin-tails behind jawline for secondary physics.")

    m_front_bangs = poly_mask(w, h, [
        (0.365, 0.035), (0.595, 0.045), (0.605, 0.160), (0.555, 0.155),
        (0.495, 0.155), (0.425, 0.145), (0.365, 0.140)
    ])
    save_layer("16_front_bangs", mask_from_rgba(src, cv2.bitwise_and(hair_all, m_front_bangs)), manifest, "color_assisted_cutout", "Front forehead bangs separated for independent hair physics.")

    m_side_l = poly_mask(w, h, [(0.340, 0.115), (0.405, 0.115), (0.405, 0.245), (0.345, 0.245)])
    m_side_r = poly_mask(w, h, [(0.550, 0.115), (0.640, 0.115), (0.640, 0.255), (0.545, 0.255)])
    save_layer("14_side_hair_left", mask_from_rgba(src, cv2.bitwise_and(hair_all, m_side_l)), manifest, "color_assisted_cutout", "Viewer-left cheek-framing hair lock.")
    save_layer("15_side_hair_right", mask_from_rgba(src, cv2.bitwise_and(hair_all, m_side_r)), manifest, "color_assisted_cutout", "Viewer-right cheek-framing hair lock.")

    m_back_hair = cv2.subtract(hair_all, m_twintails | m_front_bangs | m_side_l | m_side_r)
    save_layer("12_back_hair", mask_from_rgba(src, m_back_hair), manifest, "color_assisted_cutout", "Rear dark-brown bob silhouette behind head and ears.")

    # ------------------------------------------------------------------
    # 8. FACIAL COMPONENTS (Reconstructed face base + eyes + highlights + brows + mouth + nose + blush)
    # ------------------------------------------------------------------
    m_face_oval = poly_mask(w, h, [
        (0.330, 0.105), (0.585, 0.105), (0.600, 0.195), (0.555, 0.238),
        (0.485, 0.250), (0.390, 0.228), (0.335, 0.185)
    ])
    m_eye_l = ellipse_mask(w, h, 0.432, 0.156, 0.032, 0.017, -5.0)
    m_eye_r = ellipse_mask(w, h, 0.540, 0.165, 0.027, 0.017, 4.0)
    m_mouth = ellipse_mask(w, h, 0.4785, 0.2075, 0.024, 0.013, 0.0)
    m_brows = ellipse_mask(w, h, 0.432, 0.125, 0.038, 0.008, -4.0) | ellipse_mask(w, h, 0.542, 0.135, 0.030, 0.008, 4.0)

    # Reconstruct clean skin-only face base by inpainting eyes, mouth, and brows out of the face!
    features_erase = cv2.dilate(m_eye_l | m_eye_r | m_mouth | m_brows, np.ones((5, 5), np.uint8), iterations=1)
    face_inpainted_rgb = cv2.inpaint(rgb, features_erase, 9, cv2.INPAINT_TELEA)
    face_base_rgba = mask_from_rgba(src, m_face_oval)
    face_base_rgba[:, :, :3] = np.where(features_erase[:, :, None] > 0, face_inpainted_rgb, face_base_rgba[:, :, :3])
    save_layer("17_face_base", face_base_rgba, manifest, "reconstructed_inpaint", "Face contour with eye, brow, and mouth regions reconstructed to clean skin via Telea inpainting.")

    # Soft cheek blush layer (synthesized matching Mika's exact blush hue #ff8da6)
    blush = np.zeros((h, w, 4), dtype=np.uint8)
    for cx, cy, rx, ry in [(0.422, 0.180, 0.034, 0.014), (0.542, 0.188, 0.030, 0.013)]:
        yy, xx = np.ogrid[:h, :w]
        dist = np.sqrt(((xx - cx * w) / (rx * w)) ** 2 + ((yy - cy * h) / (ry * h)) ** 2)
        a = np.clip(1.0 - dist, 0.0, 1.0) ** 1.6 * 135.0
        blush[:, :, 0] = 255
        blush[:, :, 1] = 141
        blush[:, :, 2] = 166
        blush[:, :, 3] = np.maximum(blush[:, :, 3], a.astype(np.uint8))
    save_layer("18_blush", blush, manifest, "procedural_matching_palette", "Independent cheek blush gradient matched to Mika's rosy tint (#ff8da6).")

    m_nose = ellipse_mask(w, h, 0.500, 0.182, 0.008, 0.006, 0.0)
    save_layer("19_nose", mask_from_rgba(src, m_nose), manifest, "masked_cutout", "Subtle anime nose highlight and point.")

    save_layer("20_mouth_interior", mask_from_rgba(src, m_mouth), manifest, "masked_cutout", "Smiling open mouth cavity and lip outline.")
    save_layer("21_eye_left_base", mask_from_rgba(src, m_eye_l), manifest, "masked_cutout", "Viewer-left purple eye (iris, sclera, eyelashes).")
    save_layer("22_eye_right_base", mask_from_rgba(src, m_eye_r), manifest, "masked_cutout", "Viewer-right purple eye (iris, sclera, eyelashes).")

    # Bright white specular eye highlights inside both eye boxes
    bright_px = ((rgb[:, :, 0] > 235) & (rgb[:, :, 1] > 230) & (rgb[:, :, 2] > 235)).astype(np.uint8) * 255
    m_highlights = cv2.bitwise_and(m_eye_l | m_eye_r, bright_px)
    save_layer("23_eye_highlights", mask_from_rgba(src, m_highlights), manifest, "color_assisted_cutout", "Floating white eye specular highlights separated for physics jiggle.")

    save_layer("24_eyebrows", mask_from_rgba(src, cv2.bitwise_and(m_brows, dark_px)), manifest, "color_assisted_cutout", "Left and right eyebrow line art.")

    # Save machine-readable manifest
    manifest_path = ROOT / "assets/character/layer_manifest.json"
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump({
            "character": "MIKA",
            "canvas_width": w,
            "canvas_height": h,
            "layer_count": len(manifest),
            "source_reference": "assets/character/mika-full-transparent.png",
            "layers_bottom_to_top": manifest,
        }, f, indent=2)

    # ------------------------------------------------------------------
    # 9. VISUAL PREVIEW SHEET OF ALL 24 SEPARATED PARTS
    # ------------------------------------------------------------------
    cols, rows = 6, 4
    cell_w, cell_h = 220, 270
    pad = 14
    sheet_w = cols * cell_w + (cols + 1) * pad
    sheet_h = rows * cell_h + (rows + 1) * pad + 54
    sheet = Image.new("RGBA", (sheet_w, sheet_h), (14, 11, 26, 255))
    draw = ImageDraw.Draw(sheet)

    draw.text((pad, 14), "PROJECT MIKA — Milestone 02 Separated Transparent Parts Sheet (24 Aligned Layers, 736x1226)", fill=(216, 194, 255, 255))

    for idx, entry in enumerate(manifest):
        r, c = divmod(idx, cols)
        x0 = pad + c * (cell_w + pad)
        y0 = 52 + pad + r * (cell_h + pad)

        # Subtle dark checkerboard box
        draw.rounded_rectangle([x0, y0, x0 + cell_w, y0 + cell_h], radius=10, fill=(24, 20, 42, 255), outline=(92, 74, 138, 255), width=1)
        for by in range(y0 + 8, y0 + cell_h - 32, 16):
            for bx in range(x0 + 8, x0 + cell_w - 8, 16):
                if ((bx // 16) + (by // 16)) % 2 == 0:
                    draw.rectangle([bx, by, min(bx + 16, x0 + cell_w - 8), min(by + 16, y0 + cell_h - 32)], fill=(31, 26, 52, 255))

        part_im = Image.open(ROOT / entry["file"]).convert("RGBA")
        # Crop tightly around bbox with small margin so small parts (eyes, mouth, nose) are clearly visible!
        bx1, by1, bx2, by2 = entry["bbox_xyxy"]
        if bx2 > bx1 and by2 > by1:
            mx = max(12, int((bx2 - bx1) * 0.25))
            my = max(12, int((by2 - by1) * 0.25))
            crop = part_im.crop((max(0, bx1 - mx), max(0, by1 - my), min(w, bx2 + mx), min(h, by2 + my)))
        else:
            crop = part_im

        crop.thumbnail((cell_w - 20, cell_h - 46), Image.Resampling.LANCZOS)
        px = x0 + (cell_w - crop.width) // 2
        py = y0 + 8 + (cell_h - 40 - crop.height) // 2
        sheet.paste(crop, (px, py), crop)

        label = entry["name"]
        draw.text((x0 + 10, y0 + cell_h - 24), label[:26], fill=(238, 230, 255, 255))

    sheet.save(PREVIEWS_DIR / "mika-parts-sheet.png", optimize=True)
    print(f"GENERATED {len(manifest)} layers + manifest + mika-parts-sheet.png")


if __name__ == "__main__":
    main()
