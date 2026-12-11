/**
 * PROJECT MIKA — Shared Contracts (Milestone 03: Intelligence Core)
 * Used by both /frontend and /backend for strict end-to-end type safety.
 */

export type MikaExpressionId =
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

export const MIKA_EXPRESSION_LIST: readonly MikaExpressionId[] = [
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
] as const;

export type MemoryCategory =
  | 'preference'
  | 'personal_info'
  | 'conversation_summary'
  | 'ongoing_project'
  | 'frequent_topic'
  | 'reminder_fact';

export const MEMORY_CATEGORIES: readonly MemoryCategory[] = [
  'preference',
  'personal_info',
  'conversation_summary',
  'ongoing_project',
  'frequent_topic',
  'reminder_fact'
] as const;

export type MemoryStatus = 'active' | 'pending_consent';

export interface MemoryItem {
  id: string;
  userId: string;
  category: MemoryCategory;
  content: string;
  sourceSessionId: string | null;
  isSensitive: boolean;
  status: MemoryStatus;
  confidence: number;
  createdAt: string;
  updatedAt: string;
}

export type CompanionMode = 'girlfriend' | 'best_friend' | 'study_code' | 'work_assistant';

export const COMPANION_MODES: readonly { id: CompanionMode; label: string }[] = [
  { id: 'girlfriend', label: 'Affectionate GF Companion (Default)' },
  { id: 'best_friend', label: 'Close Best Friend' },
  { id: 'study_code', label: 'Study & Coding Partner' },
  { id: 'work_assistant', label: 'Focused Work Assistant' }
] as const;

export interface PersonalitySettings {
  companionMode: CompanionMode;
  warmth: number;        // 0..1
  playfulness: number;   // 0..1
  curiosity: number;     // 0..1
  verbosity: 'concise' | 'balanced' | 'detailed';
  proactiveFollowUps: boolean;
}

export const DEFAULT_PERSONALITY_SETTINGS: PersonalitySettings = {
  companionMode: 'girlfriend',
  warmth: 0.88,
  playfulness: 0.72,
  curiosity: 0.78,
  verbosity: 'balanced',
  proactiveFollowUps: true
};

export type AnimeVoicePreset = 'Leda' | 'Aoede' | 'Zephyr' | 'Kore';

export const ANIME_VOICE_PRESETS: readonly { id: AnimeVoicePreset; label: string }[] = [
  { id: 'Leda', label: 'Leda (Youthful Anime — Recommended)' },
  { id: 'Aoede', label: 'Aoede (Sweet & Breezy)' },
  { id: 'Zephyr', label: 'Zephyr (Warm & Gentle)' },
  { id: 'Kore', label: 'Kore (Clear & Expressive)' }
] as const;

export interface VoiceSettings {
  engine: 'neural' | 'browser';
  animeVoice: AnimeVoicePreset;
  autoSpeakReplies: boolean;
  voiceURI: string;
  rate: number;          // 0.6..1.6
  pitch: number;         // 0.7..1.5
  volume: number;        // 0..1
}

export const DEFAULT_VOICE_SETTINGS: VoiceSettings = {
  engine: 'neural',
  animeVoice: 'Leda',
  autoSpeakReplies: false, // Muted by default for PCs without speakers; 1-tap toggle in HUD
  voiceURI: '',
  rate: 1.05,
  pitch: 1.16,
  volume: 1.0
};

export interface UserPreferences {
  memoryEnabled: boolean;
  retentionDays: number; // 0 = indefinite until user deletes
  personality: PersonalitySettings;
}

export const DEFAULT_USER_PREFERENCES: UserPreferences = {
  memoryEnabled: true,
  retentionDays: 90,
  personality: { ...DEFAULT_PERSONALITY_SETTINGS }
};

export interface AuthUser {
  id: string;
  email: string | null;
  displayName: string;
  isGuest: boolean;
  createdAt: string;
}

export interface AuthResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
  preferences: UserPreferences;
}

export interface ConversationSession {
  id: string;
  userId: string;
  title: string;
  summary: string | null;
  useMemory: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export type ChatRole = 'user' | 'assistant' | 'system';

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: ChatRole;
  content: string;
  expression: MikaExpressionId | null;
  createdAt: string;
}

export interface StreamTokenEvent {
  type: 'token';
  delta: string;
}

export interface StreamExpressionEvent {
  type: 'expression';
  expression: MikaExpressionId;
}

export interface StreamMemoryProposalEvent {
  type: 'memory_proposal';
  item: MemoryItem;
}

export interface StreamDoneEvent {
  type: 'done';
  message: ChatMessage;
  session: ConversationSession;
  provider: string;
  model: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
  };
}

export interface StreamErrorEvent {
  type: 'error';
  code: string;
  message: string;
  retryable: boolean;
}

export type ChatStreamEvent =
  | StreamTokenEvent
  | StreamExpressionEvent
  | StreamMemoryProposalEvent
  | StreamDoneEvent
  | StreamErrorEvent;

export interface BackendHealthStatus {
  status: 'ok' | 'degraded';
  service: string;
  version: string;
  timestamp: string;
  aiProvider: {
    configured: boolean;
    provider: string;
    model: string;
    note: string;
  };
  ttsProvider?: {
    configured: boolean;
    provider: string;
    model: string;
    voice: string;
    note: string;
  };
  httpsEnforced: boolean;
}

export interface UsageSummary {
  dailyMessagesUsed: number;
  dailyMessageLimit: number;
  windowRequestsUsed: number;
  windowRequestLimit: number;
  resetsAt: string;
}
