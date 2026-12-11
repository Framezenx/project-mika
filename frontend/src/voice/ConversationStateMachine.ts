import { DEFAULT_VOICE_SETTINGS, type VoiceSettings } from '../../../shared/src/contracts';
import { MikaEventBus } from '../core/EventBus';
import { ExpressionController } from '../expression/ExpressionController';
import { AudioLipSyncDriver } from '../animation/AudioLipSyncDriver';
import {
  VoiceActivityDetector,
  type ISpeechRecognitionProvider,
  type ITextToSpeechProvider,
  type VoiceOption
} from './VoiceProvider';

/**
 * Decoupled Voice & Conversation State Coordinator.
 * Bridges real microphone VAD, Web Speech Recognition, managed Neural Anime Voice TTS
 * (with real audio-driven lip-sync + browser TTS fallback), and AI streaming turns.
 */
export class ConversationStateMachine {
  public readonly vad = new VoiceActivityDetector(0.09, 450);
  private listening = false;
  private speaking = false;
  private voiceSettings: VoiceSettings = { ...DEFAULT_VOICE_SETTINGS };
  private streamSentenceBuffer = '';

  constructor(
    private readonly bus: MikaEventBus,
    private readonly expressionCtrl: ExpressionController,
    private readonly audioDriver: AudioLipSyncDriver,
    public readonly stt: ISpeechRecognitionProvider,
    public readonly tts: ITextToSpeechProvider
  ) {}

  getVoiceSettings(): VoiceSettings {
    return { ...this.voiceSettings };
  }

  updateVoiceSettings(patch: Partial<VoiceSettings>): void {
    this.voiceSettings = { ...this.voiceSettings, ...patch };
    this.tts.configure(this.voiceSettings);
  }

  listVoices(): VoiceOption[] {
    return this.tts.listVoices();
  }

  async startListening(): Promise<{ micOk: boolean; sttOk: boolean; message: string }> {
    this.stopSpeaking();
    this.listening = true;
    this.expressionCtrl.setAnimationState('listening', 'voice-fsm');
    this.expressionCtrl.setExpression('curious', 'voice-fsm');

    const micRes = await this.audioDriver.startMicrophone();
    let sttOk = false;

    if (this.stt.isSupported()) {
      sttOk = this.stt.start({
        onResult: (text, isFinal) => {
          this.bus.emit({ type: 'VOICE_TRANSCRIPT', text, isFinal, timestamp: Date.now() });
        },
        onError: (msg) => {
          this.bus.emit({ type: 'VOICE_TRANSCRIPT', text: `[Voice Error] ${msg}`, isFinal: false, timestamp: Date.now() });
        },
        onEnd: () => {
          if (this.listening) {
            this.stopListening();
          }
        }
      });
    }

    const message = micRes.ok
      ? sttOk
        ? 'Microphone & live speech recognition active (foreground only).'
        : 'Microphone active (SpeechRecognition unavailable in this browser/WebView).'
      : 'Listening state active (microphone unavailable or permission denied).';

    return { micOk: micRes.ok, sttOk, message };
  }

  stopListening(): void {
    this.listening = false;
    this.stt.stop();
    this.audioDriver.stopMicrophone();
    this.vad.reset();
    if (this.expressionCtrl.getAnimationState() === 'listening') {
      this.expressionCtrl.setAnimationState('idle', 'voice-fsm');
      this.expressionCtrl.setExpression('neutral', 'voice-fsm');
    }
  }

  /**
   * Feeds streamed AI tokens into a sentence splitter so TTS begins speaking naturally
   * sentence-by-sentence when autoSpeakReplies is enabled.
   */
  feedStreamingTokenForSpeech(delta: string): void {
    if (!this.voiceSettings.autoSpeakReplies || !this.tts.isSupported()) return;
    this.streamSentenceBuffer += delta;
    const match = this.streamSentenceBuffer.match(/^([\s\S]*?[.!?])(\s+|$)/);
    if (match && match[1].trim().length >= 8) {
      const sentence = match[1].trim();
      this.streamSentenceBuffer = this.streamSentenceBuffer.slice(match[0].length);
      this.enqueueSpeechSegment(sentence);
    }
  }

  flushStreamingSpeech(): void {
    const leftover = this.streamSentenceBuffer.trim();
    this.streamSentenceBuffer = '';
    if (leftover && this.voiceSettings.autoSpeakReplies && this.tts.isSupported()) {
      this.enqueueSpeechSegment(leftover);
    }
  }

  private enqueueSpeechSegment(text: string): void {
    this.tts.enqueue(text, {
      onStart: () => {
        this.speaking = true;
        this.expressionCtrl.setAnimationState('speaking', 'tts');
      },
      onEnd: () => {
        this.speaking = false;
        if (this.expressionCtrl.getAnimationState() === 'speaking') {
          this.expressionCtrl.setAnimationState('idle', 'tts');
        }
      },
      onError: () => {
        this.speaking = false;
        this.expressionCtrl.setAnimationState('idle', 'tts');
      }
    });
  }

  speakWithTTS(text: string): { ok: boolean; message: string } {
    this.stopListening();
    this.streamSentenceBuffer = '';
    if (!this.tts.isSupported()) {
      return {
        ok: false,
        message: 'Text-to-Speech is not supported in this runtime.'
      };
    }

    const started = this.tts.speak(text, {
      onStart: () => {
        this.speaking = true;
        this.expressionCtrl.setAnimationState('speaking', 'tts');
      },
      onEnd: () => {
        this.speaking = false;
        if (this.expressionCtrl.getAnimationState() === 'speaking') {
          this.expressionCtrl.setAnimationState('idle', 'tts');
        }
      },
      onError: () => {
        this.speaking = false;
        this.expressionCtrl.setAnimationState('idle', 'tts');
      }
    });

    if (!started) {
      return { ok: false, message: 'Could not start speech synthesis.' };
    }

    return this.voiceSettings.engine === 'neural'
      ? {
          ok: true,
          message: `Speaking with Neural Anime Voice (${this.voiceSettings.animeVoice}) + real audio lip-sync.`
        }
      : {
          ok: true,
          message: 'Speaking via System Browser Voice (cadence lip-sync fallback).'
        };
  }

  stopSpeaking(): void {
    this.streamSentenceBuffer = '';
    this.tts.cancel();
    if (this.speaking) {
      this.speaking = false;
      if (this.expressionCtrl.getAnimationState() === 'speaking') {
        this.expressionCtrl.setAnimationState('idle', 'tts');
      }
    }
  }

  isListening(): boolean {
    return this.listening;
  }

  isSpeaking(): boolean {
    return this.speaking;
  }
}
