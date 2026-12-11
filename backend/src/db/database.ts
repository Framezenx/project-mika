import fs from 'node:fs';
import path from 'node:path';
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import { getSchemaPath } from '../config.js';

export type RowRecord = Record<string, SqlValue>;

/**
 * Persistent SQLite wrapper using sql.js (WASM SQLite — zero native C++ build tools required on Windows 11).
 * Atomically flushes changes to disk on every write so all users, sessions, conversations, and memories
 * survive server restarts cleanly.
 */
export class MikaDatabase {
  private db: SqlJsDatabase;
  private readonly filePath: string | null;

  private constructor(db: SqlJsDatabase, filePath: string | null) {
    this.db = db;
    this.filePath = filePath;
  }

  static async open(databasePath: string): Promise<MikaDatabase> {
    const SQL = await initSqlJs();
    const isMemory = databasePath === ':memory:';
    let db: SqlJsDatabase;

    if (!isMemory && fs.existsSync(databasePath)) {
      const buf = fs.readFileSync(databasePath);
      db = new SQL.Database(new Uint8Array(buf));
    } else {
      db = new SQL.Database();
    }

    const instance = new MikaDatabase(db, isMemory ? null : databasePath);
    instance.initSchema();
    instance.flush();
    return instance;
  }

  private initSchema(): void {
    const schemaSql = fs.readFileSync(getSchemaPath(), 'utf-8');
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.exec(schemaSql);
  }

  run(sql: string, params: SqlValue[] = []): void {
    this.db.run('PRAGMA foreign_keys = ON;');
    this.db.run(sql, params);
    this.flush();
  }

  get<T = RowRecord>(sql: string, params: SqlValue[] = []): T | null {
    const stmt = this.db.prepare(sql);
    try {
      stmt.bind(params);
      if (!stmt.step()) return null;
      return stmt.getAsObject() as unknown as T;
    } finally {
      stmt.free();
    }
  }

  all<T = RowRecord>(sql: string, params: SqlValue[] = []): T[] {
    const stmt = this.db.prepare(sql);
    const rows: T[] = [];
    try {
      stmt.bind(params);
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as unknown as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  }

  flush(): void {
    if (!this.filePath) return;
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const data = this.db.export();
    const tmpPath = `${this.filePath}.tmp`;
    fs.writeFileSync(tmpPath, Buffer.from(data));
    fs.renameSync(tmpPath, this.filePath);
  }

  close(): void {
    this.flush();
    this.db.close();
  }
}
