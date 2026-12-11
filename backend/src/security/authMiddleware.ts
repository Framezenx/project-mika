import type { Request, Response, NextFunction } from 'express';
import type { AuthUser, UserPreferences } from '../../../shared/src/contracts.js';
import type { AuthService } from '../services/authService.js';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authPreferences?: UserPreferences;
  authToken?: string;
}

export function createAuthMiddleware(authService: AuthService) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing or malformed Authorization header.'
        }
      });
      return;
    }

    const token = header.slice('Bearer '.length).trim();
    const session = authService.verifySessionToken(token);
    if (!session) {
      res.status(401).json({
        error: {
          code: 'INVALID_SESSION',
          message: 'Your session has expired or been revoked. Please sign in again.'
        }
      });
      return;
    }

    req.authUser = session.user;
    req.authPreferences = session.preferences;
    req.authToken = token;
    next();
  };
}
