import cors, { type CorsOptions } from 'cors';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { BackendConfig } from './config.js';
import { MikaDatabase } from './db/database.js';
import type { IAIProvider } from './providers/IAIProvider.js';
import { ProviderError } from './providers/IAIProvider.js';
import { createAIProvider } from './providers/ProviderFactory.js';
import { createTTSProvider, type ITTSProvider } from './providers/TTSProvider.js';
import { createAccountRoutes } from './routes/accountRoutes.js';
import { createAuthRoutes } from './routes/authRoutes.js';
import { createChatRoutes } from './routes/chatRoutes.js';
import { createHealthRoutes } from './routes/healthRoutes.js';
import { createMemoryRoutes } from './routes/memoryRoutes.js';
import { createTTSRoutes } from './routes/ttsRoutes.js';
import { createAuthMiddleware } from './security/authMiddleware.js';
import { SlidingWindowRateLimiter } from './security/rateLimiter.js';
import { ValidationError } from './security/validation.js';
import { AuthError, AuthService } from './services/authService.js';
import { ConversationService } from './services/conversationService.js';
import { MemoryService } from './services/memoryService.js';

export interface MikaAppContext {
  app: Express;
  db: MikaDatabase;
  provider: IAIProvider;
  ttsProvider: ITTSProvider;
  authService: AuthService;
  memoryService: MemoryService;
  conversationService: ConversationService;
  close: () => void;
}

export async function createMikaApp(
  config: BackendConfig,
  customProvider?: IAIProvider,
  customTTSProvider?: ITTSProvider
): Promise<MikaAppContext> {
  const db = await MikaDatabase.open(config.databasePath);
  const provider = customProvider ?? createAIProvider(config);
  const ttsProvider = customTTSProvider ?? createTTSProvider(config);

  const authService = new AuthService(db, config);
  const memoryService = new MemoryService(db);
  const conversationService = new ConversationService(db, config, provider, memoryService);

  const requireAuth = createAuthMiddleware(authService);
  const authLimiter = new SlidingWindowRateLimiter(config.rateLimitWindowMs, Math.max(10, config.rateLimitMaxRequests));
  const chatLimiter = new SlidingWindowRateLimiter(config.rateLimitWindowMs, config.rateLimitMaxRequests);
  const ttsLimiter = new SlidingWindowRateLimiter(config.rateLimitWindowMs, Math.max(40, config.rateLimitMaxRequests * 2));

  const app = express();
  app.set('trust proxy', 1);

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'microphone=(self)');
    if (config.enforceHttps) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  // HTTPS enforcement in production (allows localhost health probes during local testing)
  if (config.enforceHttps) {
    app.use((req, res, next) => {
      const forwardedProto = req.headers['x-forwarded-proto'];
      const isHttps = req.secure || forwardedProto === 'https';
      const host = req.hostname || '';
      const isLocal = host === 'localhost' || host === '127.0.0.1';
      if (!isHttps && !isLocal) {
        res.status(426).json({
          error: {
            code: 'HTTPS_REQUIRED',
            message: 'Production API requires HTTPS.'
          }
        });
        return;
      }
      next();
    });
  }

  const normalizedAllowedOrigins = new Set(
    config.allowedOrigins.map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean)
  );

  const corsOptions: CorsOptions = {
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      const cleanOrigin = origin.trim().replace(/\/+$/, '');
      if (normalizedAllowedOrigins.has(cleanOrigin)) {
        return callback(null, true);
      }
      return callback(new Error(`Origin ${cleanOrigin} is not permitted by CORS policy.`));
    },
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    credentials: false,
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['X-Mika-TTS-Provider', 'X-Mika-TTS-Voice'],
    optionsSuccessStatus: 204
  };

  app.use(cors(corsOptions));
  app.options('*', cors(corsOptions));

  app.use(express.json({ limit: '256kb' }));

  // Routes
  app.use('/api/v1', createHealthRoutes(config, provider, ttsProvider));
  app.use('/api/v1/auth', authLimiter.middleware('auth'), createAuthRoutes(authService, requireAuth));
  app.use('/api/v1/chat', requireAuth, chatLimiter.middleware('chat'), createChatRoutes(conversationService));
  app.use('/api/v1/tts', requireAuth, ttsLimiter.middleware('tts'), createTTSRoutes(ttsProvider));
  app.use('/api/v1/memories', requireAuth, createMemoryRoutes(memoryService));
  app.use('/api/v1/account', requireAuth, createAccountRoutes(authService, conversationService, chatLimiter));

  // 404 handler
  app.use((_req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'Requested endpoint does not exist.'
      }
    });
  });

  // Centralized error handler (sanitized — never exposes stack traces, file paths, or secrets)
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ValidationError) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', field: err.field, message: err.message }
      });
      return;
    }
    if (err instanceof AuthError) {
      res.status(err.httpStatus).json({
        error: { code: err.code, message: err.message }
      });
      return;
    }
    if (err instanceof ProviderError) {
      res.status(err.httpStatus).json({
        error: { code: err.code, message: err.message, retryable: err.retryable }
      });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({
        error: { code: 'INVALID_JSON', message: 'Request body must be valid JSON.' }
      });
      return;
    }
    const rawMessage = err instanceof Error ? err.message : '';
    if (rawMessage.includes('CORS')) {
      res.status(403).json({
        error: { code: 'CORS_FORBIDDEN', message: rawMessage }
      });
      return;
    }
    console.error('[MIKA Backend] Unhandled error:', err instanceof Error ? err.name : 'UnknownError');
    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' }
    });
  });

  return {
    app,
    db,
    provider,
    ttsProvider,
    authService,
    memoryService,
    conversationService,
    close: () => db.close()
  };
}
