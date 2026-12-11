import { Router } from 'express';
import type { ChatStreamEvent } from '../../../shared/src/contracts.js';
import { ProviderError } from '../providers/IAIProvider.js';
import { ValidationError } from '../security/validation.js';
import type { AuthenticatedRequest } from '../security/authMiddleware.js';
import type { ConversationService } from '../services/conversationService.js';

export function createChatRoutes(conversationService: ConversationService): Router {
  const router = Router();

  router.get('/sessions', (req: AuthenticatedRequest, res) => {
    const sessions = conversationService.listSessions(req.authUser!.id);
    res.json({ sessions });
  });

  router.post('/sessions', (req: AuthenticatedRequest, res, next) => {
    try {
      const session = conversationService.createSession(req.authUser!.id, {
        title: req.body?.title,
        useMemory: req.body?.useMemory !== false
      });
      res.status(201).json({ session });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions/:id', (req: AuthenticatedRequest, res) => {
    const found = conversationService.getSession(req.authUser!.id, String(req.params.id));
    if (!found) {
      res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Conversation not found.' } });
      return;
    }
    res.json(found);
  });

  router.delete('/sessions/:id', (req: AuthenticatedRequest, res) => {
    const deleted = conversationService.deleteSession(req.authUser!.id, String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Conversation not found.' } });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/sessions/:id/summarize', async (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = await conversationService.summarizeSession(req.authUser!.id, String(req.params.id));
      if (!updated) {
        res.status(404).json({ error: { code: 'SESSION_NOT_FOUND', message: 'Conversation not found.' } });
        return;
      }
      res.json({ session: updated });
    } catch (err) {
      next(err);
    }
  });

  router.post('/stream', async (req: AuthenticatedRequest, res) => {
    const abortCtrl = new AbortController();

    // IMPORTANT: Listen on `res` ('close'), NOT `req` ('close').
    // In Node 18+/Express, `req` emits 'close' as soon as the incoming POST JSON body
    // has been read by express.json(), which previously aborted valid Gemini streams with HTTP 499.
    // Listening on `res` aborts only if the client genuinely disconnects before the response finishes.
    const onResponseClose = () => {
      if (!res.writableEnded && !res.writableFinished) {
        abortCtrl.abort();
      }
    };
    res.on('close', onResponseClose);

    let headersSentAsSse = false;
    const writeSse = (event: ChatStreamEvent) => {
      if (res.writableEnded || res.destroyed) return;
      if (!headersSentAsSse) {
        headersSentAsSse = true;
        res.status(200);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
      }
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    };

    try {
      await conversationService.streamReply({
        user: req.authUser!,
        preferences: req.authPreferences!,
        sessionId: typeof req.body?.sessionId === 'string' ? req.body.sessionId : undefined,
        useMemory: typeof req.body?.useMemory === 'boolean' ? req.body.useMemory : undefined,
        messageText: req.body?.message,
        signal: abortCtrl.signal,
        emit: writeSse
      });
      if (!res.writableEnded && !res.destroyed) {
        res.end();
      }
    } catch (err) {
      // If the client already disconnected and triggered abort, end quietly without writing to a closed socket
      if (abortCtrl.signal.aborted && (res.destroyed || res.writableEnded)) {
        return;
      }

      const code =
        err instanceof ProviderError
          ? err.code
          : err instanceof ValidationError
            ? 'VALIDATION_ERROR'
            : 'INTERNAL_ERROR';
      const status =
        err instanceof ProviderError
          ? err.httpStatus
          : err instanceof ValidationError
            ? 400
            : 500;
      const retryable = err instanceof ProviderError ? err.retryable : false;
      const message =
        err instanceof ProviderError || err instanceof ValidationError
          ? err.message
          : 'An unexpected error occurred while generating a reply.';

      if (status >= 500) {
        console.error(`[MIKA Chat] Stream error (${code}):`, err instanceof Error ? err.name : 'UnknownError');
      }

      if (headersSentAsSse) {
        if (!res.writableEnded && !res.destroyed) {
          writeSse({ type: 'error', code, message, retryable });
          res.end();
        }
      } else if (!res.headersSent) {
        res.status(status).json({ error: { code, message, retryable } });
      }
    } finally {
      res.off('close', onResponseClose);
    }
  });

  return router;
}
