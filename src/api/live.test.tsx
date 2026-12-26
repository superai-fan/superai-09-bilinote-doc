import { afterEach, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import App from '../App'
import { defaultBridgeUrl } from './bridge'

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear() })

it('renders a real stream result and closes the EventSource on completion', async () => {
  localStorage.clear()
  const queued = { job_id: 'test-job', stage: 'queued', progress: 0, title: 'Talk', platform: 'youtube', source_url_or_file: 'https://youtu.be/example', rag_indexed: false }
  const request = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'ok', mode: 'proxy' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => queued })
  vi.stubGlobal('fetch', request)
  let stream: StubStream | undefined
  class StubStream extends EventTarget {
    close = vi.fn()
    constructor(public url: string) { super(); stream = this }
  }
  vi.stubGlobal('EventSource', StubStream)
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '实时桥接' }))
  await screen.findByText(/实时桥接 · proxy/)
  fireEvent.change(screen.getByLabelText('来源链接或本地文件'), { target: { value: queued.source_url_or_file } })
  fireEvent.click(screen.getByRole('button', { name: '运行实时任务' }))
  await waitFor(() => expect(stream?.url).toBe(`${defaultBridgeUrl}/api/jobs/test-job/events`))
  expect(JSON.parse(request.mock.calls[1][1].body)).toMatchObject({ platform: 'youtube', video_url: queued.source_url_or_file })
  act(() => { stream!.dispatchEvent(new MessageEvent('completed', { data: JSON.stringify({ ...queued, stage: 'completed', progress: 100, markdown: '# Live result' }) })) })
  expect(await screen.findByText('# Live result')).toBeInTheDocument()
  expect(stream?.close).toHaveBeenCalledOnce()
})

it('returns to Demo with a visible message when the bridge is offline', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: '实时桥接' }))
  expect(await screen.findByRole('status')).toHaveTextContent('已切回演示模式')
  expect(screen.getByRole('button', { name: '运行演示任务' })).toBeEnabled()
})
