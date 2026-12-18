import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import { createLifecycle, createShutdown } from '../src/lifecycle.js'
import { makeApp } from './helpers.js'

describe('probes', () => {
  it('/livez answers without touching the database', async () => {
    const { app, db } = makeApp()
    db.close()
    const res = await request(app).get('/livez')
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'alive' })
    expect(res.headers['cache-control']).toBe('no-store')
  })

  it('/readyz is 200 while the database answers', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/readyz')
    db.close()
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ status: 'ready' })
  })

  it('/readyz is 503 when the database is gone', async () => {
    const { app, db } = makeApp()
    db.close()
    const res = await request(app).get('/readyz')
    expect(res.status).toBe(503)
    expect(res.body.status).toBe('database unavailable')
    expect(JSON.stringify(res.body)).not.toMatch(/sqlite|closed/i)
  })

  it('/readyz is 503 as soon as shutdown starts, while /livez stays 200', async () => {
    const lifecycle = createLifecycle()
    const { app, db } = makeApp({}, { lifecycle })
    expect((await request(app).get('/readyz')).status).toBe(200)
    lifecycle.shuttingDown = true
    const ready = await request(app).get('/readyz')
    const live = await request(app).get('/livez')
    db.close()
    expect(ready.status).toBe(503)
    expect(ready.body.status).toBe('shutting down')
    expect(live.status).toBe(200)
  })

  it('keeps the original /api/health route and fields', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/api/health')
    db.close()
    expect(Object.keys(res.body).sort()).toEqual(['database', 'status', 'timestamp', 'uptimeSeconds', 'version'])
  })
})

describe('graceful shutdown', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  // The real server calls back after its connections end, never synchronously.
  function setup(closeServer: (callback: (err?: Error) => void) => void = (callback) => queueMicrotask(() => callback())) {
    const order: string[] = []
    const lifecycle = createLifecycle()
    const server = {
      close: vi.fn((callback: (err?: Error) => void) => {
        order.push(`close(ready=${!lifecycle.shuttingDown ? 'yes' : 'no'})`)
        closeServer(callback)
      }),
      closeIdleConnections: vi.fn(() => order.push('idle')),
      closeAllConnections: vi.fn(() => order.push('all')),
    }
    const closeDatabase = vi.fn(() => order.push('db'))
    const exit = vi.fn((code: number) => order.push(`exit ${code}`))
    const logger = { info: vi.fn(), error: vi.fn() }
    const shutdown = createShutdown({ server, closeDatabase, lifecycle, logger, timeoutMs: 10_000, exit })
    return { shutdown, server, closeDatabase, exit, lifecycle, logger, order }
  }

  it('fails readiness, stops the server, drops idle connections, then closes the database and exits 0', async () => {
    const { shutdown, lifecycle, order, exit } = setup()
    shutdown('SIGTERM')
    expect(lifecycle.shuttingDown).toBe(true)
    await Promise.resolve()
    expect(order).toEqual(['close(ready=no)', 'idle', 'db', 'exit 0'])
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('runs once even if the signal arrives twice', () => {
    const { shutdown, server } = setup()
    shutdown('SIGTERM')
    shutdown('SIGINT')
    expect(server.close).toHaveBeenCalledTimes(1)
  })

  it('forces exit with code 1 when connections do not drain in time', () => {
    const { shutdown, server, exit, closeDatabase } = setup(() => undefined)
    shutdown('SIGTERM')
    vi.advanceTimersByTime(9_999)
    expect(exit).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(server.closeAllConnections).toHaveBeenCalled()
    expect(exit).toHaveBeenCalledWith(1)
    expect(closeDatabase).not.toHaveBeenCalled()
  })

  it('cancels the timeout once the server has closed', async () => {
    const { shutdown, exit } = setup()
    shutdown('SIGTERM')
    await Promise.resolve()
    vi.advanceTimersByTime(60_000)
    expect(exit).toHaveBeenCalledTimes(1)
  })

  it('exits 1 and still closes the database when the server reports an error', async () => {
    const { shutdown, exit, closeDatabase } = setup((callback) => queueMicrotask(() => callback(new Error('close failed'))))
    shutdown('SIGTERM')
    await Promise.resolve()
    expect(closeDatabase).toHaveBeenCalled()
    expect(exit).toHaveBeenCalledWith(1)
  })
})
