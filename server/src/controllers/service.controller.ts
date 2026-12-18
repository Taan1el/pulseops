import type { Request, Response, NextFunction } from 'express'
import { ServiceRepository } from '../repositories/service.repository.js'
import { HttpError } from '../utils/http-error.js'
import { assertIfMatch, setEtag } from '../middleware/etag.js'
import {
  LIMITS,
  SERVICE_STATUSES,
  SERVICE_TIERS,
  atLeastOne,
  bodyObject,
  listOf,
  oneOf,
  parseId,
  present,
  text,
} from '../validation.js'

const TIER_MESSAGE = `Invalid tier. Must be one of: ${listOf(SERVICE_TIERS)}`
const STATUS_MESSAGE = `Invalid status. Must be one of: ${listOf(SERVICE_STATUSES)}`
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/

function slugField(body: Record<string, unknown>): string | undefined {
  const slug = text(body, 'slug', LIMITS.slug)
  if (slug !== undefined && !SLUG.test(slug)) {
    throw new HttpError(400, 'slug can only use lowercase letters, digits and single hyphens')
  }
  return slug
}

export class ServiceController {
  constructor(private serviceRepo: ServiceRepository) {}

  getAll = async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const services = this.serviceRepo.findAll()
      res.json({ success: true, data: services })
    } catch (err) {
      next(err)
    }
  }

  getById = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const service = this.serviceRepo.findById(id)
      if (!service) throw new HttpError(404, 'Service not found')
      setEtag(res, service)
      res.json({ success: true, data: service })
    } catch (err) {
      next(err)
    }
  }

  create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = bodyObject(req.body, ['name', 'slug', 'description', 'tier', 'status'])
      if (!present(body, 'name') || !present(body, 'description')) {
        throw new HttpError(400, 'Name and description are required')
      }
      const name = text(body, 'name', LIMITS.serviceName)!
      const description = text(body, 'description', LIMITS.serviceDescription)!
      const slug = slugField(body)
      const tier = present(body, 'tier') ? oneOf(body, 'tier', SERVICE_TIERS, TIER_MESSAGE) : undefined
      const status = present(body, 'status') ? oneOf(body, 'status', SERVICE_STATUSES, STATUS_MESSAGE) : undefined

      const service = this.serviceRepo.create({ name, description, slug, tier, status })
      res.status(201).location(`/api/services/${service.id}`)
      setEtag(res, service)
      res.json({ success: true, data: service })
    } catch (err) {
      next(err)
    }
  }

  update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const id = parseId(req.params.id)
      const body = bodyObject(req.body, ['name', 'description', 'status', 'tier'])
      atLeastOne(body)

      const data = {
        name: text(body, 'name', LIMITS.serviceName),
        description: text(body, 'description', LIMITS.serviceDescription),
        tier: oneOf(body, 'tier', SERVICE_TIERS, TIER_MESSAGE),
        status: oneOf(body, 'status', SERVICE_STATUSES, STATUS_MESSAGE),
      }

      const existing = this.serviceRepo.findById(id)
      if (!existing) throw new HttpError(404, 'Service not found')
      assertIfMatch(req, existing)

      const service = this.serviceRepo.update(id, data)!
      setEtag(res, service)
      res.json({ success: true, data: service })
    } catch (err) {
      next(err)
    }
  }
}
