import type { BackendConfig } from '../config.js';
import { GeminiProvider } from './GeminiProvider.js';
import { OpenAICompatibleProvider } from './OpenAICompatibleProvider.js';
import {
  ProviderError,
  type IAIProvider,
  type ProviderCompletionResult,
  type ProviderStreamOptions
} from './IAIProvider.js';

/**
 * Honest unconfigured provider: never pretends a canned message came from an LLM.
 */
export class UnconfiguredProvider implements IAIProvider {
  readonly providerName = 'none';
  readonly modelName = 'unconfigured';

  isConfigured(): boolean {
    return false;
  }

  getStatusNote(): string {
    return 'No managed AI provider API key is configured on this backend yet. Set GEMINI_API_KEY or OPENAI_API_KEY in backend/.env.';
  }

  async streamChat(_options: ProviderStreamOptions): Promise<ProviderCompletionResult> {
    throw new ProviderError(
      'AI_PROVIDER_UNCONFIGURED',
      'Managed AI service is not configured with a live provider key on the server yet.',
      503,
      false
    );
  }

  async completeText(): Promise<string> {
    throw new ProviderError(
      'AI_PROVIDER_UNCONFIGURED',
      'Managed AI service is not configured with a live provider key on the server yet.',
      503,
      false
    );
  }
}

export function createAIProvider(config: BackendConfig): IAIProvider {
  if (config.aiProvider === 'gemini') {
    const p = new GeminiProvider(config.geminiApiKey, config.geminiModel, config.aiTimeoutMs);
    return p.isConfigured() ? p : new UnconfiguredProvider();
  }
  if (config.aiProvider === 'openai-compatible') {
    const p = new OpenAICompatibleProvider(
      config.openaiApiKey,
      config.openaiBaseUrl,
      config.openaiModel,
      config.aiTimeoutMs
    );
    return p.isConfigured() ? p : new UnconfiguredProvider();
  }
  return new UnconfiguredProvider();
}
