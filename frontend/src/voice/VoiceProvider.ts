import type { VoiceCapabilities } from '../types/character';
import type { VoiceSettings } from '../../../shared/src/contracts';

export interface SpeechRecognitionCallbacks {
  onResult: (transcript: string, isFinal: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export interface ISpeechRecognitionProvider {
  isSupported(): boolean;
  start(callbacks: SpeechRecognitionCallbacks): boolean;
  stop(): void;
}

export interface VoiceOption {
  voiceURI: string;
  name: string;
  lang: string;
}

export interface TTSCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (err: string) => void;
}

export interface ITextToSpeechProvider {
  isSupported(): boolean;
  listVoices(): VoiceOption[];
  configure(settings: Partial<VoiceSettings>): void;
  speak(text: string, callbacks?: TTSCallbacks): boolean;
  enqueue(text: string, callbacks?: TTSCallbacks): boolean;
  cancel(): void;
}

/**
 * Energy-based Voice Activity Detector (VAD) with hang-time smoothing.
 * Consumes real RMS audio levels (0..1) from Web Audio API AnalyserNode.
 */
export class VoiceActivityDetector {
  private speaking = false;
  private lastVoiceMs = 0;

  constructor(
    private threshold = 0.09,
    private readonly hangTimeMs = 420
  ) {}

  setThreshold(threshold: number): void {
    this.threshold = Math.max(0.02, Math.min(0.5, threshold));
  }

  update(rmsLevel: number, nowMs = performance.now()): boolean {
    if (rmsLevel >= this.threshold) {
      this.speaking = true;
      this.lastVoiceMs = nowMs;
    } else if (this.speaking && nowMs - this.lastVoiceMs > this.hangTimeMs) {
      this.speaking = false;
    }
    return this.speaking;
  }

  reset(): void {
    this.speaking = false;
    this.lastVoiceMs = 0;
  }

  isVoiceActive(): boolean {
    return this.speaking;
  }
}

export function detectVoiceCapabilities(): VoiceCapabilities {
  const win = typeof window !== 'undefined' ? (window as unknown as Record<string, unknown>) : {};
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const microphoneApi = Boolean(nav?.mediaDevices && typeof nav.mediaDevices.getUserMedia === 'function');
  const speechRecognition = Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  const speechSynthesis = Boolean(typeof window !== 'undefined' && 'speechSynthesis' in window);

  const missing: string[] = [];
  if (!microphoneApi) missing.push('Microphone (getUserMedia)');
  if (!speechRecognition) missing.push('Web Speech Recognition');
  if (!speechSynthesis) missing.push('Web Speech Synthesis');

  const notes =
    missing.length === 0
      ? 'Browser microphone, speech recognition, and text-to-speech APIs detected.'
      : `Unavailable in this runtime: ${missing.join(', ')}. Foreground use only; background Android listening is not enabled.`;

  return { microphoneApi, speechRecognition, speechSynthesis, notes };
}
