import type { BackendHealthStatus } from '../../../shared/src/contracts';
import type { AnimationState, CharacterParameters, ExpressionId, RendererStatus } from '../types/character';
import type { MikaApiClient } from '../api/MikaApiClient';
import { MikaEventBus } from '../core/EventBus';
import {
  ALL_ANIMATION_STATES,
  ALL_EXPRESSIONS,
  EXPRESSION_PRESETS,
  ExpressionController
} from '../expression/ExpressionController';
import { AnimationController } from '../animation/AnimationController';
import { ConversationStateMachine } from '../voice/ConversationStateMachine';
import { detectVoiceCapabilities } from '../voice/VoiceProvider';

/**
 * Milestone 03 Character & Intelligence Testing Laboratory.
 * Supports all 12 expressions, 4 animation states, manual rig overrides,
 * real Web Speech TTS verification, live backend health diagnostics,
 * live Live2D parameter telemetry, and structured event logging.
 */
export class TestingScreen {
  private root: HTMLDivElement;
  private stageSlot: HTMLDivElement;
  private telemetryEl: HTMLDivElement;
  private eventLogEl: HTMLDivElement;
  private backendDiagEl: HTMLDivElement;
  private showcaseTimer: number | null = null;
  private stateButtons = new Map<AnimationState, HTMLButtonElement>();
  private exprButtons = new Map<ExpressionId, HTMLButtonElement>();
  private statusBannerEl: HTMLDivElement;

  constructor(
    private readonly bus: MikaEventBus,
    private readonly expressionCtrl: ExpressionController,
    private readonly animCtrl: AnimationController,
    private readonly voiceFsm: ConversationStateMachine,
    private readonly api: MikaApiClient,
    private readonly onClose: () => void
  ) {
    this.root = document.createElement('div');
    this.root.className = 'testing-overlay hidden';

    this.stageSlot = document.createElement('div');
    this.stageSlot.className = 'testing-stage-slot';

    const panel = document.createElement('div');
    panel.className = 'testing-panel';

    const header = document.createElement('div');
    header.className = 'drawer-header';
    header.innerHTML = `<h2>MIKA Character Testing Lab</h2>`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'icon-btn';
    closeBtn.textContent = 'Back to Companion';
    closeBtn.addEventListener('click', () => {
      this.stopShowcase();
      this.onClose();
    });
    header.appendChild(closeBtn);
    panel.appendChild(header);

    this.statusBannerEl = document.createElement('div');
    this.statusBannerEl.className = 'sim-warning';
    panel.appendChild(this.statusBannerEl);

    // 0. Live Backend & Managed AI Diagnostics (Real HTTP check — never simulated)
    const backendCard = this.createCard('Live Backend & AI Provider Diagnostics (LIVE)');
    this.backendDiagEl = document.createElement('div');
    this.backendDiagEl.style.fontSize = '11.5px';
    this.backendDiagEl.style.color = 'var(--text-secondary)';
    this.backendDiagEl.textContent = `Target backend: ${this.api.getBaseUrl()} — click below to run a live /api/v1/health check.`;
    backendCard.appendChild(this.backendDiagEl);

    const probeBtn = document.createElement('button');
    probeBtn.type = 'button';
    probeBtn.className = 'chip-btn';
    probeBtn.textContent = 'Run Live Health Check';
    probeBtn.addEventListener('click', async () => {
      probeBtn.disabled = true;
      probeBtn.textContent = 'Checking...';
      try {
        const health = await this.api.checkHealth();
        this.updateBackendHealth(health);
      } catch (err) {
        this.backendDiagEl.textContent = `LIVE CHECK FAILED (${this.api.getBaseUrl()}): ${
          err instanceof Error ? err.message : 'Backend unreachable'
        }`;
      } finally {
        probeBtn.disabled = false;
        probeBtn.textContent = 'Run Live Health Check';
      }
    });
    backendCard.appendChild(probeBtn);
    panel.appendChild(backendCard);

    // 1. Animation States
    const stateCard = this.createCard('Animation States (setAnimationState)');
    const stateGrid = document.createElement('div');
    stateGrid.className = 'chip-grid';
    for (const st of ALL_ANIMATION_STATES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = st.charAt(0).toUpperCase() + st.slice(1);
      btn.addEventListener('click', () => {
        this.stopShowcase();
        this.expressionCtrl.setAnimationState(st, 'testing-ui');
      });
      this.stateButtons.set(st, btn);
      stateGrid.appendChild(btn);
    }
    stateCard.appendChild(stateGrid);

    const actionRow = document.createElement('div');
    actionRow.className = 'chip-grid';

    const blinkBtn = document.createElement('button');
    blinkBtn.type = 'button';
    blinkBtn.className = 'chip-btn';
    blinkBtn.textContent = 'Trigger Blink';
    blinkBtn.addEventListener('click', () => {
      this.bus.emit({ type: 'BLINK_TRIGGER', source: 'testing-ui', timestamp: Date.now() });
    });

    const showcaseBtn = document.createElement('button');
    showcaseBtn.type = 'button';
    showcaseBtn.className = 'chip-btn';
    showcaseBtn.textContent = 'Run 12-Expression Showcase';
    showcaseBtn.addEventListener('click', () => {
      if (this.showcaseTimer !== null) {
        this.stopShowcase();
        showcaseBtn.textContent = 'Run 12-Expression Showcase';
        showcaseBtn.classList.remove('active');
      } else {
        this.startShowcase();
        showcaseBtn.textContent = 'Stop Showcase';
        showcaseBtn.classList.add('active');
      }
    });

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'chip-btn';
    resetBtn.textContent = 'Reset Overrides';
    resetBtn.addEventListener('click', () => {
      this.stopShowcase();
      this.animCtrl.clearOverrides();
      this.expressionCtrl.setExpression('neutral', 'testing-ui');
      this.expressionCtrl.setAnimationState('idle', 'testing-ui');
      panel.querySelectorAll<HTMLInputElement>('input[data-override="true"]').forEach((el) => {
        el.value = el.defaultValue;
      });
    });

    actionRow.append(blinkBtn, showcaseBtn, resetBtn);
    stateCard.appendChild(actionRow);
    panel.appendChild(stateCard);

    // 2. All 12 Expressions
    const exprCard = this.createCard('12 Expressions (setExpression)');
    const exprGrid = document.createElement('div');
    exprGrid.className = 'chip-grid';
    for (const id of ALL_EXPRESSIONS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip-btn';
      btn.textContent = EXPRESSION_PRESETS[id].label;
      btn.title = EXPRESSION_PRESETS[id].description;
      btn.addEventListener('click', () => {
        this.stopShowcase();
        this.expressionCtrl.setExpression(id, 'testing-ui');
      });
      this.exprButtons.set(id, btn);
      exprGrid.appendChild(btn);
    }
    exprCard.appendChild(exprGrid);
    panel.appendChild(exprCard);

    // 3. Real Voice & TTS Diagnostics
    const voiceCard = this.createCard('Voice & Lip-Sync Diagnostics');
    const caps = detectVoiceCapabilities();
    const capText = document.createElement('div');
    capText.style.fontSize = '11.5px';
    capText.style.color = 'var(--text-secondary)';
    capText.textContent = caps.notes;
    voiceCard.appendChild(capText);

    const ttsBtn = document.createElement('button');
    ttsBtn.type = 'button';
    ttsBtn.className = 'chip-btn';
    ttsBtn.textContent = caps.speechSynthesis ? 'Test Real Browser TTS' : 'Browser TTS Unavailable';
    ttsBtn.disabled = !caps.speechSynthesis;
    ttsBtn.addEventListener('click', () => {
      this.expressionCtrl.setExpression('happy', 'tts-test');
      this.voiceFsm.speakWithTTS('Hi! MIKA Intelligence Core voice playback and animation rig are online.');
    });
    voiceCard.appendChild(ttsBtn);
    panel.appendChild(voiceCard);

    // 4. Manual Rig Sliders
    const rigCard = this.createCard('Manual Rig Overrides (Live2D Parameter IDs)');
    rigCard.append(
      this.createSlider('Head Yaw (ParamAngleX)', -24, 24, 0, 1, (v) => { this.animCtrl.overrides.headX = v; }, true),
      this.createSlider('Head Pitch (ParamAngleY)', -20, 20, 0, 1, (v) => { this.animCtrl.overrides.headY = v; }, true),
      this.createSlider('Head Tilt (ParamAngleZ)', -20, 20, 0, 1, (v) => { this.animCtrl.overrides.headZ = v; }, true),
      this.createSlider('Eye Gaze X (ParamEyeBallX)', -1, 1, 0, 0.05, (v) => { this.animCtrl.overrides.eyeX = v; }, true),
      this.createSlider('Eye Gaze Y (ParamEyeBallY)', -1, 1, 0, 0.05, (v) => { this.animCtrl.overrides.eyeY = v; }, true),
      this.createSlider('Mouth Open (ParamMouthOpenY)', 0, 1, 0.12, 0.02, (v) => { this.animCtrl.overrides.mouthOpen = v; }, true),
      this.createSlider('Left Arm Gesture (ParamHandL)', -1, 1, 0, 0.05, (v) => { this.animCtrl.overrides.handL = v; }, true),
      this.createSlider('Right Arm Gesture (ParamHandR)', -1, 1, 0, 0.05, (v) => { this.animCtrl.overrides.handR = v; }, true),
      this.createSlider('Transition Blend Smoothness', 0.35, 1.8, 1.0, 0.05, (v) => {
        this.animCtrl.updateSettings({ transitionSmoothness: v });
      }, false)
    );
    panel.appendChild(rigCard);

    // 5. Live Parameter Telemetry
    const teleCard = this.createCard('Live Live2D Parameter Telemetry');
    this.telemetryEl = document.createElement('div');
    this.telemetryEl.className = 'telemetry-grid';
    teleCard.appendChild(this.telemetryEl);
    panel.appendChild(teleCard);

    // 6. Structured Event Log
    const logCard = this.createCard('Structured Event Bus Log');
    this.eventLogEl = document.createElement('div');
    this.eventLogEl.className = 'event-log';
    logCard.appendChild(this.eventLogEl);
    panel.appendChild(logCard);

    this.root.append(this.stageSlot, panel);

    this.bus.onAny(() => {
      this.syncActiveButtons();
      this.renderEventLog();
    });
    this.syncActiveButtons();
  }

  getElement(): HTMLDivElement {
    return this.root;
  }

  getStageSlot(): HTMLDivElement {
    return this.stageSlot;
  }

  setVisible(visible: boolean): void {
    this.root.classList.toggle('hidden', !visible);
    if (!visible) this.stopShowcase();
    this.syncActiveButtons();
    this.renderEventLog();
  }

  updateBackendHealth(health: BackendHealthStatus): void {
    const providerSummary = health.aiProvider.configured
      ? `configured (${health.aiProvider.provider} / ${health.aiProvider.model}) — send a chat message to verify live inference.`
      : `unconfigured (${health.aiProvider.note})`;
    this.backendDiagEl.textContent = `LIVE ${this.api.getBaseUrl()} • status=${health.status} • v${health.version} • httpsEnforced=${health.httpsEnforced} • AI provider: ${providerSummary}`;
  }

  updateRendererStatus(status: RendererStatus): void {
    const lr = status.layerReport
      ? ` Loaded ${status.layerReport.loadedCount}/${status.layerReport.totalRequested} runtime layers (${status.layerReport.mode}).`
      : '';
    if (status.isSimulated) {
      this.statusBannerEl.innerHTML =
        `<strong>INTERIM 2D LAYERED PUPPET (SIMULATED):</strong> Live2D Cubism Core &amp; rigged <code>.moc3</code> are not installed yet.${lr} ` +
        `All 24 separated PNG parts and <code>live2d/MIKA_Layered_Cubism5.psd</code> are prepared for Cubism rigging.`;
    } else {
      this.statusBannerEl.innerHTML =
        `<strong>LIVE2D CUBISM 5 ACTIVE:</strong> Rendering rigged Live2D model with live parameter binding.`;
    }
  }

  updateTelemetry(params: CharacterParameters): void {
    if (this.root.classList.contains('hidden')) return;
    const rows: [string, number][] = [
      ['AngleX', params.ParamAngleX],
      ['AngleY', params.ParamAngleY],
      ['AngleZ', params.ParamAngleZ],
      ['BodyY', params.ParamBodyAngleY],
      ['EyeLOpen', params.ParamEyeLOpen],
      ['EyeBallX', params.ParamEyeBallX],
      ['MouthOpen', params.ParamMouthOpenY],
      ['MouthForm', params.ParamMouthForm],
      ['Breath', params.ParamBreath],
      ['HairBack', params.ParamHairBack],
      ['HandL', params.ParamHandL],
      ['HandR', params.ParamHandR]
    ];
    this.telemetryEl.innerHTML = rows
      .map(([k, v]) => `<div class="telemetry-cell"><span>${k}</span><strong>${v.toFixed(2)}</strong></div>`)
      .join('');
  }

  private startShowcase(): void {
    const steps: Array<{ state: AnimationState; expr: ExpressionId }> = [
      { state: 'idle', expr: 'neutral' },
      { state: 'listening', expr: 'curious' },
      { state: 'thinking', expr: 'thinking' },
      { state: 'speaking', expr: 'happy' },
      { state: 'speaking', expr: 'excited' },
      { state: 'speaking', expr: 'laughing' },
      { state: 'idle', expr: 'surprised' },
      { state: 'idle', expr: 'embarrassed' },
      { state: 'idle', expr: 'confused' },
      { state: 'idle', expr: 'angry' },
      { state: 'idle', expr: 'sad' },
      { state: 'idle', expr: 'sleepy' }
    ];
    let idx = 0;
    const run = () => {
      const step = steps[idx % steps.length];
      this.expressionCtrl.setAnimationState(step.state, 'showcase');
      this.expressionCtrl.setExpression(step.expr, 'showcase');
      idx++;
    };
    run();
    this.showcaseTimer = window.setInterval(run, 2000);
  }

  private stopShowcase(): void {
    if (this.showcaseTimer !== null) {
      window.clearInterval(this.showcaseTimer);
      this.showcaseTimer = null;
    }
  }

  private syncActiveButtons(): void {
    const activeState = this.expressionCtrl.getAnimationState();
    const activeExpr = this.expressionCtrl.getExpression();
    this.stateButtons.forEach((btn, key) => btn.classList.toggle('active', key === activeState));
    this.exprButtons.forEach((btn, key) => btn.classList.toggle('active', key === activeExpr));
  }

  private renderEventLog(): void {
    const items = this.bus.getHistory().slice(0, 12);
    if (items.length === 0) {
      this.eventLogEl.textContent = 'No events dispatched yet.';
      return;
    }
    this.eventLogEl.innerHTML = items
      .map((ev) => {
        const t = new Date(ev.timestamp).toLocaleTimeString([], { hour12: false });
        if (ev.type === 'EXPRESSION_CHANGE') return `<div>[${t}] setExpression("${ev.expression}") &lt;${ev.source}&gt;</div>`;
        if (ev.type === 'STATE_CHANGE') return `<div>[${t}] setAnimationState("${ev.state}") &lt;${ev.source}&gt;</div>`;
        if (ev.type === 'VOICE_TRANSCRIPT') return `<div>[${t}] transcript("${ev.text}") final=${ev.isFinal}</div>`;
        if (ev.type === 'BLINK_TRIGGER') return `<div>[${t}] triggerBlink() &lt;${ev.source}&gt;</div>`;
        return `<div>[${t}] ${ev.type}</div>`;
      })
      .join('');
  }

  private createCard(title: string): HTMLDivElement {
    const card = document.createElement('div');
    card.className = 'panel-card';
    const h3 = document.createElement('h3');
    h3.textContent = title;
    card.appendChild(h3);
    return card;
  }

  private createSlider(
    label: string,
    min: number,
    max: number,
    initial: number,
    step: number,
    onChange: (val: number) => void,
    isOverride: boolean
  ): HTMLDivElement {
    const wrap = document.createElement('div');
    wrap.className = 'setting-slider';
    const head = document.createElement('div');
    head.className = 'setting-slider-head';
    const valSpan = document.createElement('span');
    valSpan.textContent = initial.toFixed(2);
    head.innerHTML = `<span>${label}</span>`;
    head.appendChild(valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(initial);
    input.defaultValue = String(initial);
    if (isOverride) input.dataset.override = 'true';

    input.addEventListener('input', () => {
      const v = parseFloat(input.value);
      valSpan.textContent = v.toFixed(2);
      onChange(v);
    });

    wrap.append(head, input);
    return wrap;
  }
}
