import { describe, expect, it } from 'vitest'
import express from 'express'
import request from 'supertest'
import { errorHandler } from '../src/middleware/error.middleware.js'
import { pinoHttp } from 'pino-http'
import { captureLogger, makeApp } from './helpers.js'

const PROBLEM = /^application\/problem\+json/

describe('problem+json errors', () => {
  it('answers a validation error with the standard members and the original fields', async () => {
    const { app, db } = makeApp()
    const res = await request(app).post('/api/services').set('X-Request-Id', 'req-77').send({ name: 'Only a name' })
    db.close()
    expect(res.status).toBe(400)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body).toEqual({
      type: 'about:blank',
      title: 'Bad Request',
      status: 400,
      detail: 'Name and description are required',
      instance: 'urn:pulseops:request:req-77',
      success: false,
      error: 'Name and description are required',
    })
  })

  it('answers an unknown endpoint with a problem response', async () => {
    const { app, db } = makeApp()
    const res = await request(app).get('/api/unknown')
    db.close()
    expect(res.status).toBe(404)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body).toMatchObject({ title: 'Not Found', status: 404, success: false })
    expect(res.body.error).toBe('Endpoint not found: GET /api/unknown')
  })

  it('answers malformed JSON with 400 and a fixed message', async () => {
    const { app, db } = makeApp()
    const res = await request(app).post('/api/services').set('Content-Type', 'application/json').send('{"name": ')
    db.close()
    expect(res.status).toBe(400)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body.error).toBe('Invalid JSON in request body')
  })
})

describe('body limits and content type', () => {
  it('answers 413 when the body is over the limit', async () => {
    const { app, db } = makeApp()
    const res = await request(app).post('/api/services').send({ name: 'Big', description: 'x'.repeat(20_000) })
    db.close()
    expect(res.status).toBe(413)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body.error).toBe('The request body is too large. The limit is 16 KB.')
  })

  it('answers 415 for a body that is not JSON, without parsing it', async () => {
    const { app, db } = makeApp()
    const res = await request(app).post('/api/services').set('Content-Type', 'text/plain').send('name=x')
    db.close()
    expect(res.status).toBe(415)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body.title).toBe('Unsupported Media Type')
  })

  it('answers 415 for a compressed body instead of inflating it', async () => {
    const { app, db } = makeApp()
    const res = await request(app)
      .post('/api/services')
      .set('Content-Type', 'application/json')
      .set('Content-Encoding', 'gzip')
      .send(Buffer.from('not really gzip'))
    db.close()
    expect(res.status).toBe(415)
  })

  it('still allows a POST with no body at all through to validation', async () => {
    const { app, db } = makeApp()
    const res = await request(app).post('/api/services')
    db.close()
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Name and description are required')
  })
})

describe('unexpected failures', () => {
  function brokenApp() {
    const { logger, lines } = captureLogger()
    const app = express()
    app.use(pinoHttp({ logger }))
    app.get('/boom', () => {
      const error = new Error('SQLITE_ERROR: no such table: secrets at C:\\srv\\app\\db.ts:12')
      error.stack = 'Error: leaked\n    at C:\\srv\\app\\db.ts:12:3'
      throw error
    })
    app.use(errorHandler)
    return { app, lines }
  }

  it('returns a generic 500 body with no message, stack, SQL or path', async () => {
    const { app } = brokenApp()
    const res = await request(app).get('/boom')
    expect(res.status).toBe(500)
    expect(res.headers['content-type']).toMatch(PROBLEM)
    expect(res.body).toMatchObject({ type: 'about:blank', title: 'Internal Server Error', status: 500, success: false, error: 'Internal Server Error' })
    const text = JSON.stringify(res.body)
    expect(text).not.toMatch(/SQLITE|secrets|db\.ts|C:|stack|at /)
  })

  it('keeps the detail in the log, tied to the request', async () => {
    const { app, lines } = brokenApp()
    const res = await request(app).get('/boom')
    const failure = lines.map((line) => JSON.parse(line)).find((entry) => entry.msg === 'request failed')
    expect(failure.err.message).toContain('SQLITE_ERROR')
    expect(res.body.instance).toBe(`urn:pulseops:request:${failure.req.id}`)
  })
})
