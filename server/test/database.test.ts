import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import { Database } from '../src/db/database.js'
import { MIGRATIONS, latestVersion, runMigrations, schemaVersion } from '../src/db/migrations.js'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
const tempFile = () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'pulseops-db-'))
  dirs.push(dir)
  return path.join(dir, 'test.db')
}

describe('connection settings', () => {
  it('turns on WAL, normal sync, a busy timeout and foreign keys for a file database', () => {
    const db = new Database(tempFile())
    const pragma = (name: string) => Object.values(db.queryOne<Record<string, unknown>>(`PRAGMA ${name}`)!)[0]
    expect(pragma('journal_mode')).toBe('wal')
    expect(pragma('synchronous')).toBe(1)
    expect(pragma('busy_timeout')).toBe(5000)
    expect(pragma('foreign_keys')).toBe(1)
    db.close()
  })

  it('applies them again on every new connection', () => {
    const file = tempFile()
    new Database(file).close()
    const db = new Database(file)
    expect(Object.values(db.queryOne<Record<string, unknown>>('PRAGMA busy_timeout')!)[0]).toBe(5000)
    expect(Object.values(db.queryOne<Record<string, unknown>>('PRAGMA foreign_keys')!)[0]).toBe(1)
    db.close()
  })

  it('refuses an orphan row because foreign keys are enforced', () => {
    const db = new Database()
    expect(() =>
      db.execute("INSERT INTO incidents (title, status, severity, service_id, summary, created_at) VALUES ('t', 'investigating', 'p1', 999, 's', 'now')"),
    ).toThrow(/FOREIGN KEY/)
    db.close()
  })
})

describe('schema versions', () => {
  it('stamps a new database with the latest version', () => {
    const db = new Database(tempFile())
    expect(schemaVersion(db)).toBe(latestVersion())
    db.close()
  })

  it('adopts a database created before versions existed and keeps its rows', () => {
    const file = tempFile()
    // The v1.1.0 layout: the same tables, user_version never set.
    const old = new DatabaseSync(file)
    old.exec(MIGRATIONS[0].sql)
    old.exec("INSERT INTO services (name, slug, description, updated_at) VALUES ('Legacy API', 'legacy-api', 'Old row', '2026-01-01T00:00:00Z')")
    expect(Object.values(old.prepare('PRAGMA user_version').get() as object)[0]).toBe(0)
    old.close()

    const db = new Database(file)
    expect(schemaVersion(db)).toBe(latestVersion())
    expect(db.queryOne<{ name: string }>("SELECT name FROM services WHERE slug = 'legacy-api'")?.name).toBe('Legacy API')
    db.close()
  })

  it('applies pending migrations once and in order', () => {
    const db = new Database()
    const ran: number[] = []
    const record = (version: number) => ({ version, sql: `CREATE TABLE IF NOT EXISTS m${version} (id INTEGER); INSERT INTO m${version} VALUES (${version})` })
    const migrations = [record(3), ...MIGRATIONS, record(2)]
    const originalExec = db.exec.bind(db)
    db.exec = (sql: string) => {
      const match = /CREATE TABLE IF NOT EXISTS m(\d)/.exec(sql)
      if (match) ran.push(Number(match[1]))
      originalExec(sql)
    }
    expect(runMigrations(db, migrations)).toBe(3)
    expect(runMigrations(db, migrations)).toBe(3)
    expect(ran).toEqual([2, 3])
    db.close()
  })

  it('rolls a failed migration back completely and keeps the old version', () => {
    const db = new Database()
    const broken = { version: 2, sql: 'CREATE TABLE half_done (id INTEGER); SELECT * FROM table_that_does_not_exist' }
    expect(() => runMigrations(db, [...MIGRATIONS, broken])).toThrow()
    expect(schemaVersion(db)).toBe(1)
    expect(db.queryOne("SELECT name FROM sqlite_master WHERE name = 'half_done'")).toBeUndefined()
    db.close()
  })

  it('refuses a database from a newer release instead of guessing', () => {
    const file = tempFile()
    const future = new DatabaseSync(file)
    future.exec('PRAGMA user_version = 99')
    future.close()
    expect(() => new Database(file)).toThrow(/newer than this release/)
  })

  it('rejects duplicate or invalid migration versions', () => {
    const db = new Database()
    expect(() => runMigrations(db, [MIGRATIONS[0], MIGRATIONS[0]])).toThrow(/unique/)
    expect(() => runMigrations(db, [{ version: 0, sql: '' }])).toThrow(/unique/)
    db.close()
  })
})
