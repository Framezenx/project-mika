# MIKA — Milestone 02 Character Reconstruction Report

## 1. What Was Accomplished Programmatically
Starting from `assets/character/mika-full-transparent.png` (derived from Mika's relaxed-pose illustration while keeping your original `mika-reference.jpg` untouched):
- **24 Aligned Transparent RGBA Layers** were extracted and reconstructed at 736 × 1226 px via `scripts/prepare_character_layers.py`.
- **Occluded-Region Reconstruction (OpenCV Telea Inpainting & Bleed)**:
  - `06_torso_sweater` and `07_collar_vneck`: The black crossbody strap was masked and removed, and the hidden white sweater pixels underneath were reconstructed via Telea inpainting.
  - `17_face_base`: Eye, eyebrow, and mouth pixels were masked and reconstructed to clean skin tone so facial features can animate over a continuous face layer.
  - `11_neck`: Extended upward behind the chin contour in Mika's sampled skin tone (`#fce8dd`) to prevent neck gaps during upward head pitch (`ParamAngleY`).
- **Genuine Layered PSD Generated**: `live2d/MIKA_Layered_Cubism5.psd` was built from the 24 transparent PNGs by `scripts/build_psd.py` using the Adobe Photoshop 8-bit RGBA binary specification (verified by `tests/verify_assets.py`).

## 2. Honest Limitations & What Still Benefits from a Human 2D Live2D Artist
Automated segmentation and Telea inpainting on a flattened 736 × 1226 JPG cannot invent fine hand-drawn line art that was never present in the source image:
1. **Production Resolution**: For commercial VTuber/Live2D quality, an artist should redraw/upscale the PSD to **2400 × 4000 px** before final Cubism rigging.
2. **Occluded Hair & Forehead Details**: Complex strand overlaps behind `16_front_bangs` and behind `12_back_hair` / ears have approximate automated cuts and should be cleanly hand-painted before extreme ±30° head yaw turns.
3. **Sub-Eye Anatomy & Individual Fingers**: True Live2D eye tracking separates each eye into `Sclera`, full circular `Iris`, `Pupil`, `UpperLash`, and `LowerLash`; individual finger rigging also requires hand-drawn separated fingers.
4. **Lower Body Below Mid-Calf**: The original reference crops Mika at her mid-calf striped socks, so shoes/full lower legs are intentionally not invented.
5. **Krita `.kra` File**: A genuine layered `.psd` (which Krita opens natively with all 24 layers intact via *File → Open*) is provided instead of a synthetic `.kra` archive; saving once in Krita creates a native `.kra` if needed.
