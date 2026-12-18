import { createHash } from 'node:crypto'
import type { Request, Response } from 'express'
import { HttpError } from '../utils/http-error.js'

/** A strong validator: any change to the representation changes it. */
export function strongEtag(representation: unknown): string {
  return `"${createHash('sha256').update(JSON.stringify(representation)).digest('base64url').slice(0, 27)}"`
}

/** Sends the validator with the current representation so a client can pass it back as If-Match. */
export function setEtag(res: Response, representation: unknown): string {
  const etag = strongEtag(representation)
  res.setHeader('ETag', etag)
  return etag
}

function tokens(header: string): string[] {
  return header.split(',').map((part) => part.trim()).filter(Boolean)
}

/**
 * If-Match is optional so existing clients keep working. When it is sent and does not name the
 * current representation, the change is refused with 412 and nothing is written.
 * Weak validators never match, as RFC 9110 requires for If-Match.
 */
export function assertIfMatch(req: Request, current: unknown): void {
  const header = req.get('If-Match')
  if (header === undefined) return
  const wanted = tokens(header)
  if (wanted.includes('*')) return
  if (wanted.includes(strongEtag(current))) return
  throw new HttpError(412, 'This record changed since you loaded it. Reload it and try again.')
}
