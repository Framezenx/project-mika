# Live2D Cubism 5 SDK for Web — Licensing & Drop-In Integration Guide

## 1. Official Licensing & Compliance
PROJECT MIKA strictly complies with Live2D Inc.'s official licensing terms:
- **Cubism Core (`live2dcubismcore.min.js`)** is proprietary software distributed under the **Live2D Proprietary Software License Agreement** and is **NOT redistributed** in this repository.
- **Cubism SDK for Web** can be downloaded at no initial cost for verification and development from Live2D's official website:
  - Official Download: https://www.live2d.com/en/sdk/download/web/
  - Official Framework Repo: https://github.com/Live2D/CubismWebFramework
  - Licensing Policy: https://www.live2d.com/en/sdk/license/
- **Publication License**: Individuals and Small-Scale Enterprises are generally exempt from SDK Release License fees (except for *Expandable Applications* such as user-extensible VTuber tracking tools). Review the official AI / Chatbot flowchart on Live2D's license page before publishing commercially.

## 2. How Modular Swapping Works in PROJECT MIKA
Both `InterimPuppetRenderer` and `Live2DCubismAdapter` implement the same `ICharacterRenderer` contract (`src/engine/CharacterRenderer.ts`) and consume the same standardized `CharacterParameters` object (`src/types/character.ts`).

When you add your rigged Live2D model and official Cubism Core:
1. Download **Live2D Cubism 5 SDK for Web** from https://www.live2d.com/en/sdk/download/web/ after accepting Live2D's license.
2. Copy `Core/live2dcubismcore.min.js` into:
   ```text
   public/libs/live2dcubismcore.min.js
   ```
3. Uncomment the `<script src="./libs/live2dcubismcore.min.js"></script>` tag in `index.html`.
4. Place your exported Cubism 5 model files in:
   ```text
   public/models/mika/
   ├── mika.model3.json
   ├── mika.moc3
   ├── mika.physics3.json
   └── mika.2048/
       └── texture_00.png
   ```
5. Link `CubismWebFramework` inside `src/engine/Live2DCubismAdapter.ts` to bind each key in `CharacterParameters` directly to `model.setParameterValueById(id, value)`.

At startup (`src/main.ts`), `Live2DCubismAdapter.probeAvailability()` automatically detects `window.Live2DCubismCore` and `public/models/mika/mika.model3.json` and switches from the Interim 2D Puppet Renderer to Live2D Cubism 5 with zero changes to `AnimationController`, `ExpressionController`, or the UI.
