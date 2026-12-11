import {
  COMPANION_MODES,
  MEMORY_CATEGORIES,
  type CompanionMode,
  type MemoryCategory,
  type PersonalitySettings
} from '../../../shared/src/contracts.js';

export class ValidationError extends Error {
  constructor(public readonly field: string, message: string) {
    super(message);
    this.name = 'ValidationError';
  }
}

export function sanitizeText(value: unknown, field: string, maxLen: number, minLen = 1): string {
  if (typeof value !== 'string') {
    throw new ValidationError(field, `${field} must be a string.`);
  }
  const cleaned = value.replace(/\u0000/g, '').trim();
  if (cleaned.length < minLen) {
    throw new ValidationError(field, `${field} must be at least ${minLen} character(s).`);
  }
  if (cleaned.length > maxLen) {
    throw new ValidationError(field, `${field} cannot exceed ${maxLen} characters.`);
  }
  return cleaned;
}

export function validateEmail(value: unknown): string {
  const email = sanitizeText(value, 'email', 160, 5).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ValidationError('email', 'Please enter a valid email address.');
  }
  return email;
}

export function validatePassword(value: unknown): string {
  if (typeof value !== 'string' || value.length < 8 || value.length > 128) {
    throw new ValidationError('password', 'Password must be between 8 and 128 characters.');
  }
  return value;
}

export function validateMemoryCategory(value: unknown): MemoryCategory {
  if (typeof value !== 'string' || !MEMORY_CATEGORIES.includes(value as MemoryCategory)) {
    throw new ValidationError('category', `category must be one of: ${MEMORY_CATEGORIES.join(', ')}`);
  }
  return value as MemoryCategory;
}

const VALID_COMPANION_MODES: readonly CompanionMode[] = COMPANION_MODES.map((m) => m.id);

export function validatePersonalityPatch(input: unknown): Partial<PersonalitySettings> {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('personality', 'personality must be an object.');
  }
  const src = input as Record<string, unknown>;
  const out: Partial<PersonalitySettings> = {};

  const clamp01 = (v: unknown, key: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      throw new ValidationError(key, `${key} must be a number between 0 and 1.`);
    }
    return Number(v.toFixed(2));
  };

  if (src.companionMode !== undefined) {
    if (
      typeof src.companionMode !== 'string' ||
      !VALID_COMPANION_MODES.includes(src.companionMode as CompanionMode)
    ) {
      throw new ValidationError(
        'companionMode',
        `companionMode must be one of: ${VALID_COMPANION_MODES.join(', ')}.`
      );
    }
    out.companionMode = src.companionMode as CompanionMode;
  }
  if (src.warmth !== undefined) out.warmth = clamp01(src.warmth, 'warmth');
  if (src.playfulness !== undefined) out.playfulness = clamp01(src.playfulness, 'playfulness');
  if (src.curiosity !== undefined) out.curiosity = clamp01(src.curiosity, 'curiosity');
  if (src.proactiveFollowUps !== undefined) {
    if (typeof src.proactiveFollowUps !== 'boolean') {
      throw new ValidationError('proactiveFollowUps', 'proactiveFollowUps must be a boolean.');
    }
    out.proactiveFollowUps = src.proactiveFollowUps;
  }
  if (src.verbosity !== undefined) {
    if (src.verbosity !== 'concise' && src.verbosity !== 'balanced' && src.verbosity !== 'detailed') {
      throw new ValidationError('verbosity', 'verbosity must be concise, balanced, or detailed.');
    }
    out.verbosity = src.verbosity;
  }

  return out;
}
