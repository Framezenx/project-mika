import {
  DEFAULT_PERSONALITY_SETTINGS,
  DEFAULT_USER_PREFERENCES,
  type AuthResponse,
  type AuthUser,
  type PersonalitySettings,
  type UserPreferences
} from '../../../shared/src/contracts.js';
import type { BackendConfig } from '../config.js';
import type { MikaDatabase } from '../db/database.js';
import {
  generateId,
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  verifyPassword
} from '../security/crypto.js';
import {
  sanitizeText,
  validateEmail,
  validatePassword,
  validatePersonalityPatch,
  ValidationError
} from '../security/validation.js';

interface UserRow {
  id: string;
  email: string | null;
  password_hash: string | null;
  display_name: string;
  is_guest: number;
  memory_enabled: number;
  retention_days: number;
  personality_json: string;
  created_at: string;
  updated_at: string;
}

export class AuthError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly httpStatus = 401
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export class AuthService {
  constructor(
    private readonly db: MikaDatabase,
    private readonly config: BackendConfig
  ) {}

  private rowToUserAndPrefs(row: UserRow): { user: AuthUser; preferences: UserPreferences } {
    let parsedPersonality: Partial<PersonalitySettings> = {};
    try {
      parsedPersonality = JSON.parse(row.personality_json) as Partial<PersonalitySettings>;
    } catch {
      parsedPersonality = {};
    }

    return {
      user: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        isGuest: row.is_guest === 1,
        createdAt: row.created_at
      },
      preferences: {
        memoryEnabled: row.memory_enabled === 1,
        retentionDays: row.retention_days,
        personality: {
          ...DEFAULT_PERSONALITY_SETTINGS,
          ...parsedPersonality
        }
      }
    };
  }

  private issueSession(userRow: UserRow): AuthResponse {
    const token = generateSessionToken();
    const tokenHash = hashSessionToken(token, this.config.sessionSecret);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.sessionTtlHours * 3600 * 1000).toISOString();

    this.db.run(
      `INSERT INTO sessions (id, user_id, token_hash, expires_at, revoked_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?)`,
      [generateId('ses'), userRow.id, tokenHash, expiresAt, now.toISOString()]
    );

    const { user, preferences } = this.rowToUserAndPrefs(userRow);
    return { token, expiresAt, user, preferences };
  }

  register(input: { email: unknown; password: unknown; displayName?: unknown }): AuthResponse {
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);
    const displayName =
      input.displayName !== undefined && String(input.displayName).trim().length > 0
        ? sanitizeText(input.displayName, 'displayName', 60, 1)
        : email.split('@')[0].slice(0, 40);

    const existing = this.db.get<{ id: string }>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      throw new AuthError('EMAIL_ALREADY_REGISTERED', 'An account with this email already exists.', 409);
    }

    const now = new Date().toISOString();
    const id = generateId('usr');
    const passwordHash = hashPassword(password);

    this.db.run(
      `INSERT INTO users (id, email, password_hash, display_name, is_guest, memory_enabled, retention_days, personality_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      [
        id,
        email,
        passwordHash,
        displayName,
        DEFAULT_USER_PREFERENCES.memoryEnabled ? 1 : 0,
        DEFAULT_USER_PREFERENCES.retentionDays,
        JSON.stringify(DEFAULT_USER_PREFERENCES.personality),
        now,
        now
      ]
    );

    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!row) throw new Error('Failed to load newly created user.');
    return this.issueSession(row);
  }

  login(input: { email: unknown; password: unknown }): AuthResponse {
    const email = validateEmail(input.email);
    const password = validatePassword(input.password);

    const row = this.db.get<UserRow>('SELECT * FROM users WHERE email = ?', [email]);
    if (!row || !row.password_hash || !verifyPassword(password, row.password_hash)) {
      throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
    }

    return this.issueSession(row);
  }

  /**
   * Creates an isolated managed guest account so beginners can talk to Mika immediately
   * with zero API key setup, while still enforcing strict per-user isolation and rate limits.
   */
  createGuestSession(displayNameRaw?: unknown): AuthResponse {
    const displayName =
      displayNameRaw !== undefined && String(displayNameRaw).trim().length > 0
        ? sanitizeText(displayNameRaw, 'displayName', 60, 1)
        : 'Friend';
    const now = new Date().toISOString();
    const id = generateId('gst');

    this.db.run(
      `INSERT INTO users (id, email, password_hash, display_name, is_guest, memory_enabled, retention_days, personality_json, created_at, updated_at)
       VALUES (?, NULL, NULL, ?, 1, ?, ?, ?, ?, ?)`,
      [
        id,
        displayName,
        DEFAULT_USER_PREFERENCES.memoryEnabled ? 1 : 0,
        DEFAULT_USER_PREFERENCES.retentionDays,
        JSON.stringify(DEFAULT_USER_PREFERENCES.personality),
        now,
        now
      ]
    );

    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    if (!row) throw new Error('Failed to load guest user.');
    return this.issueSession(row);
  }

  verifySessionToken(token: string): { user: AuthUser; preferences: UserPreferences } | null {
    if (!token || token.length < 16) return null;
    const tokenHash = hashSessionToken(token, this.config.sessionSecret);
    const session = this.db.get<{ user_id: string; expires_at: string; revoked_at: string | null }>(
      `SELECT user_id, expires_at, revoked_at FROM sessions WHERE token_hash = ?`,
      [tokenHash]
    );
    if (!session || session.revoked_at) return null;
    if (Date.parse(session.expires_at) <= Date.now()) return null;

    const userRow = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [session.user_id]);
    if (!userRow) return null;
    return this.rowToUserAndPrefs(userRow);
  }

  logout(token: string): void {
    const tokenHash = hashSessionToken(token, this.config.sessionSecret);
    this.db.run(`UPDATE sessions SET revoked_at = ? WHERE token_hash = ?`, [
      new Date().toISOString(),
      tokenHash
    ]);
  }

  getUserPreferences(userId: string): UserPreferences {
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
    if (!row) throw new AuthError('USER_NOT_FOUND', 'User not found.', 404);
    return this.rowToUserAndPrefs(row).preferences;
  }

  updatePreferences(
    userId: string,
    patch: { memoryEnabled?: unknown; retentionDays?: unknown; personality?: unknown; displayName?: unknown }
  ): { user: AuthUser; preferences: UserPreferences } {
    const row = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
    if (!row) throw new AuthError('USER_NOT_FOUND', 'User not found.', 404);

    const current = this.rowToUserAndPrefs(row);
    let memoryEnabled = current.preferences.memoryEnabled;
    let retentionDays = current.preferences.retentionDays;
    let personality = { ...current.preferences.personality };
    let displayName = current.user.displayName;

    if (patch.memoryEnabled !== undefined) {
      if (typeof patch.memoryEnabled !== 'boolean') {
        throw new ValidationError('memoryEnabled', 'memoryEnabled must be a boolean.');
      }
      memoryEnabled = patch.memoryEnabled;
    }

    if (patch.retentionDays !== undefined) {
      if (
        typeof patch.retentionDays !== 'number' ||
        !Number.isInteger(patch.retentionDays) ||
        patch.retentionDays < 0 ||
        patch.retentionDays > 3650
      ) {
        throw new ValidationError('retentionDays', 'retentionDays must be an integer between 0 and 3650.');
      }
      retentionDays = patch.retentionDays;
    }

    if (patch.personality !== undefined) {
      personality = { ...personality, ...validatePersonalityPatch(patch.personality) };
    }

    if (patch.displayName !== undefined) {
      displayName = sanitizeText(patch.displayName, 'displayName', 60, 1);
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE users
       SET display_name = ?, memory_enabled = ?, retention_days = ?, personality_json = ?, updated_at = ?
       WHERE id = ?`,
      [displayName, memoryEnabled ? 1 : 0, retentionDays, JSON.stringify(personality), now, userId]
    );

    const updated = this.db.get<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
    if (!updated) throw new Error('User disappeared after update.');
    return this.rowToUserAndPrefs(updated);
  }

  deleteAccount(userId: string): void {
    // ON DELETE CASCADE cleans up sessions, conversation_sessions, messages, memories, and usage_logs
    this.db.run('DELETE FROM sessions WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM messages WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM memories WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM conversation_sessions WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM usage_logs WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM users WHERE id = ?', [userId]);
  }
}
