import {
  ProviderError,
  type IAIProvider,
  type ProviderCompletionResult,
  type ProviderStreamOptions
} from './IAIProvider.js';

function sanitizeOpenAiError(rawText: string, status: number): string {
  let extracted = '';
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: string } };
    if (typeof parsed.error?.message === 'string') {
      extracted = parsed.error.message;
    }
  } catch {
    extracted = rawText;
  }

  const cleaned = extracted
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  if (status === 401 || status === 403) {
    return 'Managed OpenAI-compatible authentication failed on the backend. Verify OPENAI_API_KEY.';
  }
  if (status === 429) {
    return 'Managed AI provider rate limit was reached. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return `Managed AI provider is temporarily unavailable (HTTP ${status}). Please try again shortly.`;
  }
  return `Managed AI provider returned HTTP ${status}${cleaned ? `: ${cleaned}` : '.'}`;
}

/**
 * Real OpenAI-Compatible Streaming Provider Adapter.
 * Works with OpenAI, OpenRouter, Groq, Fireworks, Together, or self-hosted vLLM/Ollama endpoints.
 */
export class OpenAICompatibleProvider implements IAIProvider {
  readonly providerName = 'openai-compatible';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    public readonly modelName: string,
    private readonly timeoutMs: number
  ) {}

  isConfigured(): boolean {
    return this.apiKey.length > 0 && this.baseUrl.length > 0;
  }

  getStatusNote(): string {
    return this.isConfigured()
      ? `Managed OpenAI-compatible provider configured (${this.modelName}).`
      : 'OPENAI_API_KEY is not set on the backend server.';
  }

  async streamChat(options: ProviderStreamOptions): Promise<ProviderCompletionResult> {
    if (!this.isConfigured()) {
      throw new ProviderError(
        'AI_PROVIDER_UNCONFIGURED',
        'Managed AI provider (OpenAI-compatible) is not configured on the backend server yet.',
        503,
        false
      );
    }

    if (options.signal?.aborted) {
      throw new ProviderError('REQUEST_ABORTED', 'Response generation was cancelled.', 499, true);
    }

    const endpoint = `${this.baseUrl}/chat/completions`;
    const body = {
      model: this.modelName,
      stream: true,
      temperature: options.temperature ?? 0.78,
      max_tokens: options.maxOutputTokens ?? 1024,
      messages: [
        { role: 'system', content: options.systemPrompt },
        ...options.messages.map((m) => ({ role: m.role, content: m.content }))
      ]
    };

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const retryable = response.status === 429 || response.status >= 500;
        const code =
          response.status === 429
            ? 'PROVIDER_RATE_LIMITED'
            : response.status === 401 || response.status === 403
              ? 'PROVIDER_AUTH_ERROR'
              : 'PROVIDER_HTTP_ERROR';
        throw new ProviderError(
          code,
          sanitizeOpenAiError(errText, response.status),
          response.status === 429 ? 429 : 502,
          retryable
        );
      }

      if (!response.body) {
        throw new ProviderError('PROVIDER_EMPTY_STREAM', 'Upstream provider returned no stream body.', 502, true);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;

        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{ delta?: { content?: string } }>;
          };
          const delta = parsed.choices?.[0]?.delta?.content ?? '';
          if (delta) {
            fullText += delta;
            options.onToken(delta);
          }
        } catch {
          // Ignore keep-alive frames
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          processLine(rawLine);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          processLine(rawLine);
        }
      }

      if (!fullText.trim()) {
        throw new ProviderError(
          'PROVIDER_EMPTY_RESPONSE',
          'Managed AI provider returned an empty response. Please try again.',
          502,
          true
        );
      }

      return {
        fullText,
        provider: this.providerName,
        model: this.modelName
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (timedOut) {
        throw new ProviderError(
          'PROVIDER_TIMEOUT',
          'Managed AI provider took too long to respond. Please try again.',
          504,
          true
        );
      }
      if (controller.signal.aborted || options.signal?.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Response generation was cancelled.', 499, true);
      }
      throw new ProviderError(
        'PROVIDER_NETWORK_ERROR',
        'Network error reaching upstream AI provider.',
        502,
        true
      );
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }

  async completeText(systemPrompt: string, userPrompt: string, signal?: AbortSignal): Promise<string> {
    let out = '';
    await this.streamChat({
      systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
      signal,
      temperature: 0.3,
      maxOutputTokens: 320,
      onToken: (delta) => {
        out += delta;
      }
    });
    return out.trim();
  }
}
