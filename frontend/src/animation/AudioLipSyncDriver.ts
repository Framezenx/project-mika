import { clamp } from '../core/SpringSolver';

export type LipSyncSourceMode = 'live-mic' | 'audio-element' | 'simulated-tts-cadence' | 'manual' | 'idle';

/**
 * Audio envelope driver for speaking/listening animations.
 * Supports:
 * 1. Real Web Audio API microphone input (for VAD / mic testing)
 * 2. Real HTMLAudioElement playback RMS (for future streaming cloud TTS audio streams)
 * 3. Honest simulated syllable cadence fallback when Web Speech Synthesis (which does not expose raw PCM) is active
 */
export class AudioLipSyncDriver {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private mediaElementSource: MediaElementAudioSourceNode | null = null;
  private dataArray: Uint8Array<ArrayBuffer> | null = null;
  private isMicActive = false;
  private isAudioElementAttached = false;
  private micError: string | null = null;
  private simulatedSpeechActive = false;
  private manualMouthOverride: number | null = null;

  async startMicrophone(): Promise<{ ok: boolean; error?: string }> {
    if (this.isMicActive) return { ok: true };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.micError = 'Microphone API unavailable in this environment.';
      return { ok: false, error: this.micError };
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioCtx();
      const source = this.audioCtx.createMediaStreamSource(this.stream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      source.connect(this.analyser);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.isMicActive = true;
      this.micError = null;
      return { ok: true };
    } catch (err) {
      this.micError = err instanceof Error ? err.message : 'Microphone permission denied.';
      return { ok: false, error: this.micError };
    }
  }

  /**
   * Connects an HTMLAudioElement (e.g. cloud TTS MP3/WAV stream) to Web Audio API AnalyserNode
   * so real audio RMS amplitude drives ParamMouthOpenY.
   */
  attachAudioElement(audioEl: HTMLAudioElement): boolean {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.65;
      this.mediaElementSource = this.audioCtx.createMediaElementSource(audioEl);
      this.mediaElementSource.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
      this.dataArray = new Uint8Array(this.analyser.frequencyBinCount);
      this.isAudioElementAttached = true;
      return true;
    } catch {
      this.isAudioElementAttached = false;
      return false;
    }
  }

  stopMicrophone(): void {
    this.isMicActive = false;
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
    if (!this.isAudioElementAttached && this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
      this.analyser = null;
      this.dataArray = null;
    }
  }

  setSimulatedSpeech(active: boolean): void {
    this.simulatedSpeechActive = active;
  }

  setManualMouthOverride(level: number | null): void {
    this.manualMouthOverride = level === null ? null : clamp(level, 0, 1);
  }

  isLiveMicActive(): boolean {
    return this.isMicActive;
  }

  getLastMicError(): string | null {
    return this.micError;
  }

  getActiveSourceMode(isSpeakingState: boolean): LipSyncSourceMode {
    if (this.manualMouthOverride !== null) return 'manual';
    if (this.isMicActive && this.analyser) return 'live-mic';
    if (this.isAudioElementAttached && this.analyser && isSpeakingState) return 'audio-element';
    if (isSpeakingState || this.simulatedSpeechActive) return 'simulated-tts-cadence';
    return 'idle';
  }

  sampleLevel(elapsedSec: number, isSpeakingState: boolean): { level: number; isLiveMic: boolean } {
    if (this.manualMouthOverride !== null) {
      return { level: this.manualMouthOverride, isLiveMic: false };
    }

    if ((this.isMicActive || (this.isAudioElementAttached && isSpeakingState)) && this.analyser && this.dataArray) {
      this.analyser.getByteTimeDomainData(this.dataArray);
      let sumSq = 0;
      for (let i = 0; i < this.dataArray.length; i++) {
        const centered = (this.dataArray[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / this.dataArray.length);
      return { level: clamp(rms * 4.2, 0, 1), isLiveMic: this.isMicActive };
    }

    if (isSpeakingState || this.simulatedSpeechActive) {
      // Honest fallback cadence when browser speechSynthesis does not expose raw PCM audio
      const phraseGate = Math.sin(elapsedSec * 1.45) > -0.42 ? 1 : 0.08;
      const syl1 = Math.max(0, Math.sin(elapsedSec * 11.2));
      const syl2 = Math.max(0, Math.sin(elapsedSec * 6.8 + 1.1)) * 0.6;
      const syl3 = Math.max(0, Math.sin(elapsedSec * 17.5 + 2.4)) * 0.3;
      const level = clamp((syl1 * 0.55 + syl2 * 0.35 + syl3) * phraseGate, 0.06, 0.95);
      return { level, isLiveMic: false };
    }

    return { level: 0, isLiveMic: false };
  }
}
