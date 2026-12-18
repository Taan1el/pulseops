import { SCHEMA_SQL } from './schema.js'

export interface Migration {
  version: number
  sql: string
}

interface Connection {
  exec(sql: string): void
  queryOne<T>(sql: string): T | undefined
}

// Applied in order, once each. The applied version is kept in PRAGMA user_version. Version 1 is the
// original schema; every statement in it is IF NOT EXISTS, so a database created before versions
// existed (user_version 0) is adopted without touching its data.
export const MIGRATIONS: Migration[] = [{ version: 1, sql: SCHEMA_SQL }]

export function latestVersion(migrations: Migration[] = MIGRATIONS): number {
  return migrations.reduce((max, migration) => Math.max(max, migration.version), 0)
}

export function schemaVersion(db: Connection): number {
  return db.queryOne<{ user_version: number }>('PRAGMA user_version')?.user_version ?? 0
}

/** Brings the database up to date. Each migration and its version bump commit together or not at all. */
export function runMigrations(db: Connection, migrations: Migration[] = MIGRATIONS): number {
  const ordered = [...migrations].sort((a, b) => a.version - b.version)
  const versions = new Set<number>()
  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version < 1 || versions.has(migration.version)) {
      throw new Error(`Migration versions must be unique whole numbers from 1. Check version ${migration.version}.`)
    }
    versions.add(migration.version)
  }

  const current = schemaVersion(db)
  if (current > latestVersion(ordered)) {
    throw new Error(`The database is at schema version ${current}, newer than this release understands (${latestVersion(ordered)}). Update PulseOps before opening it.`)
  }

  for (const migration of ordered) {
    if (migration.version <= current) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(migration.sql)
      db.exec(`PRAGMA user_version = ${migration.version}`)
      db.exec('COMMIT')
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }
  return schemaVersion(db)
}
