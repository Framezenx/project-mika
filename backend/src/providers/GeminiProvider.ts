import {
  ProviderError,
  type IAIProvider,
  type ProviderCompletionResult,
  type ProviderStreamOptions
} from './IAIProvider.js';

function sanitizeUpstreamMessage(rawText: string, status: number): string {
  let extracted = '';
  try {
    const parsed = JSON.parse(rawText) as { error?: { message?: string; status?: string } };
    if (typeof parsed.error?.message === 'string') {
      extracted = parsed.error.message;
    }
  } catch {
    extracted = rawText;
  }

  // Strip any accidental key-like query parameters or bearer tokens
  const cleaned = extracted
    .replace(/key=[^&\s"']+/gi, 'key=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  if (status === 401 || status === 403) {
    return 'Managed Gemini authentication failed on the backend. Verify GEMINI_API_KEY and API permissions.';
  }
  if (status === 404) {
    return 'Configured Gemini model was not found. Check GEMINI_MODEL in backend/.env.';
  }
  if (status === 429) {
    return 'Managed Gemini rate limit or quota was reached. Please wait a moment and try again.';
  }
  if (status >= 500) {
    return `Managed Gemini service is temporarily unavailable (HTTP ${status}). Please try again shortly.`;
  }
  return `Managed Gemini request failed (HTTP ${status})${cleaned ? `: ${cleaned}` : '.'}`;
}

/**
 * Real Google Gemini REST Streaming Provider Adapter.
 * Uses server-side GEMINI_API_KEY exclusively (sent via x-goog-api-key header, never in URLs or frontend).
 */
export class GeminiProvider implements IAIProvider {
  readonly providerName = 'gemini';

  constructor(
    private readonly apiKey: string,
    public readonly modelName: string,
    private readonly timeoutMs: number
  ) {}

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  getStatusNote(): string {
    return this.isConfigured()
      ? `Managed Gemini provider configured (${this.modelName}).`
      : 'GEMINI_API_KEY is not set on the backend server.';
  }

  async streamChat(options: ProviderStreamOptions): Promise<ProviderCompletionResult> {
    if (!this.isConfigured()) {
      throw new ProviderError(
        'AI_PROVIDER_UNCONFIGURED',
        'Managed AI provider (Gemini) is not configured on the backend server yet.',
        503,
        false
      );
    }

    if (options.signal?.aborted) {
      throw new ProviderError('REQUEST_ABORTED', 'Response generation was cancelled.', 499, true);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelName)}:streamGenerateContent?alt=sse`;
    const body = {
      system_instruction: {
        parts: [{ text: options.systemPrompt }]
      },
      contents: options.messages.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      })),
      generationConfig: {
        temperature: options.temperature ?? 0.78,
        maxOutputTokens: options.maxOutputTokens ?? 2048
      }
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
          'x-goog-api-key': this.apiKey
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
        const httpStatus = response.status === 429 ? 429 : 502;
        throw new ProviderError(code, sanitizeUpstreamMessage(errText, response.status), httpStatus, retryable);
      }

      if (!response.body) {
        throw new ProviderError('PROVIDER_EMPTY_STREAM', 'Upstream Gemini response had no stream body.', 502, true);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let fullText = '';
      let promptTokens: number | undefined;
      let completionTokens: number | undefined;
      let finishReason: string | undefined;

      const processLine = (rawLine: string) => {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) return;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') return;

        try {
          const parsed = JSON.parse(payload) as {
            candidates?: Array<{
              content?: { parts?: Array<{ text?: string }> };
              finishReason?: string;
            }>;
            usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
          };
          const candidate = parsed.candidates?.[0];
          if (candidate?.finishReason) {
            finishReason = candidate.finishReason;
          }
          const textChunk = candidate?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
          if (textChunk) {
            fullText += textChunk;
            options.onToken(textChunk);
          }
          if (parsed.usageMetadata) {
            promptTokens = parsed.usageMetadata.promptTokenCount;
            completionTokens = parsed.usageMetadata.candidatesTokenCount;
          }
        } catch {
          // Ignore malformed keep-alive SSE chunk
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

      // Flush remaining UTF-8 decoder bytes and any trailing SSE line without a newline
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          processLine(rawLine);
        }
      }

      if (!fullText.trim()) {
        const reasonHint = finishReason && finishReason !== 'STOP' ? ` (${finishReason})` : '';
        throw new ProviderError(
          'PROVIDER_EMPTY_RESPONSE',
          `Managed Gemini returned an empty response${reasonHint}. Please rephrase or try again.`,
          502,
          true
        );
      }

      return {
        fullText,
        provider: this.providerName,
        model: this.modelName,
        usage: { promptTokens, completionTokens }
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (timedOut) {
        throw new ProviderError(
          'PROVIDER_TIMEOUT',
          'Managed Gemini took too long to respond. Please try again.',
          504,
          true
        );
      }
      if (controller.signal.aborted || options.signal?.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Response generation was cancelled.', 499, true);
      }
      throw new ProviderError(
        'PROVIDER_NETWORK_ERROR',
        'Network error reaching Gemini API. Check backend internet connectivity.',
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
