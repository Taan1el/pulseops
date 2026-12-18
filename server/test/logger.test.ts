import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { captureLogger, makeApp } from './helpers.js'

describe('logger redaction', () => {
  it('replaces credentials before they reach the output', () => {
    const { logger, lines } = captureLogger()
    logger.info(
      {
        req: { headers: { authorization: 'Bearer abc', cookie: 'sid=1', 'x-api-key': 'k' } },
        res: { headers: { 'set-cookie': ['sid=2'] } },
        user: { password: 'pw', token: 't', secret: 's', apiKey: 'a', connectionString: 'postgres://u:p@h/db' },
      },
      'example',
    )
    const text = lines.join('')
    for (const secret of ['Bearer abc', 'sid=1', 'sid=2', '"pw"', 'postgres://u:p@h/db']) expect(text).not.toContain(secret)
    expect(text).toContain('[redacted]')
  })
})

describe('request logging', () => {
  it('writes one JSON line per request with the request id, and never the headers', async () => {
    const { logger, entries } = captureLogger()
    const { app, db } = makeApp({}, { logger })
    const res = await request(app).get('/api/services').set('Authorization', 'Bearer top-secret').set('Cookie', 'sid=abc')
    db.close()

    const done = entries().find((entry) => entry.msg === 'request completed')
    expect(done).toBeDefined()
    expect(done?.req).toEqual({ id: res.headers['x-request-id'], method: 'GET', url: '/api/services' })
    expect(done?.res).toEqual({ statusCode: 200 })
    expect(JSON.stringify(entries())).not.toMatch(/top-secret|sid=abc/)
  })

  it('logs a rejected request as a warning with the reason', async () => {
    const { logger, entries } = captureLogger()
    const { app, db } = makeApp({}, { logger })
    await request(app).post('/api/services').send({ name: 'No description' })
    db.close()
    const warning = entries().find((entry) => entry.msg === 'request rejected')
    expect(warning).toMatchObject({ level: 40, status: 400, detail: 'Name and description are required' })
  })

  it('keeps line breaks in a hostile URL inside one JSON string', async () => {
    const { logger, lines } = captureLogger()
    const { app, db } = makeApp({}, { logger })
    await request(app).get('/api/nothing%0d%0a{"level":60,"msg":"forged"}')
    db.close()
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow()
    expect(lines.some((line) => JSON.parse(line).msg === 'forged')).toBe(false)
  })
})

describe('request ids', () => {
  it('echoes a valid incoming X-Request-Id', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/api/metrics').set('X-Request-Id', 'client-req_42.a')
    db.close()
    expect(res.headers['x-request-id']).toBe('client-req_42.a')
  })

  it('replaces an id with unsafe characters or excess length by a generated one', async () => {
    const { app, db } = makeApp()
    const unsafe = await request(app).get('/api/metrics').set('X-Request-Id', 'bad id;<script>')
    const long = await request(app).get('/api/metrics').set('X-Request-Id', 'a'.repeat(65))
    db.close()
    for (const res of [unsafe, long]) expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
  })
})
