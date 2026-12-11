# Milestone 03 — Verified Testing Report

All tests below were executed directly in this environment on the final Milestone 03 codebase.

## 1. Commands Executed & Verified Results

| Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| Backend TypeScript Check | `npm --prefix backend run typecheck` | **PASS** | 0 errors (`tsc --noEmit`) |
| Backend Production Build | `npm --prefix backend run build` | **PASS** | Compiled cleanly to `backend/dist/` |
| Frontend TypeScript Check | `npm --prefix frontend run typecheck` | **PASS** | 0 errors (`tsc --noEmit`) |
| Frontend Production Build | `npm --prefix frontend run build` | **PASS** | 22 modules built in 448 ms (`index-BJADZgG0.js` 93.28 kB, `index-0Xaeowhe.css` 15.12 kB) |
| Backend & Security Suite | `npm run test:backend` | **PASS (7/7)** | All 7 automated tests passed in 29.1 s |
| Character Assets & PSD | `npm run test:assets` | **PASS** | Verified 24 aligned RGBA layers, 12 expression PNGs, 2 preview sheets, and genuine 24-layer PSD (6,700,250 bytes) |

## 2. Automated Test Suite Coverage (`tests/backend/intelligence_core.test.ts`)

1. **Health & Honest Unconfigured Provider**: Verified `/api/v1/health` reports `degraded` when no key is set and `/api/v1/chat/stream` returns HTTP `503 AI_PROVIDER_UNCONFIGURED` (never faking AI output).
2. **Authentication Lifecycle**: Verified registration (`201`), duplicate email rejection (`409`), wrong password rejection (`401`), valid login (`200`), and immediate session token revocation after `/logout` (`401`).
3. **Per-User Data Isolation**: Verified User B cannot list, patch, or delete User A's memories or read User A's conversations (`404` / empty list).
4. **Memory Persistence & Sensitive Consent**: Verified SQLite persistence across full server + database close/reopen, sensitive personal data automatically routed to `pending_consent`, and promotion to `active` only after explicit user approval.
5. **SSE Streaming, Expression Tagging, No-Memory Sessions & Summarization**: Verified real HTTP SSE streaming with a deterministic test provider, `[EXPR:curious]` extraction, active memory injection, `useMemory: false` isolation, and session summarization.
6. **Rate Limiting, Daily Quota, Validation & Account Deletion**: Verified `400` validation errors, `429 RATE_LIMIT_EXCEEDED` with `Retry-After` header, daily quota enforcement, and complete account + data wipe via `DELETE /api/v1/account`.
7. **Voice Capability Honesty, VAD, Android Config & Frontend Secret Audit**: Verified `detectVoiceCapabilities()` reports honest `false` in headless runtime, `VoiceActivityDetector` threshold/hang-time behavior, `capacitor.config.ts` HTTPS-only settings, and zero server secret names in `frontend/src/`. (This test caught and fixed a status banner in `CompanionShell.ts` that previously named server env vars.)

## 3. What Was NOT Tested in This Environment (Honest Disclosure)
- **Live Paid AI Provider Calls**: No live `GEMINI_API_KEY` or `OPENAI_API_KEY` was supplied in this sandbox; `GeminiProvider` and `OpenAICompatibleProvider` are implemented against official REST SSE specs, while live credentialed end-to-end testing remains pending until you add your key to `backend/.env`.
- **Android APK Compilation & Physical Device Testing**: No Android SDK or physical Android device is attached to this Linux sandbox, so `.\gradlew.bat assembleDebug` and on-device WebView microphone/TTS behavior were not executed here.
