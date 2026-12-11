# Backend Setup, Deployment & Honest Cost Guide

PROJECT MIKA uses a **creator-managed AI architecture**:
`MIKA App (Web/Android) -> Secure MIKA Backend API -> Managed AI Provider (Gemini / OpenAI-compatible)`

End users never enter API keys. You (the creator/operator) host the backend and attach your provider billing account via server-side environment variables.

## 1. Local Setup (Windows 11 PowerShell)

```powershell
cd backend
npm install
Copy-Item .env.example .env
```

Edit `backend/.env`:
- Generate a strong `SESSION_SECRET`:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- Choose your provider:
  - **Google Gemini (recommended default):** `AI_PROVIDER=gemini`, set `GEMINI_API_KEY=...`, `GEMINI_MODEL=gemini-2.5-flash`.
  - **OpenAI-compatible (OpenAI, OpenRouter, Groq, etc.):** `AI_PROVIDER=openai-compatible`, set `OPENAI_API_KEY=...`, `OPENAI_BASE_URL=...`, `OPENAI_MODEL=gpt-4o-mini`.
- Start the server:
  ```powershell
  npm run dev
  ```
  Verify `http://localhost:8787/api/v1/health` returns JSON with `aiProvider.configured: true`.

> If no API key is configured, the backend still starts cleanly for UI/memory/auth testing and honestly returns HTTP `503 AI_PROVIDER_UNCONFIGURED` on chat requests.

## 2. Production Deployment (HTTPS Required)

Deploy `/backend` to any managed Node.js host with persistent disk (or PostgreSQL when scaling):
- **Render / Railway / Fly.io**:
  - Root directory: repository root (or deploy `backend/` + `shared/`).
  - Build command: `npm --prefix backend install && npm --prefix backend run build`
  - Start command: `npm --prefix backend run start`
  - Mount a persistent volume at `/data` and set `DATABASE_PATH=/data/mika.sqlite`.
  - Set `NODE_ENV=production`, `ENFORCE_HTTPS=true`, `SESSION_SECRET=<random 96-hex>`, `AI_PROVIDER=gemini`, `GEMINI_API_KEY=<secret>`, and `ALLOWED_ORIGINS=https://localhost,capacitor://localhost,https://your-web-domain.com`.

Then set `frontend/.env.production` before building the Android APK:
```env
VITE_API_BASE_URL=https://your-mika-backend.onrender.com
```

## 3. Honest Hosting & AI Inference Cost Breakdown

There is **no unlimited free production AI inference**. Plan for two recurring costs:

1. **Backend Hosting (Always-On Server + Persistent Disk):**
   - Free tiers (Render/Fly/Railway hobby credits) work for personal testing, but free web services often sleep after 15 minutes of inactivity (causing 15–30 second cold-start delays).
   - A reliable always-on starter instance with persistent disk typically costs **\$5 to \$10/month** (approx. ₹420–₹850/month).

2. **AI Inference Costs (Pay-Per-Token):**
   - With a fast, affordable model like `gemini-2.5-flash` or `gpt-4o-mini`, a typical multi-turn companion message (system prompt + 10–15 memories + recent history + reply) uses roughly **1,500–2,500 input tokens** and **150–300 output tokens**.
   - At typical Flash/Mini API pricing (roughly \$0.10–\$0.30 per 1M input tokens and \$0.40–\$2.50 per 1M output tokens depending on provider/tier), **1,000 messages** usually cost roughly **\$0.25 to \$1.20**.
   - For **1 personal user** sending 50 messages/day (~1,500/month), inference is usually **under \$2/month**.
   - For **100 active public users** sending 50 messages/day (~150,000/month), inference can reach **\$40–\$180/month**. That is why `DAILY_MESSAGE_LIMIT_PER_USER` and `RATE_LIMIT_MAX_REQUESTS` are enforced on the backend by default—and why public apps eventually require either a subscription tier or strict daily quotas.
