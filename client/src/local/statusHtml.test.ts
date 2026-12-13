import { describe, expect, it } from 'vitest'
import { axe } from '../test/axe'
import fixture from './fixtures/status-workspace.json'
import { emptyWorkspace, exportJson, parseWorkspace, type Workspace } from './status'
import { formatUtc, renderStatusHtml } from './statusHtml'

const NOW = new Date('2026-11-17T12:00:00.000Z')
const base = (): Workspace => parseWorkspace(JSON.stringify(fixture))

const parse = (html: string): Document => new DOMParser().parseFromString(html, 'text/html')

describe('status.html export', () => {
  it('is a complete, self-contained document with no scripts or external references', () => {
    const html = renderStatusHtml(base(), NOW)
    expect(html.startsWith('<!doctype html>')).toBe(true)
    const doc = parse(html)
    expect(doc.documentElement.lang).toBe('en')
    expect(doc.title).toBe('Northstar status')
    expect(doc.querySelectorAll('script, link, img, iframe, object, embed, form, base, [src], [href], [onclick], [style]')).toHaveLength(0)
    expect(html).not.toMatch(/https?:\/\//i)
    expect(html).not.toMatch(/url\(/i)
    expect(doc.querySelector('meta[http-equiv="Content-Security-Policy"]')?.getAttribute('content'))
      .toBe("default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'")
  })

  it('has one h1 with the status sentence and the expected structure', () => {
    const doc = parse(renderStatusHtml(base(), NOW))
    expect(doc.querySelectorAll('h1')).toHaveLength(1)
    expect(doc.querySelector('h1')!.textContent).toBe('Elevated response times')
    expect([...doc.querySelectorAll('h2')].map((node) => node.textContent)).toEqual(['Services', 'Open incidents', 'Resolved in the last 14 days'])
    expect([...doc.querySelectorAll('.service .name')].map((node) => node.textContent)).toEqual(['Public API', 'Web app', 'Payments'])
    expect(doc.querySelectorAll('.service .strip .day')).toHaveLength(3 * 90)
    expect(doc.querySelectorAll('[aria-labelledby="open-heading"] .incident')).toHaveLength(1)
    expect(doc.querySelectorAll('[aria-labelledby="resolved-heading"] .incident').length).toBeGreaterThan(0)
    expect(doc.querySelector('.stamp')!.textContent).toBe('Snapshot written 17 Nov 2026, 12:00 UTC. This page does not update itself.')
  })

  it('renders the same bytes for the same snapshot', () => {
    expect(renderStatusHtml(base(), NOW)).toBe(renderStatusHtml(base(), new Date(NOW)))
  })

  it('escapes user text so it cannot add markup', () => {
    const hostile = base()
    hostile.title = '<img src=x onerror=alert(1)>'
    hostile.services[0].name = '"><script>alert(1)</script>'
    hostile.incidents[0].summary = '<b>bold</b> & more'
    const html = renderStatusHtml(hostile, NOW)
    const doc = parse(html)
    expect(doc.querySelectorAll('script, img, b')).toHaveLength(0)
    expect(doc.title).toBe('<img src=x onerror=alert(1)>')
    expect(doc.querySelector('.service .name')!.textContent).toBe('"><script>alert(1)</script>')
    expect(doc.querySelector('.incident .summary')!.textContent).toBe('<b>bold</b> & more')
  })

  it('renders an empty workspace with plain explanations', () => {
    const doc = parse(renderStatusHtml(emptyWorkspace(), NOW))
    expect(doc.querySelector('h1')!.textContent).toBe('No services listed yet')
    expect(doc.body.textContent).toContain('No services are listed.')
    expect(doc.body.textContent).toContain('No open incidents.')
    expect(doc.body.textContent).toContain('No incidents were resolved in the last 14 days.')
  })

  it('refuses a workspace that does not validate', () => {
    expect(() => renderStatusHtml({ ...base(), title: '' }, NOW)).toThrow()
  })

  it('formats times in UTC regardless of locale', () => {
    expect(formatUtc('2026-01-05T03:07:00.000Z')).toBe('5 Jan 2026, 03:07 UTC')
  })

  it('has no accessibility violations', async () => {
    const doc = parse(renderStatusHtml(base(), NOW))
    document.body.innerHTML = doc.body.innerHTML
    expect((await axe(document.body)).violations).toEqual([])
  })
})

describe('status.json export', () => {
  it('round trips through the importer to the same workspace', () => {
    const workspace = base()
    const text = exportJson(workspace, NOW.toISOString())
    expect(JSON.parse(text).generatedAt).toBe(NOW.toISOString())
    expect(text.endsWith('\n')).toBe(true)
    expect(parseWorkspace(text)).toEqual(workspace)
  })

  it('exports a page that renders identically after the round trip', () => {
    const workspace = base()
    expect(renderStatusHtml(parseWorkspace(exportJson(workspace, NOW.toISOString())), NOW)).toBe(renderStatusHtml(workspace, NOW))
  })
})
