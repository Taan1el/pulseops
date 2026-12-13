import { parseWorkspace } from './status.js'

interface ParseRequest { id: number; file: File }
interface ParseResponse { id: number; workspace?: ReturnType<typeof parseWorkspace>; error?: string }

self.addEventListener('message', async (event: MessageEvent<ParseRequest>) => {
  const { id, file } = event.data
  const response: ParseResponse = { id }
  try {
    response.workspace = parseWorkspace(await file.text())
  } catch (error) {
    response.error = error instanceof Error ? error.message : 'Could not read workspace file'
  }
  self.postMessage(response)
})
