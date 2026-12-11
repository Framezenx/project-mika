import type { MikaExpressionId } from '../../../shared/src/contracts.js';
import type { BackendConfig } from '../config.js';
import { ProviderError } from './IAIProvider.js';

export interface TTSSynthesisOptions {
  text: string;
  expression?: MikaExpressionId;
  voiceName?: string;
  signal?: AbortSignal;
}

export interface TTSSynthesisResult {
  audio: Buffer;
  contentType: 'audio/wav' | 'audio/mpeg';
  provider: string;
  voice: string;
}

export interface ITTSProvider {
  readonly providerName: string;
  readonly modelName: string;
  readonly defaultVoice: string;
  isConfigured(): boolean;
  getStatusNote(): string;
  synthesize(options: TTSSynthesisOptions): Promise<TTSSynthesisResult>;
}

const ALLOWED_GEMINI_VOICES = new Set(['Leda', 'Aoede', 'Zephyr', 'Kore', 'Puck', 'Fenrir', 'Charon']);

const EXPRESSION_VOICE_CUES: Record<MikaExpressionId, string> = {
  neutral: 'warm, natural, youthful anime girl companion tone',
  happy: 'bright, cheerful, smiling youthful anime girl tone',
  excited: 'energetic, sparkling, enthusiastic youthful anime girl tone',
  curious: 'playfully curious, gentle inquisitive youthful anime girl tone',
  surprised: 'lively, pleasantly surprised youthful anime girl tone',
  sad: 'soft, empathetic, gentle comforting youthful anime girl tone',
  confused: 'cute, slightly puzzled, gentle youthful anime girl tone',
  embarrassed: 'shy, flustered, warm blushing anime girl tone',
  sleepy: 'soft, cozy, dreamy sleepy anime girl tone',
  thinking: 'thoughtful, calm, softly reflective youthful anime girl tone',
  laughing: 'giggling, lighthearted, joyful anime girl tone',
  angry: 'pouty, expressive, slightly fiery anime girl tone'
};

/**
 * Wraps raw signed 16-bit little-endian PCM into a standard RIFF/WAVE Buffer
 * so browsers and Android WebView <audio> elements play it natively.
 */
export function pcmToWav(pcmData: Buffer, sampleRate = 24000, channels = 1, bitsPerSample = 16): Buffer {
  const byteRate = (sampleRate * channels * bitsPerSample) / 8;
  const blockAlign = (channels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM subchunk size
  header.writeUInt16LE(1, 20); // PCM audio format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);

  return Buffer.concat([header, pcmData]);
}

function parseSampleRateFromMime(mimeType: string | undefined): number {
  if (!mimeType) return 24000;
  const match = mimeType.match(/rate=(\d+)/i);
  if (!match) return 24000;
  const rate = Number(match[1]);
  return Number.isFinite(rate) && rate >= 8000 && rate <= 96000 ? rate : 24000;
}

/**
 * Managed Google Gemini Native Audio TTS Provider.
 * Reuses the server-side GEMINI_API_KEY (zero extra keys required) to generate
 * realistic, expressive anime-companion speech with emotion-aware style prompting.
 */
export class GeminiAnimeTTSProvider implements ITTSProvider {
  readonly providerName = 'gemini-tts';

  constructor(
    private readonly apiKey: string,
    public readonly modelName: string,
    public readonly defaultVoice: string,
    private readonly timeoutMs: number
  ) {}

  isConfigured(): boolean {
    return this.apiKey.length > 0;
  }

  getStatusNote(): string {
    return this.isConfigured()
      ? `Managed Gemini Neural Anime Voice configured (${this.modelName} / ${this.defaultVoice}).`
      : 'GEMINI_API_KEY is not set on the backend server.';
  }

  async synthesize(options: TTSSynthesisOptions): Promise<TTSSynthesisResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('TTS_UNCONFIGURED', 'Managed neural voice is not configured on the server.', 503, false);
    }

    const chosenVoice =
      options.voiceName && ALLOWED_GEMINI_VOICES.has(options.voiceName)
        ? options.voiceName
        : this.defaultVoice;
    const toneCue = EXPRESSION_VOICE_CUES[options.expression ?? 'neutral'] ?? EXPRESSION_VOICE_CUES.neutral;
    const styledPrompt = `Speak aloud naturally in a realistic, expressive ${toneCue} like a friendly anime character (read ONLY the quoted dialogue, never these directions): "${options.text}"`;

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelName)}:generateContent`;
    const body = {
      contents: [{ parts: [{ text: styledPrompt }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        temperature: 1.0,
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: chosenVoice
            }
          }
        }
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
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        throw new ProviderError(
          res.status === 429 ? 'TTS_RATE_LIMITED' : 'TTS_HTTP_ERROR',
          `Managed Gemini TTS returned HTTP ${res.status}.`,
          res.status === 429 ? 429 : 502,
          retryable
        );
      }

      const payload = (await res.json()) as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { mimeType?: string; data?: string };
            }>;
          };
        }>;
      };

      const audioPart = payload.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
      const b64 = audioPart?.inlineData?.data;
      if (!b64) {
        throw new ProviderError('TTS_EMPTY_AUDIO', 'Gemini TTS returned no audio data.', 502, true);
      }

      const mime = audioPart?.inlineData?.mimeType ?? 'audio/L16;rate=24000';
      const rawBuf = Buffer.from(b64, 'base64');

      if (mime.includes('wav')) {
        return { audio: rawBuf, contentType: 'audio/wav', provider: this.providerName, voice: chosenVoice };
      }
      if (mime.includes('mpeg') || mime.includes('mp3')) {
        return { audio: rawBuf, contentType: 'audio/mpeg', provider: this.providerName, voice: chosenVoice };
      }

      const sampleRate = parseSampleRateFromMime(mime);
      const wavBuf = pcmToWav(rawBuf, sampleRate, 1, 16);
      return {
        audio: wavBuf,
        contentType: 'audio/wav',
        provider: this.providerName,
        voice: chosenVoice
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (timedOut) {
        throw new ProviderError('TTS_TIMEOUT', 'Managed neural voice timed out.', 504, true);
      }
      if (controller.signal.aborted || options.signal?.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Voice synthesis cancelled.', 499, true);
      }
      throw new ProviderError('TTS_NETWORK_ERROR', 'Network error reaching Gemini TTS.', 502, true);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Optional ElevenLabs Neural Anime Voice Provider.
 * Set TTS_PROVIDER=elevenlabs, ELEVENLABS_API_KEY, and ELEVENLABS_VOICE_ID in backend/.env.
 */
export class ElevenLabsTTSProvider implements ITTSProvider {
  readonly providerName = 'elevenlabs';

  constructor(
    private readonly apiKey: string,
    public readonly defaultVoice: string,
    public readonly modelName: string,
    private readonly timeoutMs: number
  ) {}

  isConfigured(): boolean {
    return this.apiKey.length > 0 && this.defaultVoice.length > 0;
  }

  getStatusNote(): string {
    return this.isConfigured()
      ? `Managed ElevenLabs Neural Voice configured (${this.modelName}).`
      : 'ELEVENLABS_API_KEY or ELEVENLABS_VOICE_ID is not set on the backend server.';
  }

  async synthesize(options: TTSSynthesisOptions): Promise<TTSSynthesisResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('TTS_UNCONFIGURED', this.getStatusNote(), 503, false);
    }

    const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(this.defaultVoice)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'audio/mpeg',
          'xi-api-key': this.apiKey
        },
        body: JSON.stringify({
          text: options.text,
          model_id: this.modelName,
          voice_settings: {
            stability: 0.42,
            similarity_boost: 0.82,
            style: 0.48,
            use_speaker_boost: true
          }
        }),
        signal: controller.signal
      });

      if (!res.ok) {
        throw new ProviderError(
          res.status === 429 ? 'TTS_RATE_LIMITED' : 'TTS_HTTP_ERROR',
          `ElevenLabs TTS returned HTTP ${res.status}.`,
          res.status === 429 ? 429 : 502,
          res.status === 429 || res.status >= 500
        );
      }

      const arr = await res.arrayBuffer();
      return {
        audio: Buffer.from(arr),
        contentType: 'audio/mpeg',
        provider: this.providerName,
        voice: this.defaultVoice
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (controller.signal.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Voice synthesis cancelled or timed out.', 499, true);
      }
      throw new ProviderError('TTS_NETWORK_ERROR', 'Network error reaching ElevenLabs TTS.', 502, true);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Optional OpenAI-compatible TTS Provider (OpenAI gpt-4o-mini-tts, Fish Speech, Kokoro, GPT-SoVITS).
 */
export class OpenAICompatibleTTSProvider implements ITTSProvider {
  readonly providerName = 'openai-tts';

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    public readonly modelName: string,
    public readonly defaultVoice: string,
    private readonly timeoutMs: number
  ) {}

  isConfigured(): boolean {
    return this.apiKey.length > 0 && this.baseUrl.length > 0;
  }

  getStatusNote(): string {
    return this.isConfigured()
      ? `Managed OpenAI-compatible TTS configured (${this.modelName} / ${this.defaultVoice}).`
      : 'OPENAI_API_KEY is not set on the backend server.';
  }

  async synthesize(options: TTSSynthesisOptions): Promise<TTSSynthesisResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('TTS_UNCONFIGURED', this.getStatusNote(), 503, false);
    }

    const endpoint = `${this.baseUrl}/audio/speech`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onExternalAbort = () => controller.abort();
    options.signal?.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          model: this.modelName,
          voice: this.defaultVoice,
          input: options.text,
          instructions: 'Speak in a realistic, bright, warm, expressive anime girl companion voice.',
          response_format: 'mp3'
        }),
        signal: controller.signal
      });

      if (!res.ok) {
        throw new ProviderError(
          res.status === 429 ? 'TTS_RATE_LIMITED' : 'TTS_HTTP_ERROR',
          `OpenAI-compatible TTS returned HTTP ${res.status}.`,
          res.status === 429 ? 429 : 502,
          res.status === 429 || res.status >= 500
        );
      }

      const arr = await res.arrayBuffer();
      return {
        audio: Buffer.from(arr),
        contentType: 'audio/mpeg',
        provider: this.providerName,
        voice: this.defaultVoice
      };
    } catch (err) {
      if (err instanceof ProviderError) throw err;
      if (controller.signal.aborted) {
        throw new ProviderError('REQUEST_ABORTED', 'Voice synthesis cancelled or timed out.', 499, true);
      }
      throw new ProviderError('TTS_NETWORK_ERROR', 'Network error reaching TTS provider.', 502, true);
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
}

export class UnconfiguredTTSProvider implements ITTSProvider {
  readonly providerName = 'none';
  readonly modelName = 'unconfigured';
  readonly defaultVoice = 'none';

  isConfigured(): boolean {
    return false;
  }

  getStatusNote(): string {
    return 'Managed neural voice is not configured yet (frontend falls back to browser TTS).';
  }

  async synthesize(): Promise<TTSSynthesisResult> {
    throw new ProviderError('TTS_UNCONFIGURED', this.getStatusNote(), 503, false);
  }
}

export function createTTSProvider(config: BackendConfig): ITTSProvider {
  if (config.ttsProvider === 'gemini-tts') {
    const p = new GeminiAnimeTTSProvider(
      config.geminiApiKey,
      config.geminiTtsModel,
      config.geminiTtsVoice,
      config.aiTimeoutMs
    );
    return p.isConfigured() ? p : new UnconfiguredTTSProvider();
  }
  if (config.ttsProvider === 'elevenlabs') {
    const p = new ElevenLabsTTSProvider(
      config.elevenLabsApiKey,
      config.elevenLabsVoiceId,
      config.elevenLabsModelId,
      config.aiTimeoutMs
    );
    return p.isConfigured() ? p : new UnconfiguredTTSProvider();
  }
  if (config.ttsProvider === 'openai-tts') {
    const p = new OpenAICompatibleTTSProvider(
      config.openaiApiKey,
      config.openaiBaseUrl,
      config.openaiTtsModel,
      config.openaiTtsVoice,
      config.aiTimeoutMs
    );
    return p.isConfigured() ? p : new UnconfiguredTTSProvider();
  }
  return new UnconfiguredTTSProvider();
}
