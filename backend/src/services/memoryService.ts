import type { MemoryCategory, MemoryItem, MemoryStatus } from '../../../shared/src/contracts.js';
import type { MikaDatabase } from '../db/database.js';
import { generateId } from '../security/crypto.js';
import { sanitizeText, validateMemoryCategory } from '../security/validation.js';

interface MemoryRow {
  id: string;
  user_id: string;
  category: MemoryCategory;
  content: string;
  source_session_id: string | null;
  is_sensitive: number;
  status: MemoryStatus;
  confidence: number;
  created_at: string;
  updated_at: string;
}

const SENSITIVE_PATTERNS: RegExp[] = [
  /\b(password|passcode|pin code|api key|secret key|credit card|ssn|social security|passport|aadhaar|pan card)\b/i,
  /\b(diagnosis|diagnosed|medication|prescription|depression|anxiety|therapy|hospital|pregnant|illness|medical condition)\b/i,
  /\b(bank account|salary|income|debt|loan|tax id)\b/i,
  /\b(home address|street address|phone number|my number is|\+\d{1,3}[\s-]?\d{6,})\b/i
];

export interface ExtractedMemoryCandidate {
  category: MemoryCategory;
  content: string;
  isSensitive: boolean;
  confidence: number;
}

export class MemoryService {
  constructor(private readonly db: MikaDatabase) {}

  private rowToItem(row: MemoryRow): MemoryItem {
    return {
      id: row.id,
      userId: row.user_id,
      category: row.category,
      content: row.content,
      sourceSessionId: row.source_session_id,
      isSensitive: row.is_sensitive === 1,
      status: row.status,
      confidence: row.confidence,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  detectSensitive(text: string): boolean {
    return SENSITIVE_PATTERNS.some((re) => re.test(text));
  }

  listMemories(userId: string, opts: { category?: MemoryCategory; includePending?: boolean } = {}): MemoryItem[] {
    const clauses = ['user_id = ?'];
    const params: (string | number)[] = [userId];

    if (opts.category) {
      clauses.push('category = ?');
      params.push(opts.category);
    }
    if (!opts.includePending) {
      clauses.push(`status = 'active'`);
    }

    const rows = this.db.all<MemoryRow>(
      `SELECT * FROM memories WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC`,
      params
    );
    return rows.map((r) => this.rowToItem(r));
  }

  createMemory(
    userId: string,
    input: {
      category: unknown;
      content: unknown;
      sourceSessionId?: string | null;
      consentGiven?: boolean;
      confidence?: number;
    }
  ): MemoryItem {
    const category = validateMemoryCategory(input.category);
    const content = sanitizeText(input.content, 'content', 600, 2);
    const isSensitive = this.detectSensitive(content);
    const status: MemoryStatus = isSensitive && !input.consentGiven ? 'pending_consent' : 'active';
    const now = new Date().toISOString();
    const id = generateId('mem');

    // Deduplicate identical normalized memory for this user
    const existing = this.db.get<MemoryRow>(
      `SELECT * FROM memories WHERE user_id = ? AND lower(content) = lower(?) LIMIT 1`,
      [userId, content]
    );
    if (existing) {
      this.db.run(`UPDATE memories SET updated_at = ?, category = ? WHERE id = ? AND user_id = ?`, [
        now,
        category,
        existing.id,
        userId
      ]);
      const refreshed = this.db.get<MemoryRow>('SELECT * FROM memories WHERE id = ? AND user_id = ?', [
        existing.id,
        userId
      ]);
      return this.rowToItem(refreshed ?? existing);
    }

    this.db.run(
      `INSERT INTO memories (id, user_id, category, content, source_session_id, is_sensitive, status, confidence, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        category,
        content,
        input.sourceSessionId ?? null,
        isSensitive ? 1 : 0,
        status,
        input.confidence ?? 0.9,
        now,
        now
      ]
    );

    const row = this.db.get<MemoryRow>('SELECT * FROM memories WHERE id = ? AND user_id = ?', [id, userId]);
    if (!row) throw new Error('Failed to load created memory.');
    return this.rowToItem(row);
  }

  updateMemory(
    userId: string,
    memoryId: string,
    patch: { content?: unknown; category?: unknown; approveConsent?: boolean }
  ): MemoryItem | null {
    const existing = this.db.get<MemoryRow>('SELECT * FROM memories WHERE id = ? AND user_id = ?', [
      memoryId,
      userId
    ]);
    if (!existing) return null;

    const category = patch.category !== undefined ? validateMemoryCategory(patch.category) : existing.category;
    const content = patch.content !== undefined ? sanitizeText(patch.content, 'content', 600, 2) : existing.content;
    const isSensitive = this.detectSensitive(content);
    let status: MemoryStatus = existing.status;
    if (patch.approveConsent === true) {
      status = 'active';
    } else if (isSensitive && existing.status !== 'active') {
      status = 'pending_consent';
    }

    const now = new Date().toISOString();
    this.db.run(
      `UPDATE memories SET category = ?, content = ?, is_sensitive = ?, status = ?, updated_at = ?
       WHERE id = ? AND user_id = ?`,
      [category, content, isSensitive ? 1 : 0, status, now, memoryId, userId]
    );

    const updated = this.db.get<MemoryRow>('SELECT * FROM memories WHERE id = ? AND user_id = ?', [
      memoryId,
      userId
    ]);
    return updated ? this.rowToItem(updated) : null;
  }

  deleteMemory(userId: string, memoryId: string): boolean {
    const existing = this.db.get<{ id: string }>('SELECT id FROM memories WHERE id = ? AND user_id = ?', [
      memoryId,
      userId
    ]);
    if (!existing) return false;
    this.db.run('DELETE FROM memories WHERE id = ? AND user_id = ?', [memoryId, userId]);
    return true;
  }

  clearAllMemories(userId: string): number {
    const countRow = this.db.get<{ cnt: number }>('SELECT COUNT(*) as cnt FROM memories WHERE user_id = ?', [userId]);
    this.db.run('DELETE FROM memories WHERE user_id = ?', [userId]);
    return countRow?.cnt ?? 0;
  }

  /**
   * Selective memory extractor: inspects a user's message for durable preferences,
   * ongoing projects, reminders, or explicit "remember that..." statements.
   * Never saves ordinary chatter; routes sensitive items to `pending_consent`.
   */
  extractSelectiveCandidates(userMessage: string): ExtractedMemoryCandidate[] {
    const trimmed = userMessage.trim();
    if (trimmed.length < 10 || trimmed.length > 800) return [];

    const candidates: ExtractedMemoryCandidate[] = [];

    // Explicit reminder / fact
    const rememberMatch = trimmed.match(/(?:please\s+)?remember\s+(?:that\s+)?(.{5,220})/i);
    if (rememberMatch) {
      const fact = rememberMatch[1].replace(/[.!?]+$/, '').trim();
      candidates.push({
        category: 'reminder_fact',
        content: fact,
        isSensitive: this.detectSensitive(fact),
        confidence: 0.95
      });
    }

    // Ongoing project
    const projectMatch = trimmed.match(/\b(?:i'm|i am|currently)\s+(?:building|working on|developing|making)\s+(.{4,180})/i);
    if (projectMatch) {
      const proj = projectMatch[1].replace(/[.!?]+$/, '').trim();
      candidates.push({
        category: 'ongoing_project',
        content: `Working on ${proj}`,
        isSensitive: this.detectSensitive(proj),
        confidence: 0.88
      });
    }

    // Preferences
    const prefMatch = trimmed.match(/\b(?:i\s+(?:really\s+)?(?:prefer|love|like|enjoy|hate|dislike)|my favorite\s+\w+\s+is)\s+(.{3,160})/i);
    if (prefMatch && candidates.length === 0) {
      const snippet = prefMatch[0].replace(/[.!?]+$/, '').trim();
      candidates.push({
        category: 'preference',
        content: snippet,
        isSensitive: this.detectSensitive(snippet),
        confidence: 0.82
      });
    }

    // Personal info (name, location, role, or sensitive personal disclosure)
    const personalMatch = trimmed.match(/\b(?:my name is|call me|i live in|i'm a|i work as|i was diagnosed with|my phone number is)\s+(.{2,140})/i);
    if (personalMatch) {
      const snippet = personalMatch[0].replace(/[.!?]+$/, '').trim();
      candidates.push({
        category: 'personal_info',
        content: snippet,
        isSensitive: this.detectSensitive(snippet),
        confidence: 0.9
      });
    }

    return candidates.slice(0, 2);
  }

  /**
   * Applies retention policy by deleting memories older than `retentionDays` (when > 0).
   */
  enforceRetention(userId: string, retentionDays: number): number {
    if (retentionDays <= 0) return 0;
    const cutoffIso = new Date(Date.now() - retentionDays * 86400 * 1000).toISOString();
    const row = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) as cnt FROM memories WHERE user_id = ? AND updated_at < ?`,
      [userId, cutoffIso]
    );
    const count = row?.cnt ?? 0;
    if (count > 0) {
      this.db.run(`DELETE FROM memories WHERE user_id = ? AND updated_at < ?`, [userId, cutoffIso]);
    }
    return count;
  }
}
