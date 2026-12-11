import { Router } from 'express';
import { MIKA_EXPRESSION_LIST, type MikaExpressionId } from '../../../shared/src/contracts.js';
import type { ITTSProvider } from '../providers/TTSProvider.js';
import type { AuthenticatedRequest } from '../security/authMiddleware.js';
import { sanitizeText } from '../security/validation.js';

export function createTTSRoutes(ttsProvider: ITTSProvider): Router {
  const router = Router();

  router.post('/speak', async (req: AuthenticatedRequest, res, next) => {
    const abortCtrl = new AbortController();
    const onClose = () => {
      if (!res.writableEnded && !res.writableFinished) {
        abortCtrl.abort();
      }
    };
    res.on('close', onClose);

    try {
      const text = sanitizeText(req.body?.text, 'text', 1200, 1);
      const rawExpr = typeof req.body?.expression === 'string' ? req.body.expression.trim().toLowerCase() : 'neutral';
      const expression = (
        MIKA_EXPRESSION_LIST.includes(rawExpr as MikaExpressionId) ? rawExpr : 'neutral'
      ) as MikaExpressionId;
      const voiceName = typeof req.body?.voiceName === 'string' ? req.body.voiceName.trim() : undefined;

      const result = await ttsProvider.synthesize({
        text,
        expression,
        voiceName,
        signal: abortCtrl.signal
      });

      if (res.writableEnded || res.destroyed) return;
      res.status(200);
      res.setHeader('Content-Type', result.contentType);
      res.setHeader('Content-Length', String(result.audio.length));
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Mika-TTS-Provider', result.provider);
      res.setHeader('X-Mika-TTS-Voice', result.voice);
      res.send(result.audio);
    } catch (err) {
      if (abortCtrl.signal.aborted && (res.destroyed || res.writableEnded)) {
        return;
      }
      next(err);
    } finally {
      res.off('close', onClose);
    }
  });

  return router;
}
