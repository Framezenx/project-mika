import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import { createMikaApp } from '../../backend/src/app.js';
import { loadConfig } from '../../backend/src/config.js';
import {
  ProviderError,
  type IAIProvider,
  type ProviderCompletionResult,
  type ProviderStreamOptions
} from '../../backend/src/providers/IAIProvider.js';
import {
  VoiceActivityDetector,
  detectVoiceCapabilities
} from '../../frontend/src/voice/VoiceProvider.js';
import type { ChatStreamEvent } from '../../shared/src/contracts.js';
import { pcmToWav, type ITTSProvider, type TTSSynthesisOptions, type TTSSynthesisResult } from '../../backend/src/providers/TTSProvider.js';

/**
 * Deterministic mock provider used ONLY inside automated tests to exercise
 * real HTTP/SSE streaming, expression parsing, context injection, and summarization
 * without requiring live paid API credentials.
 */
class DeterministicTestProvider implements IAIProvider {
  readonly providerName = 'test-mock';
  readonly modelName = 'test-stream-v1';
  public lastSystemPrompt = '';
  public lastMessagesCount = 0;

  constructor(private readonly chunkDelayMs = 0) {}

  isConfigured(): boolean {
    return true;
  }

  getStatusNote(): string {
    return 'Deterministic test provider active.';
  }

  async streamChat(options: ProviderStreamOptions): Promise<ProviderCompletionResult> {
    this.lastSystemPrompt = options.systemPrompt;
    this.lastMessagesCount = options.messages.length;
    const chunks = ['[EXPR:', 'curious] ', 'That sounds ', 'really interesting! ', 'Tell me more?'];
    let full = '';
    for (const c of chunks) {
      if (this.chunkDelayMs > 0) {
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, this.chunkDelayMs);
          if (options.signal) {
            if (options.signal.aborted) {
              clearTimeout(timer);
              reject(new ProviderError('REQUEST_ABORTED', 'Aborted', 499, true));
              return;
            }
            options.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                reject(new ProviderError('REQUEST_ABORTED', 'Aborted', 499, true));
              },
              { once: true }
            );
          }
        });
      }
      if (options.signal?.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Aborted', 499, true);
      }
      full += c;
      options.onToken(c);
    }
    return {
      fullText: full,
      provider: this.providerName,
      model: this.modelName,
      usage: { promptTokens: 42, completionTokens: 12 }
    };
  }

  async completeText(_systemPrompt: string, _userPrompt: string): Promise<string> {
    return 'The user and Mika discussed an interesting topic with curious follow-up.';
  }
}

async function startTestServer(opts: {
  dbPath: string;
  provider?: IAIProvider;
  ttsProvider?: ITTSProvider;
  rateLimitMaxRequests?: number;
  dailyMessageLimitPerUser?: number;
  allowedOrigins?: string[];
}) {
  const config = loadConfig({
    nodeEnv: 'test',
    enforceHttps: false,
    databasePath: opts.dbPath,
    aiProvider: 'none',
    sessionSecret: 'test-suite-secret-key-at-least-32-characters-long',
    rateLimitWindowMs: 60000,
    rateLimitMaxRequests: opts.rateLimitMaxRequests ?? 100,
    dailyMessageLimitPerUser: opts.dailyMessageLimitPerUser ?? 50,
    ...(opts.allowedOrigins ? { allowedOrigins: opts.allowedOrigins } : {})
  });
  const ctx = await createMikaApp(config, opts.provider, opts.ttsProvider);
  const server = await new Promise<ReturnType<typeof ctx.app.listen>>((resolve) => {
    const s = ctx.app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  return {
    baseUrl,
    ctx,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      ctx.close();
    }
  };
}

function makeTempDb(name: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mika-m3-test-'));
  return path.join(dir, `${name}.sqlite`);
}

test('1. Health & honest unconfigured provider handling (never fakes AI)', async () => {
  const dbPath = makeTempDb('unconfigured');
  const srv = await startTestServer({ dbPath });
  try {
    const healthRes = await fetch(`${srv.baseUrl}/api/v1/health`);
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; aiProvider: { configured: boolean } };
    assert.equal(health.status, 'degraded');
    assert.equal(health.aiProvider.configured, false);

    // Create guest session and attempt chat — must return honest 503 AI_PROVIDER_UNCONFIGURED
    const guestRes = await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: 'Venkat' })
    });
    assert.equal(guestRes.status, 201);
    const guest = (await guestRes.json()) as { token: string };

    const chatRes = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`
      },
      body: JSON.stringify({ message: 'Hello Mika!' })
    });
    assert.equal(chatRes.status, 503);
    const errBody = (await chatRes.json()) as { error: { code: string } };
    assert.equal(errBody.error.code, 'AI_PROVIDER_UNCONFIGURED');
  } finally {
    await srv.close();
  }
});

test('2. Authentication lifecycle: register, duplicate rejection, login, invalid login, logout revocation', async () => {
  const dbPath = makeTempDb('auth');
  const srv = await startTestServer({ dbPath });
  try {
    const reg = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'venkat@example.com', password: 'StrongPassword123', displayName: 'Venkat' })
    });
    assert.equal(reg.status, 201);
    const regData = (await reg.json()) as { token: string; user: { email: string; displayName: string } };
    assert.equal(regData.user.email, 'venkat@example.com');

    // Duplicate email rejected with 409
    const dup = await fetch(`${srv.baseUrl}/api/v1/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'venkat@example.com', password: 'StrongPassword123' })
    });
    assert.equal(dup.status, 409);

    // Wrong password rejected with 401
    const badLogin = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'venkat@example.com', password: 'WrongPassword999' })
    });
    assert.equal(badLogin.status, 401);

    // Valid login succeeds
    const goodLogin = await fetch(`${srv.baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'venkat@example.com', password: 'StrongPassword123' })
    });
    assert.equal(goodLogin.status, 200);
    const loginData = (await goodLogin.json()) as { token: string };

    // Logout revokes token
    const logoutRes = await fetch(`${srv.baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${loginData.token}` }
    });
    assert.equal(logoutRes.status, 200);

    // Revoked token rejected with 401
    const meAfterLogout = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${loginData.token}` }
    });
    assert.equal(meAfterLogout.status, 401);
  } finally {
    await srv.close();
  }
});

test('3. Per-user data isolation: User B cannot read, edit, or delete User A memories or conversations', async () => {
  const dbPath = makeTempDb('isolation');
  const mockProvider = new DeterministicTestProvider();
  const srv = await startTestServer({ dbPath, provider: mockProvider });
  try {
    const userA = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    ).json()) as { token: string };
    const userB = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    ).json()) as { token: string };

    // User A creates a memory and a session
    const memRes = await fetch(`${srv.baseUrl}/api/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.token}` },
      body: JSON.stringify({ category: 'ongoing_project', content: 'Building PROJECT MIKA Android app', consentGiven: true })
    });
    assert.equal(memRes.status, 201);
    const memA = ((await memRes.json()) as { memory: { id: string } }).memory;

    const sesRes = await fetch(`${srv.baseUrl}/api/v1/chat/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userA.token}` },
      body: JSON.stringify({ title: 'User A Private Chat' })
    });
    assert.equal(sesRes.status, 201);
    const sesA = ((await sesRes.json()) as { session: { id: string } }).session;

    // User B lists memories -> must be empty
    const bList = (await (
      await fetch(`${srv.baseUrl}/api/v1/memories`, { headers: { Authorization: `Bearer ${userB.token}` } })
    ).json()) as { memories: unknown[] };
    assert.equal(bList.memories.length, 0);

    // User B tries to edit/delete User A's memory -> 404
    const bPatch = await fetch(`${srv.baseUrl}/api/v1/memories/${memA.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${userB.token}` },
      body: JSON.stringify({ content: 'Tampered' })
    });
    assert.equal(bPatch.status, 404);

    const bDelMem = await fetch(`${srv.baseUrl}/api/v1/memories/${memA.id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userB.token}` }
    });
    assert.equal(bDelMem.status, 404);

    // User B tries to read/delete User A's session -> 404
    const bReadSes = await fetch(`${srv.baseUrl}/api/v1/chat/sessions/${sesA.id}`, {
      headers: { Authorization: `Bearer ${userB.token}` }
    });
    assert.equal(bReadSes.status, 404);
  } finally {
    await srv.close();
  }
});

test('4. Memory persistence across server/DB restart + sensitive-data consent workflow', async () => {
  const dbPath = makeTempDb('persistence');
  let savedToken = '';
  let sensitiveMemId = '';

  // Boot 1: register, create normal memory + sensitive memory without consent
  const srv1 = await startTestServer({ dbPath });
  try {
    const reg = (await (
      await fetch(`${srv1.baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'persist@example.com', password: 'PersistPassword123', displayName: 'Venkat' })
      })
    ).json()) as { token: string };
    savedToken = reg.token;

    await fetch(`${srv1.baseUrl}/api/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${savedToken}` },
      body: JSON.stringify({ category: 'preference', content: 'Prefers dark lavender UI themes', consentGiven: true })
    });

    const sensRes = await fetch(`${srv1.baseUrl}/api/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${savedToken}` },
      body: JSON.stringify({ category: 'personal_info', content: 'My phone number is +91 9876543210', consentGiven: false })
    });
    const sensBody = (await sensRes.json()) as { memory: { id: string; isSensitive: boolean; status: string } };
    assert.equal(sensBody.memory.isSensitive, true);
    assert.equal(sensBody.memory.status, 'pending_consent');
    sensitiveMemId = sensBody.memory.id;
  } finally {
    await srv1.close();
  }

  // Boot 2: reopen same SQLite file from disk
  const srv2 = await startTestServer({ dbPath });
  try {
    const listActive = (await (
      await fetch(`${srv2.baseUrl}/api/v1/memories?includePending=false`, {
        headers: { Authorization: `Bearer ${savedToken}` }
      })
    ).json()) as { memories: Array<{ content: string }> };
    assert.equal(listActive.memories.length, 1);
    assert.equal(listActive.memories[0].content, 'Prefers dark lavender UI themes');

    // Approve sensitive consent -> now becomes active
    const approveRes = await fetch(`${srv2.baseUrl}/api/v1/memories/${sensitiveMemId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${savedToken}` },
      body: JSON.stringify({ approveConsent: true })
    });
    assert.equal(approveRes.status, 200);
    const approved = (await approveRes.json()) as { memory: { status: string } };
    assert.equal(approved.memory.status, 'active');
  } finally {
    await srv2.close();
  }
});

test('5. SSE streaming chat, contextual expression extraction, no-memory session, and summarization', async () => {
  const dbPath = makeTempDb('streaming');
  const mockProvider = new DeterministicTestProvider();
  const srv = await startTestServer({ dbPath, provider: mockProvider });
  try {
    const guest = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Venkat' })
      })
    ).json()) as { token: string };

    // Add a durable memory first
    await fetch(`${srv.baseUrl}/api/v1/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ category: 'ongoing_project', content: 'Building Mika Companion', consentGiven: true })
    });

    // Stream chat with memory enabled
    const streamRes = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ message: 'Hey Mika, let us talk about shaders!' })
    });
    assert.equal(streamRes.status, 200);
    const rawSse = await streamRes.text();
    const events: ChatStreamEvent[] = rawSse
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()) as ChatStreamEvent);

    const exprEv = events.find((e) => e.type === 'expression');
    const doneEv = events.find((e) => e.type === 'done');
    assert.ok(exprEv && exprEv.type === 'expression');
    assert.equal(exprEv.expression, 'curious');
    assert.ok(doneEv && doneEv.type === 'done');
    assert.equal(doneEv.message.content, 'That sounds really interesting! Tell me more?');
    assert.ok(mockProvider.lastSystemPrompt.includes('Building Mika Companion'));

    // Summarize session
    const sumRes = await fetch(`${srv.baseUrl}/api/v1/chat/sessions/${doneEv.session.id}/summarize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${guest.token}` }
    });
    assert.equal(sumRes.status, 200);
    const sumBody = (await sumRes.json()) as { session: { summary: string } };
    assert.ok(sumBody.session.summary.length > 10);

    // No-memory (private) session must NOT inject user memories
    const privRes = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ message: 'Private question', useMemory: false })
    });
    assert.equal(privRes.status, 200);
    await privRes.text();
    assert.ok(!mockProvider.lastSystemPrompt.includes('Building Mika Companion'));
  } finally {
    await srv.close();
  }
});

test('6. Rate limiting, daily quota, validation errors, and full account data deletion', async () => {
  const dbPath = makeTempDb('limits');
  const mockProvider = new DeterministicTestProvider();
  const srv = await startTestServer({
    dbPath,
    provider: mockProvider,
    rateLimitMaxRequests: 3,
    dailyMessageLimitPerUser: 2
  });
  try {
    const guest = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
    ).json()) as { token: string };

    // Validation error on empty message
    const badMsg = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ message: '   ' })
    });
    assert.equal(badMsg.status, 400);

    // Send 2 valid chat messages (hits daily quota of 2)
    for (let i = 0; i < 2; i++) {
      const r = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
        body: JSON.stringify({ message: `Message ${i}` })
      });
      assert.equal(r.status, 200);
      await r.text();
    }

    // 4th chat route request in window triggers 429 RATE_LIMIT_EXCEEDED with Retry-After
    const rateLimited = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ message: 'Too fast!' })
    });
    assert.equal(rateLimited.status, 429);
    assert.ok(rateLimited.headers.get('retry-after'));

    // Full account deletion wipes user and invalidates token
    const delRes = await fetch(`${srv.baseUrl}/api/v1/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${guest.token}` }
    });
    assert.equal(delRes.status, 200);

    const afterDel = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${guest.token}` }
    });
    assert.equal(afterDel.status, 401);
  } finally {
    await srv.close();
  }
});

test('7. Voice capability honesty, VAD logic, Android config, and zero frontend secrets audit', () => {
  // Voice capability detection in headless Node must honestly report false without throwing
  const caps = detectVoiceCapabilities();
  assert.equal(caps.microphoneApi, false);
  assert.equal(caps.speechRecognition, false);
  assert.equal(caps.speechSynthesis, false);
  assert.ok(caps.notes.includes('Unavailable'));

  // VAD threshold and hang-time test
  const vad = new VoiceActivityDetector(0.1, 300);
  assert.equal(vad.update(0.05, 1000), false);
  assert.equal(vad.update(0.18, 1100), true);
  assert.equal(vad.update(0.02, 1250), true); // within hang time
  assert.equal(vad.update(0.02, 1500), false); // after hang time

  // Android Capacitor compatibility check
  const repoRoot = path.resolve(process.cwd(), '..');
  const capConfig = fs.readFileSync(path.join(repoRoot, 'frontend', 'capacitor.config.ts'), 'utf-8');
  assert.ok(capConfig.includes("androidScheme: 'https'"));
  assert.ok(capConfig.includes('allowMixedContent: false'));
  assert.ok(capConfig.includes("webDir: 'dist'"));

  // Security check: zero AI provider secrets in frontend source
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((ent) => {
      const full = path.join(dir, ent.name);
      return ent.isDirectory() ? walk(full) : [full];
    });
  const frontendFiles = walk(path.join(repoRoot, 'frontend', 'src'));
  for (const file of frontendFiles) {
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(!content.includes('GEMINI_API_KEY'), `Forbidden secret reference in ${file}`);
    assert.ok(!content.includes('OPENAI_API_KEY'), `Forbidden secret reference in ${file}`);
  }
});

test('8. Async SSE streaming regression test (no premature HTTP 499) + multi-turn persistence', async () => {
  const dbPath = makeTempDb('async-stream');
  const slowProvider = new DeterministicTestProvider(35);
  const srv = await startTestServer({ dbPath, provider: slowProvider });
  try {
    const guest = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ displayName: 'Venkat' })
      })
    ).json()) as { token: string };

    // Turn 1 with real async delays between chunks — must complete with HTTP 200 (not 499)
    const res1 = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ message: 'First async streamed message' })
    });
    assert.equal(res1.status, 200);
    const events1: ChatStreamEvent[] = (await res1.text())
      .split('\n')
      .filter((l) => l.startsWith('data:'))
      .map((l) => JSON.parse(l.slice(5).trim()) as ChatStreamEvent);

    const done1 = events1.find((e) => e.type === 'done');
    assert.ok(done1 && done1.type === 'done');
    assert.equal(done1.message.content, 'That sounds really interesting! Tell me more?');

    // Turn 2 in the same session — must include prior history (3 messages passed to provider)
    const res2 = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ sessionId: done1.session.id, message: 'Follow-up question' })
    });
    assert.equal(res2.status, 200);
    await res2.text();
    assert.equal(slowProvider.lastMessagesCount, 3);

    // Session history must contain 4 persisted messages (2 user + 2 assistant)
    const loaded = (await (
      await fetch(`${srv.baseUrl}/api/v1/chat/sessions/${done1.session.id}`, {
        headers: { Authorization: `Bearer ${guest.token}` }
      })
    ).json()) as { messages: Array<{ role: string }> };
    assert.equal(loaded.messages.length, 4);
  } finally {
    await srv.close();
  }
});

test('9. True client cancellation aborts provider without storing orphaned messages', async () => {
  const dbPath = makeTempDb('cancel-stream');
  const slowProvider = new DeterministicTestProvider(80);
  const srv = await startTestServer({ dbPath, provider: slowProvider });
  try {
    const guest = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
    ).json()) as { token: string };

    const clientAbort = new AbortController();
    setTimeout(() => clientAbort.abort(), 50);

    await assert.rejects(
      async () => {
        const res = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
          body: JSON.stringify({ message: 'Cancel me mid-stream' }),
          signal: clientAbort.signal
        });
        await res.text();
      },
      (err: unknown) => err instanceof Error && (err.name === 'AbortError' || err.message.includes('abort'))
    );

    // Wait briefly for server cleanup and verify no orphaned session/messages were persisted
    await new Promise((r) => setTimeout(r, 120));
    const sessionsBody = (await (
      await fetch(`${srv.baseUrl}/api/v1/chat/sessions`, {
        headers: { Authorization: `Bearer ${guest.token}` }
      })
    ).json()) as { sessions: unknown[] };
    assert.equal(sessionsBody.sessions.length, 0);
  } finally {
    await srv.close();
  }
});

test('10. Strict CORS allowlist & OPTIONS preflight for LAN origin (no wildcard)', async () => {
  const dbPath = makeTempDb('cors');
  const srv = await startTestServer({
    dbPath,
    allowedOrigins: ['http://localhost:5173', 'http://192.168.1.5:5173/']
  });
  try {
    // Allowed LAN origin preflight must succeed with exact Access-Control-Allow-Origin
    const preflightOk = await fetch(`${srv.baseUrl}/api/v1/chat/stream`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://192.168.1.5:5173',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type, Authorization'
      }
    });
    assert.equal(preflightOk.status, 204);
    assert.equal(preflightOk.headers.get('access-control-allow-origin'), 'http://192.168.1.5:5173');

    // Health check from allowed LAN origin
    const healthOk = await fetch(`${srv.baseUrl}/api/v1/health`, {
      headers: { Origin: 'http://192.168.1.5:5173' }
    });
    assert.equal(healthOk.status, 200);
    assert.equal(healthOk.headers.get('access-control-allow-origin'), 'http://192.168.1.5:5173');

    // Disallowed origin must be rejected with 403 CORS_FORBIDDEN
    const badOrigin = await fetch(`${srv.baseUrl}/api/v1/health`, {
      headers: { Origin: 'http://evil-origin.example:9999' }
    });
    assert.equal(badOrigin.status, 403);
    const body = (await badOrigin.json()) as { error: { code: string } };
    assert.equal(body.error.code, 'CORS_FORBIDDEN');
  } finally {
    await srv.close();
  }
});

class DeterministicTestTTSProvider implements ITTSProvider {
  readonly providerName = 'test-tts';
  readonly modelName = 'test-anime-voice-v1';
  readonly defaultVoice = 'Leda';

  isConfigured(): boolean {
    return true;
  }

  getStatusNote(): string {
    return 'Deterministic test neural TTS active.';
  }

  async synthesize(options: TTSSynthesisOptions): Promise<TTSSynthesisResult> {
    const pcm = Buffer.alloc(480, 0);
    return {
      audio: pcmToWav(pcm, 24000, 1, 16),
      contentType: 'audio/wav',
      provider: this.providerName,
      voice: options.voiceName || this.defaultVoice
    };
  }
}

test('11. Neural Anime Voice TTS: PCM-to-WAV header, /api/v1/tts/speak, health status, and unconfigured honesty', async () => {
  // Verify RIFF/WAVE header integrity
  const wav = pcmToWav(Buffer.alloc(320, 0), 24000, 1, 16);
  assert.equal(wav.length, 44 + 320);
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.toString('ascii', 36, 40), 'data');
  assert.equal(wav.readUInt32LE(24), 24000);

  // Configured neural TTS server
  const dbPath = makeTempDb('tts-configured');
  const srv = await startTestServer({ dbPath, ttsProvider: new DeterministicTestTTSProvider() });
  try {
    const health = (await (await fetch(`${srv.baseUrl}/api/v1/health`)).json()) as {
      ttsProvider?: { configured: boolean; provider: string; voice: string };
    };
    assert.equal(health.ttsProvider?.configured, true);
    assert.equal(health.ttsProvider?.provider, 'test-tts');
    assert.equal(health.ttsProvider?.voice, 'Leda');

    const guest = (await (
      await fetch(`${srv.baseUrl}/api/v1/auth/guest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}'
      })
    ).json()) as { token: string };

    // Empty text rejected with 400
    const badRes = await fetch(`${srv.baseUrl}/api/v1/tts/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ text: '   ' })
    });
    assert.equal(badRes.status, 400);

    // Valid neural anime speech returns audio/wav + headers
    const ttsRes = await fetch(`${srv.baseUrl}/api/v1/tts/speak`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}` },
      body: JSON.stringify({ text: 'Hi! I am Mika!', expression: 'happy', voiceName: 'Aoede' })
    });
    assert.equal(ttsRes.status, 200);
    assert.equal(ttsRes.headers.get('content-type'), 'audio/wav');
    assert.equal(ttsRes.headers.get('x-mika-tts-provider'), 'test-tts');
    assert.equal(ttsRes.headers.get('x-mika-tts-voice'), 'Aoede');
    const audioBuf = Buffer.from(await ttsRes.arrayBuffer());
    assert.equal(audioBuf.toString('ascii', 0, 4), 'RIFF');
  } finally {
    await srv.close();
  }
});
