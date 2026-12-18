import express from 'express'
import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { createRateLimiter } from '../src/middleware/rate-limit.js'
import { errorHandler } from '../src/middleware/error.middleware.js'
import { pinoHttp } from 'pino-http'
import { captureLogger, makeApp } from './helpers.js'

describe('rate limiter', () => {
  function limited(now: () => number) {
    const app = express()
    app.use(pinoHttp({ logger: captureLogger().logger }))
    app.use(createRateLimiter({ windowMs: 10_000, max: 2, now }))
    app.get('/', (_req, res) => res.json({ ok: true }))
    app.use(errorHandler)
    return app
  }

  it('answers 429 with Retry-After once the window is used up, then recovers', async () => {
    let time = 1_000_000
    const app = limited(() => time)
    expect((await request(app).get('/')).status).toBe(200)
    expect((await request(app).get('/')).status).toBe(200)
    const blocked = await request(app).get('/')
    expect(blocked.status).toBe(429)
    expect(blocked.headers['retry-after']).toBe('10')
    expect(blocked.headers['content-type']).toMatch(/problem\+json/)
    expect(blocked.body).toMatchObject({ title: 'Too Many Requests', status: 429, success: false })
    time += 4_000
    expect((await request(app).get('/')).headers['retry-after']).toBe('6')
    time += 6_000
    expect((await request(app).get('/')).status).toBe(200)
  })

  it('reports the remaining budget in headers', async () => {
    const app = limited(() => 5)
    const res = await request(app).get('/')
    expect(res.headers['ratelimit-limit']).toBe('2')
    expect(res.headers['ratelimit-remaining']).toBe('1')
  })
})

describe('API rate limits', () => {
  it('limits writes on their own, tighter budget and leaves reads alone', async () => {
    const { app, db } = makeApp({ rateLimitMax: 100, rateLimitWriteMax: 2 })
    const body = { name: 'Svc', description: 'D' }
    const statuses: number[] = []
    for (let i = 0; i < 4; i += 1) statuses.push((await request(app).post('/api/services').send({ ...body, name: `Svc ${i}` })).status)
    const read = await request(app).get('/api/services')
    db.close()
    expect(statuses).toEqual([201, 201, 429, 429])
    expect(read.status).toBe(200)
  })

  it('limits reads too, but never the health route or the probes', async () => {
    const { app, db } = makeApp({ rateLimitMax: 2 })
    await request(app).get('/api/metrics')
    await request(app).get('/api/metrics')
    const blocked = await request(app).get('/api/metrics')
    const health = await request(app).get('/api/health')
    const live = await request(app).get('/livez')
    const ready = await request(app).get('/readyz')
    db.close()
    expect(blocked.status).toBe(429)
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/)
    expect([health.status, live.status, ready.status]).toEqual([200, 200, 200])
  })
})

describe('trust proxy', () => {
  async function secondClientStatus(trustProxy: number | false) {
    const { app, db } = makeApp({ trustProxy, rateLimitMax: 1 })
    await request(app).get('/api/metrics').set('X-Forwarded-For', '203.0.113.1')
    const second = await request(app).get('/api/metrics').set('X-Forwarded-For', '203.0.113.2')
    db.close()
    return second.status
  }

  it('ignores X-Forwarded-For by default, so a caller cannot pick its own address', async () => {
    expect(await secondClientStatus(false)).toBe(429)
  })

  it('reads it when told how many proxies sit in front', async () => {
    expect(await secondClientStatus(1)).toBe(200)
  })
})

describe('CORS', () => {
  it('is off by default', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/api/services').set('Origin', 'https://evil.test')
    const preflight = await request(app).options('/api/services').set('Origin', 'https://evil.test').set('Access-Control-Request-Method', 'POST')
    db.close()
    expect(res.headers['access-control-allow-origin']).toBeUndefined()
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('allows only the exact origins that are listed, and never null', async () => {
    const { app, db } = makeApp({ corsOrigins: ['https://status.example.com'] })
    const allowed = await request(app).get('/api/services').set('Origin', 'https://status.example.com')
    const other = await request(app).get('/api/services').set('Origin', 'https://evil.test')
    const nullOrigin = await request(app).get('/api/services').set('Origin', 'null')
    const lookalike = await request(app).get('/api/services').set('Origin', 'https://status.example.com.evil.test')
    db.close()
    expect(allowed.headers['access-control-allow-origin']).toBe('https://status.example.com')
    expect(other.headers['access-control-allow-origin']).toBeUndefined()
    expect(nullOrigin.headers['access-control-allow-origin']).toBeUndefined()
    expect(lookalike.headers['access-control-allow-origin']).toBeUndefined()
  })
})
