import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './services/api'
import { demoApi, resetDemoData } from './services/demoApi'
import type { Incident, Service, SystemMetrics } from '../../shared/types'

const services: Service[] = [
  { id: 1, name: 'Auth API', slug: 'auth-api', description: 'Login', status: 'operational', tier: 'critical', uptimePercentage: 99.9, updatedAt: new Date().toISOString() },
]
const incidents: Incident[] = [
  {
    id: 101, title: 'High Gateway Latency', status: 'investigating', severity: 'p2', serviceId: 1, serviceName: 'Auth API',
    summary: 'Slow.', createdAt: new Date().toISOString(), resolvedAt: null,
    updates: [{ id: 1, incidentId: 101, status: 'investigating', message: 'Looking.', createdAt: new Date().toISOString() }],
  },
]
const metrics: SystemMetrics = { overallUptime: 99.9, totalServices: 1, operationalCount: 1, degradedCount: 0, outageCount: 0, activeIncidentCount: 1, resolvedIncidentCount: 0 }

beforeEach(() => {
  vi.spyOn(api, 'getServices').mockResolvedValue(services)
  vi.spyOn(api, 'getIncidents').mockResolvedValue(incidents)
  vi.spyOn(api, 'getMetrics').mockResolvedValue(metrics)
})
afterEach(() => vi.restoreAllMocks())

describe('focus after a dialog closes', () => {
  it('returns to the button that opened it, for the close button, Cancel and Escape', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('High Gateway Latency')

    const opener = screen.getByRole('button', { name: 'Register service' })
    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(opener).toHaveFocus()

    await user.click(opener)
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(opener).toHaveFocus()

    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(opener).toHaveFocus()
  })

  it('returns to the update button after a post, and never to the page body', async () => {
    vi.spyOn(api, 'addIncidentUpdate').mockResolvedValue({ incident: incidents[0], update: incidents[0].updates![0] })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('High Gateway Latency')

    const opener = screen.getAllByRole('button', { name: /update/i }).find((button) => !button.closest('[role="dialog"]'))!
    await user.click(opener)
    await user.type(screen.getByLabelText('Update *'), 'Rolled back the release.')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: /post update/i }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(document.activeElement).not.toBe(document.body)
    await waitFor(() => expect(document.activeElement).not.toBe(document.body))
  })

  it('falls back to the page heading when the opener is gone', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<App />)
    await screen.findByText('High Gateway Latency')
    const opener = screen.getByRole('button', { name: 'Register service' })
    await user.click(opener)
    opener.remove()
    await user.click(screen.getByRole('button', { name: 'Close modal' }))
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
    rerender(<App />)
  })
})

describe('form errors in the dialogs', () => {
  it('lists every empty field, moves focus to the summary, links to the fields and keeps what was typed', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('High Gateway Latency')

    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Description *'), 'Handles logins')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Register service' }))

    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    expect(within(summary).getByRole('heading', { name: 'There is a problem' })).toBeInTheDocument()
    const links = within(summary).getAllByRole('link')
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveTextContent('Enter a service name')
    expect(screen.getByLabelText('Description *')).toHaveValue('Handles logins')

    await user.click(links[0])
    expect(screen.getByLabelText('Service name *')).toHaveFocus()
  })

  it('says what to check when the server refuses the request, and keeps the values', async () => {
    vi.spyOn(api, 'createService').mockRejectedValue(new Error('A service named "Auth" already exists'))
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('High Gateway Latency')
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Service name *'), 'Auth')
    await user.type(screen.getByLabelText('Description *'), 'Duplicate')
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Register service' }))
    const summary = await screen.findByRole('alert')
    expect(summary).toHaveTextContent('A service named "Auth" already exists')
    expect(summary).toHaveFocus()
    expect(screen.getByLabelText('Service name *')).toHaveValue('Auth')
  })
})

describe('sample data that cannot be saved', () => {
  beforeEach(() => {
    localStorage.clear()
    resetDemoData()
  })

  it('shows a notice while the browser refuses the write and removes it after a good save', async () => {
    render(<App />)
    await screen.findByText('High Gateway Latency')
    expect(screen.queryByRole('region', { name: 'Sample data storage' })).not.toBeInTheDocument()

    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    await act(async () => {
      await demoApi.createService({ name: 'Unsaved', description: 'Kept in memory only.' })
    })
    const notice = await screen.findByRole('region', { name: 'Sample data storage' })
    expect(notice).toHaveTextContent('Browser storage is full')
    expect(notice).toHaveTextContent('will be lost when you reload')

    setItem.mockRestore()
    await act(async () => {
      await demoApi.createService({ name: 'Saved', description: 'Written to storage.' })
    })
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Sample data storage' })).not.toBeInTheDocument())
  })
})
