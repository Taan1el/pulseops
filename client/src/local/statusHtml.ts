// Builds the standalone status.html export: one file, inline CSS, no scripts,
// no fonts or images to fetch. It reads the same derived data as the editor.

import {
  HISTORY_DAYS,
  INCIDENT_STATUS_LABEL,
  RESOLVED_WINDOW_DAYS,
  SERVICE_STATUS_LABEL,
  SEVERITY_LABEL,
  computeHistory,
  describeHistory,
  latestUpdate,
  openIncidents,
  pluralize,
  recentlyResolved,
  resolvedAt,
  statusSentence,
  summarizeHistory,
  type HistoryDay,
} from './derive'
import { validateWorkspace, type LocalIncident, type LocalService, type Workspace } from './status'

// Only locally installed fonts are named here, so the file works offline and loads nothing.
const PAGE_CSS = `
:root{--paper:#f4f6fa;--surface:#fff;--ink:#101828;--ink-2:#475467;--rule:#dde2ec;--rule-strong:#b9c1d1;--accent:#1b4fd8;--ok:#1f7a4d;--warn:#9a5700;--bad:#b3261e;--radius:4px;
--heading:"Source Serif 4","Source Serif Pro",Georgia,"Times New Roman",serif;--body:"Albert Sans",system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;--mono:"Spline Sans Mono",ui-monospace,Consolas,"SFMono-Regular",monospace}
*{box-sizing:border-box}
body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.55 var(--body)}
h1,h2,h3,p,ul,ol{margin:0}
ul,ol{padding:0;list-style:none}
.page{max-width:1120px;margin:0 auto;padding:40px 24px 56px}
.eyebrow{font:600 12px/1 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-2)}
.sentence{margin-top:20px;padding-left:20px;border-left:4px solid var(--rule-strong);font:600 clamp(30px,5vw,48px)/1.12 var(--heading);letter-spacing:-.02em;overflow-wrap:anywhere}
.sentence.tone-ok{border-left-color:var(--ok)}.sentence.tone-warn{border-left-color:var(--warn)}.sentence.tone-bad{border-left-color:var(--bad)}
.stamp{margin-top:14px;padding-left:24px;color:var(--ink-2);font-size:14px}
.layout{display:grid;grid-template-columns:320px minmax(0,1fr);gap:48px;margin-top:48px;align-items:start}
.layout>*{min-width:0}
.rail{padding-right:24px;border-right:1px solid var(--rule)}
h2{font:600 22px/1.2 var(--heading);letter-spacing:-.02em}
.count{margin-top:4px;font-size:13px;color:var(--ink-2)}
.service{padding:18px 0;border-top:1px solid var(--rule)}
.rail .service:first-child{margin-top:16px}
.line{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
.dot{width:10px;height:10px;border-radius:50%;background:var(--ink-2);flex:none;align-self:center}
.dot.operational{background:var(--ok)}.dot.degraded{background:var(--warn)}.dot.outage{background:var(--bad)}
.name{font:600 16px/1.3 var(--body);overflow-wrap:anywhere}
.state{margin-left:auto;font-size:13px;font-weight:600}
.state.operational{color:var(--ok)}.state.degraded{color:var(--warn)}.state.outage{color:var(--bad)}.state.maintenance{color:var(--ink-2)}
.desc{margin-top:4px;font-size:14px;color:var(--ink-2);overflow-wrap:anywhere}
.strip{display:flex;align-items:flex-end;gap:1px;height:28px;margin-top:12px}
.day{flex:1 1 0;min-width:1px;background:var(--ok);height:36%}
.day.degraded{background:var(--warn);height:68%}
.day.outage{background:var(--bad);height:100%}
.range{display:flex;justify-content:space-between;margin-top:4px;font:12px/1.2 var(--mono);color:var(--ink-2)}
.range-note{margin-top:2px;font-size:13px;color:var(--ink-2)}
.legend{margin-top:20px;font-size:13px;color:var(--ink-2)}
.timeline section+section{margin-top:48px}
.incident{padding:22px 0;border-top:1px solid var(--rule)}
.incident:first-of-type{margin-top:16px}
.meta{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:baseline;font-size:13px}
.sev{display:inline-block;padding:2px 8px;border:1px solid var(--rule-strong);border-radius:var(--radius);font-weight:600}
.sev.p1{border-color:var(--bad);color:var(--bad)}.sev.p2{border-color:var(--warn);color:var(--warn)}
.where{color:var(--ink-2)}
h3.title{margin-top:10px;font:600 24px/1.2 var(--heading);letter-spacing:-.02em;overflow-wrap:anywhere}
.summary{margin-top:8px;color:var(--ink-2);white-space:pre-line;overflow-wrap:anywhere}
.latest{margin-top:16px;padding:14px 16px;background:var(--surface);border:1px solid var(--rule);border-radius:var(--radius)}
.latest-head{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:baseline;font-size:13px}
.latest-head strong{font-size:14px}
.latest-head time,.when{font-family:var(--mono);font-size:12px;color:var(--ink-2)}
.latest-body{margin-top:6px;white-space:pre-line;overflow-wrap:anywhere}
.when{margin-top:10px}
.empty{margin-top:16px;color:var(--ink-2)}
footer{margin-top:56px;padding-top:20px;border-top:1px solid var(--rule);font-size:14px;color:var(--ink-2)}
@media(max-width:860px){.layout{grid-template-columns:minmax(0,1fr);gap:40px}.timeline{order:-1}.rail{padding-right:0;border-right:0;padding-bottom:8px}}
@media(max-width:480px){.page{padding:28px 16px 40px}.sentence{padding-left:14px}.stamp{padding-left:18px}}
`

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

const escapeHtml = (value: string): string => value.replace(/[&<>"']/g, (char) => ENTITIES[char])
const pad = (value: number): string => String(value).padStart(2, '0')

/** A fixed, locale-independent UTC timestamp, so the same snapshot always renders the same page. */
export function formatUtc(iso: string): string {
  const date = new Date(iso)
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
}

const time = (iso: string): string => `<time datetime="${escapeHtml(iso)}">${formatUtc(iso)}</time>`

const STATE_PHRASE = { operational: 'no incidents', degraded: 'degraded', outage: 'outage' } as const

function strip(cells: HistoryDay[]): string {
  const days = cells
    .map((cell) => `<span class="day ${cell.state}" title="${cell.date}: ${STATE_PHRASE[cell.state]}"></span>`)
    .join('')
  return `<div class="strip" role="img" aria-label="${escapeHtml(describeHistory(cells))}">${days}</div>`
}

function serviceItem(service: LocalService, cells: HistoryDay[]): string {
  const { incidentDays } = summarizeHistory(cells)
  return `<li class="service" data-service-id="${escapeHtml(service.id)}">
<div class="line"><span class="dot ${service.status}" aria-hidden="true"></span><h3 class="name">${escapeHtml(service.name)}</h3><span class="state ${service.status}">${SERVICE_STATUS_LABEL[service.status]}</span></div>
<p class="desc">${escapeHtml(service.description)}</p>
${strip(cells)}
<p class="range" aria-hidden="true"><span>${HISTORY_DAYS} days ago</span><span>Today</span></p>
<p class="range-note">${incidentDays === 0 ? `No incidents in ${HISTORY_DAYS} days` : `${pluralize(incidentDays, 'day')} with incidents in ${HISTORY_DAYS} days`}</p>
</li>`
}

function incidentItem(incident: LocalIncident, services: LocalService[]): string {
  const service = services.find((item) => item.id === incident.serviceId)
  const latest = latestUpdate(incident)
  const resolved = resolvedAt(incident)
  const state = resolved
    ? `Resolved ${time(resolved)}`
    : `${INCIDENT_STATUS_LABEL[incident.status]} since ${time(incident.createdAt)}`
  return `<li class="incident" data-incident-id="${escapeHtml(incident.id)}" data-service-id="${escapeHtml(incident.serviceId)}">
<p class="meta"><span class="sev ${incident.severity}">${SEVERITY_LABEL[incident.severity]}</span><span class="where">${escapeHtml(service?.name ?? '')}</span></p>
<h3 class="title">${escapeHtml(incident.title)}</h3>
<p class="summary">${escapeHtml(incident.summary)}</p>
<div class="latest"><p class="latest-head"><strong>${latest.fromSummary ? 'Declared' : 'Latest update'}</strong><span>${INCIDENT_STATUS_LABEL[latest.status]}</span>${time(latest.createdAt)}</p><p class="latest-body">${escapeHtml(latest.message)}</p></div>
<p class="when">${state}</p>
</li>`
}

export function renderStatusHtml(input: Workspace, now: Date): string {
  const workspace = validateWorkspace(input)
  const generated = now.toISOString()
  const history = computeHistory(workspace, now)
  const sentence = statusSentence(workspace)
  const open = openIncidents(workspace)
  const resolved = recentlyResolved(workspace, now)

  const services = workspace.services.length
    ? `<ul>${workspace.services.map((service) => serviceItem(service, history.get(service.id) ?? [])).join('\n')}</ul>`
    : '<p class="empty">No services are listed.</p>'
  const openList = open.length
    ? `<ol>${open.map((incident) => incidentItem(incident, workspace.services)).join('\n')}</ol>`
    : '<p class="empty">No open incidents.</p>'
  const resolvedList = resolved.length
    ? `<ol>${resolved.map((incident) => incidentItem(incident, workspace.services)).join('\n')}</ol>`
    : `<p class="empty">No incidents were resolved in the last ${RESOLVED_WINDOW_DAYS} days.</p>`

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="color-scheme" content="light">
<title>${escapeHtml(workspace.title)}</title>
<style>${PAGE_CSS}</style>
</head>
<body>
<div class="page">
<header>
<p class="eyebrow">${escapeHtml(workspace.title)}</p>
<h1 class="sentence tone-${sentence.tone}">${escapeHtml(sentence.text)}</h1>
<p class="stamp">Snapshot written ${time(generated)}. This page does not update itself.</p>
</header>
<main class="layout">
<section class="rail" aria-labelledby="services-heading">
<h2 id="services-heading">Services</h2>
<p class="count">${pluralize(workspace.services.length, 'service')}, last ${HISTORY_DAYS} days</p>
${services}
<p class="legend">Each bar is one UTC day. Tall red is an outage day, mid amber is a degraded day, short green is a day without incidents.</p>
</section>
<div class="timeline">
<section aria-labelledby="open-heading">
<h2 id="open-heading">Open incidents</h2>
<p class="count">${pluralize(open.length, 'open incident')}</p>
${openList}
</section>
<section aria-labelledby="resolved-heading">
<h2 id="resolved-heading">Resolved in the last ${RESOLVED_WINDOW_DAYS} days</h2>
<p class="count">${pluralize(resolved.length, 'incident')}</p>
${resolvedList}
</section>
</div>
</main>
<footer>This status page is written by hand with PulseOps. It does not monitor anything.</footer>
</div>
</body>
</html>
`
}
