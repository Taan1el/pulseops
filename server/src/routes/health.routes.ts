import { Router } from 'express'
import { Database } from '../db/database.js'
import type { Lifecycle } from '../lifecycle.js'
import { APP_VERSION } from '../utils/version.js'

function databaseAnswers(db: Database): boolean {
  try {
    return db.queryOne<{ ok: number }>('SELECT 1 as ok')?.ok === 1
  } catch {
    return false
  }
}

/** The original health route, with the same fields as before. */
export function createHealthRouter(db: Database): Router {
  const router = Router()

  router.get('/', (req, res) => {
    try {
      const isDbHealthy = db.queryOne<{ ok: number }>('SELECT 1 as ok')?.ok === 1
      res.status(isDbHealthy ? 200 : 503).json({
        status: isDbHealthy ? 'healthy' : 'unhealthy',
        timestamp: new Date().toISOString(),
        database: isDbHealthy ? 'connected' : 'disconnected',
        uptimeSeconds: process.uptime(),
        version: APP_VERSION,
      })
    } catch (err) {
      req.log.error({ err }, 'health check failed')
      res.status(503).json({
        status: 'unhealthy',
        timestamp: new Date().toISOString(),
        database: 'error',
      })
    }
  })

  return router
}

/**
 * /livez answers as long as the process runs and touches nothing else.
 * /readyz also pings the database and turns 503 as soon as shutdown starts.
 */
export function createProbeRouter(db: Database, lifecycle: Lifecycle): Router {
  const router = Router()

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  router.get('/livez', (_req, res) => {
    res.json({ status: 'alive' })
  })

  router.get('/readyz', (_req, res) => {
    if (lifecycle.shuttingDown) {
      res.status(503).json({ status: 'shutting down' })
      return
    }
    if (!databaseAnswers(db)) {
      res.status(503).json({ status: 'database unavailable' })
      return
    }
    res.json({ status: 'ready' })
  })

  return router
}
