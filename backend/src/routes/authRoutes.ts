import { Router } from 'express';
import type { AuthService } from '../services/authService.js';
import type { AuthenticatedRequest } from '../security/authMiddleware.js';

export function createAuthRoutes(
  authService: AuthService,
  requireAuth: ReturnType<typeof import('../security/authMiddleware.js').createAuthMiddleware>
): Router {
  const router = Router();

  router.post('/register', (req, res, next) => {
    try {
      const result = authService.register({
        email: req.body?.email,
        password: req.body?.password,
        displayName: req.body?.displayName
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/login', (req, res, next) => {
    try {
      const result = authService.login({
        email: req.body?.email,
        password: req.body?.password
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post('/guest', (req, res, next) => {
    try {
      const result = authService.createGuestSession(req.body?.displayName);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      user: req.authUser,
      preferences: req.authPreferences
    });
  });

  router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authToken) {
      authService.logout(req.authToken);
    }
    res.json({ ok: true });
  });

  return router;
}
