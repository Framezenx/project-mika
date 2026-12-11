#!/usr/bin/env python3
"""
PROJECT MIKA — Genuine Adobe Photoshop Layered PSD Builder (Spec-Compliant 8-bit RGBA).

Assembles all separated transparent PNG layers from assets/character/layer_manifest.json
into live2d/MIKA_Layered_Cubism5.psd with:
- Official 8BPS v1 header (4 channels RGBA, 8-bit depth, RGB color mode)
- Genuine Layer & Mask Information section with individual layer records, exact bounding boxes,
  Pascal + Unicode ('luni') layer names, and uncompressed RGBA channel data
- Merged composite image data section for instant thumbnail/preview compatibility
"""

import json
import struct
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "assets/character/layer_manifest.json"
OUT_PSD = ROOT / "live2d/MIKA_Layered_Cubism5.psd"


def pad_to(data: bytes, multiple: int) -> bytes:
    rem = len(data) % multiple
    return data if rem == 0 else data + b"\x00" * (multiple - rem)


def encode_pascal_string(text: str, pad_multiple: int = 4) -> bytes:
    raw = text.encode("ascii", errors="replace")[:255]
    out = bytes([len(raw)]) + raw
    return pad_to(out, pad_multiple)


def encode_luni_block(name: str) -> bytes:
    # Unicode string: 4-byte char count + UTF-16BE chars (no null terminator needed, pad to even)
    u16 = name.encode("utf-16-be")
    payload = struct.pack(">I", len(name)) + u16
    payload = pad_to(payload, 2)
    return b"8BIMluni" + struct.pack(">I", len(payload)) + payload


def build_psd() -> None:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    w = int(manifest["canvas_width"])
    h = int(manifest["canvas_height"])
    layers_meta = manifest["layers_bottom_to_top"]

    layer_records = bytearray()
    layer_channel_data = bytearray()
    composite = Image.new("RGBA", (w, h), (0, 0, 0, 0))

    for entry in layers_meta:
        img = Image.open(ROOT / entry["file"]).convert("RGBA")
        if img.size != (w, h):
            raise ValueError(f"Layer {entry['name']} has size {img.size}, expected {(w, h)}")

        composite = Image.alpha_composite(composite, img)
        arr = np.array(img, dtype=np.uint8)

        # Tight bounding box for compact, clean PSD layers
        ys, xs = np.where(arr[:, :, 3] > 0)
        if len(xs) > 0:
            top, bottom = int(ys.min()), int(ys.max()) + 1
            left, right = int(xs.min()), int(xs.max()) + 1
            sub = arr[top:bottom, left:right]
        else:
            top = bottom = left = right = 0
            sub = np.zeros((0, 0, 4), dtype=np.uint8)

        # Channels: -1 (Alpha), 0 (R), 1 (G), 2 (B)
        channels = [
            (-1, sub[:, :, 3].tobytes() if sub.size else b""),
            (0, sub[:, :, 0].tobytes() if sub.size else b""),
            (1, sub[:, :, 1].tobytes() if sub.size else b""),
            (2, sub[:, :, 2].tobytes() if sub.size else b""),
        ]

        # Layer Record header: top, left, bottom, right, num_channels
        layer_records += struct.pack(">iiiiH", top, left, bottom, right, len(channels))
        for ch_id, ch_bytes in channels:
            # 2 bytes compression (0 = Raw) + pixel bytes
            layer_records += struct.pack(">hI", ch_id, 2 + len(ch_bytes))
            layer_channel_data += struct.pack(">H", 0) + ch_bytes

        # Blend mode signature + 'norm' + opacity(255) + clipping(0) + flags(0) + filler(0)
        layer_records += b"8BIMnorm" + struct.pack(">BBBB", 255, 0, 0, 0)

        # Extra data: mask(0) + blending_ranges(0) + pascal_name + luni Unicode block
        mask_data = struct.pack(">I", 0)
        blend_ranges = struct.pack(">I", 0)
        pascal_name = encode_pascal_string(entry["name"], 4)
        luni = encode_luni_block(entry["name"])
        extra = mask_data + blend_ranges + pascal_name + luni
        layer_records += struct.pack(">I", len(extra)) + extra

    # Layer Info section (must be even-byte padded)
    layer_info_body = struct.pack(">h", len(layers_meta)) + bytes(layer_records) + bytes(layer_channel_data)
    layer_info_body = pad_to(layer_info_body, 2)
    layer_info_section = struct.pack(">I", len(layer_info_body)) + layer_info_body

    # Global Layer Mask Info (empty = 4 zero bytes)
    global_mask_section = struct.pack(">I", 0)
    layer_and_mask_body = layer_info_section + global_mask_section
    layer_and_mask_section = struct.pack(">I", len(layer_and_mask_body)) + layer_and_mask_body

    # Merged composite image data (compression 0 = Raw, planar R, G, B, A)
    comp_arr = np.array(composite, dtype=np.uint8)
    merged_data = (
        struct.pack(">H", 0)
        + comp_arr[:, :, 0].tobytes()
        + comp_arr[:, :, 1].tobytes()
        + comp_arr[:, :, 2].tobytes()
        + comp_arr[:, :, 3].tobytes()
    )

    # 1. File Header (26 bytes)
    # Signature '8BPS', Version 1, Reserved 6 bytes, Channels 4 (RGBA), Height, Width, Depth 8, Mode 3 (RGB)
    header = struct.pack(">4sH6sHIIHH", b"8BPS", 1, b"\x00" * 6, 4, h, w, 8, 3)
    color_mode = struct.pack(">I", 0)
    image_resources = struct.pack(">I", 0)

    OUT_PSD.parent.mkdir(parents=True, exist_ok=True)
    with open(OUT_PSD, "wb") as f:
        f.write(header)
        f.write(color_mode)
        f.write(image_resources)
        f.write(layer_and_mask_section)
        f.write(merged_data)

    size_mb = OUT_PSD.stat().st_size / (1024 * 1024)
    print(f"PSD_BUILT: {OUT_PSD} ({len(layers_meta)} layers, {w}x{h} RGBA, {size_mb:.2f} MB)")


if __name__ == "__main__":
    build_psd()
