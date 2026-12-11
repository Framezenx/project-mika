import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

export type ConfiguredProviderKind = 'gemini' | 'openai-compatible' | 'none';
export type ConfiguredTTSKind = 'gemini-tts' | 'elevenlabs' | 'openai-tts' | 'none';

export interface BackendConfig {
  nodeEnv: string;
  port: number;
  host: string;
  allowedOrigins: string[];
  enforceHttps: boolean;
  sessionSecret: string;
  sessionTtlHours: number;
  databasePath: string;
  aiProvider: ConfiguredProviderKind;
  geminiApiKey: string;
  geminiModel: string;
  openaiApiKey: string;
  openaiBaseUrl: string;
  openaiModel: string;
  aiTimeoutMs: number;
  ttsProvider: ConfiguredTTSKind;
  geminiTtsModel: string;
  geminiTtsVoice: string;
  elevenLabsApiKey: string;
  elevenLabsVoiceId: string;
  elevenLabsModelId: string;
  openaiTtsModel: string;
  openaiTtsVoice: string;
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  dailyMessageLimitPerUser: number;
  maxMessageChars: number;
  maxContextMessages: number;
}

function parseNumber(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function parseProvider(raw: string | undefined): ConfiguredProviderKind {
  const val = (raw ?? 'gemini').trim().toLowerCase();
  if (val === 'gemini') return 'gemini';
  if (val === 'openai-compatible' || val === 'openai') return 'openai-compatible';
  return 'none';
}

function parseTTSProvider(raw: string | undefined): ConfiguredTTSKind {
  const val = (raw ?? 'gemini-tts').trim().toLowerCase();
  if (val === 'gemini-tts' || val === 'gemini') return 'gemini-tts';
  if (val === 'elevenlabs') return 'elevenlabs';
  if (val === 'openai-tts' || val === 'openai') return 'openai-tts';
  return 'none';
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '');
}

export function loadConfig(overrides: Partial<BackendConfig> = {}): BackendConfig {
  const nodeEnv = process.env.NODE_ENV ?? 'development';
  const defaultOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://localhost',
    'capacitor://localhost'
  ];

  const originsRaw = process.env.ALLOWED_ORIGINS;
  const allowedOrigins = originsRaw
    ? originsRaw.split(',').map(normalizeOrigin).filter(Boolean)
    : defaultOrigins;

  const dbPathRaw = process.env.DATABASE_PATH ?? './data/mika.sqlite';
  const databasePath = path.isAbsolute(dbPathRaw)
    ? dbPathRaw
    : path.resolve(backendRoot, dbPathRaw);

  const cfg: BackendConfig = {
    nodeEnv,
    port: parseNumber(process.env.PORT, 8787),
    host: process.env.HOST ?? '0.0.0.0',
    allowedOrigins,
    enforceHttps: process.env.ENFORCE_HTTPS === 'true' || nodeEnv === 'production',
    sessionSecret: process.env.SESSION_SECRET ?? 'dev-only-insecure-session-secret-change-in-prod',
    sessionTtlHours: parseNumber(process.env.SESSION_TTL_HOURS, 168),
    databasePath,
    aiProvider: parseProvider(process.env.AI_PROVIDER),
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim(),
    openaiApiKey: (process.env.OPENAI_API_KEY ?? '').trim(),
    openaiBaseUrl: (process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1').trim().replace(/\/+$/, ''),
    openaiModel: (process.env.OPENAI_MODEL ?? 'gpt-4o-mini').trim(),
    aiTimeoutMs: parseNumber(process.env.AI_TIMEOUT_MS, 45000),
    ttsProvider: parseTTSProvider(process.env.TTS_PROVIDER),
    geminiTtsModel: (process.env.GEMINI_TTS_MODEL ?? 'gemini-2.5-flash-preview-tts').trim(),
    geminiTtsVoice: (process.env.GEMINI_TTS_VOICE ?? 'Leda').trim(),
    elevenLabsApiKey: (process.env.ELEVENLABS_API_KEY ?? '').trim(),
    elevenLabsVoiceId: (process.env.ELEVENLABS_VOICE_ID ?? '').trim(),
    elevenLabsModelId: (process.env.ELEVENLABS_MODEL_ID ?? 'eleven_flash_v2_5').trim(),
    openaiTtsModel: (process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts').trim(),
    openaiTtsVoice: (process.env.OPENAI_TTS_VOICE ?? 'nova').trim(),
    rateLimitWindowMs: parseNumber(process.env.RATE_LIMIT_WINDOW_MS, 60000),
    rateLimitMaxRequests: parseNumber(process.env.RATE_LIMIT_MAX_REQUESTS, 30),
    dailyMessageLimitPerUser: parseNumber(process.env.DAILY_MESSAGE_LIMIT_PER_USER, 200),
    maxMessageChars: parseNumber(process.env.MAX_MESSAGE_CHARS, 4000),
    maxContextMessages: parseNumber(process.env.MAX_CONTEXT_MESSAGES, 20),
    ...overrides
  };

  if (overrides.allowedOrigins) {
    cfg.allowedOrigins = overrides.allowedOrigins.map(normalizeOrigin).filter(Boolean);
  }

  return cfg;
}

export function getSchemaPath(): string {
  return path.join(backendRoot, 'schema.sql');
}
