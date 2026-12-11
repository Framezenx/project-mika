import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from '../../../shared/src/contracts';
import type { MikaApiClient } from '../api/MikaApiClient';
import type { AudioLipSyncDriver } from '../animation/AudioLipSyncDriver';
import type { ExpressionController } from '../expression/ExpressionController';
import type { ITextToSpeechProvider, TTSCallbacks, VoiceOption } from './VoiceProvider';

interface QueuedSegment {
  text: string;
  callbacks?: TTSCallbacks;
  prefetchPromise?: Promise<{ blob: Blob; provider: string; voice: string }>;
  abortCtrl?: AbortController;
}

/**
 * Managed Neural Anime Voice TTS Provider.
 * - Synthesizes realistic, emotion-aware anime girl speech via the managed backend (`/api/v1/tts/speak`)
 * - Plays audio through an HTMLAudioElement connected to `AudioLipSyncDriver.attachAudioElement()`
 *   for genuine real-time Web Audio API amplitude lip-sync
 * - Prefetches queued sentences in the background for smooth streaming playback
 * - Gracefully falls back to browser Web Speech TTS when offline or when `engine === 'browser'`
 */
export class NeuralAnimeTTSProvider implements ITextToSpeechProvider {
  private settings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
  private queue: QueuedSegment[] = [];
  private isPlaying = false;
  private audioEl: HTMLAudioElement | null = null;
  private audioAttached = false;
  private currentObjectUrl: string | null = null;
  private activeAbort: AbortController | null = null;
  private generationSeq = 0;

  constructor(
    private readonly api: MikaApiClient,
    private readonly audioDriver: AudioLipSyncDriver,
    private readonly expressionCtrl: ExpressionController,
    private readonly fallbackTts: ITextToSpeechProvider
  ) {}

  isSupported(): boolean {
    return typeof window !== 'undefined' && (typeof Audio !== 'undefined' || this.fallbackTts.isSupported());
  }

  listVoices(): VoiceOption[] {
    return this.fallbackTts.listVoices();
  }

  configure(patch: Partial<VoiceSettings>): void {
    this.settings = { ...this.settings, ...patch };
    this.fallbackTts.configure(this.settings);
    if (this.audioEl) {
      this.audioEl.volume = Math.max(0, Math.min(1, this.settings.volume));
      this.audioEl.playbackRate = Math.max(0.75, Math.min(1.4, this.settings.rate));
    }
  }

  private ensureAudioElement(): HTMLAudioElement {
    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = 'auto';
      this.audioEl.crossOrigin = 'anonymous';
    }
    if (!this.audioAttached) {
      this.audioAttached = this.audioDriver.attachAudioElement(this.audioEl);
    }
    this.audioEl.volume = Math.max(0, Math.min(1, this.settings.volume));
    this.audioEl.playbackRate = Math.max(0.75, Math.min(1.4, this.settings.rate));
    return this.audioEl;
  }

  speak(text: string, callbacks?: TTSCallbacks): boolean {
    this.cancel();
    return this.enqueue(text, callbacks);
  }

  enqueue(text: string, callbacks?: TTSCallbacks): boolean {
    const clean = text.trim();
    if (!clean) return false;

    if (this.settings.engine === 'browser') {
      return this.fallbackTts.enqueue(clean, callbacks);
    }

    const seg: QueuedSegment = { text: clean, callbacks };
    // Start prefetching immediately so streaming sentences play back-to-back smoothly
    const abortCtrl = new AbortController();
    seg.abortCtrl = abortCtrl;
    seg.prefetchPromise = this.api.synthesizeSpeech({
      text: clean,
      expression: this.expressionCtrl.getExpression(),
      voiceName: this.settings.animeVoice,
      signal: abortCtrl.signal
    });

    this.queue.push(seg);
    if (!this.isPlaying) {
      void this.drainQueue(this.generationSeq);
    }
    return true;
  }

  private async drainQueue(seq: number): Promise<void> {
    const next = this.queue.shift();
    if (!next || seq !== this.generationSeq) {
      if (seq === this.generationSeq) {
        this.isPlaying = false;
      }
      return;
    }

    this.isPlaying = true;
    this.activeAbort = next.abortCtrl ?? null;

    try {
      const result = await (next.prefetchPromise ??
        this.api.synthesizeSpeech({
          text: next.text,
          expression: this.expressionCtrl.getExpression(),
          voiceName: this.settings.animeVoice
        }));

      if (seq !== this.generationSeq) return;

      await this.playAudioBlob(result.blob, seq, next.callbacks);

      if (seq !== this.generationSeq) return;
      if (this.queue.length === 0) {
        this.isPlaying = false;
        next.callbacks?.onEnd?.();
      } else {
        void this.drainQueue(seq);
      }
    } catch {
      if (seq !== this.generationSeq) return;
      // Graceful fallback to browser TTS when neural voice is offline/unconfigured
      if (this.fallbackTts.isSupported()) {
        this.fallbackTts.enqueue(next.text, {
          onStart: () => next.callbacks?.onStart?.(),
          onEnd: () => {
            if (seq !== this.generationSeq) return;
            if (this.queue.length === 0) {
              this.isPlaying = false;
              next.callbacks?.onEnd?.();
            } else {
              void this.drainQueue(seq);
            }
          },
          onError: (msg) => {
            if (seq !== this.generationSeq) return;
            this.isPlaying = false;
            this.queue = [];
            next.callbacks?.onError?.(msg);
          }
        });
      } else {
        this.isPlaying = false;
        this.queue = [];
        next.callbacks?.onError?.('Neural voice unavailable and browser TTS is not supported.');
      }
    }
  }

  private playAudioBlob(blob: Blob, seq: number, callbacks?: TTSCallbacks): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      if (seq !== this.generationSeq) {
        resolve();
        return;
      }
      const audio = this.ensureAudioElement();
      this.revokeCurrentUrl();
      const url = URL.createObjectURL(blob);
      this.currentObjectUrl = url;
      audio.src = url;

      const cleanup = () => {
        audio.onplay = null;
        audio.onended = null;
        audio.onerror = null;
        this.revokeCurrentUrl();
      };

      audio.onplay = () => {
        if (seq === this.generationSeq) {
          callbacks?.onStart?.();
        }
      };
      audio.onended = () => {
        cleanup();
        resolve();
      };
      audio.onerror = () => {
        cleanup();
        reject(new Error('Audio playback failed.'));
      };

      audio.play().catch((err) => {
        cleanup();
        reject(err);
      });
    });
  }

  private revokeCurrentUrl(): void {
    if (this.currentObjectUrl) {
      URL.revokeObjectURL(this.currentObjectUrl);
      this.currentObjectUrl = null;
    }
  }

  cancel(): void {
    this.generationSeq++;
    this.isPlaying = false;
    if (this.activeAbort) {
      this.activeAbort.abort();
      this.activeAbort = null;
    }
    for (const seg of this.queue) {
      seg.abortCtrl?.abort();
    }
    this.queue = [];

    if (this.audioEl) {
      this.audioEl.onplay = null;
      this.audioEl.onended = null;
      this.audioEl.onerror = null;
      try {
        this.audioEl.pause();
        this.audioEl.currentTime = 0;
      } catch {
        // Ignore pause race
      }
    }
    this.revokeCurrentUrl();
    this.fallbackTts.cancel();
  }
}
