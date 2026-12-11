# MIKA — Live2D Cubism 5 Rigging Handoff Package

> **Honest Status**: This package prepares Mika's artwork (`MIKA_Layered_Cubism5.psd`, 24 aligned RGBA PNG layers, and `mika.rig-plan.json`) for Live2D Cubism Editor 5. It is **NOT yet a rigged `.moc3` binary**, because Live2D Cubism Editor is a licensed desktop application that must perform mesh generation, deformer keyframing, and `.moc3` export.

## Included in `/live2d`
1. `MIKA_Layered_Cubism5.psd` — Genuine 8-bit RGBA layered Photoshop PSD containing all 24 named layers in bottom-to-top Z-order.
2. `mika.rig-plan.json` — Machine-readable parameter, deformer hierarchy, and physics pendulum plan matching `src/types/character.ts` 1:1.

## Rigging Steps in Live2D Cubism Editor 5
1. Open `live2d/MIKA_Layered_Cubism5.psd` directly in Live2D Cubism Editor 5 (or first upscale & refine hand-painted hidden areas in Clip Studio Paint / Krita at 2400 × 4000 px).
2. Auto-generate ArtMeshes (Heavy density on `21_eye_left_base`, `22_eye_right_base`, `20_mouth_interior`, `16_front_bangs`, `02_skirt`).
3. Build the deformer tree listed in `mika.rig-plan.json` and bind all standard parameter IDs:
   - Head: `ParamAngleX`, `ParamAngleY`, `ParamAngleZ`
   - Body: `ParamBodyAngleX`, `ParamBodyAngleY`, `ParamBodyAngleZ`, `ParamBreath`
   - Eyes: `ParamEyeLOpen`, `ParamEyeROpen`, `ParamEyeLSmile`, `ParamEyeRSmile`, `ParamEyeBallX`, `ParamEyeBallY`
   - Brows: `ParamBrowLY`, `ParamBrowRY`, `ParamBrowLAngle`, `ParamBrowRAngle`
   - Mouth: `ParamMouthOpenY`, `ParamMouthForm`
   - Physics & Gestures: `ParamHairFront`, `ParamHairSide`, `ParamHairBack`, `ParamAccessoryStrap`, `ParamHandL`, `ParamHandR`, `ParamCheek`
4. Export for **Cubism 5 Runtime** into `public/models/mika/` (`mika.model3.json`, `mika.moc3`, `mika.physics3.json`, `textures/`).
5. Download official `live2dcubismcore.min.js` under Live2D's license (https://www.live2d.com/en/sdk/download/web/) and place it in `public/libs/`.
