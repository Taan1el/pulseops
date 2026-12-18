import type { Request, Response, NextFunction } from 'express'
import { IncidentService } from '../services/incident.service.js'
import { HttpError } from '../utils/http-error.js'
import { assertIfMatch, setEtag } from '../middleware/etag.js'
import {
  INCIDENT_SEVERITIES,
  INCIDENT_STATUSES,
  LIMITS,
  atLeastOne,
  bodyObject,
  listOf,
  oneOf,
  parseId,
  positiveInteger,
  present,
  queryObject,
  text,
} from '../validation.js'

export class IncidentController {
  constructor(private incidentService: IncidentService) {}

  getAll = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const query = queryObject(req.query, ['status', 'serviceId'])
      const status = oneOf(query, 'status', INCIDENT_STATUSES, `Invalid status filter. Must be one of: ${listOf(INCIDENT_STATUSES)}`)
      let serviceId: number | undefined
      if (query.serviceId !== undefined) {
        if (!/^[1-9]\d{0,9}$/.test(query.serviceId)) throw new HttpError(400, 'serviceId must be a positive whole number')
        serviceId = Number(query.serviceId)
      }

      const incidents = this.incidentService.getAllIncidents({ status, serviceId })
      res.json({ success: true, data: incidents })
    } catch (err) {
      next(err)
    }
  }

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const incident = this.incidentService.getIncidentById(id)
      if (!incident) throw new HttpError(404, 'Incident not found')
      setEtag(res, incident)
      res.json({ success: true, data: incident })
    } catch (err) {
      next(err)
    }
  }

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = bodyObject(req.body, ['title', 'severity', 'serviceId', 'summary', 'initialStatus'])

      if (!present(body, 'title') || !present(body, 'severity') || !present(body, 'serviceId') || !present(body, 'summary')) {
        throw new HttpError(400, 'Title, severity, serviceId, and summary are required')
      }

      const title = text(body, 'title', LIMITS.incidentTitle)!
      const summary = text(body, 'summary', LIMITS.text)!
      const severity = oneOf(body, 'severity', INCIDENT_SEVERITIES, 'Invalid severity. Must be one of: p1, p2, p3, p4')!
      const serviceId = positiveInteger(body, 'serviceId')!
      const initialStatus = present(body, 'initialStatus')
        ? oneOf(body, 'initialStatus', INCIDENT_STATUSES, `Invalid initialStatus. Must be one of: ${listOf(INCIDENT_STATUSES)}`)
        : undefined

      const incident = this.incidentService.createIncident({ title, severity, serviceId, summary, initialStatus })

      res.status(201).location(`/api/incidents/${incident.id}`)
      setEtag(res, incident)
      res.json({ success: true, data: incident })
    } catch (err) {
      next(err)
    }
  }

  addUpdate = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const body = bodyObject(req.body, ['status', 'message'])

      if (!present(body, 'status') || !present(body, 'message')) {
        throw new HttpError(400, 'Status and message are required')
      }
      const status = oneOf(body, 'status', INCIDENT_STATUSES, `Invalid status. Must be one of: ${listOf(INCIDENT_STATUSES)}`)!
      const message = text(body, 'message', LIMITS.text)!

      const result = this.incidentService.addUpdate(id, { status, message })
      setEtag(res, result.incident)
      res.status(200).json({ success: true, data: result })
    } catch (err) {
      next(err)
    }
  }

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const body = bodyObject(req.body, ['title', 'severity', 'status'])
      atLeastOne(body)

      const patch = {
        title: text(body, 'title', LIMITS.incidentTitle),
        severity: oneOf(body, 'severity', INCIDENT_SEVERITIES, 'Invalid severity. Must be one of: p1, p2, p3, p4'),
        status: oneOf(body, 'status', INCIDENT_STATUSES, `Invalid status. Must be one of: ${listOf(INCIDENT_STATUSES)}`),
      }

      const existing = this.incidentService.getIncidentById(id)
      if (!existing) throw new HttpError(404, 'Incident not found')
      assertIfMatch(req, existing)

      const incident = this.incidentService.updateIncident(id, patch)
      setEtag(res, incident)
      res.json({ success: true, data: incident })
    } catch (err) {
      next(err)
    }
  }

  remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const existing = this.incidentService.getIncidentById(id)
      if (!existing) throw new HttpError(404, 'Incident not found')
      assertIfMatch(req, existing)

      this.incidentService.deleteIncident(id)
      res.json({ success: true, data: { id } })
    } catch (err) {
      next(err)
    }
  }
}
