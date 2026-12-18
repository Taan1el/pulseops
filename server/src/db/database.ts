import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { runMigrations } from './migrations.js'

export class Database {
  private db: DatabaseSync

  constructor(location: string = ':memory:') {
    if (location !== ':memory:') {
      mkdirSync(dirname(location), { recursive: true })
    }
    this.db = new DatabaseSync(location)
    try {
      this.configure()
      runMigrations(this)
    } catch (err) {
      // Do not leave the file open when it cannot be used.
      this.db.close()
      throw err
    }
  }

  // These settings belong to the connection, not the file, so they are applied on every open.
  private configure() {
    // busy_timeout first, so the journal mode change below waits for a lock instead of failing.
    this.db.exec('PRAGMA busy_timeout = 5000')
    // An in-memory database has no file to journal; SQLite answers "memory" and ignores the request.
    this.db.exec('PRAGMA journal_mode = WAL')
    this.db.exec('PRAGMA synchronous = NORMAL')
    this.db.exec('PRAGMA foreign_keys = ON')
  }

  queryAll<T>(sql: string, params: (string | number | null)[] = []): T[] {
    const stmt = this.db.prepare(sql)
    return stmt.all(...params) as unknown as T[]
  }

  queryOne<T>(sql: string, params: (string | number | null)[] = []): T | undefined {
    const stmt = this.db.prepare(sql)
    const result = stmt.get(...params)
    return result ? (result as unknown as T) : undefined
  }

  execute(sql: string, params: (string | number | null)[] = []): { changes: number; lastInsertRowid: number | bigint } {
    const stmt = this.db.prepare(sql)
    const result = stmt.run(...params)
    return {
      changes: Number(result.changes),
      lastInsertRowid: result.lastInsertRowid,
    }
  }

  exec(sql: string): void {
    this.db.exec(sql)
  }

  close(): void {
    this.db.close()
  }
}

let defaultDbInstance: Database | null = null

export function getDatabase(location?: string): Database {
  if (!defaultDbInstance) {
    const dbPath = location ?? process.env.DATABASE_PATH ?? './data/pulseops.db'
    defaultDbInstance = new Database(dbPath)
  }
  return defaultDbInstance
}

export function createTestDatabase(): Database {
  return new Database(':memory:')
}
