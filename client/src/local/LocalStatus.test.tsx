import 'fake-indexeddb/auto'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from '../test/axe'
import fixture from './fixtures/status-workspace.json'
import { LocalStatus } from './LocalStatus'
import { emptyWorkspace, parseWorkspace, type Workspace } from './status'
import { clearWorkspace, loadWorkspace, saveWorkspace } from './workspace'

const files = vi.hoisted(() => ({ downloadFile: vi.fn() }))
const importer = vi.hoisted(() => ({ importStatus: vi.fn() }))
vi.mock('./files', () => files)
vi.mock('./importStatus', () => importer)

const sample = (): Workspace => parseWorkspace(JSON.stringify(fixture))
const saved = async () => (await loadWorkspace<Workspace>())!

async function seed(workspace: Workspace | null) {
  await clearWorkspace()
  if (workspace) await saveWorkspace(workspace)
}

async function open(workspace: Workspace | null = sample()) {
  await seed(workspace)
  const user = userEvent.setup()
  const view = render(<LocalStatus />)
  await screen.findByRole('heading', { level: 1 })
  return { user, ...view }
}

const dialog = () => screen.getByRole('dialog')

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ''
})

describe('saved workspace', () => {
  it('shows the status sentence, counts, services and incidents from what is saved', async () => {
    await open()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Elevated response times')
    const summary = screen.getByRole('list', { name: 'Services' })
    expect(within(summary).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByRole('list', { name: 'Incident timeline' })).toBeInTheDocument()
    expect(screen.getAllByRole('img', { name: /Last 90 days/ })).toHaveLength(3)
  })

  it('starts empty with guidance and no way to declare an incident yet', async () => {
    await open(null)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('No services listed yet')
    expect(screen.getByText('No services yet. Register one to start your status page.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Declare incident' })).toBeDisabled()
  })

  it('has no accessibility violations on the editor', async () => {
    const { container } = await open()
    expect((await axe(container)).violations).toEqual([])
  })

  it('filters incidents', async () => {
    const { user } = await open()
    const all = within(screen.getByRole('list', { name: 'Incident timeline' })).getAllByRole('listitem', { name: /^Incident:/ }).length
    await user.click(screen.getByRole('button', { name: 'Open' }))
    const openOnes = within(screen.getByRole('list', { name: 'Incident timeline' })).getAllByRole('listitem', { name: /^Incident:/ })
    expect(openOnes).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'Resolved' }))
    expect(within(screen.getByRole('list', { name: 'Incident timeline' })).getAllByRole('listitem', { name: /^Incident:/ })).toHaveLength(all - 1)
  })
})

describe('editing', () => {
  it('registers a service and saves it in the browser', async () => {
    const { user } = await open(null)
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    expect(await axe(dialog())).toHaveNoViolations()
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')
    await user.selectOptions(screen.getByLabelText('Current status *'), 'degraded')
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('list', { name: 'Services' })).toHaveTextContent('Search')
    expect((await saved()).services).toMatchObject([{ name: 'Search', description: 'Site search', status: 'degraded' }])
    expect(screen.getByText('Service registered.')).toBeInTheDocument()
  })

  it('shows a validation error next to the form and keeps what was typed', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'public api')
    await user.type(screen.getByLabelText('Description *'), 'Duplicate')
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already exists')
    expect(screen.getByLabelText('Name *')).toHaveValue('public api')
    expect((await saved()).services).toHaveLength(3)
  })

  it('declares an incident, posts an update, then resolves it', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Declare incident' }))
    await user.type(screen.getByLabelText('Incident title *'), 'Search is down')
    await user.selectOptions(screen.getByLabelText('Severity *'), 'p1')
    await user.type(screen.getByLabelText('Summary *'), 'Queries return errors.')
    await user.click(within(dialog()).getByRole('button', { name: 'Declare incident' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await saved()).incidents.some((incident) => incident.title === 'Search is down' && incident.status === 'investigating')).toBe(true)

    await user.click(screen.getByRole('button', { name: 'Post update for Search is down' }))
    await user.selectOptions(screen.getByLabelText('New status *'), 'identified')
    await user.type(screen.getByLabelText('Update message *'), 'Index is corrupt.')
    await user.click(screen.getByRole('button', { name: 'Post update' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await saved()).incidents.find((incident) => incident.title === 'Search is down')).toMatchObject({ status: 'identified', updates: [{ message: 'Index is corrupt.' }] })

    await user.click(screen.getByRole('button', { name: 'Resolve Search is down' }))
    expect(screen.getByLabelText('New status *')).toHaveValue('resolved')
    await user.type(screen.getByLabelText('Update message *'), 'Index rebuilt.')
    await user.click(screen.getByRole('button', { name: 'Post update' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await saved()).incidents.find((incident) => incident.title === 'Search is down')!.status).toBe('resolved')
    expect(screen.queryByRole('button', { name: 'Resolve Search is down' })).not.toBeInTheDocument()
  })

  it('asks before deleting a service, says what goes with it, and cancels cleanly', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Delete Payments' }))
    expect(dialog()).toHaveTextContent('Delete Payments?')
    expect(dialog()).toHaveTextContent(/Payments has \d+ incidents? with \d+ timeline updates?\. They are deleted with it\./)
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus()
    expect(await axe(dialog())).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect((await saved()).services).toHaveLength(3)

    await user.click(screen.getByRole('button', { name: 'Delete Payments' }))
    await user.click(screen.getByRole('button', { name: 'Delete service' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const after = await saved()
    expect(after.services.map((service) => service.id)).toEqual(['svc-api', 'svc-web'])
    expect(after.incidents.every((incident) => incident.serviceId !== 'svc-pay')).toBe(true)
  })

  it('asks before deleting an incident', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Delete Elevated response times' }))
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((await saved()).incidents.some((incident) => incident.id === 'inc-latency')).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Delete Elevated response times' }))
    await user.click(screen.getByRole('button', { name: 'Delete incident' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await saved()).incidents.some((incident) => incident.id === 'inc-latency')).toBe(false)
  })

  it('saves the page title', async () => {
    const { user } = await open()
    const input = screen.getByLabelText('Page title')
    expect(screen.getByRole('button', { name: 'Save title' })).toBeDisabled()
    await user.clear(input)
    await user.type(input, 'Acme status')
    await user.click(screen.getByRole('button', { name: 'Save title' }))
    await waitFor(async () => expect((await saved()).title).toBe('Acme status'))
  })

  it('returns focus to the button that opened a dialog, or to the heading when that button is gone', async () => {
    const { user } = await open()
    const opener = screen.getByRole('button', { name: 'Register service' })
    await user.click(opener)
    await user.keyboard('{Escape}')
    expect(opener).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Delete Payments' }))
    await user.click(screen.getByRole('button', { name: 'Delete service' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { level: 1 })).toHaveFocus()
  })

  it('keeps focus inside a dialog and closes it with Escape', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    expect(dialog()).toContainElement(document.activeElement as HTMLElement)
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    await user.tab({ shift: true })
    expect(dialog()).toContainElement(document.activeElement as HTMLElement)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('exports', () => {
  it('downloads status.html built from the saved workspace', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: /Export status\.html/ }))
    expect(files.downloadFile).toHaveBeenCalledTimes(1)
    const [name, content, type] = files.downloadFile.mock.calls[0]
    expect(name).toBe('status.html')
    expect(type).toBe('text/html;charset=utf-8')
    expect(content).toContain('<!doctype html>')
    expect(content).toContain('Northstar status')
  })

  it('downloads status.json and clears the backup reminder', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    expect(await screen.findByText(/1 change since your last backup/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Export status\.json/ }))
    const [name, content, type] = files.downloadFile.mock.calls[0]
    expect([name, type]).toEqual(['status.json', 'application/json'])
    expect(parseWorkspace(content).services.map((service) => service.name)).toContain('Search')
    expect(screen.queryByText(/since your last backup/)).not.toBeInTheDocument()
  })
})

describe('import', () => {
  it('states what will be replaced, then replaces only after confirmation', async () => {
    const incoming: Workspace = { ...emptyWorkspace(), title: 'Imported page' }
    importer.importStatus.mockResolvedValue(incoming)
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: /Import status\.json/ }))
    const input = screen.getByLabelText('status.json file')
    await user.upload(input, new File(['{}'], 'backup.json', { type: 'application/json' }))
    expect(await screen.findByText('This replaces your saved workspace')).toBeInTheDocument()
    expect(dialog()).toHaveTextContent('Saved now: 3 services')
    expect(dialog()).toHaveTextContent('In backup.json: Imported page, 0 services, 0 incidents, 0 timeline updates')
    expect((await saved()).title).toBe('Northstar status')
    expect(await axe(dialog())).toHaveNoViolations()
    await user.click(screen.getByRole('button', { name: 'Replace saved workspace' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await saved()).title).toBe('Imported page')
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('No services listed yet')
  })

  it('names the file and the problem when it cannot be imported, and changes nothing', async () => {
    importer.importStatus.mockRejectedValue(new Error('backup.json: services[0].status must be one of operational, degraded, outage, maintenance'))
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: /Import status\.json/ }))
    await user.upload(screen.getByLabelText('status.json file'), new File(['x'], 'backup.json'))
    expect(await screen.findByRole('alert')).toHaveTextContent('backup.json: services[0].status must be one of')
    expect(screen.getByRole('button', { name: 'Replace saved workspace' })).toBeDisabled()
    expect((await saved()).title).toBe('Northstar status')
  })
})

describe('clearing and recovery', () => {
  it('clears the workspace only after confirmation', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Clear workspace' }))
    expect(dialog()).toHaveTextContent('This deletes 3 services, 4 incidents')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect((await saved()).services).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: 'Clear workspace' }))
    await user.click(within(dialog()).getByRole('button', { name: 'Clear workspace' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await screen.findByText('No services yet. Register one to start your status page.')).toBeInTheDocument()
    expect(await loadWorkspace()).toBeNull()
  })

  async function corrupt() {
    await seed(sample())
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open('pulseops-local', 1)
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const database = request.result
        const transaction = database.transaction('settings', 'readwrite')
        transaction.objectStore('settings').put({ version: 1, data: { schema: 'pulseops.status', version: 1, title: '', services: [], incidents: [] }, revision: 50 }, 'workspace')
        transaction.oncomplete = () => { database.close(); resolve() }
        transaction.onerror = () => reject(transaction.error)
      }
    })
  }

  it('explains unreadable saved data, changes nothing, and offers clear and retry', async () => {
    await corrupt()
    const user = userEvent.setup()
    const { container } = render(<LocalStatus />)
    expect(await screen.findByRole('heading', { name: 'Your saved workspace cannot be read' })).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('title must be non-empty text')
    expect(screen.queryByRole('button', { name: /Export/ })).not.toBeInTheDocument()
    expect((await axe(container)).violations).toEqual([])

    await user.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('title must be non-empty text')

    await user.click(screen.getByRole('button', { name: 'Clear workspace' }))
    expect(dialog()).toHaveTextContent('unreadable saved data')
    await user.click(within(dialog()).getByRole('button', { name: 'Clear workspace' }))
    expect(await screen.findByText('No services yet. Register one to start your status page.')).toBeInTheDocument()
  })
})

describe('other tabs', () => {
  it('warns when another tab saved, and reloads the newer version on request', async () => {
    const { user } = await open()
    await saveWorkspace({ ...sample(), title: 'Changed elsewhere' })
    const other = new BroadcastChannel('pulseops-workspace')
    act(() => other.postMessage({ type: 'workspace-changed', from: 'another-tab' }))
    expect(await screen.findByText(/changed in another tab/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reload saved workspace' }))
    await waitFor(() => expect(screen.queryByText(/changed in another tab/)).not.toBeInTheDocument())
    expect(screen.getByLabelText('Page title')).toHaveValue('Changed elsewhere')
    other.close()
  })

  it('refuses a stale edit with an explanation and keeps what was typed', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')
    await saveWorkspace({ ...sample(), title: 'Changed elsewhere' })
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Another tab saved a newer version')
    expect(screen.getByLabelText('Name *')).toHaveValue('Search')
    expect((await saved()).title).toBe('Changed elsewhere')
    expect((await saved()).services).toHaveLength(3)
  })
})
