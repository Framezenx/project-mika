import {
  DEFAULT_USER_PREFERENCES,
  DEFAULT_VOICE_SETTINGS,
  type AuthUser,
  type ChatMessage,
  type ConversationSession,
  type UserPreferences,
  type VoiceSettings
} from '../../../shared/src/contracts';

const KEYS = {
  TOKEN: 'mika.session.token.v3',
  USER: 'mika.session.user.v3',
  PREFS: 'mika.user.preferences.v3',
  VOICE: 'mika.voice.settings.v3',
  SESSIONS: 'mika.cache.sessions.v3',
  MESSAGES_PREFIX: 'mika.cache.messages.v3.'
} as const;

/**
 * Local client cache for offline resilience and user preferences.
 * SECURITY NOTE: Never stores any AI provider API keys or provider credentials.
 */
export class OfflineCache {
  private readJson<T>(key: string, fallback: T): T {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }

  private writeJson(key: string, value: unknown): void {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage quota full or disabled
    }
  }

  getToken(): string | null {
    try {
      return window.localStorage.getItem(KEYS.TOKEN);
    } catch {
      return null;
    }
  }

  setToken(token: string | null): void {
    try {
      if (token) window.localStorage.setItem(KEYS.TOKEN, token);
      else window.localStorage.removeItem(KEYS.TOKEN);
    } catch {
      // Ignore
    }
  }

  getUser(): AuthUser | null {
    return this.readJson<AuthUser | null>(KEYS.USER, null);
  }

  setUser(user: AuthUser | null): void {
    if (user) this.writeJson(KEYS.USER, user);
    else {
      try {
        window.localStorage.removeItem(KEYS.USER);
      } catch {
        // Ignore
      }
    }
  }

  getPreferences(): UserPreferences {
    const stored = this.readJson<Partial<UserPreferences>>(KEYS.PREFS, {});
    return {
      ...DEFAULT_USER_PREFERENCES,
      ...stored,
      personality: {
        ...DEFAULT_USER_PREFERENCES.personality,
        ...(stored.personality ?? {})
      }
    };
  }

  setPreferences(prefs: UserPreferences): void {
    this.writeJson(KEYS.PREFS, prefs);
  }

  getVoiceSettings(): VoiceSettings {
    const stored = this.readJson<Partial<VoiceSettings>>(KEYS.VOICE, {});
    return { ...DEFAULT_VOICE_SETTINGS, ...stored };
  }

  setVoiceSettings(settings: VoiceSettings): void {
    this.writeJson(KEYS.VOICE, settings);
  }

  getCachedSessions(): ConversationSession[] {
    return this.readJson<ConversationSession[]>(KEYS.SESSIONS, []);
  }

  setCachedSessions(sessions: ConversationSession[]): void {
    this.writeJson(KEYS.SESSIONS, sessions.slice(0, 30));
  }

  getCachedMessages(sessionId: string): ChatMessage[] {
    return this.readJson<ChatMessage[]>(`${KEYS.MESSAGES_PREFIX}${sessionId}`, []);
  }

  setCachedMessages(sessionId: string, messages: ChatMessage[]): void {
    this.writeJson(`${KEYS.MESSAGES_PREFIX}${sessionId}`, messages.slice(-80));
  }

  clearAllUserData(): void {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < window.localStorage.length; i++) {
        const k = window.localStorage.key(i);
        if (k && k.startsWith('mika.')) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) window.localStorage.removeItem(k);
    } catch {
      // Ignore
    }
  }
}
