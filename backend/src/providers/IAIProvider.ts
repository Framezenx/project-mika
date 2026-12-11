export interface ProviderMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface ProviderStreamOptions {
  systemPrompt: string;
  messages: ProviderMessage[];
  signal?: AbortSignal;
  temperature?: number;
  maxOutputTokens?: number;
  onToken: (delta: string) => void;
}

export interface ProviderCompletionResult {
  fullText: string;
  provider: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export class ProviderError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus: number,
    public readonly retryable: boolean
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

/**
 * Modular AI Provider Adapter Interface.
 * Allows PROJECT MIKA's backend to swap AI providers (Gemini, OpenAI-compatible, etc.)
 * via environment variables without changing any frontend or conversation logic.
 */
export interface IAIProvider {
  readonly providerName: string;
  readonly modelName: string;
  isConfigured(): boolean;
  getStatusNote(): string;
  streamChat(options: ProviderStreamOptions): Promise<ProviderCompletionResult>;
  completeText(systemPrompt: string, userPrompt: string, signal?: AbortSignal): Promise<string>;
}
