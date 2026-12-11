# PROJECT MIKA — Milestone 03: The Intelligence Core

**Creator:** Venkat  
**Character:** Mika  
**Milestone:** 03 — Intelligence Core (Managed AI Backend + Persistent Memory + Voice + 2D Companion Frontend)

PROJECT MIKA is a mobile-first 2D animated AI companion built with TypeScript, Vite, Capacitor (Android), and a managed Express + SQLite backend. End users **never** enter or configure AI API keys—all provider credentials live exclusively on the backend.

## Project Structure

```text
project-mika/
├── frontend/          # TypeScript + Vite + Capacitor Android app (Mika 2D engine, 12 expressions, UI, Voice, SSE client, offline cache)
├── backend/           # Managed AI API server (Auth, SQLite persistence, Memory, SSE streaming, Rate limits, Gemini & OpenAI-compatible adapters)
├── shared/            # End-to-end TypeScript contracts shared by frontend and backend
├── assets/            # Official Mika references, 24 aligned RGBA character layers, 12 expression PNGs, preview sheets
├── live2d/            # Genuine 24-layer Adobe Photoshop PSD (MIKA_Layered_Cubism5.psd) & Cubism 5 rigging handoff
├── scripts/           # Character layer separation, PSD builder, and expression preview scripts
├── tests/             # Automated backend/security/persistence/voice tests & Python asset/PSD verifier
└── docs/              # Setup, deployment, cost guide, API, DB schema, security, Android build, testing & remaining work reports
```

## Quick Start (Windows 11 + VS Code PowerShell)

1. Open this folder in **VS Code** and open two integrated PowerShell terminals.
2. Install all dependencies once:
   ```powershell
   npm run install:all
   ```
3. Configure the backend (only the creator/operator does this—end users never see API keys):
   ```powershell
   Copy-Item backend\.env.example backend\.env
   ```
   Open `backend\.env`, set a strong random `SESSION_SECRET`, and paste your `GEMINI_API_KEY` (or `OPENAI_API_KEY` with `AI_PROVIDER=openai-compatible`).
4. Start the backend in Terminal 1:
   ```powershell
   npm run dev:backend
   ```
5. Start the frontend in Terminal 2:
   ```powershell
   npm run dev:frontend
   ```
   Open `http://localhost:5173` in your browser.

## Run All Automated Tests

```powershell
npm run typecheck
npm run build
npm test
```

## Documentation Index

- [Backend Setup, Deployment & Honest Cost Guide](docs/BACKEND_SETUP_AND_DEPLOYMENT.md)
- [API Documentation (REST & SSE)](docs/API_DOCUMENTATION.md)
- [Database Schema](docs/DATABASE_SCHEMA.md)
- [Security & Privacy Architecture](docs/SECURITY_AND_PRIVACY.md)
- [Android APK Build Guide (VS Code PowerShell)](docs/ANDROID_BUILD_VSCODE.md)
- [Milestone 03 Testing Report](docs/TESTING_REPORT_M3.md)
- [Remaining Work Report](docs/REMAINING_WORK_M3.md)
- [Live2D Rigging Handoff](live2d/LIVE2D_RIGGING_HANDOFF.md)
