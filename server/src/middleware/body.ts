import express from 'express'
import type { RequestHandler } from 'express'
import { HttpError } from '../utils/http-error.js'

/** The largest legitimate request is an incident with a 5000 character summary, well under this. */
export const JSON_LIMIT = '16kb'

const WITH_BODY = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

/**
 * Refuses a body that is not JSON before anything tries to read it. A request with no content type
 * and no declared length is treated as empty, because some clients send a chunked empty POST.
 */
const requireJson: RequestHandler = (req, _res, next) => {
  const declaresBody = req.headers['content-type'] !== undefined || Number(req.headers['content-length']) > 0
  if (WITH_BODY.has(req.method) && declaresBody && req.is('application/json') === false) {
    next(new HttpError(415, 'Send the body as JSON with the header Content-Type: application/json'))
    return
  }
  next()
}

export function jsonBody(): RequestHandler[] {
  // inflate is off so a compressed body cannot expand past the limit after it has been checked.
  return [requireJson, express.json({ limit: JSON_LIMIT, inflate: false })]
}
