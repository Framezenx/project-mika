import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from '../../../shared/src/contracts';
import type {
  ISpeechRecognitionProvider,
  ITextToSpeechProvider,
  SpeechRecognitionCallbacks,
  TTSCallbacks,
  VoiceOption
} from './VoiceProvider';

interface MinimalSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

/**
 * Real Web Speech API Recognition Provider.
 * Never fabricates transcripts; cleanly reports unavailability when browser/WebView lacks support.
 */
export class WebSpeechRecognitionProvider implements ISpeechRecognitionProvider {
  private instance: MinimalSpeechRecognition | null = null;

  private getConstructor(): (new () => MinimalSpeechRecognition) | null {
    if (typeof window === 'undefined') return null;
    const w = window as unknown as Record<string, unknown>;
    const ctor = (w.SpeechRecognition || w.webkitSpeechRecognition) as (new () => MinimalSpeechRecognition) | undefined;
    return ctor ?? null;
  }

  isSupported(): boolean {
    return this.getConstructor() !== null;
  }

  start(callbacks: SpeechRecognitionCallbacks): boolean {
    const Ctor = this.getConstructor();
    if (!Ctor) {
      callbacks.onError('SpeechRecognition API is not supported in this browser/WebView.');
      return false;
    }

    this.stop();
    try {
      const rec = new Ctor();
      rec.lang = 'en-US';
      rec.continuous = false;
      rec.interimResults = true;
      rec.onresult = (ev) => {
        let combined = '';
        let isFinal = false;
        for (let i = 0; i < ev.results.length; i++) {
          const item = ev.results[i];
          combined += item[0].transcript;
          if (item.isFinal) isFinal = true;
        }
        callbacks.onResult(combined.trim(), isFinal);
      };
      rec.onerror = (ev) => callbacks.onError(`Speech recognition error: ${ev.error}`);
      rec.onend = () => {
        this.instance = null;
        callbacks.onEnd();
      };
      this.instance = rec;
      rec.start();
      return true;
    } catch (err) {
      callbacks.onError(err instanceof Error ? err.message : 'Failed to start SpeechRecognition.');
      return false;
    }
  }

  stop(): void {
    if (this.instance) {
      try {
        this.instance.stop();
      } catch {
        // Ignore stop race
      }
      this.instance = null;
    }
  }
}

interface QueuedUtterance {
  text: string;
  callbacks?: TTSCallbacks;
}

const PREFERRED_YOUTHFUL_FEMALE_VOICES = [
  'microsoft ana',
  'microsoft jenny',
  'microsoft aria',
  'microsoft michelle',
  'microsoft nanami',
  'google us english',
  'samantha',
  'zira',
  'female'
];

/**
 * Real Web Speech Synthesis Provider with voice selection, rate/pitch/volume controls,
 * smart youthful female voice auto-selection, and sequential sentence queue management.
 */
export class WebSpeechSynthesisProvider implements ITextToSpeechProvider {
  private settings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
  private queue: QueuedUtterance[] = [];
  private isPlaying = false;

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
  }

  listVoices(): VoiceOption[] {
    if (!this.isSupported()) return [];
    try {
      return window.speechSynthesis.getVoices().map((v) => ({
        voiceURI: v.voiceURI,
        name: v.name,
        lang: v.lang
      }));
    } catch {
      return [];
    }
  }

  configure(patch: Partial<VoiceSettings>): void {
    this.settings = { ...this.settings, ...patch };
  }

  speak(text: string, callbacks?: TTSCallbacks): boolean {
    this.cancel();
    return this.enqueue(text, callbacks);
  }

  enqueue(text: string, callbacks?: TTSCallbacks): boolean {
    if (!this.isSupported()) {
      callbacks?.onError?.('Web Speech Synthesis (TTS) is not supported in this runtime.');
      return false;
    }
    const clean = text.trim();
    if (!clean) return false;

    this.queue.push({ text: clean, callbacks });
    if (!this.isPlaying) {
      this.drainQueue();
    }
    return true;
  }

  private pickBestVoice(): SpeechSynthesisVoice | null {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length === 0) return null;

    if (this.settings.voiceURI) {
      const exact = voices.find((v) => v.voiceURI === this.settings.voiceURI);
      if (exact) return exact;
    }

    for (const needle of PREFERRED_YOUTHFUL_FEMALE_VOICES) {
      const hit = voices.find((v) => v.name.toLowerCase().includes(needle));
      if (hit) return hit;
    }
    return voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? voices[0] ?? null;
  }

  private drainQueue(): void {
    const next = this.queue.shift();
    if (!next) {
      this.isPlaying = false;
      return;
    }

    this.isPlaying = true;
    try {
      const utt = new SpeechSynthesisUtterance(next.text);
      utt.rate = Math.max(0.6, Math.min(1.6, this.settings.rate));
      utt.pitch = Math.max(0.7, Math.min(1.5, this.settings.pitch));
      utt.volume = Math.max(0, Math.min(1, this.settings.volume));

      const chosen = this.pickBestVoice();
      if (chosen) utt.voice = chosen;

      utt.onstart = () => next.callbacks?.onStart?.();
      utt.onend = () => {
        if (this.queue.length === 0) {
          this.isPlaying = false;
          next.callbacks?.onEnd?.();
        } else {
          this.drainQueue();
        }
      };
      utt.onerror = (ev) => {
        this.isPlaying = false;
        this.queue = [];
        next.callbacks?.onError?.(`TTS error: ${ev.error}`);
      };

      window.speechSynthesis.speak(utt);
    } catch (err) {
      this.isPlaying = false;
      this.queue = [];
      next.callbacks?.onError?.(err instanceof Error ? err.message : 'Speech synthesis failed.');
    }
  }

  cancel(): void {
    this.queue = [];
    this.isPlaying = false;
    if (this.isSupported()) {
      window.speechSynthesis.cancel();
    }
  }
}
