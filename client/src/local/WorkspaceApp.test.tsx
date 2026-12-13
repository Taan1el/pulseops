import 'fake-indexeddb/auto'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { axe } from '../test/axe'
import { clearWorkspace, loadMode, saveMode } from './workspace'

vi.mock('../App', () => ({ default: () => <main><h1>Sample dashboard</h1></main> }))

async function load(localBuild: boolean) {
  vi.stubEnv('VITE_DEMO_MODE', localBuild ? 'true' : 'false')
  vi.resetModules()
  return (await import('./WorkspaceApp')).WorkspaceApp
}

beforeEach(async () => {
  await clearWorkspace()
  await saveMode('sample')
})
afterEach(() => vi.unstubAllEnvs())

describe('workspace app', () => {
  it('renders only the dashboard outside the published build', async () => {
    const WorkspaceApp = await load(false)
    render(<WorkspaceApp />)
    expect(screen.getByRole('heading', { name: 'Sample dashboard' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Data source' })).not.toBeInTheDocument()
  })

  it('starts on sample data and remembers the choice of your own workspace', async () => {
    const WorkspaceApp = await load(true)
    const user = userEvent.setup()
    const first = render(<WorkspaceApp />)
    expect(await screen.findByRole('heading', { name: 'Sample dashboard' })).toBeInTheDocument()
    expect((await axe(first.container)).violations).toEqual([])
    await user.selectOptions(screen.getByRole('combobox', { name: 'Data source' }), 'workspace')
    expect(await screen.findByText('No services yet. Register one to start your status page.')).toBeInTheDocument()
    await waitFor(async () => expect(await loadMode()).toBe('workspace'))
    first.unmount()

    render(<WorkspaceApp />)
    expect(await screen.findByText('No services yet. Register one to start your status page.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Data source' })).toHaveValue('workspace')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Data source' }), 'sample')
    expect(await screen.findByRole('heading', { name: 'Sample dashboard' })).toBeInTheDocument()
  })
})
