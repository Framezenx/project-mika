import {
  DEFAULT_PARAMETERS,
  type AnimationState,
  type CharacterParameters,
  type CharacterSettings,
  type ExpressionId
} from '../types/character';
import { MikaEventBus } from '../core/EventBus';
import { clamp, expSmooth, SpringValue } from '../core/SpringSolver';
import { ExpressionController, EXPRESSION_PRESETS } from '../expression/ExpressionController';
import { AudioLipSyncDriver } from './AudioLipSyncDriver';

export interface ManualOverrides {
  headX: number | null;
  headY: number | null;
  headZ: number | null;
  eyeX: number | null;
  eyeY: number | null;
  mouthOpen: number | null;
  handL: number | null;
  handR: number | null;
}

/**
 * Milestone 02 Organic Animation Controller.
 *
 * Avoids repetitive robotic sine loops by combining:
 * - Natural idle pose shifts with quiet stillness pauses (2.5s..6s rest windows)
 * - Natural gaze fixation & saccades with delayed subtle head follow-through
 * - Critically damped springs for head, body, hair, crossbody strap, and full-arm gestures
 * - Smooth blending across all 12 expressions and 4 conversation states
 */
export class AnimationController {
  private params: CharacterParameters = { ...DEFAULT_PARAMETERS };
  private elapsed = 0;

  private springHeadX = new SpringValue(0);
  private springHeadY = new SpringValue(0);
  private springHeadZ = new SpringValue(0);
  private springHairFront = new SpringValue(0);
  private springHairSide = new SpringValue(0);
  private springHairBack = new SpringValue(0);
  private springStrap = new SpringValue(0);
  private springHandL = new SpringValue(0);
  private springHandR = new SpringValue(0);

  // Autonomous blink scheduler
  private nextBlinkAt = 2.8;
  private blinkPhase = -1;
  private doubleBlinkQueued = false;

  // Non-robotic idle pose target (changes gently every few seconds instead of oscillating non-stop)
  private idlePose = { hx: 0, hy: 0, hz: 0, bx: 0 };
  private nextIdleShiftAt = 3.2;

  // Natural gaze saccades & pointer tracking
  private pointerGaze = { x: 0, y: 0, active: false, lastMovedAt: 0 };
  private saccadeTarget = { x: 0, y: 0 };
  private nextSaccadeAt = 2.2;

  public overrides: ManualOverrides = {
    headX: null,
    headY: null,
    headZ: null,
    eyeX: null,
    eyeY: null,
    mouthOpen: null,
    handL: null,
    handR: null
  };

  private settings: CharacterSettings = {
    layoutMode: 'fullscreen',
    eyeTrackingEnabled: true,
    autoBlinkEnabled: true,
    chromaKeyEnabled: true,
    lavenderRimLight: true,
    animationSpeed: 1.0,
    transitionSmoothness: 1.0,
    breathingIntensity: 1.0,
    vadThreshold: 0.09
  };

  constructor(
    private readonly bus: MikaEventBus,
    private readonly expressionController: ExpressionController,
    public readonly audioDriver: AudioLipSyncDriver
  ) {
    this.bus.on('BLINK_TRIGGER', () => this.triggerBlink(false));
    this.bus.on('GAZE_TARGET', (ev) => {
      this.pointerGaze = {
        x: clamp(ev.x, -1, 1),
        y: clamp(ev.y, -1, 1),
        active: true,
        lastMovedAt: this.elapsed
      };
    });
    this.bus.on('SETTINGS_CHANGE', (ev) => {
      this.settings = { ...this.settings, ...ev.settings };
    });
  }

  getSettings(): CharacterSettings {
    return { ...this.settings };
  }

  updateSettings(partial: Partial<CharacterSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.bus.emit({
      type: 'SETTINGS_CHANGE',
      settings: partial,
      timestamp: Date.now()
    });
  }

  triggerBlink(allowDouble = false): void {
    this.blinkPhase = 0;
    this.doubleBlinkQueued = allowDouble && Math.random() < 0.22;
  }

  setPointerGaze(normX: number, normY: number): void {
    this.pointerGaze = {
      x: clamp(normX, -1, 1),
      y: clamp(normY, -1, 1),
      active: true,
      lastMovedAt: this.elapsed
    };
  }

  clearOverrides(): void {
    this.overrides = {
      headX: null,
      headY: null,
      headZ: null,
      eyeX: null,
      eyeY: null,
      mouthOpen: null,
      handL: null,
      handR: null
    };
    this.audioDriver.setManualMouthOverride(null);
  }

  step(rawDt: number): CharacterParameters {
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05) * this.settings.animationSpeed;
    this.elapsed += dt;

    const state: AnimationState = this.expressionController.getAnimationState();
    const exprId: ExpressionId = this.expressionController.getExpression();
    const preset = EXPRESSION_PRESETS[exprId].targets;
    const blendRate = 7.8 / clamp(this.settings.transitionSmoothness, 0.35, 1.8);

    // 1. Calm organic breathing (~4.2s cycle with subtle inhale/exhale asymmetry)
    const rawBreath = Math.sin(this.elapsed * 1.48);
    const breathWave = (rawBreath * 0.85 + Math.sin(this.elapsed * 2.96 - 0.6) * 0.15 + 1) * 0.5;
    this.params.ParamBreath = clamp(0.5 + (breathWave - 0.5) * this.settings.breathingIntensity, 0, 1);

    // 2. Non-robotic idle micro-posture shifts with calm hold windows
    if (this.elapsed >= this.nextIdleShiftAt) {
      const holdQuiet = Math.random() < 0.45;
      this.idlePose = holdQuiet
        ? { hx: 0, hy: 0, hz: 0, bx: 0 }
        : {
            hx: (Math.random() - 0.5) * 6.5,
            hy: (Math.random() - 0.5) * 3.8,
            hz: (Math.random() - 0.5) * 4.5,
            bx: (Math.random() - 0.5) * 2.4
          };
      this.nextIdleShiftAt = this.elapsed + 2.8 + Math.random() * 3.6;
    }

    let stateHeadX = this.idlePose.hx + Math.sin(this.elapsed * 0.31) * 0.9;
    let stateHeadY = this.idlePose.hy + (breathWave - 0.5) * 1.4;
    let stateHeadZ = this.idlePose.hz + Math.sin(this.elapsed * 0.24 + 0.8) * 0.8;
    let stateBodyX = this.idlePose.bx;
    let stateBodyY = (breathWave - 0.5) * 1.1;
    let stateBodyZ = this.idlePose.hz * 0.28;

    if (state === 'listening') {
      stateHeadX = Math.sin(this.elapsed * 0.55) * 1.4;
      stateHeadY = 2.6 + Math.sin(this.elapsed * 1.7) * 1.0;
      stateHeadZ = 3.0;
      stateBodyX = 0.5;
      stateBodyY = 1.4;
      stateBodyZ = 1.2;
    } else if (state === 'thinking') {
      stateHeadX = 7.2 + Math.sin(this.elapsed * 0.35) * 1.4;
      stateHeadY = 3.8;
      stateHeadZ = 7.8;
      stateBodyX = 1.8;
      stateBodyY = 0.6;
      stateBodyZ = 2.2;
    } else if (state === 'speaking') {
      stateHeadX = Math.sin(this.elapsed * 1.45) * 3.8;
      stateHeadY = Math.sin(this.elapsed * 2.5) * 2.6 + 1.0;
      stateHeadZ = Math.sin(this.elapsed * 1.1 + 0.4) * 3.4;
      stateBodyX = Math.sin(this.elapsed * 0.95) * 2.0;
      stateBodyY = 1.2 + Math.sin(this.elapsed * 2.4) * 1.1;
      stateBodyZ = Math.sin(this.elapsed * 1.1) * 1.6;
    }

    if (exprId === 'laughing') {
      stateHeadY += Math.sin(this.elapsed * 7.2) * 1.8;
      stateBodyY += Math.sin(this.elapsed * 7.2) * 1.4;
    }

    const pointerRecent =
      this.settings.eyeTrackingEnabled &&
      this.pointerGaze.active &&
      this.elapsed - this.pointerGaze.lastMovedAt < 4.5;

    const targetHeadX =
      this.overrides.headX !== null
        ? this.overrides.headX
        : clamp(stateHeadX + (preset.ParamAngleX ?? 0) + (pointerRecent ? this.pointerGaze.x * 8.0 : this.saccadeTarget.x * 2.2), -24, 24);
    const targetHeadY =
      this.overrides.headY !== null
        ? this.overrides.headY
        : clamp(stateHeadY + (preset.ParamAngleY ?? 0) + (pointerRecent ? this.pointerGaze.y * 5.5 : this.saccadeTarget.y * 1.6), -22, 22);
    const targetHeadZ =
      this.overrides.headZ !== null
        ? this.overrides.headZ
        : clamp(stateHeadZ + (preset.ParamAngleZ ?? 0) + (pointerRecent ? this.pointerGaze.x * 2.6 : 0), -20, 20);

    const stiff = 66 / clamp(this.settings.transitionSmoothness, 0.4, 1.8);
    const damp = Math.sqrt(stiff) * 1.92;
    this.params.ParamAngleX = this.springHeadX.step(targetHeadX, dt, stiff, damp);
    this.params.ParamAngleY = this.springHeadY.step(targetHeadY, dt, stiff, damp);
    this.params.ParamAngleZ = this.springHeadZ.step(targetHeadZ, dt, stiff, damp);

    this.params.ParamBodyAngleX = expSmooth(this.params.ParamBodyAngleX, stateBodyX + this.params.ParamAngleX * 0.14, blendRate * 0.65, dt);
    this.params.ParamBodyAngleY = expSmooth(this.params.ParamBodyAngleY, stateBodyY + (preset.ParamBodyAngleY ?? 0), blendRate * 0.65, dt);
    this.params.ParamBodyAngleZ = expSmooth(this.params.ParamBodyAngleZ, stateBodyZ + this.params.ParamAngleZ * 0.15, blendRate * 0.65, dt);

    // 3. Secondary hair & crossbody strap physics
    const hairImpulse = clamp(-this.springHeadX.velocity * 0.015 - this.params.ParamAngleZ * 0.032, -1, 1);
    this.params.ParamHairFront = this.springHairFront.step(hairImpulse * 0.72, dt, 46, 9.2);
    this.params.ParamHairSide = this.springHairSide.step(hairImpulse, dt, 36, 7.6);
    this.params.ParamHairBack = this.springHairBack.step(hairImpulse * 1.15, dt, 28, 6.4);
    this.params.ParamAccessoryStrap = this.springStrap.step(clamp(this.params.ParamBodyAngleX * 0.09 + (breathWave - 0.5) * 0.25, -1, 1), dt, 52, 10.5);

    // 4. Natural gaze fixations & saccades
    if (this.elapsed >= this.nextSaccadeAt) {
      if (state === 'listening') {
        this.saccadeTarget = { x: (Math.random() - 0.5) * 0.16, y: (Math.random() - 0.5) * 0.10 };
      } else if (state === 'thinking') {
        this.saccadeTarget = { x: 0.35 + Math.random() * 0.35, y: 0.22 + Math.random() * 0.25 };
      } else {
        // 50% chance to look warmly back at the user, 50% subtle natural glance
        const centerReturn = Math.random() < 0.5;
        this.saccadeTarget = centerReturn
          ? { x: (Math.random() - 0.5) * 0.12, y: (Math.random() - 0.5) * 0.08 }
          : { x: (Math.random() - 0.5) * 0.62, y: (Math.random() - 0.5) * 0.34 };
      }
      this.nextSaccadeAt = this.elapsed + 1.9 + Math.random() * 3.1;
    }

    const targetEyeX =
      this.overrides.eyeX !== null
        ? this.overrides.eyeX
        : pointerRecent
          ? this.pointerGaze.x
          : clamp((preset.ParamEyeBallX ?? 0) + this.saccadeTarget.x * 0.55, -1, 1);

    const targetEyeY =
      this.overrides.eyeY !== null
        ? this.overrides.eyeY
        : pointerRecent
          ? this.pointerGaze.y
          : clamp((preset.ParamEyeBallY ?? 0) + this.saccadeTarget.y * 0.55, -1, 1);

    this.params.ParamEyeBallX = expSmooth(this.params.ParamEyeBallX, targetEyeX, 15, dt);
    this.params.ParamEyeBallY = expSmooth(this.params.ParamEyeBallY, targetEyeY, 15, dt);

    // 5. Natural blinking
    if (this.settings.autoBlinkEnabled && this.blinkPhase < 0 && this.elapsed >= this.nextBlinkAt) {
      this.triggerBlink(true);
      const minGap = state === 'listening' ? 3.6 : 2.8;
      this.nextBlinkAt = this.elapsed + minGap + Math.random() * 3.6;
    }

    let blinkMultiplier = 1;
    if (this.blinkPhase >= 0) {
      this.blinkPhase += dt / 0.17;
      if (this.blinkPhase >= 1) {
        if (this.doubleBlinkQueued) {
          this.doubleBlinkQueued = false;
          this.blinkPhase = 0;
        } else {
          this.blinkPhase = -1;
        }
      } else {
        const t = this.blinkPhase;
        const closed = t < 0.42 ? Math.sin((t / 0.42) * Math.PI * 0.5) : Math.cos(((t - 0.42) / 0.58) * Math.PI * 0.5);
        blinkMultiplier = 1 - clamp(closed, 0, 1);
      }
    }

    const eyeRate = this.blinkPhase >= 0 ? 38 : blendRate;
    this.params.ParamEyeLOpen = expSmooth(this.params.ParamEyeLOpen, (preset.ParamEyeLOpen ?? 1) * blinkMultiplier, eyeRate, dt);
    this.params.ParamEyeROpen = expSmooth(this.params.ParamEyeROpen, (preset.ParamEyeROpen ?? 1) * blinkMultiplier, eyeRate, dt);

    // 6. Facial expression parameters
    this.params.ParamEyeLSmile = expSmooth(this.params.ParamEyeLSmile, preset.ParamEyeLSmile ?? 0.15, blendRate, dt);
    this.params.ParamEyeRSmile = expSmooth(this.params.ParamEyeRSmile, preset.ParamEyeRSmile ?? 0.15, blendRate, dt);
    this.params.ParamBrowLY = expSmooth(this.params.ParamBrowLY, preset.ParamBrowLY ?? 0, blendRate, dt);
    this.params.ParamBrowRY = expSmooth(this.params.ParamBrowRY, preset.ParamBrowRY ?? 0, blendRate, dt);
    this.params.ParamBrowLAngle = expSmooth(this.params.ParamBrowLAngle, preset.ParamBrowLAngle ?? 0, blendRate, dt);
    this.params.ParamBrowRAngle = expSmooth(this.params.ParamBrowRAngle, preset.ParamBrowRAngle ?? 0, blendRate, dt);
    this.params.ParamCheek = expSmooth(this.params.ParamCheek, preset.ParamCheek ?? 0.25, blendRate * 0.8, dt);
    this.params.ParamSparkle = expSmooth(this.params.ParamSparkle, preset.ParamSparkle ?? 0, blendRate * 0.9, dt);

    // 7. Speaking / Mouth movement
    this.audioDriver.setManualMouthOverride(this.overrides.mouthOpen);
    const audioSample = this.audioDriver.sampleLevel(this.elapsed, state === 'speaking');
    const targetMouthOpen =
      this.overrides.mouthOpen !== null
        ? this.overrides.mouthOpen
        : state === 'speaking'
          ? clamp(audioSample.level, 0.08, 0.96)
          : state === 'listening' && audioSample.isLiveMic
            ? clamp((preset.ParamMouthOpenY ?? 0.12) + audioSample.level * 0.05, 0.05, 0.32)
            : preset.ParamMouthOpenY ?? 0.12;

    this.params.ParamMouthOpenY = expSmooth(this.params.ParamMouthOpenY, targetMouthOpen, state === 'speaking' ? 24 : blendRate, dt);
    this.params.ParamMouthForm = expSmooth(this.params.ParamMouthForm, preset.ParamMouthForm ?? 0.55, blendRate, dt);

    // 8. Expression-driven full-arm & hand gestures (calm when idle, purposeful on emotion/speech)
    const baseHandL = preset.ParamHandL ?? 0;
    const baseHandR = preset.ParamHandR ?? 0;
    const subtleBreathArm = (breathWave - 0.5) * 0.12;

    let targetHandL = baseHandL + subtleBreathArm + this.idlePose.bx * 0.04;
    let targetHandR = baseHandR + subtleBreathArm - this.idlePose.bx * 0.04;

    if (state === 'speaking') {
      const speechEnergy = clamp(this.params.ParamMouthOpenY * 1.15, 0.16, 1);
      targetHandL = baseHandL * 0.65 + 0.16 + Math.sin(this.elapsed * 3.2) * (0.26 + speechEnergy * 0.34);
      targetHandR = baseHandR * 0.65 + 0.16 + Math.sin(this.elapsed * 2.9 + 1.5) * (0.26 + speechEnergy * 0.34);
    } else if (state === 'listening') {
      targetHandL = baseHandL * 0.75 + 0.08;
      targetHandR = baseHandR * 0.75 + 0.08;
    } else if (state === 'thinking') {
      targetHandL = baseHandL * 0.6 + 0.34;
      targetHandR = baseHandR * 0.6 - 0.22;
    }

    if (exprId === 'excited' || exprId === 'laughing') {
      targetHandL += Math.sin(this.elapsed * 4.8) * 0.20;
      targetHandR += Math.sin(this.elapsed * 4.8 + 0.85) * 0.20;
    }

    const finalHandL = this.overrides.handL !== null ? this.overrides.handL : clamp(targetHandL, -1, 1);
    const finalHandR = this.overrides.handR !== null ? this.overrides.handR : clamp(targetHandR, -1, 1);
    this.params.ParamHandL = this.springHandL.step(finalHandL, dt, 58, 11.8);
    this.params.ParamHandR = this.springHandR.step(finalHandR, dt, 58, 11.8);

    return { ...this.params };
  }

  getParameters(): CharacterParameters {
    return { ...this.params };
  }
}
