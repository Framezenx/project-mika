# PROJECT MIKA — Backend API Documentation (v1)

Base path: `/api/v1`  
Authentication: `Authorization: Bearer <session_token>` on all protected routes.

## 1. Health
- `GET /api/v1/health` — Public. Returns backend version, HTTPS enforcement status, and whether a live AI provider is configured (`ok` vs `degraded`).

## 2. Authentication
- `POST /api/v1/auth/guest` — Body: `{ "displayName"?: string }`. Creates an isolated managed guest user and returns `{ token, expiresAt, user, preferences }`.
- `POST /api/v1/auth/register` — Body: `{ "email": string, "password": string (>=8 chars), "displayName"?: string }`. Returns `201` with `{ token, expiresAt, user, preferences }`.
- `POST /api/v1/auth/login` — Body: `{ "email": string, "password": string }`. Returns `200` with `{ token, expiresAt, user, preferences }`.
- `GET /api/v1/auth/me` — Auth required. Returns `{ user, preferences }`.
- `POST /api/v1/auth/logout` — Auth required. Revokes the current session token immediately.

## 3. Conversations & Streaming Chat (Auth Required)
- `GET /api/v1/chat/sessions` — Lists up to 50 recent sessions owned by the authenticated user.
- `POST /api/v1/chat/sessions` — Body: `{ "title"?: string, "useMemory"?: boolean }`. Set `useMemory: false` for a private no-memory session.
- `GET /api/v1/chat/sessions/:id` — Returns `{ session, messages }` (strictly scoped to current user).
- `DELETE /api/v1/chat/sessions/:id` — Deletes session and its messages.
- `POST /api/v1/chat/sessions/:id/summarize` — Uses the managed AI provider to generate and persist a concise conversation summary.
- `POST /api/v1/chat/stream` — Body: `{ "message": string, "sessionId"?: string, "useMemory"?: boolean }`.
  - Streams Server-Sent Events (`text/event-stream`):
    - `data: {"type":"expression","expression":"curious"}`
    - `data: {"type":"token","delta":"Hello! "}`
    - `data: {"type":"memory_proposal","item":{...}}` (only if sensitive personal info was detected and requires explicit user consent)
    - `data: {"type":"done","message":{...},"session":{...},"provider":"gemini","model":"gemini-2.5-flash"}`
    - `data: {"type":"error","code":"...","message":"...","retryable":true}`
  - Pre-stream failures return standard JSON errors: `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`, `429 RATE_LIMIT_EXCEEDED`, `429 DAILY_QUOTA_EXCEEDED`, `503 AI_PROVIDER_UNCONFIGURED`.

## 4. User-Controlled Memory (Auth Required)
- `GET /api/v1/memories?category=<cat>&includePending=true|false` — Lists memories owned by the current user.
- `POST /api/v1/memories` — Body: `{ "category": MemoryCategory, "content": string, "consentGiven"?: boolean }`. Sensitive content without `consentGiven: true` is saved with `status: "pending_consent"`.
- `PATCH /api/v1/memories/:id` — Body: `{ "content"?: string, "category"?: MemoryCategory, "approveConsent"?: boolean }`.
- `DELETE /api/v1/memories/:id` — Deletes a single memory item.
- `DELETE /api/v1/memories` — Clears all memories for the current user.

## 5. Account, Preferences & Privacy (Auth Required)
- `PATCH /api/v1/account/preferences` — Body: `{ "memoryEnabled"?: boolean, "retentionDays"?: number, "displayName"?: string, "personality"?: { warmth, playfulness, curiosity, verbosity, proactiveFollowUps } }`.
- `GET /api/v1/account/usage` — Returns daily message count, daily quota, and sliding-window request usage.
- `DELETE /api/v1/account` — Permanently deletes the user account, sessions, conversations, messages, memories, and usage logs.
