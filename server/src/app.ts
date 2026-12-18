import { existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import { pinoHttp } from 'pino-http'
import type { Logger } from 'pino'
import { Database } from './db/database.js'
import { loadConfig, type Config } from './config.js'
import { createLifecycle, type Lifecycle } from './lifecycle.js'
import { createLogger } from './logger.js'
import { createServiceRouter } from './routes/service.routes.js'
import { createIncidentRouter } from './routes/incident.routes.js'
import { createMetricsRouter } from './routes/metrics.routes.js'
import { createHealthRouter, createProbeRouter } from './routes/health.routes.js'
import { jsonBody } from './middleware/body.js'
import { errorHandler, notFoundHandler } from './middleware/error.middleware.js'
import { createRateLimiter, isWrite } from './middleware/rate-limit.js'
import { noStore, securityHeaders } from './middleware/security.js'

// Where the built client lives relative to this compiled file. tsc mirrors
// the workspace layout under server/dist (server/tsconfig.json's "include"
// covers both src/ and the sibling shared/ folder), so this file compiles
// to server/dist/server/src/app.js, not server/dist/app.js. From there it
// is four levels up to the repo root, matching the layout both locally and
// in the Docker image (see Dockerfile and server/package.json's "start").
const DEFAULT_CLIENT_DIST_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../client/dist',
)

export interface AppOptions {
  config?: Config
  logger?: Logger
  lifecycle?: Lifecycle
}

// A caller may supply its own request id; only a short, plain one is kept so it is safe to log and echo.
const REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/

export function createApp(
  db: Database,
  clientDistPath: string = DEFAULT_CLIENT_DIST_PATH,
  options: AppOptions = {},
) {
  const config = options.config ?? loadConfig()
  const logger = options.logger ?? createLogger(config.logLevel)
  const lifecycle = options.lifecycle ?? createLifecycle()

  const app = express()

  app.disable('x-powered-by')
  // Only a hop count is accepted, never "true", so a client cannot choose its own address.
  if (config.trustProxy !== false) app.set('trust proxy', config.trustProxy)

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id']
        const id = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : randomUUID()
        res.setHeader('X-Request-Id', id)
        return id
      },
      autoLogging: { ignore: (req) => req.url === '/livez' || req.url === '/readyz' },
      customLogLevel: (_req, res, err) => (err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info'),
      serializers: {
        // No headers here on purpose: they carry cookies and credentials.
        req: (req) => ({ id: req.id, method: req.method, url: String(req.url).slice(0, 200) }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  )

  app.use(securityHeaders())

  // CORS stays off. The dashboard calls the API from its own origin (the Vite dev server proxies it).
  // Another origin can be allowed by listing it in CORS_ORIGINS; nothing else is ever reflected.
  if (config.corsOrigins.length > 0) {
    app.use(
      '/api',
      cors({
        origin: (origin, callback) => callback(null, origin !== undefined && config.corsOrigins.includes(origin)),
        exposedHeaders: ['ETag', 'Retry-After', 'X-Request-Id'],
      }),
    )
  }

  // Probes sit outside /api so they skip rate limits and need nothing but the process and the database.
  app.use(createProbeRouter(db, lifecycle))

  app.use(
    '/api',
    noStore,
    createRateLimiter({
      windowMs: config.rateLimitWindowMs,
      max: config.rateLimitMax,
      applies: (_method, requestPath) => requestPath !== '/health',
    }),
    createRateLimiter({
      windowMs: config.rateLimitWindowMs,
      max: config.rateLimitWriteMax,
      applies: (method) => isWrite(method),
    }),
    ...jsonBody(),
  )

  // Mount API endpoints
  app.use('/api/health', createHealthRouter(db))
  app.use('/api/services', createServiceRouter(db))
  app.use('/api/incidents', createIncidentRouter(db))
  app.use('/api/metrics', createMetricsRouter(db))

  // Serve the built client when it is present, so the production Docker
  // image can run the API and the dashboard from one container. Local
  // development instead runs the Vite dev server separately and proxies
  // /api requests here, so client/dist usually will not exist yet.
  if (existsSync(clientDistPath)) {
    app.use(express.static(clientDistPath))
    // SPA fallback: any other GET request gets index.html so client-side
    // navigation and page refreshes both work. Routes under /api never
    // reach here, so an unknown API endpoint still gets a JSON 404 below.
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDistPath, 'index.html'))
    })
  }

  // 404 & Error handlers
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}
