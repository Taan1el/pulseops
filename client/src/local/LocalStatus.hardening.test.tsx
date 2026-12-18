import 'fake-indexeddb/auto'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import fixture from './fixtures/status-workspace.json'
import { LocalStatus } from './LocalStatus'
import { parseWorkspace, type Workspace } from './status'
import { clearWorkspace, loadWorkspace, saveWorkspace } from './workspace'

const files = vi.hoisted(() => ({ downloadFile: vi.fn() }))
vi.mock('./files', () => files)

const sample = (): Workspace => parseWorkspace(JSON.stringify(fixture))

async function open() {
  await clearWorkspace()
  await saveWorkspace(sample())
  const user = userEvent.setup()
  render(<LocalStatus />)
  await screen.findByRole('heading', { level: 1 })
  return { user }
}

const dialog = () => screen.getByRole('dialog')

beforeEach(() => {
  vi.clearAllMocks()
  document.body.innerHTML = ''
})
afterEach(() => {
  vi.restoreAllMocks()
  Reflect.deleteProperty(navigator, 'storage')
})

describe('a write that fails because storage is full', () => {
  it('says so, points to the export, keeps what was typed and leaves the saved workspace alone', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')

    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
    })
    await user.click(screen.getByRole('button', { name: 'Save service' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Browser storage is full.')
    expect(alert).toHaveTextContent('Export status.json to keep a backup, free space in this browser, then try again.')
    expect(screen.getByLabelText('Name *')).toHaveValue('Search')
    expect(screen.getByLabelText('Description *')).toHaveValue('Site search')
    expect((await loadWorkspace<Workspace>())!.services).toHaveLength(3)

    // The page still works: the export is available and the same form saves once space is free.
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await loadWorkspace<Workspace>())!.services).toHaveLength(4)
  })

  it('names any other write failure and still offers the backup', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new DOMException('Disk failure.', 'UnknownError')
    })
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The change was not saved. Disk failure. Export status.json to keep a backup, then try again.')
  })
})

describe('asking the browser to keep the workspace', () => {
  it('asks once after the first save and says what the browser answered', async () => {
    const persist = vi.fn().mockResolvedValue(true)
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist, persisted: vi.fn().mockResolvedValue(false) } })
    const { user } = await open()
    expect(persist).not.toHaveBeenCalled()
    expect(screen.queryByText(/agreed to keep your workspace/)).not.toBeInTheDocument()

    for (const name of ['Search', 'Billing']) {
      await user.click(screen.getByRole('button', { name: 'Register service' }))
      await user.type(screen.getByLabelText('Name *'), name)
      await user.type(screen.getByLabelText('Description *'), `${name} service`)
      await user.click(screen.getByRole('button', { name: 'Save service' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    }
    expect(persist).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('This browser has agreed to keep your workspace until you clear site data.')).toBeInTheDocument()
  })

  it('warns plainly when the browser declines', async () => {
    Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist: vi.fn().mockResolvedValue(false) } })
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Register service' }))
    await user.type(screen.getByLabelText('Name *'), 'Search')
    await user.type(screen.getByLabelText('Description *'), 'Site search')
    await user.click(screen.getByRole('button', { name: 'Save service' }))
    expect(await screen.findByText(/did not promise to keep your workspace/)).toBeInTheDocument()
  })
})

describe('form errors', () => {
  it('lists every missing field in a summary that takes focus, links to each field and keeps the other values', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Declare incident' }))
    await user.type(screen.getByLabelText('Summary *'), 'Checkout is failing')
    await user.click(dialog().querySelector('button[type="submit"]')!)

    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    expect(within(summary).getByRole('heading', { name: 'There is a problem' })).toBeInTheDocument()
    const link = within(summary).getByRole('link', { name: 'Enter an incident title.' })
    expect(within(summary).queryByRole('link', { name: /summary/i })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Summary *')).toHaveValue('Checkout is failing')

    await user.click(link)
    expect(screen.getByLabelText('Incident title *')).toHaveFocus()
  })

  it('explains a start time in the future and where to fix it', async () => {
    const { user } = await open()
    await user.click(screen.getByRole('button', { name: 'Declare incident' }))
    await user.type(screen.getByLabelText('Incident title *'), 'Slow pages')
    await user.type(screen.getByLabelText('Summary *'), 'Pages take ten seconds')
    const started = screen.getByLabelText('Started at (your local time)')
    await user.type(started, '2099-01-01T10:00')
    await user.click(dialog().querySelector('button[type="submit"]')!)
    const summary = await screen.findByRole('alert')
    expect(summary).toHaveFocus()
    expect(within(summary).getByRole('link')).toHaveTextContent('The start time is in the future or not a valid date.')
  })
})
