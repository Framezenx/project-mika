import type {
  AuthUser,
  ChatMessage,
  ChatStreamEvent,
  ConversationSession,
  MikaExpressionId,
  UsageSummary,
  UserPreferences
} from '../../../shared/src/contracts.js';
import type { BackendConfig } from '../config.js';
import type { MikaDatabase } from '../db/database.js';
import {
  buildMikaSystemPrompt,
  extractLeadingExpressionTag,
  inferContextualExpression
} from '../personality/mikaPersona.js';
import { ProviderError, type IAIProvider, type ProviderMessage } from '../providers/IAIProvider.js';
import { generateId } from '../security/crypto.js';
import { sanitizeText } from '../security/validation.js';
import type { MemoryService } from './memoryService.js';

interface SessionRow {
  id: string;
  user_id: string;
  title: string;
  summary: string | null;
  use_memory: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface MessageRow {
  id: string;
  session_id: string;
  user_id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  expression: MikaExpressionId | null;
  created_at: string;
}

export class ConversationService {
  constructor(
    private readonly db: MikaDatabase,
    private readonly config: BackendConfig,
    private readonly provider: IAIProvider,
    private readonly memoryService: MemoryService
  ) {}

  private rowToSession(row: SessionRow): ConversationSession {
    const count =
      typeof row.message_count === 'number'
        ? row.message_count
        : (this.db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM messages WHERE session_id = ?', [row.id])?.cnt ?? 0);
    return {
      id: row.id,
      userId: row.user_id,
      title: row.title,
      summary: row.summary,
      useMemory: row.use_memory === 1,
      messageCount: count,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  private rowToMessage(row: MessageRow): ChatMessage {
    return {
      id: row.id,
      sessionId: row.session_id,
      role: row.role,
      content: row.content,
      expression: row.expression,
      createdAt: row.created_at
    };
  }

  private getTodayKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  getDailyMessagesUsed(userId: string): number {
    const row = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM usage_logs WHERE user_id = ? AND day_key = ?`,
      [userId, this.getTodayKey()]
    );
    return row?.cnt ?? 0;
  }

  getUsageSummary(userId: string, windowUsed: number, windowLimit: number): UsageSummary {
    const tomorrow = new Date();
    tomorrow.setUTCHours(24, 0, 0, 0);
    return {
      dailyMessagesUsed: this.getDailyMessagesUsed(userId),
      dailyMessageLimit: this.config.dailyMessageLimitPerUser,
      windowRequestsUsed: windowUsed,
      windowRequestLimit: windowLimit,
      resetsAt: tomorrow.toISOString()
    };
  }

  createSession(userId: string, opts: { title?: unknown; useMemory?: boolean } = {}): ConversationSession {
    const title =
      opts.title !== undefined && String(opts.title).trim().length > 0
        ? sanitizeText(opts.title, 'title', 100, 1)
        : 'New Conversation';
    const useMemory = opts.useMemory !== false;
    const now = new Date().toISOString();
    const id = generateId('conv');

    this.db.run(
      `INSERT INTO conversation_sessions (id, user_id, title, summary, use_memory, created_at, updated_at)
       VALUES (?, ?, ?, NULL, ?, ?, ?)`,
      [id, userId, title, useMemory ? 1 : 0, now, now]
    );

    const row = this.db.get<SessionRow>('SELECT * FROM conversation_sessions WHERE id = ? AND user_id = ?', [
      id,
      userId
    ]);
    if (!row) throw new Error('Failed to create conversation session.');
    return this.rowToSession(row);
  }

  listSessions(userId: string): ConversationSession[] {
    const rows = this.db.all<SessionRow>(
      `SELECT cs.*, (SELECT COUNT(*) FROM messages m WHERE m.session_id = cs.id) as message_count
       FROM conversation_sessions cs
       WHERE cs.user_id = ?
       ORDER BY cs.updated_at DESC
       LIMIT 50`,
      [userId]
    );
    return rows.map((r) => this.rowToSession(r));
  }

  getSession(userId: string, sessionId: string): { session: ConversationSession; messages: ChatMessage[] } | null {
    const row = this.db.get<SessionRow>(
      `SELECT * FROM conversation_sessions WHERE id = ? AND user_id = ?`,
      [sessionId, userId]
    );
    if (!row) return null;

    const msgRows = this.db.all<MessageRow>(
      `SELECT * FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at ASC`,
      [sessionId, userId]
    );
    return {
      session: this.rowToSession(row),
      messages: msgRows.map((m) => this.rowToMessage(m))
    };
  }

  deleteSession(userId: string, sessionId: string): boolean {
    const existing = this.db.get<{ id: string }>(
      `SELECT id FROM conversation_sessions WHERE id = ? AND user_id = ?`,
      [sessionId, userId]
    );
    if (!existing) return false;
    this.db.run('DELETE FROM messages WHERE session_id = ? AND user_id = ?', [sessionId, userId]);
    this.db.run('DELETE FROM conversation_sessions WHERE id = ? AND user_id = ?', [sessionId, userId]);
    return true;
  }

  /**
   * Summarizes a conversation session using the active AI provider and updates the session summary.
   */
  async summarizeSession(userId: string, sessionId: string): Promise<ConversationSession | null> {
    const loaded = this.getSession(userId, sessionId);
    if (!loaded) return null;
    if (loaded.messages.length === 0) return loaded.session;

    const transcript = loaded.messages
      .slice(-24)
      .map((m) => `${m.role === 'user' ? 'User' : 'Mika'}: ${m.content}`)
      .join('\n');

    let summaryText: string;
    if (this.provider.isConfigured()) {
      summaryText = await this.provider.completeText(
        'Summarize this conversation between a user and Mika in 2-3 concise sentences capturing key topics, decisions, and context.',
        transcript
      );
    } else {
      throw new ProviderError(
        'AI_PROVIDER_UNCONFIGURED',
        'Cannot summarize with AI because no managed AI provider key is configured on the server.',
        503,
        false
      );
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE conversation_sessions SET summary = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [summaryText.slice(0, 800), now, sessionId, userId]
    );

    return this.getSession(userId, sessionId)?.session ?? null;
  }

  /**
   * Orchestrates a full streaming chat turn:
   * 1. Enforces daily usage quota & validates message length.
   * 2. Validates existing session (or defers new session creation until generation succeeds).
   * 3. Loads active memories (only when BOTH user.memoryEnabled AND session.useMemory are true).
   * 4. Streams real tokens from configured IAIProvider, stripping `[EXPR:...]` and emitting expression event.
   * 5. Persists user & assistant messages only after a valid non-empty reply completes (prevents orphaned messages on cancel/error).
   */
  async streamReply(params: {
    user: AuthUser;
    preferences: UserPreferences;
    sessionId?: string;
    useMemory?: boolean;
    messageText: unknown;
    signal?: AbortSignal;
    emit: (event: ChatStreamEvent) => void;
  }): Promise<void> {
    const { user, preferences, signal, emit } = params;
    const messageText = sanitizeText(params.messageText, 'message', this.config.maxMessageChars, 1);

    const usedToday = this.getDailyMessagesUsed(user.id);
    if (usedToday >= this.config.dailyMessageLimitPerUser) {
      throw new ProviderError(
        'DAILY_QUOTA_EXCEEDED',
        `Daily message limit (${this.config.dailyMessageLimitPerUser}) reached. Quota resets at 00:00 UTC.`,
        429,
        false
      );
    }

    if (!this.provider.isConfigured()) {
      throw new ProviderError(
        'AI_PROVIDER_UNCONFIGURED',
        this.provider.getStatusNote(),
        503,
        false
      );
    }

    // Validate existing session strictly belonging to this user (defer creating a new one until reply succeeds)
    let existingSession: ConversationSession | null = null;
    if (params.sessionId) {
      const found = this.getSession(user.id, params.sessionId);
      if (!found) {
        throw new ProviderError('SESSION_NOT_FOUND', 'Conversation session not found.', 404, false);
      }
      existingSession = found.session;
    }

    const effectiveUseMemory = existingSession ? existingSession.useMemory : (params.useMemory ?? true);

    // Enforce retention & gather active memories only if permitted
    this.memoryService.enforceRetention(user.id, preferences.retentionDays);
    const shouldUseMemory = preferences.memoryEnabled && effectiveUseMemory;
    const activeMemories = shouldUseMemory ? this.memoryService.listMemories(user.id, { includePending: false }) : [];

    // Build bounded multi-turn history window (prior saved turns + current pending user turn)
    const priorLimit = Math.max(0, this.config.maxContextMessages - 1);
    const recentRows =
      existingSession && priorLimit > 0
        ? this.db.all<MessageRow>(
            `SELECT * FROM messages WHERE session_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT ?`,
            [existingSession.id, user.id, priorLimit]
          )
        : [];
    recentRows.reverse();

    const providerMessages: ProviderMessage[] = [
      ...recentRows
        .filter((r) => r.role === 'user' || r.role === 'assistant')
        .map((r) => ({ role: r.role as 'user' | 'assistant', content: r.content })),
      { role: 'user', content: messageText }
    ];

    const systemPrompt = buildMikaSystemPrompt({
      userDisplayName: user.displayName,
      personality: preferences.personality,
      memories: activeMemories,
      sessionSummary: existingSession?.summary ?? null
    });

    const userTimestamp = new Date().toISOString();

    // Stream from provider with leading [EXPR:...] tag extraction
    let rawBuffer = '';
    let headerResolved = false;
    let detectedExpression: MikaExpressionId | null = null;
    let emittedText = '';

    const completion = await this.provider.streamChat({
      systemPrompt,
      messages: providerMessages,
      signal,
      onToken: (delta) => {
        if (!headerResolved) {
          rawBuffer += delta;
          const parsed = extractLeadingExpressionTag(rawBuffer);
          if (!parsed.tagComplete) return;
          headerResolved = true;
          if (parsed.expression) {
            detectedExpression = parsed.expression;
            emit({ type: 'expression', expression: detectedExpression });
          }
          if (parsed.cleanedText) {
            emittedText += parsed.cleanedText;
            emit({ type: 'token', delta: parsed.cleanedText });
          }
          return;
        }
        emittedText += delta;
        emit({ type: 'token', delta });
      }
    });

    // Flush any remaining buffered text if stream ended before bracket closed
    if (!headerResolved && rawBuffer) {
      const parsed = extractLeadingExpressionTag(rawBuffer);
      if (parsed.expression) {
        detectedExpression = parsed.expression;
      }
      emittedText += parsed.cleanedText;
      if (parsed.cleanedText) {
        emit({ type: 'token', delta: parsed.cleanedText });
      }
    }

    const finalText = emittedText.trim();
    if (!finalText) {
      throw new ProviderError(
        'PROVIDER_EMPTY_RESPONSE',
        'Managed AI provider returned an empty reply. Please try again.',
        502,
        true
      );
    }

    const finalExpression: MikaExpressionId = detectedExpression ?? inferContextualExpression(finalText);
    if (!detectedExpression) {
      emit({ type: 'expression', expression: finalExpression });
    }

    // Persist session + user message + assistant message only after valid generation completes
    const session =
      existingSession ??
      this.createSession(user.id, {
        title: messageText.length > 42 ? `${messageText.slice(0, 42)}…` : messageText,
        useMemory: effectiveUseMemory
      });

    const userMsgId = generateId('msg');
    this.db.run(
      `INSERT INTO messages (id, session_id, user_id, role, content, expression, created_at)
       VALUES (?, ?, ?, 'user', ?, NULL, ?)`,
      [userMsgId, session.id, user.id, messageText, userTimestamp]
    );

    const assistantTime = new Date(Math.max(Date.now(), Date.parse(userTimestamp) + 1)).toISOString();
    const assistantMsgId = generateId('msg');
    this.db.run(
      `INSERT INTO messages (id, session_id, user_id, role, content, expression, created_at)
       VALUES (?, ?, ?, 'assistant', ?, ?, ?)`,
      [assistantMsgId, session.id, user.id, finalText, finalExpression, assistantTime]
    );

    // Update session title if still default & bump updated_at
    const nextTitle =
      session.title === 'New Conversation'
        ? messageText.length > 42
          ? `${messageText.slice(0, 42)}…`
          : messageText
        : session.title;

    this.db.run(
      `UPDATE conversation_sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [nextTitle, assistantTime, session.id, user.id]
    );

    // Log usage for daily quota tracking
    this.db.run(
      `INSERT INTO usage_logs (id, user_id, day_key, provider, model, prompt_tokens, completion_tokens, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        generateId('usg'),
        user.id,
        this.getTodayKey(),
        completion.provider,
        completion.model,
        completion.usage?.promptTokens ?? 0,
        completion.usage?.completionTokens ?? 0,
        assistantTime
      ]
    );

    // Selective memory extraction (respects global memoryEnabled + session.useMemory + sensitive consent)
    if (shouldUseMemory) {
      const candidates = this.memoryService.extractSelectiveCandidates(messageText);
      for (const cand of candidates) {
        const saved = this.memoryService.createMemory(user.id, {
          category: cand.category,
          content: cand.content,
          sourceSessionId: session.id,
          consentGiven: !cand.isSensitive,
          confidence: cand.confidence
        });
        if (saved.status === 'pending_consent') {
          emit({ type: 'memory_proposal', item: saved });
        }
      }
    }

    const updatedSession = this.getSession(user.id, session.id)?.session ?? session;
    const savedAssistantMsg: ChatMessage = {
      id: assistantMsgId,
      sessionId: session.id,
      role: 'assistant',
      content: finalText,
      expression: finalExpression,
      createdAt: assistantTime
    };

    emit({
      type: 'done',
      message: savedAssistantMsg,
      session: updatedSession,
      provider: completion.provider,
      model: completion.model,
      usage: completion.usage
    });
  }
}
