import { Router } from 'express';
import type { AuthenticatedRequest } from '../security/authMiddleware.js';
import type { SlidingWindowRateLimiter } from '../security/rateLimiter.js';
import type { AuthService } from '../services/authService.js';
import type { ConversationService } from '../services/conversationService.js';

export function createAccountRoutes(
  authService: AuthService,
  conversationService: ConversationService,
  chatLimiter: SlidingWindowRateLimiter
): Router {
  const router = Router();

  router.patch('/preferences', (req: AuthenticatedRequest, res, next) => {
    try {
      const result = authService.updatePreferences(req.authUser!.id, {
        memoryEnabled: req.body?.memoryEnabled,
        retentionDays: req.body?.retentionDays,
        personality: req.body?.personality,
        displayName: req.body?.displayName
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/usage', (req: AuthenticatedRequest, res) => {
    const win = chatLimiter.inspect(`chat:${req.authUser!.id}`);
    const usage = conversationService.getUsageSummary(req.authUser!.id, win.used, win.limit);
    res.json({ usage });
  });

  router.delete('/', (req: AuthenticatedRequest, res) => {
    authService.deleteAccount(req.authUser!.id);
    res.json({ ok: true, message: 'Your account, conversations, and memories have been permanently deleted.' });
  });

  return router;
}
