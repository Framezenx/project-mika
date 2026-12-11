import { Router } from 'express';
import type { BackendHealthStatus } from '../../../shared/src/contracts.js';
import type { BackendConfig } from '../config.js';
import type { IAIProvider } from '../providers/IAIProvider.js';
import type { ITTSProvider } from '../providers/TTSProvider.js';

export function createHealthRoutes(
  config: BackendConfig,
  provider: IAIProvider,
  ttsProvider?: ITTSProvider
): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    const payload: BackendHealthStatus = {
      status: provider.isConfigured() ? 'ok' : 'degraded',
      service: 'project-mika-intelligence-core',
      version: '0.3.0',
      timestamp: new Date().toISOString(),
      aiProvider: {
        configured: provider.isConfigured(),
        provider: provider.providerName,
        model: provider.modelName,
        note: provider.getStatusNote()
      },
      ...(ttsProvider
        ? {
            ttsProvider: {
              configured: ttsProvider.isConfigured(),
              provider: ttsProvider.providerName,
              model: ttsProvider.modelName,
              voice: ttsProvider.defaultVoice,
              note: ttsProvider.getStatusNote()
            }
          }
        : {}),
      httpsEnforced: config.enforceHttps
    };
    res.json(payload);
  });

  return router;
}
