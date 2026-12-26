import { afterEach, describe, expect, it, vi } from 'vitest'
import { createServer, type Server } from 'node:http'
import { once } from 'node:events'
import { createBridge, type BridgeOptions } from '../src/server.js'

const servers: Server[] = []
async function listen(server: Server) {
  servers.push(server)
  server.listen({ port: 0, host: '127.0.0.1' })
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('No port')
  return `http://127.0.0.1:${address.port}`
}
afterEach(async () => {
  for (const server of servers.splice(0).reverse()) {
    const closed = once(server, 'close')
    server.close()
    server.closeAllConnections()
    await closed
  }
})
async function bridge(options: BridgeOptions = {}) {
  const base = await listen(createBridge({ upstreamBaseUrl: '', concurrency: 1, stepMs: 35, pollMs: 5, ...options }))
  const get = (path: string) => fetch(`${base}/api${path}`, { signal: AbortSignal.timeout(3500) })
  const post = (path: string, body: unknown = {}) => fetch(`${base}/api${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  return { base, get, post }
}
function frames(body: string) {
  return body.trim().split('\n\n').map(part => {
    const [event, data] = part.split('\n')
    return { event: event.slice(7), data: JSON.parse(data.slice(6)) }
  })
}
const source = { video_url: 'https://youtu.be/example', style: 'wechat_deep' }

describe('bridge over TCP', () => {
  it('reports queue health and allows the local Vite origin', async () => {
    const { base, get } = await bridge()
    expect(await (await get('/health')).json()).toEqual({ status: 'ok', mode: 'mock', queue: { running: 0, queued: 0, concurrency: 1 } })
    const origin = 'http://localhost:5173'
    const res = await fetch(base + '/api/jobs', { method: 'OPTIONS', headers: { origin } })
    expect(res.status).toBe(204)
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(origin)
    expect((await get('/jobs/unknown/events')).status).toBe(404)
  })
  it('rejects malformed JSON and invalid inputs without changing the queue or presets', async () => {
    const { base, get, post } = await bridge()
    const before = await (await get('/presets')).json()
    for (const path of ['/jobs', '/presets']) {
      const malformed = await fetch(`${base}/api${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: '{',
      })
      expect(malformed.status).toBe(400)
      expect(await malformed.json()).toEqual({ error: 'Malformed JSON' })
      for (const body of [null, {}, 42, []]) expect((await post(path, body)).status).toBe(400)
    }
    for (const body of [{ video_url: '   ' }, { ...source, style: 'invalid' }, { ...source, link: 1 },
      { ...source, grid_size: [1, -1] }, { jobs: [] }, { jobs: Array(101).fill(source) }]) {
      expect((await post('/jobs', body)).status).toBe(400)
    }
    expect((await post('/presets', { name: '   ' })).status).toBe(400)
    expect(await (await get('/jobs')).json()).toEqual([])
    expect(await (await get('/presets')).json()).toEqual(before)
  })
  it('returns 404 for unknown jobs, cancellation targets and preset IDs', async () => {
    const { base, get, post } = await bridge()
    expect((await get('/jobs/missing')).status).toBe(404)
    expect((await post('/jobs/missing/cancel')).status).toBe(404)
    expect((await fetch(`${base}/api/presets/missing`, { method: 'DELETE' })).status).toBe(404)
    expect((await post('/jobs', { ...source, preset_id: 'missing' })).status).toBe(404)
    expect(await (await get('/jobs')).json()).toEqual([])
  })
  it('allows loopback CORS on actual responses but rejects non-local origins', async () => {
    const { base } = await bridge()
    for (const origin of ['http://127.0.0.1:5173', 'http://localhost:5173', 'http://[::1]:5173']) {
      const response = await fetch(`${base}/api/bridge/health`, { headers: { origin } })
      expect(response.status).toBe(200)
      expect(response.headers.get('access-control-allow-origin')).toBe(origin)
      expect(response.headers.get('vary')).toBe('Origin')
    }
    const rejected = await fetch(`${base}/api/health`, { headers: { origin: 'https://example.test' } })
    expect(rejected.status).toBe(403)
    expect(rejected.headers.has('access-control-allow-origin')).toBe(false)
  })
  it('cleans up a disconnected SSE heartbeat without cancelling the job and supports resubscription', async () => {
    const { get, post } = await bridge({ stepMs: 1000 })
    const { job_id } = await (await post('/jobs', source)).json()
    const path = `/jobs/${job_id}`
    const intervals = vi.spyOn(globalThis, 'setInterval')
    const cleared = vi.spyOn(globalThis, 'clearInterval')
    try {
      const stream = await get(`${path}/events`)
      const index = intervals.mock.calls.findIndex(([, ms]) => ms === 15000)
      expect(index).toBeGreaterThanOrEqual(0)
      const heartbeat = intervals.mock.results[index].value
      await stream.body!.cancel()
      await vi.waitFor(() => expect(cleared.mock.calls.some(([timer]) => timer === heartbeat)).toBe(true))
    } finally {
      intervals.mockRestore()
      cleared.mockRestore()
    }
    expect((await (await get('/health')).json()).queue.running).toBe(1)
    const resumed = await get(`${path}/events`)
    const cancelled = await (await post(`${path}/cancel`)).json()
    expect(cancelled).toMatchObject({ stage: 'failed', error: 'cancelled' })
    expect(frames(await resumed.text()).at(-1)).toEqual({ event: 'cancelled', data: cancelled })
    expect(await (await post(`${path}/cancel`)).json()).toEqual(cancelled)
    expect(await (await get('/jobs')).json()).toEqual([cancelled])
  })
  it('creates, applies, and deletes a preset', async () => {
    const { base, get, post } = await bridge()
    const created = await post('/presets', { name: 'Outline', style: 'mindmap', prompt: 'Use headings' })
    expect(created.status).toBe(201)
    const preset = await created.json()
    expect(await (await get('/presets')).json()).toContainEqual(preset)
    const job = await (await post('/jobs', { source_url_or_file: 'clip.wav', preset_id: preset.id })).json()
    expect(job.style).toBe('mindmap')
    expect((await fetch(`${base}/api/presets/${preset.id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await (await get('/presets')).json()).not.toContainEqual(preset)
  })
  it('streams before completion, logs each stage, persists the final job, and ends late subscriptions', async () => {
    const { get, post } = await bridge()
    const queued = await post('/jobs', source)
    expect(queued.status).toBe(202)
    const job = await queued.json()
    expect(job).toMatchObject({ stage: 'queued', platform: 'youtube', progress: 0, upstream_engine: 'mock' })
    const path = `/jobs/${job.job_id}`
    const stream = await get(`${path}/events`)
    expect(stream.headers.get('content-type')).toContain('text/event-stream')
    const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
    let body = (await reader.read()).value!
    expect(body).toContain('event: progress')
    expect(body).not.toContain('event: completed')
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) break
      body += chunk.value
    }
    const messages = frames(body)
    expect(messages.filter(m => m.event === 'log')).toHaveLength(7)
    expect(messages.filter(m => m.event === 'progress').map(m => m.data.stage)).toEqual([
      'queued', 'ingesting', 'transcribing', 'screenshotting', 'synthesizing', 'indexing',
    ])
    const last = messages.at(-1)!
    expect(last).toMatchObject({ event: 'completed', data: { job_id: job.job_id, progress: 100, markdown: expect.stringContaining('wechat_deep') } })
    expect(await (await get(path)).json()).toEqual(last.data)
    expect(await (await post(`${path}/cancel`)).json()).toEqual(last.data)
    expect(await (await get('/jobs')).json()).toEqual([last.data])
    expect(frames(await (await get(`${path}/events`)).text()).at(-1)).toEqual(last)
  })
  it('accepts the dedicated batch endpoint and validates it atomically', async () => {
    const { get, post } = await bridge({ concurrency: 1 })
    const accepted = await post('/batch', { jobs: [source, { ...source, style: 'mindmap' }] })
    expect(accepted.status).toBe(202)
    expect(await accepted.json()).toHaveLength(2)
    expect((await post('/batch', { jobs: [source, {}] })).status).toBe(400)
    expect((await post('/batch', { jobs: [] })).status).toBe(400)
    expect((await post('/batch', [])).status).toBe(400)
    expect(await (await get('/jobs')).json()).toHaveLength(2)
  })
  it('validates batches atomically, cancels queued and running jobs and frees the worker', async () => {
    const { get, post } = await bridge({ stepMs: 200 })
    expect((await post('/jobs', [source, {}])).status).toBe(400)
    expect(await (await get('/jobs')).json()).toEqual([])
    const [first, second] = await (await post('/jobs', { jobs: [source, source] })).json()
    expect((await (await get('/health')).json()).queue).toMatchObject({ running: 1, queued: 1 })
    const stream = await get(`/jobs/${first.job_id}/events`)
    for (const job of [second, first]) {
      const result = await (await post(`/jobs/${job.job_id}/cancel`)).json()
      expect(result).toMatchObject({ stage: 'failed', error: 'cancelled' })
      expect(await (await get(`/jobs/${job.job_id}`)).json()).toEqual(result)
    }
    expect(frames(await stream.text()).at(-1)?.event).toBe('cancelled')
    expect((await (await get('/health')).json()).queue).toMatchObject({ running: 0, queued: 0 })
  })
  it('maps BiliNote submission, status polling and terminal failure without leaking upstream errors', async () => {
    const requests: Array<[string, unknown]> = []
    let polls = 0
    const upstreamBaseUrl = await listen(createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      requests.push([req.url!, body && JSON.parse(body)])
      const replies = [{ status: 'TRANSCRIBING' }, { status: 'SUCCESS', result: { markdown: '# Article', video_info: { title: 'Talk' } } }, { status: 'FAILED', error: 'internal details' }]
      res.end(JSON.stringify({ data: req.method === 'POST' ? { task_id: 'task1' } : replies[polls++] }))
    }))
    const { get, post } = await bridge({ upstreamBaseUrl })
    expect((await (await get('/health')).json()).mode).toBe('proxy')
    const run = async () => {
      const job = await (await post('/jobs', { ...source, screenshot: true, settings: { unwanted: 'field' } })).json()
      return frames(await (await get(`/jobs/${job.job_id}/events`)).text()).at(-1)
    }
    expect(await run()).toMatchObject({ event: 'completed', data: { upstream_engine: 'bilinote', markdown: '# Article', title: 'Talk' } })
    expect(requests[0]).toEqual(['/api/generate_note', expect.objectContaining({ ...source, screenshot: true, platform: 'youtube' })])
    expect(requests[0][1]).not.toHaveProperty('settings')
    expect(requests[1][0]).toBe('/api/task_status/task1')
    expect(await run()).toMatchObject({ event: 'failed', data: { error: 'Conversion failed' } })
  })
  it('converts Media2Doc ASR timestamps and forwards the transcript into Markdown generation', async () => {
    const calls: Array<[string, unknown]> = []
    const upstreamBaseUrl = await listen(createServer(async (req, res) => {
      let body = ''
      for await (const chunk of req) body += chunk
      calls.push([req.url!, body && JSON.parse(body)])
      res.setHeader('Content-Type', 'application/json')
      const replies = [{ task_id: 'voice' }, { status: 'SUCCESS', result: { utterances: [{ start_time: 500, end_time: 2000, text: 'Hello' }] } }, { markdown: '# Hello' }]
      res.end(JSON.stringify({ code: 200, success: true, data: replies[calls.length - 1] }))
    }))
    const { post, get } = await bridge({ upstreamBaseUrl })
    const job = await (await post('/jobs', { upstream_engine: 'media2doc', video_url: 'voice.mp3' })).json()
    const messages = frames(await (await get(`/jobs/${job.job_id}/events`)).text())
    expect(messages.at(-1)?.data).toMatchObject({ markdown: '# Hello', transcript: { segments: [{ start: 0.5, end: 2, text: 'Hello' }] } })
    expect(calls[0]).toEqual(['/api/v1/audio/transcription-tasks', { filename: 'voice.mp3' }])
    expect(calls[1][0]).toBe('/api/v1/audio/transcription-tasks/voice')
    expect(calls[2]).toEqual(['/api/v1/llm/markdown-generation', expect.objectContaining({ messages: [expect.anything(), { role: 'user', content: 'Hello' }] })])
  })
})
