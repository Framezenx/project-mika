import type {
  AuthResponse,
  AuthUser,
  BackendHealthStatus,
  ChatMessage,
  ChatStreamEvent,
  ConversationSession,
  MemoryCategory,
  MemoryItem,
  MikaExpressionId,
  PersonalitySettings,
  UsageSummary,
  UserPreferences
} from '../../../shared/src/contracts';

export class MikaApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = 'MikaApiError';
  }
}

function isAbortException(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return err instanceof DOMException && err.name === 'AbortError';
}

export class MikaApiClient {
  private readonly baseUrl: string;
  private token: string | null = null;

  constructor(baseUrl?: string) {
    const envUrl =
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL ??
      'http://localhost:8787';
    this.baseUrl = (baseUrl ?? envUrl).replace(/\/+$/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  setToken(token: string | null): void {
    this.token = token;
  }

  private async requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined)
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    } catch {
      throw new MikaApiError(
        'NETWORK_OFFLINE',
        `Unable to reach the MIKA backend at ${this.baseUrl}. Check that the server is running and CORS allows this origin.`,
        0,
        true
      );
    }

    const payload = (await res.json().catch(() => ({}))) as {
      error?: { code?: string; message?: string; retryable?: boolean };
    };

    if (!res.ok) {
      throw new MikaApiError(
        payload.error?.code ?? `HTTP_${res.status}`,
        payload.error?.message ?? `Request failed with HTTP ${res.status}`,
        res.status,
        payload.error?.retryable ?? (res.status === 429 || res.status >= 500)
      );
    }

    return payload as T;
  }

  async checkHealth(): Promise<BackendHealthStatus> {
    return this.requestJson<BackendHealthStatus>('/api/v1/health', { method: 'GET' });
  }

  async createGuestSession(displayName?: string): Promise<AuthResponse> {
    return this.requestJson<AuthResponse>('/api/v1/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName })
    });
  }

  async register(email: string, password: string, displayName?: string): Promise<AuthResponse> {
    return this.requestJson<AuthResponse>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, displayName })
    });
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    return this.requestJson<AuthResponse>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  }

  async getMe(): Promise<{ user: AuthUser; preferences: UserPreferences }> {
    return this.requestJson<{ user: AuthUser; preferences: UserPreferences }>('/api/v1/auth/me', {
      method: 'GET'
    });
  }

  async logout(): Promise<void> {
    await this.requestJson('/api/v1/auth/logout', { method: 'POST' });
  }

  async listSessions(): Promise<ConversationSession[]> {
    const res = await this.requestJson<{ sessions: ConversationSession[] }>('/api/v1/chat/sessions', {
      method: 'GET'
    });
    return res.sessions;
  }

  async createSession(opts: { title?: string; useMemory?: boolean } = {}): Promise<ConversationSession> {
    const res = await this.requestJson<{ session: ConversationSession }>('/api/v1/chat/sessions', {
      method: 'POST',
      body: JSON.stringify(opts)
    });
    return res.session;
  }

  async getSession(sessionId: string): Promise<{ session: ConversationSession; messages: ChatMessage[] }> {
    return this.requestJson<{ session: ConversationSession; messages: ChatMessage[] }>(
      `/api/v1/chat/sessions/${encodeURIComponent(sessionId)}`,
      { method: 'GET' }
    );
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.requestJson(`/api/v1/chat/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
  }

  async summarizeSession(sessionId: string): Promise<ConversationSession> {
    const res = await this.requestJson<{ session: ConversationSession }>(
      `/api/v1/chat/sessions/${encodeURIComponent(sessionId)}/summarize`,
      { method: 'POST' }
    );
    return res.session;
  }

  async synthesizeSpeech(params: {
    text: string;
    expression?: MikaExpressionId;
    voiceName?: string;
    signal?: AbortSignal;
  }): Promise<{ blob: Blob; provider: string; voice: string }> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/v1/tts/speak`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: params.text,
          expression: params.expression ?? 'neutral',
          voiceName: params.voiceName
        }),
        signal: params.signal
      });
    } catch (err) {
      if (isAbortException(err, params.signal)) {
        throw new MikaApiError('ABORTED', 'Voice synthesis cancelled.', 499, true);
      }
      throw new MikaApiError('NETWORK_OFFLINE', 'Unable to reach MIKA neural voice service.', 0, true);
    }

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string; retryable?: boolean };
      };
      throw new MikaApiError(
        payload.error?.code ?? `HTTP_${res.status}`,
        payload.error?.message ?? `Neural TTS failed with HTTP ${res.status}`,
        res.status,
        payload.error?.retryable ?? (res.status === 429 || res.status >= 500)
      );
    }

    const blob = await res.blob();
    return {
      blob,
      provider: res.headers.get('x-mika-tts-provider') ?? 'neural',
      voice: res.headers.get('x-mika-tts-voice') ?? (params.voiceName ?? 'Leda')
    };
  }

  async streamChat(params: {
    sessionId?: string;
    useMemory?: boolean;
    message: string;
    signal?: AbortSignal;
    onEvent: (event: ChatStreamEvent) => void;
  }): Promise<void> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json'
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/api/v1/chat/stream`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: params.sessionId,
          useMemory: params.useMemory,
          message: params.message
        }),
        signal: params.signal
      });
    } catch (err) {
      if (isAbortException(err, params.signal)) {
        throw new MikaApiError('ABORTED', 'Message generation cancelled.', 499, true);
      }
      throw new MikaApiError(
        'NETWORK_OFFLINE',
        `Unable to reach MIKA backend at ${this.baseUrl}.`,
        0,
        true
      );
    }

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as {
        error?: { code?: string; message?: string; retryable?: boolean };
      };
      throw new MikaApiError(
        payload.error?.code ?? `HTTP_${res.status}`,
        payload.error?.message ?? `Chat request failed with HTTP ${res.status}`,
        res.status,
        payload.error?.retryable ?? (res.status === 429 || res.status >= 500)
      );
    }

    if (!res.body) {
      throw new MikaApiError('EMPTY_STREAM', 'Server returned an empty response stream.', 502, true);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let receivedTerminalEvent = false;

    const dispatchLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const jsonStr = line.slice(5).trim();
      if (!jsonStr) return;
      let event: ChatStreamEvent;
      try {
        event = JSON.parse(jsonStr) as ChatStreamEvent;
      } catch {
        return;
      }
      if (event.type === 'done' || event.type === 'error') {
        receivedTerminalEvent = true;
      }
      params.onEvent(event);
    };

    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          dispatchLine(rawLine);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          dispatchLine(rawLine);
        }
      }
    } catch (err) {
      if (err instanceof MikaApiError) throw err;
      if (isAbortException(err, params.signal)) {
        throw new MikaApiError('ABORTED', 'Message generation cancelled.', 499, true);
      }
      throw new MikaApiError(
        'STREAM_INTERRUPTED',
        err instanceof Error ? err.message : 'Response stream was interrupted.',
        502,
        true
      );
    } finally {
      reader.releaseLock();
    }

    if (!receivedTerminalEvent) {
      throw new MikaApiError(
        'STREAM_INCOMPLETE',
        'Response stream ended before completion. Please try again.',
        502,
        true
      );
    }
  }

  async listMemories(category?: MemoryCategory): Promise<MemoryItem[]> {
    const query = category ? `?category=${encodeURIComponent(category)}&includePending=true` : '?includePending=true';
    const res = await this.requestJson<{ memories: MemoryItem[] }>(`/api/v1/memories${query}`, { method: 'GET' });
    return res.memories;
  }

  async createMemory(category: MemoryCategory, content: string, consentGiven = true): Promise<MemoryItem> {
    const res = await this.requestJson<{ memory: MemoryItem }>('/api/v1/memories', {
      method: 'POST',
      body: JSON.stringify({ category, content, consentGiven })
    });
    return res.memory;
  }

  async updateMemory(
    memoryId: string,
    patch: { content?: string; category?: MemoryCategory; approveConsent?: boolean }
  ): Promise<MemoryItem> {
    const res = await this.requestJson<{ memory: MemoryItem }>(
      `/api/v1/memories/${encodeURIComponent(memoryId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch)
      }
    );
    return res.memory;
  }

  async deleteMemory(memoryId: string): Promise<void> {
    await this.requestJson(`/api/v1/memories/${encodeURIComponent(memoryId)}`, { method: 'DELETE' });
  }

  async clearAllMemories(): Promise<number> {
    const res = await this.requestJson<{ deletedCount: number }>('/api/v1/memories', { method: 'DELETE' });
    return res.deletedCount;
  }

  async updatePreferences(patch: {
    memoryEnabled?: boolean;
    retentionDays?: number;
    personality?: Partial<PersonalitySettings>;
    displayName?: string;
  }): Promise<{ user: AuthUser; preferences: UserPreferences }> {
    return this.requestJson<{ user: AuthUser; preferences: UserPreferences }>('/api/v1/account/preferences', {
      method: 'PATCH',
      body: JSON.stringify(patch)
    });
  }

  async getUsage(): Promise<UsageSummary> {
    const res = await this.requestJson<{ usage: UsageSummary }>('/api/v1/account/usage', { method: 'GET' });
    return res.usage;
  }

  async deleteAccount(): Promise<void> {
    await this.requestJson('/api/v1/account', { method: 'DELETE' });
  }

  resolveUrl(path: string): string {
    return `${this.baseUrl}${path}`;
  }

  async getToolsStatus(): Promise<{ ffmpegAvailable: boolean; ffmpegVersion: string; supportedModes: string[] }> {
    return this.requestJson('/api/v1/tools/status', { method: 'GET' });
  }

  async editYoutubeVideo(
    file: File,
    opts: { mode: string; startSec?: number; durationSec?: number }
  ): Promise<{ fileName: string; mode: string; sizeBytes: number; downloadPath: string }> {
    const qs = new URLSearchParams({
      mode: opts.mode,
      startSec: String(opts.startSec ?? 0),
      durationSec: String(opts.durationSec ?? 0)
    });
    const headers: Record<string, string> = {
      'Content-Type': 'application/octet-stream'
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.baseUrl}/api/v1/tools/youtube/edit?${qs.toString()}`, {
      method: 'POST',
      headers,
      body: file
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new MikaApiError(
        data?.error?.code ?? 'VIDEO_EDIT_FAILED',
        data?.error?.message ?? `Video edit failed (HTTP ${res.status}).`,
        res.status,
        false
      );
    }
    return data;
  }
}
