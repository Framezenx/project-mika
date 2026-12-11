#!/usr/bin/env python3
"""
Automated asset, transparency, layer alignment, and binary PSD verification
for PROJECT MIKA — Milestone 03 (Intelligence Core).
"""
import json
import struct
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ASSETS_PARTS = ROOT / "assets" / "character" / "parts"
PUBLIC_PARTS = ROOT / "frontend" / "public" / "assets" / "character" / "parts"
EXPRS_DIR = ROOT / "assets" / "character" / "expressions"
PREVIEWS_DIR = ROOT / "assets" / "character" / "previews"
PSD_PATH = ROOT / "live2d" / "MIKA_Layered_Cubism5.psd"
MANIFEST_PATH = ROOT / "assets" / "character" / "layer_manifest.json"


def verify_psd_binary(path: Path, expected_layers: int) -> None:
    assert path.exists(), f"Missing PSD: {path}"
    data = path.read_bytes()
    sig, version, _res, channels, height, width, depth, color_mode = struct.unpack(">4sH6sHIIHH", data[:26])
    assert sig == b"8BPS", f"Invalid PSD signature: {sig!r}"
    assert version == 1, f"Unexpected PSD version: {version}"
    assert channels == 4 and depth == 8 and color_mode == 3, "PSD must be 8-bit RGBA RGB mode"
    assert (width, height) == (736, 1226), f"Unexpected PSD size: {width}x{height}"

    pos = 26
    cm_len = struct.unpack(">I", data[pos : pos + 4])[0]
    pos += 4 + cm_len
    ir_len = struct.unpack(">I", data[pos : pos + 4])[0]
    pos += 4 + ir_len
    lm_len = struct.unpack(">I", data[pos : pos + 4])[0]
    assert lm_len > 0, "PSD has empty Layer and Mask section"
    pos += 4
    layer_info_len = struct.unpack(">I", data[pos : pos + 4])[0]
    assert layer_info_len > 0, "PSD has empty Layer Info"
    pos += 4
    layer_count = abs(struct.unpack(">h", data[pos : pos + 2])[0])
    assert layer_count == expected_layers, f"Expected {expected_layers} PSD layers, found {layer_count}"


def main() -> int:
    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    layers = manifest["layers_bottom_to_top"]
    assert len(layers) == 24, f"Expected 24 layers in manifest, found {len(layers)}"

    for entry in layers:
        fname = Path(entry["file"]).name
        for folder in (ASSETS_PARTS, PUBLIC_PARTS):
            p = folder / fname
            assert p.exists(), f"Missing layer file: {p}"
            with Image.open(p) as im:
                assert im.mode == "RGBA", f"{p} is not RGBA ({im.mode})"
                assert im.size == (736, 1226), f"{p} size mismatch: {im.size}"

    expr_pngs = sorted(EXPRS_DIR.glob("*.png"))
    assert len(expr_pngs) == 12, f"Expected 12 expression PNGs, found {len(expr_pngs)}"

    for sheet in ("mika-parts-sheet.png", "mika-expressions-sheet.png"):
        assert (PREVIEWS_DIR / sheet).exists(), f"Missing preview sheet: {sheet}"

    verify_psd_binary(PSD_PATH, expected_layers=24)

    print(
        f"PASS: Verified 24 aligned RGBA layers (assets + frontend/public), "
        f"12 expression PNGs, 2 preview sheets, and genuine 24-layer PSD ({PSD_PATH.stat().st_size:,} bytes)."
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
