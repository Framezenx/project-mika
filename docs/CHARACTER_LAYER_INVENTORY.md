# MIKA — Character Layer Inventory (24 Aligned Transparent RGBA Layers)

All layers share an identical **736 × 1226 px** RGBA canvas with transparent backgrounds, zero background remnants, and exact alignment with `assets/character/mika-full-transparent.png`. They are also assembled bottom-to-top in `live2d/MIKA_Layered_Cubism5.psd`.

| # | Layer Name | Category | Method | Purpose / Notes |
| :---: | :--- | :--- | :--- | :--- |
| 01 | `01_legs_socks` | Body | Masked cutout | Legs and striped socks below skirt hem (cropped at mid-calf per original reference) |
| 02 | `02_skirt` | Outfit | Masked cutout | Dark charcoal plaid pleated skirt |
| 03 | `03_waistband` | Outfit | Masked cutout | Black waist belt & buckle |
| 04 | `04_arm_right_sleeve` | Body | Masked cutout | Viewer-right oversized white sweater sleeve (layered behind torso) |
| 05 | `05_hand_right` | Body | Masked cutout | Viewer-right relaxed open hand |
| 06 | `06_torso_sweater` | Outfit | Reconstructed (Telea inpaint) | Oversized white sweater torso with pixels behind crossbody strap reconstructed |
| 07 | `07_collar_vneck` | Outfit | Reconstructed (Telea inpaint) | Ribbed V-neck collar with strap overlap reconstructed |
| 08 | `08_crossbody_strap` | Accessory | Color-assisted cutout | Black crossbody strap & buckle isolated for independent accessory physics |
| 09 | `09_arm_left_sleeve` | Body | Masked cutout | Viewer-left oversized white sweater sleeve (layered in front of torso) |
| 10 | `10_hand_left` | Body | Masked cutout | Viewer-left relaxed open hand |
| 11 | `11_neck` | Body | Reconstructed bleed | Neck & collarbone extended upward behind chin for `ParamAngleY` pitch |
| 12 | `12_back_hair` | Hair | Color-assisted cutout | Rear dark-brown bob mass behind head and neck |
| 13 | `13_twin_tails` | Hair | Color-assisted cutout | Low left & right twin-tails for secondary hair physics |
| 14 | `14_side_hair_left` | Hair | Color-assisted cutout | Viewer-left cheek-framing hair lock |
| 15 | `15_side_hair_right` | Hair | Color-assisted cutout | Viewer-right cheek-framing hair lock |
| 16 | `16_front_bangs` | Hair | Color-assisted cutout | Front forehead bangs for independent physics |
| 17 | `17_face_base` | Face | Reconstructed (Telea inpaint) | Oval face with eye, brow, and mouth zones reconstructed to clean skin |
| 18 | `18_blush` | Face | Palette-matched gradient | Independent rosy cheek blush (`#ff8da6`) |
| 19 | `19_nose` | Face | Masked cutout | Subtle anime nose point & highlight |
| 20 | `20_mouth_interior` | Face | Masked cutout | Mouth interior and lip contour |
| 21 | `21_eye_left_base` | Face | Masked cutout | Viewer-left purple eye (iris, sclera, lashes) |
| 22 | `22_eye_right_base` | Face | Masked cutout | Viewer-right purple eye (iris, sclera, lashes) |
| 23 | `23_eye_highlights` | Face | Color-assisted cutout | Floating white specular highlights |
| 24 | `24_eyebrows` | Face | Color-assisted cutout | Left & right eyebrow line art |

Machine-readable bounding boxes and exact pixel counts are recorded in `assets/character/layer_manifest.json`, and visual verification is in `assets/character/previews/mika-parts-sheet.png`.
