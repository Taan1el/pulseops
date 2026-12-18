import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { makeApp } from './helpers.js'

async function setup() {
  const { app, db } = makeApp()
  const services = await request(app).get('/api/services')
  const service = services.body.data[0]
  const made = await request(app)
    .post('/api/incidents')
    .send({ title: 'Slow logins', severity: 'p2', serviceId: service.id, summary: 'Logins take over ten seconds.' })
  return { app, db, service, incident: made.body.data, etag: made.headers.etag as string }
}

describe('PATCH /api/incidents/:id', () => {
  it('changes the title and returns the new representation with a new ETag', async () => {
    const { app, db, incident, etag } = await setup()
    const res = await request(app).patch(`/api/incidents/${incident.id}`).send({ title: 'Slow logins in the EU' })
    db.close()
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ id: incident.id, title: 'Slow logins in the EU', severity: 'p2', status: 'investigating' })
    expect(res.headers.etag).toMatch(/^"[A-Za-z0-9_-]+"$/)
    expect(res.headers.etag).not.toBe(etag)
  })

  it('records a status change on the timeline and resolves the service when nothing else is open', async () => {
    const { app, db, incident, service } = await setup()
    const res = await request(app).patch(`/api/incidents/${incident.id}`).send({ status: 'resolved' })
    const after = await request(app).get(`/api/services/${service.id}`)
    db.close()
    expect(res.body.data.status).toBe('resolved')
    expect(res.body.data.resolvedAt).not.toBeNull()
    expect(res.body.data.updates[0]).toMatchObject({ status: 'resolved', message: 'Status changed to resolved.' })
    expect(after.body.data.status).toBe('operational')
  })

  it('reopens a resolved incident: clears the resolution time and degrades the service again', async () => {
    const { app, db, incident, service } = await setup()
    await request(app).patch(`/api/incidents/${incident.id}`).send({ status: 'resolved' })
    const res = await request(app).patch(`/api/incidents/${incident.id}`).send({ status: 'investigating' })
    const after = await request(app).get(`/api/services/${service.id}`)
    db.close()
    expect(res.body.data.status).toBe('investigating')
    expect(res.body.data.resolvedAt).toBeNull()
    expect(after.body.data.status).toBe('degraded')
  })

  it('applies a new severity to the service while the incident is open', async () => {
    const { app, db, incident, service } = await setup()
    await request(app).patch(`/api/incidents/${incident.id}`).send({ severity: 'p1' })
    const after = await request(app).get(`/api/services/${service.id}`)
    db.close()
    expect(after.body.data.status).toBe('outage')
  })

  it('does not add a timeline entry when the status is unchanged', async () => {
    const { app, db, incident } = await setup()
    const res = await request(app).patch(`/api/incidents/${incident.id}`).send({ status: 'investigating', title: 'Renamed' })
    db.close()
    expect(res.body.data.updates).toHaveLength(1)
  })

  it('rejects unknown fields and bad values, and 404s a missing incident', async () => {
    const { app, db, incident } = await setup()
    const unknown = await request(app).patch(`/api/incidents/${incident.id}`).send({ serviceId: 2 })
    const badSeverity = await request(app).patch(`/api/incidents/${incident.id}`).send({ severity: 'p9' })
    const badStatus = await request(app).patch(`/api/incidents/${incident.id}`).send({ status: 'done' })
    const missing = await request(app).patch('/api/incidents/9999').send({ title: 'x' })
    db.close()
    expect(unknown.status).toBe(400)
    expect(badSeverity.body.error).toBe('Invalid severity. Must be one of: p1, p2, p3, p4')
    expect(badStatus.status).toBe(400)
    expect(missing.status).toBe(404)
    expect(missing.body.error).toBe('Incident not found')
  })
})

describe('DELETE /api/incidents/:id', () => {
  it('removes the incident and its timeline, and restores the service', async () => {
    const { app, db, incident, service } = await setup()
    const res = await request(app).delete(`/api/incidents/${incident.id}`)
    const gone = await request(app).get(`/api/incidents/${incident.id}`)
    const after = await request(app).get(`/api/services/${service.id}`)
    const orphans = db.queryAll('SELECT id FROM incident_updates WHERE incident_id = ?', [incident.id])
    db.close()
    expect(res.status).toBe(200)
    expect(res.body).toEqual({ success: true, data: { id: incident.id } })
    expect(gone.status).toBe(404)
    expect(after.body.data.status).toBe('operational')
    expect(orphans).toEqual([])
  })

  it('keeps the service degraded while another incident is still open', async () => {
    const { app, db, incident, service } = await setup()
    await request(app).post('/api/incidents').send({ title: 'Second', severity: 'p2', serviceId: service.id, summary: 'Another one.' })
    await request(app).delete(`/api/incidents/${incident.id}`)
    const after = await request(app).get(`/api/services/${service.id}`)
    db.close()
    expect(after.body.data.status).toBe('degraded')
  })

  it('answers 404 for an incident that does not exist', async () => {
    const { app, db } = await setup()
    const res = await request(app).delete('/api/incidents/4242')
    db.close()
    expect(res.status).toBe(404)
    expect(res.headers['content-type']).toMatch(/problem\+json/)
  })
})

describe('ETag and If-Match', () => {
  it('sends a strong ETag on a single incident and a single service', async () => {
    const { app, db, incident, service } = await setup()
    const a = await request(app).get(`/api/incidents/${incident.id}`)
    const b = await request(app).get(`/api/services/${service.id}`)
    db.close()
    for (const res of [a, b]) {
      expect(res.headers.etag).toMatch(/^"[A-Za-z0-9_-]+"$/)
      expect(res.headers.etag.startsWith('W/')).toBe(false)
    }
  })

  it('serves 304 when If-None-Match still matches', async () => {
    const { app, db, incident } = await setup()
    const first = await request(app).get(`/api/incidents/${incident.id}`)
    const second = await request(app).get(`/api/incidents/${incident.id}`).set('If-None-Match', first.headers.etag)
    db.close()
    expect(second.status).toBe(304)
  })

  it('refuses a stale If-Match with 412 and changes nothing', async () => {
    const { app, db, incident } = await setup()
    const loaded = await request(app).get(`/api/incidents/${incident.id}`)
    // A second client edits first.
    await request(app).patch(`/api/incidents/${incident.id}`).send({ title: 'Edited by someone else' })
    const stale = await request(app).patch(`/api/incidents/${incident.id}`).set('If-Match', loaded.headers.etag).send({ title: 'My edit' })
    const staleDelete = await request(app).delete(`/api/incidents/${incident.id}`).set('If-Match', loaded.headers.etag)
    const current = await request(app).get(`/api/incidents/${incident.id}`)
    db.close()
    expect(stale.status).toBe(412)
    expect(stale.headers['content-type']).toMatch(/problem\+json/)
    expect(stale.body.title).toBe('Precondition Failed')
    expect(staleDelete.status).toBe(412)
    expect(current.status).toBe(200)
    expect(current.body.data.title).toBe('Edited by someone else')
  })

  it('accepts the current ETag, a list that includes it, and *', async () => {
    const { app, db, incident } = await setup()
    const first = await request(app).get(`/api/incidents/${incident.id}`)
    const ok = await request(app).patch(`/api/incidents/${incident.id}`).set('If-Match', first.headers.etag).send({ title: 'One' })
    const list = await request(app).patch(`/api/incidents/${incident.id}`).set('If-Match', `"old", ${ok.headers.etag}`).send({ title: 'Two' })
    const star = await request(app).patch(`/api/incidents/${incident.id}`).set('If-Match', '*').send({ title: 'Three' })
    db.close()
    expect([ok.status, list.status, star.status]).toEqual([200, 200, 200])
  })

  it('treats a weak validator as no match', async () => {
    const { app, db, incident } = await setup()
    const first = await request(app).get(`/api/incidents/${incident.id}`)
    const res = await request(app).patch(`/api/incidents/${incident.id}`).set('If-Match', `W/${first.headers.etag}`).send({ title: 'Weak' })
    db.close()
    expect(res.status).toBe(412)
  })

  it('does the same for services', async () => {
    const { app, db, service } = await setup()
    const first = await request(app).get(`/api/services/${service.id}`)
    await request(app).patch(`/api/services/${service.id}`).send({ description: 'Changed elsewhere' })
    const stale = await request(app).patch(`/api/services/${service.id}`).set('If-Match', first.headers.etag).send({ tier: 'internal' })
    db.close()
    expect(stale.status).toBe(412)
  })

  it('does not require If-Match, so existing clients keep working', async () => {
    const { app, db, incident } = await setup()
    const res = await request(app).patch(`/api/incidents/${incident.id}`).send({ title: 'No header' })
    db.close()
    expect(res.status).toBe(200)
  })
})
