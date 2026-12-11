import './ui/styles.css';
import type { AnimationState, ExpressionId } from './types/character';
import { MikaEventBus } from './core/EventBus';
import { ExpressionController } from './expression/ExpressionController';
import { AudioLipSyncDriver } from './animation/AudioLipSyncDriver';
import { AnimationController } from './animation/AnimationController';
import type { ICharacterRenderer } from './engine/CharacterRenderer';
import { Live2DCubismAdapter } from './engine/Live2DCubismAdapter';
import { InterimPuppetRenderer } from './engine/InterimPuppetRenderer';
import { WebSpeechRecognitionProvider, WebSpeechSynthesisProvider } from './voice/WebSpeechVoiceProvider';
import { NeuralAnimeTTSProvider } from './voice/NeuralAnimeTTSProvider';
import { ConversationStateMachine } from './voice/ConversationStateMachine';
import { MikaApiClient } from './api/MikaApiClient';
import { OfflineCache } from './storage/OfflineCache';
import { CompanionShell } from './ui/CompanionShell';

declare global {
  interface Window {
    MIKA?: {
      setExpression: (expression: ExpressionId | 'shy') => void;
      setAnimationState: (state: AnimationState) => void;
      triggerBlink: () => void;
      speak: (text: string) => { ok: boolean; message: string };
      getParameters: () => ReturnType<AnimationController['getParameters']>;
      getRendererStatus: () => ReturnType<ICharacterRenderer['getStatus']>;
      getBackendUrl: () => string;
    };
  }
}

async function bootstrap(): Promise<void> {
  const mount = document.getElementById('app');
  if (!mount) throw new Error('Missing #app mount node.');

  const bus = new MikaEventBus();
  const expressionCtrl = new ExpressionController(bus);
  const audioDriver = new AudioLipSyncDriver();
  const animCtrl = new AnimationController(bus, expressionCtrl, audioDriver);
  const api = new MikaApiClient();
  const cache = new OfflineCache();

  const browserTts = new WebSpeechSynthesisProvider();
  const neuralTts = new NeuralAnimeTTSProvider(api, audioDriver, expressionCtrl, browserTts);

  const voiceFsm = new ConversationStateMachine(
    bus,
    expressionCtrl,
    audioDriver,
    new WebSpeechRecognitionProvider(),
    neuralTts
  );

  let activeRenderer: ICharacterRenderer | null = null;

  const shell = new CompanionShell(mount, bus, expressionCtrl, animCtrl, voiceFsm, api, cache, () => {
    requestAnimationFrame(() => activeRenderer?.resize());
  });

  const live2dAdapter = new Live2DCubismAdapter('./models/mika/mika.model3.json');
  const probe = await live2dAdapter.probeAvailability();

  if (probe.live2dCoreDetected && probe.live2dModelDetected) {
    activeRenderer = live2dAdapter;
  } else {
    activeRenderer = new InterimPuppetRenderer(
      './assets/mika-relaxed-transparent.png',
      './assets/character/parts',
      probe.reason
    );
  }

  const status = await activeRenderer.mount(shell.getStageContainer());
  shell.setRendererStatus(status);
  bus.emit({ type: 'RENDERER_READY', status, timestamp: Date.now() });

  window.MIKA = {
    setExpression: (expr) => expressionCtrl.setExpression(expr, 'window.MIKA'),
    setAnimationState: (state) => expressionCtrl.setAnimationState(state, 'window.MIKA'),
    triggerBlink: () => bus.emit({ type: 'BLINK_TRIGGER', source: 'window.MIKA', timestamp: Date.now() }),
    speak: (text: string) => voiceFsm.speakWithTTS(text),
    getParameters: () => animCtrl.getParameters(),
    getRendererStatus: () => activeRenderer!.getStatus(),
    getBackendUrl: () => api.getBaseUrl()
  };

  window.addEventListener('resize', () => activeRenderer?.resize());

  let lastTs = performance.now();
  let elapsed = 0;

  const tick = (now: number) => {
    const dt = (now - lastTs) / 1000;
    lastTs = now;
    elapsed += Math.min(dt, 0.05);

    const params = animCtrl.step(dt);
    activeRenderer?.render(params, animCtrl.getSettings(), elapsed);
    shell.getTestingScreen().updateTelemetry(params);

    requestAnimationFrame(tick);
  };

  requestAnimationFrame(tick);
}

void bootstrap();
