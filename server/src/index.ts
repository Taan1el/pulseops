import { createApp } from './app.js'
import { loadConfig } from './config.js'
import { getDatabase } from './db/database.js'
import { seedDatabase } from './db/seed.js'
import { createLifecycle, createShutdown } from './lifecycle.js'
import { createLogger } from './logger.js'
import { APP_VERSION } from './utils/version.js'

let config
try {
  config = loadConfig()
} catch (err) {
  // The logger needs the config, so a bad value is reported as one plain JSON line.
  process.stdout.write(`${JSON.stringify({ level: 'fatal', msg: 'invalid configuration', error: (err as Error).message })}\n`)
  process.exit(1)
}

const logger = createLogger(config.logLevel)
const lifecycle = createLifecycle()

const db = getDatabase(config.databasePath)
seedDatabase(db)

const app = createApp(db, undefined, { config, logger, lifecycle })

const server = app.listen(config.port, () => {
  logger.info({ port: config.port, version: APP_VERSION, trustProxy: config.trustProxy, cors: config.corsOrigins.length > 0 }, 'server started')
})

// Keep-alive connections would otherwise hold the server open after close().
const shutdown = createShutdown({
  server,
  closeDatabase: () => db.close(),
  lifecycle,
  logger,
  timeoutMs: config.shutdownTimeoutMs,
  exit: (code) => process.exit(code),
})

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
