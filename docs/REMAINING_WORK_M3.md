# Milestone 03 — Remaining Work Report

To keep expectations completely transparent, here is what remains after Milestone 03:

1. **Live Managed AI Provider Key & Hosting Deployment**
   - Add your `GEMINI_API_KEY` (or `OPENAI_API_KEY`) to `backend/.env` locally to verify live streaming responses.
   - Deploy `backend/` to an HTTPS host (Render, Railway, or Fly.io) with persistent storage and set `VITE_API_BASE_URL` in `frontend/.env.production`.
2. **Android APK Build & On-Device Verification**
   - Run the PowerShell Capacitor build commands in `docs/ANDROID_BUILD_VSCODE.md` on Windows 11 and test `app-debug.apk` on a real Android phone (foreground mic permissions, system TTS voices, and HTTPS backend connectivity).
3. **Genuine Live2D Cubism `.moc3` Rigging**
   - `live2d/MIKA_Layered_Cubism5.psd` is ready for Live2D Cubism Editor 5, but Mika is still rendered by `InterimPuppetRenderer` until the PSD is rigged and exported to `.model3.json`/`.moc3` and the proprietary Cubism Core SDK is downloaded from live2d.com.
4. **Optional Streaming Cloud TTS for True Audio-Driven Lip-Sync**
   - Browser `window.speechSynthesis` does not expose raw audio samples to Web Audio API, so TTS mouth movement currently uses an honest syllable cadence fallback. `AudioLipSyncDriver.attachAudioElement()` is already implemented and ready whenever you add a streaming cloud TTS endpoint (e.g., Google Cloud TTS, ElevenLabs, or OpenAI TTS) on the backend.
5. **Optional Database Upgrade for High Scale**
   - SQLite (`sql.js`) handles personal and small-group usage cleanly with zero Windows build friction. If you scale to hundreds of concurrent public users, swap `backend/src/db/database.ts` to PostgreSQL using the same relational schema in `backend/schema.sql`.
