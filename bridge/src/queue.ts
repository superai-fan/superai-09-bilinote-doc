import { randomUUID } from 'node:crypto'
import type { ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import type { ViralConversionJob as Job } from './contract.js'
import { HttpError, type Task } from './input.js'
import { createAdapter, type AdapterOptions } from './upstreamAdapter.js'

export interface QueueOptions extends AdapterOptions { concurrency?: number }
interface Entry {
  task: Task
  job: Job
  controller: AbortController
  listeners: Set<ServerResponse>
  frames: string[]
}
function frame(job: Job) {
  const event = job.stage === 'completed' ? 'completed' : job.stage === 'failed' ? (job.error === 'cancelled' ? 'cancelled' : 'failed') : 'progress'
  const log = { job_id: job.job_id, message: job.error || job.stage, progress: job.progress }
  return `event: log\ndata: ${JSON.stringify(log)}\n\nevent: ${event}\ndata: ${JSON.stringify(job)}\n\n`
}

export class JobQueue {
  readonly adapter: ReturnType<typeof createAdapter>
  private readonly concurrency: number
  private readonly active = new Map<string, Entry>()
  private readonly pending = new Set<Entry>()
  private running = 0

  constructor(private db: DatabaseSync, options: QueueOptions) {
    this.adapter = createAdapter(options)
    this.concurrency = options.concurrency ?? 2
    if (!Number.isSafeInteger(this.concurrency) || this.concurrency < 1) throw new Error('Invalid concurrency')
    db.exec('CREATE TABLE IF NOT EXISTS history (id TEXT PRIMARY KEY, job TEXT NOT NULL)')
  }
  metrics() { return { queued: this.pending.size, running: this.running, concurrency: this.concurrency } }
  list(): Job[] {
    const history = this.db.prepare('SELECT job FROM history ORDER BY rowid DESC').all()
    return [...Array.from(this.active.values(), entry => entry.job).reverse(), ...history.map(row => JSON.parse(String(row.job)))]
  }
  get(id: string): Job {
    const entry = this.active.get(id)
    if (entry) return entry.job
    const row = this.db.prepare('SELECT job FROM history WHERE id = ?').get(id)
    if (!row) throw new HttpError(404, 'Unknown job')
    return JSON.parse(String(row.job))
  }
  enqueue(task: Task): Job {
    const { request, title } = task
    const job: Job = {
      job_id: randomUUID(), created_at: new Date().toISOString(), title,
      upstream_engine: this.adapter.mode === 'mock' ? 'mock' : task.engine,
      platform: request.platform, source_url_or_file: request.video_url, style: request.style,
      stage: 'queued', progress: 0, rag_indexed: false,
    }
    const entry: Entry = { task, job, controller: new AbortController(), listeners: new Set(), frames: [frame(job)] }
    this.active.set(job.job_id, entry)
    this.pending.add(entry)
    queueMicrotask(() => this.drain())
    return job
  }
  private drain() {
    while (this.running < this.concurrency && this.pending.size) {
      const entry = this.pending.values().next().value!
      this.pending.delete(entry)
      this.running++
      void this.execute(entry)
    }
  }
  private async execute(entry: Entry) {
    const { signal } = entry.controller
    try {
      const result = await this.adapter.run(entry.task, (stage, progress) => {
        if (signal.aborted || progress <= entry.job.progress) return
        entry.job = { ...entry.job, stage, progress }
        const message = frame(entry.job)
        entry.frames.push(message)
        for (const client of entry.listeners) client.write(message)
      }, signal)
      if (!signal.aborted) this.finish(entry, { ...entry.job, ...result, stage: 'completed', progress: 100 })
    } catch {
      // Do not relay upstream response bodies, URLs or configuration to a client.
      if (!signal.aborted) this.finish(entry, { ...entry.job, stage: 'failed', error: 'Conversion failed' })
    } finally {
      this.running--
      this.drain()
    }
  }
  private finish(entry: Entry, job: Job) {
    this.db.prepare('INSERT INTO history VALUES (?, ?)').run(job.job_id, JSON.stringify(job))
    this.active.delete(job.job_id)
    const message = frame(job)
    for (const client of entry.listeners) client.end(message)
    entry.listeners.clear()
    return job
  }
  cancel(id: string) {
    const entry = this.active.get(id)
    if (!entry) return this.get(id)
    this.pending.delete(entry)
    entry.controller.abort()
    // The contract has no cancelled stage. Distinguish it by error and SSE event.
    return this.finish(entry, { ...entry.job, stage: 'failed', error: 'cancelled' })
  }
  subscribe(id: string, response: ServerResponse) {
    const job = this.get(id)
    const entry = this.active.get(id)
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no', Connection: 'keep-alive',
    })
    if (!entry) return response.end(frame(job))
    // Replay bounded stage transitions so a fast first step is never lost.
    response.write(entry.frames.join(''))
    entry.listeners.add(response)
    const heartbeat = setInterval(() => response.write(': heartbeat\n\n'), 15000)
    response.once('close', () => { clearInterval(heartbeat); entry.listeners.delete(response) })
  }
  close() { for (const id of this.active.keys()) this.cancel(id) }
}
