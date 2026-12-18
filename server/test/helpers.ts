import { Writable } from 'node:stream'
import { createApp, type AppOptions } from '../src/app.js'
import { loadConfig, type Config } from '../src/config.js'
import { createTestDatabase } from '../src/db/database.js'
import { createLogger } from '../src/logger.js'
import { seedDatabase } from '../src/db/seed.js'

/** A logger that keeps what it writes, so a test can read the log lines. */
export function captureLogger(level = 'info') {
  const lines: string[] = []
  const stream = new Writable({
    write(chunk, _encoding, done) {
      lines.push(...String(chunk).split('\n').filter(Boolean))
      done()
    },
  })
  return { logger: createLogger(level, stream), lines, entries: () => lines.map((line) => JSON.parse(line) as Record<string, unknown>) }
}

export function makeApp(overrides: Partial<Config> = {}, options: AppOptions = {}, clientDist?: string) {
  const db = createTestDatabase()
  seedDatabase(db)
  const config = { ...loadConfig({}), ...overrides }
  const app = createApp(db, clientDist, { config, ...options })
  return { app, db, config }
}
