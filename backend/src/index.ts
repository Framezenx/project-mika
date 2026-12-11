import { loadConfig } from './config.js';
import { createMikaApp } from './app.js';

async function startServer(): Promise<void> {
  const config = loadConfig();
  const ctx = await createMikaApp(config);

  const server = ctx.app.listen(config.port, config.host, () => {
    console.log(`[MIKA Backend] Listening on http://${config.host}:${config.port}`);
    console.log(`[MIKA Backend] Allowed Origins (${config.allowedOrigins.length}): ${config.allowedOrigins.join(', ')}`);
    console.log(`[MIKA Backend] HTTPS Enforced: ${config.enforceHttps} (NODE_ENV=${config.nodeEnv})`);
    console.log(`[MIKA Backend] AI Provider: ${ctx.provider.providerName} (${ctx.provider.modelName}) — configured=${ctx.provider.isConfigured()}`);
    console.log(`[MIKA Backend] Neural Voice: ${ctx.ttsProvider.providerName} (${ctx.ttsProvider.modelName} / ${ctx.ttsProvider.defaultVoice}) — configured=${ctx.ttsProvider.isConfigured()}`);
    if (!ctx.provider.isConfigured()) {
      console.log(`[MIKA Backend] NOTE: ${ctx.provider.getStatusNote()}`);
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `[MIKA Backend] ERROR: Port ${config.port} is already in use on ${config.host}.\n` +
          `  To inspect the owning process on Windows PowerShell, run:\n` +
          `    Get-NetTCPConnection -LocalPort ${config.port} | Select-Object LocalAddress,LocalPort,OwningProcess\n` +
          `    Get-Process -Id <OwningProcess>\n` +
          `  Either stop that process or set a different PORT in backend/.env.`
      );
      ctx.close();
      process.exit(1);
    }
    console.error('[MIKA Backend] Server error:', err.message);
    ctx.close();
    process.exit(1);
  });

  const shutdown = () => {
    server.close(() => {
      ctx.close();
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startServer();
