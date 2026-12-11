# MIKA — Milestone 02 production status

This package carries the original Milestone 01 project forward and adds preliminary transparent character cutouts under `public/assets/`.

## Added in this package
- `mika-reference-transparent.png`
- `mika-relaxed-transparent.png`

The cutouts are automated background-isolation passes from the supplied flattened JPGs. Inspect their edges before use. They are NOT independently movable body parts, are NOT a layered PSD, and are NOT a rigged Live2D model.

## Production sequence
1. Inspect and manually correct segmentation edges and stray background pixels.
2. Reconstruct hidden artwork under overlapping hair, face, neck, sleeves, hands, clothing, and accessories.
3. Separate front/back hair, face, eyes, brows, mouth, neck, torso, arms/hands, clothing, and accessories into aligned transparent layers with overlap/bleed.
4. Assemble and validate a layered PSD at a consistent canvas size.
5. Import PSD into Live2D Cubism; create meshes, deformers, parameters, physics, expressions, and motion.
6. Integrate a real Cubism runtime/model into the existing app. The current adapter is a placeholder and must not be described as a working Cubism renderer.
7. Add speech input/output, lip-sync, and AI conversation as separate tested modules. Any cloud AI provider requires network access and provider credentials; offline behavior must be explicitly scoped.

## Important limits
A flattened JPG does not contain pixels hidden behind other objects. Those regions must be reconstructed. The supplied reference is cropped below the skirt/upper legs, so a full-body model requires newly authored lower-body and footwear artwork. Until that art is completed, treat the design as a half-body/three-quarter character rather than inventing missing original details.
