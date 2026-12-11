# MIKA Artwork Preparation Workflow (Flattened JPEG to Live2D PSD)

## 1. Technical Reality: Why `mika-reference.jpg` Cannot Be Auto-Rigged Yet
`assets/mika-reference.jpg` (736 × 1226) is a **single flattened RGB image**. In genuine Live2D Cubism animation, moving the head, blinking, opening the mouth, or swaying the hair reveals regions that are currently **occluded (hidden)** behind front bangs, eyelids, the crossbody strap, and the peace-sign hands.

- **What automatic masking CAN do**: Remove the uniform warm-cream studio background (`RGB 234, 227, 219`) cleanly around her dark ink silhouette (used by our Interim 2D Puppet Renderer).
- **What requires manual artist preparation**: Separating overlapping anatomy and **inpainting (reconstructing)** hidden areas underneath so no blank holes appear during head turns, blinks, or hair physics.

## 2. Canvas & File Setup (Clip Studio Paint / Photoshop / Krita)
1. **Upscale Reference for Production**: Create a new **2048 × 3412 px** (or **2400 × 4000 px**) canvas at **300 DPI**, **RGB 8-bit**, **sRGB** profile. Never work in CMYK.
2. **Lock the Reference**: Place `assets/mika-reference.jpg` on the bottom locked guide layer at 100% original proportions. Trace/paint clean layers over it, preserving her exact colors:
   - Hair: `#654e56` (dark purplish-brown bob + two small low twin-tails)
   - Eyes: `#8d5ce6` (vibrant purple gradient with crisp white specular highlights)
   - Skin: `#fce8dd` with soft cheek blush `#ff8da6`
   - Sweater: light cool-white oversized V-neck sweater
   - Strap & Belt: matte charcoal-black crossbody strap and waist belt
   - Skirt: dark charcoal-navy plaid pleated mini skirt
3. **Export Format**: Save as standard **PSD (`.psd`)** with **NO clipping masks left unrasterized** (use Live2D clipping IDs instead) and **NO layer effects/blend modes** other than `Normal` and `Multiply` (Cubism 5 supports Normal, Multiply, and Additive).

## 3. Required 15-Part Layer Hierarchy (Top to Bottom Z-Order)

| Z-Order | PSD Folder / Layer | Pivot / Deformer Role | Manual Inpainting Required |
| :--- | :--- | :--- | :--- |
| 1 | `Accessories_Front` | Crossbody strap, buckle, waist belt | Reconstruct sweater & skirt fabric behind the strap and belt |
| 2 | `Front_Hair` | Center bangs + left/right side strands (split into 3–5 locks for physics) | Paint forehead skin & eyebrow continuity behind bangs |
| 3 | `Eyebrows` | `Brow_L`, `Brow_R` (separate line art) | Paint clean forehead skin under brows |
| 4 | `Eye_Highlights` | `Eye_L_Highlight`, `Eye_R_Highlight` (floating specular dots) | Keep strictly separate from iris so highlights can jiggle |
| 5 | `Left_Eye` & `Right_Eye` | Each eye needs 5 sub-layers: `Upper_Lash`, `Lower_Lash`, `Iris_Pupil`, `Sclera`, `Eyelid_Skin` | Paint full circular purple iris + clean sclera so eye tracking never clips |
| 6 | `Mouth` | `Upper_Lip_Line`, `Lower_Lip_Line`, `Mouth_Interior`, `Tongue`, `Upper_Teeth` | Reconstruct chin/cheek skin behind mouth; clip interior to mouth mask |
| 7 | `Face` | Head contour, nose dot, soft cheek blush layers (`Cheek_L`, `Cheek_R`), visible ear | Paint complete oval face behind hair strands |
| 8 | `Hands` | `Hand_L`, `Hand_R` (peace-sign hands) | Reconstruct sweater sleeve cuffs behind hands |
| 9 | `Arms` | `Arm_L_Upper`, `Arm_L_Forearm`, `Arm_R_Upper`, `Arm_R_Forearm` | Paint rounded joint caps at elbows & shoulders to avoid gaps |
| 10 | `Sweater` | Oversized V-neck torso + collar ribbing | Paint full sweater chest behind crossbody strap |
| 11 | `Skirt` | Dark plaid pleated skirt (split front/side/back pleats for sway) | Extend top waist slightly under sweater hem |
| 12 | `Neck` | Neck cylinder + soft chin cast shadow | Extend neck 40–60 px up behind chin so head pitch (`ParamAngleY`) never shows a gap |
| 13 | `Body` | Upper collarbone/chest + legs & striped socks | Paint full collarbone under V-neck and upper thighs behind skirt hem |
| 14 | `Side_Hair_Tails` | Two small low twin-tails behind neck | Paint full tail bases behind jawline & neck |
| 15 | `Back_Hair` | Rear bob silhouette behind ears/neck | Paint full continuous back hair mass behind neck and shoulders |

## 4. Live2D Cubism Editor 5 Rigging Checklist
Once your PSD is imported into **Live2D Cubism Editor 5**:
1. Generate ArtMeshes for every layer (use Higher Density on eyes, mouth, bangs, and pleated skirt).
2. Bind parameters using the **exact standardized IDs** already implemented in `src/types/character.ts`:
   - Head: `ParamAngleX`, `ParamAngleY`, `ParamAngleZ`
   - Body: `ParamBodyAngleX`, `ParamBodyAngleZ`, `ParamBreath`
   - Eyes: `ParamEyeLOpen`, `ParamEyeROpen`, `ParamEyeLSmile`, `ParamEyeRSmile`, `ParamEyeBallX`, `ParamEyeBallY`
   - Brows: `ParamBrowLY`, `ParamBrowRY`, `ParamBrowLAngle`, `ParamBrowRAngle`
   - Mouth: `ParamMouthOpenY`, `ParamMouthForm`
   - Blush & Hair Physics: `ParamCheek`, `ParamHairFront`, `ParamHairSide`, `ParamHairBack`
3. Configure `physics3.json` for bangs, side strands, low twin-tails, and pleated skirt sway.
4. Export for **Cubism 5 Runtime** (`mika.model3.json`, `mika.moc3`, `mika.physics3.json`, `textures/`) into `public/models/mika/`.
