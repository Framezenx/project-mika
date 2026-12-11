# Security & Privacy Architecture

## 1. Zero Frontend / APK Secrets
- AI provider API keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`) exist **only** in `backend/.env` or your hosting provider's secret manager.
- The frontend (`frontend/`) and Android APK contain only `VITE_API_BASE_URL` (the public HTTPS URL of your backend).
- `OfflineCache` stores only the user's own session token, cached messages, and UI/voice settings—never AI provider credentials.
- Automated test #7 in `tests/backend/intelligence_core.test.ts` scans all frontend source files to fail the build if any server secret name appears in client code.

## 2. Authentication & Session Security
- Passwords are hashed using Node's built-in `crypto.scryptSync` with a unique 16-byte random salt per user and verified via constant-time `crypto.timingSafeEqual`.
- Session tokens are 256-bit cryptographically random opaque tokens; only their HMAC-SHA256 digest (`hashSessionToken`) is stored in SQLite.
- Logging out revokes the token immediately (`revoked_at` timestamp).

## 3. Transport & Abuse Protection
- **HTTPS Enforcement**: When `ENFORCE_HTTPS=true` (automatic in `NODE_ENV=production`), non-HTTPS requests (excluding local health checks) are rejected with HTTP `426 HTTPS_REQUIRED`, and `Strict-Transport-Security` (HSTS) is sent.
- **Capacitor Android Security**: `frontend/capacitor.config.ts` sets `androidScheme: 'https'` and `allowMixedContent: false`.
- **Rate Limiting & Quotas**: Sliding-window per-user/IP rate limiter (`429 RATE_LIMIT_EXCEEDED` + `Retry-After`) plus per-user daily message cap (`429 DAILY_QUOTA_EXCEEDED`).
- **Input Validation**: All request payloads are validated for type, length (`MAX_MESSAGE_CHARS`), and allowed enum values, with a `256kb` JSON body cap.

## 4. User-Controlled Memory & Privacy
- **Strict Per-User Isolation**: Every memory and conversation query requires `user_id = req.authUser.id`.
- **Selective Extraction**: Ordinary chat messages are not blindly copied into long-term memory.
- **Sensitive Data Consent**: Patterns matching health, financial, contact, or credential information are flagged `is_sensitive = 1` and held in `status = 'pending_consent'`. They are **never** injected into AI prompts unless the user explicitly approves them in the UI.
- **No-Memory Chats & Global Kill Switch**: Users can toggle global persistent memory off, start an individual No-Memory conversation, configure retention days, clear all memories, or permanently delete their account and all data (`DELETE /api/v1/account`).
