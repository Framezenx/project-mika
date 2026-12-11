import type {
  AnimationState,
  ExpressionId,
  ExpressionPreset,
  CharacterParameters
} from '../types/character';
import { MikaEventBus } from '../core/EventBus';

export const EXPRESSION_PRESETS: Record<ExpressionId, ExpressionPreset> = {
  neutral: {
    id: 'neutral',
    label: 'Neutral',
    description: 'Relaxed cheerful baseline matching official reference.',
    targets: {
      ParamEyeLOpen: 1.0,
      ParamEyeROpen: 1.0,
      ParamEyeLSmile: 0.15,
      ParamEyeRSmile: 0.15,
      ParamBrowLY: 0,
      ParamBrowRY: 0,
      ParamBrowLAngle: 0,
      ParamBrowRAngle: 0,
      ParamMouthForm: 0.55,
      ParamMouthOpenY: 0.12,
      ParamCheek: 0.25,
      ParamSparkle: 0,
      ParamHandL: 0,
      ParamHandR: 0
    }
  },
  happy: {
    id: 'happy',
    label: 'Happy',
    description: 'Warm cheerful smile with lifted cheeks and open posture.',
    targets: {
      ParamBodyAngleY: 1.8,
      ParamEyeLOpen: 0.92,
      ParamEyeROpen: 0.92,
      ParamEyeLSmile: 0.85,
      ParamEyeRSmile: 0.85,
      ParamBrowLY: 0.28,
      ParamBrowRY: 0.28,
      ParamBrowLAngle: 0.12,
      ParamBrowRAngle: 0.12,
      ParamMouthForm: 1.0,
      ParamMouthOpenY: 0.44,
      ParamCheek: 0.55,
      ParamSparkle: 0.35,
      ParamHandL: 0.48,
      ParamHandR: 0.48
    }
  },
  excited: {
    id: 'excited',
    label: 'Excited',
    description: 'Wide sparkling eyes, raised brows, energetic posture and wide arms.',
    targets: {
      ParamAngleY: 6,
      ParamAngleZ: 4,
      ParamBodyAngleY: 3.4,
      ParamEyeLOpen: 1.15,
      ParamEyeROpen: 1.15,
      ParamEyeLSmile: 0.65,
      ParamEyeRSmile: 0.65,
      ParamBrowLY: 0.68,
      ParamBrowRY: 0.68,
      ParamBrowLAngle: 0.2,
      ParamBrowRAngle: 0.2,
      ParamMouthForm: 1.0,
      ParamMouthOpenY: 0.74,
      ParamCheek: 0.68,
      ParamSparkle: 1.0,
      ParamHandL: 0.92,
      ParamHandR: 0.92
    }
  },
  curious: {
    id: 'curious',
    label: 'Curious',
    description: 'Inquisitive head tilt, focused gaze, subtle raised brow and asymmetric gesture.',
    targets: {
      ParamAngleX: 5,
      ParamAngleY: 3,
      ParamAngleZ: 9,
      ParamBodyAngleY: 1.2,
      ParamEyeLOpen: 1.08,
      ParamEyeROpen: 1.05,
      ParamEyeLSmile: 0.1,
      ParamEyeRSmile: 0.1,
      ParamBrowLY: 0.46,
      ParamBrowRY: 0.15,
      ParamBrowLAngle: 0.18,
      ParamBrowRAngle: 0.05,
      ParamMouthForm: 0.15,
      ParamMouthOpenY: 0.24,
      ParamCheek: 0.22,
      ParamSparkle: 0.45,
      ParamHandL: 0.58,
      ParamHandR: -0.14
    }
  },
  surprised: {
    id: 'surprised',
    label: 'Surprised',
    description: 'Wide-open eyes, high brows, open O-shaped mouth and startled arm pop.',
    targets: {
      ParamAngleY: 5,
      ParamBodyAngleY: 3.8,
      ParamEyeLOpen: 1.2,
      ParamEyeROpen: 1.2,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamBrowLY: 0.88,
      ParamBrowRY: 0.88,
      ParamBrowLAngle: 0.16,
      ParamBrowRAngle: 0.16,
      ParamMouthForm: -0.1,
      ParamMouthOpenY: 0.84,
      ParamCheek: 0.36,
      ParamSparkle: 0.5,
      ParamHandL: 0.90,
      ParamHandR: 0.90
    }
  },
  sad: {
    id: 'sad',
    label: 'Sad',
    description: 'Drooping worried brows, lowered gaze, gentle downturned mouth and tucked arms.',
    targets: {
      ParamAngleY: -9,
      ParamAngleZ: -4,
      ParamBodyAngleY: -3.2,
      ParamEyeLOpen: 0.72,
      ParamEyeROpen: 0.72,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamEyeBallY: -0.35,
      ParamBrowLY: -0.45,
      ParamBrowRY: -0.45,
      ParamBrowLAngle: -0.68,
      ParamBrowRAngle: -0.68,
      ParamMouthForm: -0.78,
      ParamMouthOpenY: 0.04,
      ParamCheek: 0.16,
      ParamSparkle: 0,
      ParamHandL: -0.58,
      ParamHandR: -0.58
    }
  },
  confused: {
    id: 'confused',
    label: 'Confused',
    description: 'Asymmetric brows, tilted head, hesitant mouth and uneven shrug.',
    targets: {
      ParamAngleX: -4,
      ParamAngleY: -2,
      ParamAngleZ: -10,
      ParamBodyAngleY: -0.6,
      ParamEyeLOpen: 0.94,
      ParamEyeROpen: 0.86,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamBrowLY: 0.44,
      ParamBrowRY: -0.38,
      ParamBrowLAngle: -0.45,
      ParamBrowRAngle: 0.35,
      ParamMouthForm: -0.35,
      ParamMouthOpenY: 0.16,
      ParamCheek: 0.18,
      ParamSparkle: 0,
      ParamHandL: 0.46,
      ParamHandR: -0.36
    }
  },
  embarrassed: {
    id: 'embarrassed',
    label: 'Embarrassed',
    description: 'Deep rosy blush, bashful downcast gaze, shy smile and arms tucked close.',
    targets: {
      ParamAngleX: -8,
      ParamAngleY: -7,
      ParamAngleZ: -5,
      ParamBodyAngleY: -1.8,
      ParamEyeLOpen: 0.80,
      ParamEyeROpen: 0.80,
      ParamEyeLSmile: 0.42,
      ParamEyeRSmile: 0.42,
      ParamEyeBallX: -0.38,
      ParamEyeBallY: -0.26,
      ParamBrowLY: -0.18,
      ParamBrowRY: -0.18,
      ParamBrowLAngle: -0.38,
      ParamBrowRAngle: -0.38,
      ParamMouthForm: 0.35,
      ParamMouthOpenY: 0.05,
      ParamCheek: 0.98,
      ParamSparkle: 0,
      ParamHandL: -0.68,
      ParamHandR: -0.68
    }
  },
  sleepy: {
    id: 'sleepy',
    label: 'Sleepy',
    description: 'Half-closed relaxed eyelids, soft sway and gentle sighing mouth.',
    targets: {
      ParamAngleY: -6,
      ParamAngleZ: 6,
      ParamBodyAngleY: -2.4,
      ParamEyeLOpen: 0.40,
      ParamEyeROpen: 0.40,
      ParamEyeLSmile: 0.2,
      ParamEyeRSmile: 0.2,
      ParamEyeBallY: -0.22,
      ParamBrowLY: -0.25,
      ParamBrowRY: -0.25,
      ParamBrowLAngle: -0.22,
      ParamBrowRAngle: -0.22,
      ParamMouthForm: 0.05,
      ParamMouthOpenY: 0.22,
      ParamCheek: 0.38,
      ParamSparkle: 0,
      ParamHandL: -0.28,
      ParamHandR: -0.28
    }
  },
  thinking: {
    id: 'thinking',
    label: 'Thinking',
    description: 'Upward contemplative gaze, thoughtful head tilt and asymmetric pose.',
    targets: {
      ParamAngleX: 9,
      ParamAngleY: 4,
      ParamAngleZ: 7,
      ParamBodyAngleY: 0.6,
      ParamEyeLOpen: 0.88,
      ParamEyeROpen: 0.88,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamEyeBallX: 0.46,
      ParamEyeBallY: 0.36,
      ParamBrowLY: 0.22,
      ParamBrowRY: -0.14,
      ParamBrowLAngle: -0.16,
      ParamBrowRAngle: 0.1,
      ParamMouthForm: 0.05,
      ParamMouthOpenY: 0.05,
      ParamCheek: 0.2,
      ParamSparkle: 0.15,
      ParamHandL: 0.52,
      ParamHandR: -0.30
    }
  },
  laughing: {
    id: 'laughing',
    label: 'Laughing',
    description: 'Joyful closed curved smiling eyes, wide laughing mouth, bright blush and lively bounce.',
    targets: {
      ParamAngleY: 4,
      ParamAngleZ: 5,
      ParamBodyAngleY: 3.0,
      ParamEyeLOpen: 0.04,
      ParamEyeROpen: 0.04,
      ParamEyeLSmile: 1.0,
      ParamEyeRSmile: 1.0,
      ParamBrowLY: 0.46,
      ParamBrowRY: 0.46,
      ParamBrowLAngle: 0.22,
      ParamBrowRAngle: 0.22,
      ParamMouthForm: 1.0,
      ParamMouthOpenY: 0.88,
      ParamCheek: 0.82,
      ParamSparkle: 0.92,
      ParamHandL: 0.78,
      ParamHandR: 0.78
    }
  },
  angry: {
    id: 'angry',
    label: 'Angry',
    description: 'Furrowed angled brows, narrowed eyes, firm frown and tense assertive stance.',
    targets: {
      ParamAngleY: -4,
      ParamAngleZ: -3,
      ParamBodyAngleY: 1.5,
      ParamEyeLOpen: 0.68,
      ParamEyeROpen: 0.68,
      ParamEyeLSmile: 0,
      ParamEyeRSmile: 0,
      ParamBrowLY: -0.58,
      ParamBrowRY: -0.58,
      ParamBrowLAngle: 0.85,
      ParamBrowRAngle: 0.85,
      ParamMouthForm: -0.90,
      ParamMouthOpenY: 0.16,
      ParamCheek: 0.44,
      ParamSparkle: 0,
      ParamHandL: 0.34,
      ParamHandR: 0.34
    }
  }
};

export const ALL_EXPRESSIONS: ExpressionId[] = [
  'neutral',
  'happy',
  'excited',
  'curious',
  'surprised',
  'sad',
  'confused',
  'embarrassed',
  'sleepy',
  'thinking',
  'laughing',
  'angry'
];

export const ALL_ANIMATION_STATES: AnimationState[] = [
  'idle',
  'listening',
  'thinking',
  'speaking'
];

export class ExpressionController {
  private currentExpression: ExpressionId = 'neutral';
  private currentState: AnimationState = 'idle';

  constructor(private readonly bus: MikaEventBus) {}

  setExpression(expression: ExpressionId | 'shy', source = 'api'): void {
    const normalized: ExpressionId = expression === 'shy' ? 'embarrassed' : expression;
    if (!EXPRESSION_PRESETS[normalized]) {
      throw new Error(`Unknown MIKA expression: "${expression}"`);
    }
    this.currentExpression = normalized;
    this.bus.emit({
      type: 'EXPRESSION_CHANGE',
      expression: normalized,
      source,
      timestamp: Date.now()
    });
  }

  setAnimationState(state: AnimationState, source = 'api'): void {
    if (!ALL_ANIMATION_STATES.includes(state)) {
      throw new Error(`Unknown MIKA animation state: "${state}"`);
    }
    this.currentState = state;
    this.bus.emit({
      type: 'STATE_CHANGE',
      state,
      source,
      timestamp: Date.now()
    });
  }

  getExpression(): ExpressionId {
    return this.currentExpression;
  }

  getAnimationState(): AnimationState {
    return this.currentState;
  }

  getActiveTargets(): Partial<CharacterParameters> {
    return EXPRESSION_PRESETS[this.currentExpression].targets;
  }
}
