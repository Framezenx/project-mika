export type AnimationState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type ExpressionId =
  | 'neutral'
  | 'happy'
  | 'excited'
  | 'curious'
  | 'surprised'
  | 'sad'
  | 'confused'
  | 'embarrassed'
  | 'sleepy'
  | 'thinking'
  | 'laughing'
  | 'angry';

export type RendererBackendType = 'live2d-cubism' | 'interim-puppet';

export type LayoutMode = 'fullscreen' | 'compact';

export interface VoiceCapabilities {
  microphoneApi: boolean;
  speechRecognition: boolean;
  speechSynthesis: boolean;
  notes: string;
}

export interface LayerLoadReport {
  mode: 'layered-parts' | 'single-transparent-fallback';
  loadedCount: number;
  totalRequested: number;
  failedAssets: string[];
}

/**
 * Standardized Live2D Cubism 5 parameter IDs.
 * Both InterimPuppetRenderer and Live2DCubismAdapter consume this exact map.
 */
export interface CharacterParameters {
  ParamAngleX: number;         // -30..30 (head yaw)
  ParamAngleY: number;         // -30..30 (head pitch)
  ParamAngleZ: number;         // -30..30 (head roll/tilt)
  ParamBodyAngleX: number;     // -10..10 (torso sway X)
  ParamBodyAngleY: number;     // -10..10 (torso vertical posture/nod)
  ParamBodyAngleZ: number;     // -10..10 (torso lean/roll)
  ParamEyeLOpen: number;       // 0..1.2 (0 = closed, 1 = normal, >1 = wide)
  ParamEyeROpen: number;       // 0..1.2
  ParamEyeLSmile: number;      // 0..1 (curved joyful eye arc)
  ParamEyeRSmile: number;      // 0..1
  ParamEyeBallX: number;       // -1..1
  ParamEyeBallY: number;       // -1..1
  ParamBrowLY: number;         // -1..1
  ParamBrowRY: number;         // -1..1
  ParamBrowLAngle: number;     // -1..1 (negative = sad/worried, positive = angry/sharp)
  ParamBrowRAngle: number;     // -1..1
  ParamMouthOpenY: number;     // 0..1
  ParamMouthForm: number;      // -1 (frown/angry) .. 0 (neutral) .. 1 (smile/laugh)
  ParamCheek: number;          // 0..1 (blush intensity)
  ParamBreath: number;         // 0..1 (breathing cycle)
  ParamHairFront: number;      // -1..1 (front bangs secondary spring)
  ParamHairSide: number;       // -1..1 (side locks secondary spring)
  ParamHairBack: number;       // -1..1 (back hair & twin-tails spring)
  ParamAccessoryStrap: number; // -1..1 (crossbody strap subtle physics)
  ParamSparkle: number;        // 0..1 (expression accent)
  ParamHandL: number;          // -1..1 (viewer-left full arm & hand gesture)
  ParamHandR: number;          // -1..1 (viewer-right full arm & hand gesture)
}

export interface ExpressionPreset {
  id: ExpressionId;
  label: string;
  description: string;
  targets: Partial<CharacterParameters>;
}

export interface CharacterSettings {
  layoutMode: LayoutMode;
  eyeTrackingEnabled: boolean;
  autoBlinkEnabled: boolean;
  chromaKeyEnabled: boolean;
  lavenderRimLight: boolean;
  animationSpeed: number;
  transitionSmoothness: number;
  breathingIntensity: number;
  vadThreshold: number;
}

export interface RendererStatus {
  backend: RendererBackendType;
  label: string;
  isSimulated: boolean;
  live2dCoreDetected: boolean;
  live2dModelDetected: boolean;
  reason: string;
  layerReport?: LayerLoadReport;
}

export type MikaEvent =
  | { type: 'EXPRESSION_CHANGE'; expression: ExpressionId; source: string; timestamp: number }
  | { type: 'STATE_CHANGE'; state: AnimationState; source: string; timestamp: number }
  | { type: 'BLINK_TRIGGER'; source: string; timestamp: number }
  | { type: 'GAZE_TARGET'; x: number; y: number; source: string; timestamp: number }
  | { type: 'AUDIO_LEVEL'; level: number; isLiveMic: boolean; speechDetected: boolean; timestamp: number }
  | { type: 'VOICE_TRANSCRIPT'; text: string; isFinal: boolean; timestamp: number }
  | { type: 'SETTINGS_CHANGE'; settings: Partial<CharacterSettings>; timestamp: number }
  | { type: 'RENDERER_READY'; status: RendererStatus; timestamp: number };

export const DEFAULT_PARAMETERS: CharacterParameters = {
  ParamAngleX: 0,
  ParamAngleY: 0,
  ParamAngleZ: 0,
  ParamBodyAngleX: 0,
  ParamBodyAngleY: 0,
  ParamBodyAngleZ: 0,
  ParamEyeLOpen: 1,
  ParamEyeROpen: 1,
  ParamEyeLSmile: 0.15,
  ParamEyeRSmile: 0.15,
  ParamEyeBallX: 0,
  ParamEyeBallY: 0,
  ParamBrowLY: 0,
  ParamBrowRY: 0,
  ParamBrowLAngle: 0,
  ParamBrowRAngle: 0,
  ParamMouthOpenY: 0.12,
  ParamMouthForm: 0.55,
  ParamCheek: 0.25,
  ParamBreath: 0.5,
  ParamHairFront: 0,
  ParamHairSide: 0,
  ParamHairBack: 0,
  ParamAccessoryStrap: 0,
  ParamSparkle: 0,
  ParamHandL: 0,
  ParamHandR: 0
};
