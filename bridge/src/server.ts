import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import type { Health, Preset } from './contract.js'
import { HttpError, object, preset, styles, task } from './input.js'
import { JobQueue, type QueueOptions } from './queue.js'

async function readBody(req: IncomingMessage): Promise<unknown> {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') throw new HttpError(415, 'Expected application/json')
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 2 * 1024 * 1024) throw new HttpError(413, 'Request too large')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new HttpError(400, 'Malformed JSON') }
}
function send(res: ServerResponse, status: number, data?: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(data))
}

export interface BridgeOptions extends QueueOptions { database?: string }
export function createBridge(options: BridgeOptions = {}) {
  const db = new DatabaseSync(options.database ?? ':memory:')
  const queue = new JobQueue(db, options)
  db.exec('CREATE TABLE IF NOT EXISTS presets (id TEXT PRIMARY KEY, name TEXT, style TEXT, prompt TEXT)')
  const add = db.prepare('INSERT INTO presets VALUES (?, ?, ?, ?)')
  if (db.prepare('PRAGMA user_version').get()?.user_version === 0) {
    for (const style of styles) add.run(style, style, style, '')
    db.exec('PRAGMA user_version = 1')
  }
  const lookup = (id: string) => db.prepare('SELECT * FROM presets WHERE id = ?').get(id) as Preset | undefined

  async function route(req: IncomingMessage, res: ServerResponse) {
    const { origin } = req.headers
    if (origin) {
      if (!/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(origin)) throw new HttpError(403, 'Local clients only')
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    }
    const method = req.method
    if (method === 'OPTIONS') return send(res, 204)
    const path = new URL(req.url ?? '/', 'http://localhost').pathname.replace(/^\/api\/bridge\//, '/api/')
    if (path === '/api/health' && method === 'GET') {
      const health: Health = { status: 'ok', mode: queue.adapter.mode, queue: queue.metrics() }
      return send(res, 200, health)
    }
    if (path === '/api/presets') {
      if (method === 'GET') return send(res, 200, db.prepare('SELECT * FROM presets ORDER BY rowid').all())
      if (method === 'POST') {
        const p = preset(await readBody(req))
        add.run(p.id, p.name, p.style, p.prompt)
        return send(res, 201, p)
      }
    }
    const presetRoute = path.match(/^\/api\/presets\/([^/]+)$/)
    if (presetRoute && method === 'DELETE') {
      if (!db.prepare('DELETE FROM presets WHERE id = ?').run(presetRoute[1]).changes) throw new HttpError(404, 'Unknown preset')
      return send(res, 204)
    }
    if (path === '/api/jobs' || path === '/api/batch') {
      if (path === '/api/jobs' && method === 'GET') return send(res, 200, queue.list())
      if (method === 'POST') {
        const body = await readBody(req)
        const isBatchRoute = path === '/api/batch'
        const batch = Array.isArray(body) ? body : object(body).jobs
        if (batch === undefined && !isBatchRoute) return send(res, 202, queue.enqueue(task(body, lookup)))
        if (!Array.isArray(batch) || !batch.length || batch.length > 100) throw new HttpError(400, 'Expected 1–100 jobs')
        const tasks = batch.map(item => task(item, lookup))
        return send(res, 202, tasks.map(item => queue.enqueue(item)))
      }
    }
    const match = path.match(/^\/api\/jobs\/([^/]+)(?:\/(events|cancel))?$/)
    if (match) {
      const [, id, action] = match
      if (method === 'GET' && !action) return send(res, 200, queue.get(id))
      if (method === 'POST' && action === 'cancel') return send(res, 200, queue.cancel(id))
      if (method === 'GET' && action === 'events') return queue.subscribe(id, res)
    }
    throw new HttpError(404, 'Route not found')
  }
  const server = createServer((req, res) => {
    route(req, res).catch(error => {
      if (res.headersSent) return res.end()
      if (error instanceof HttpError) return send(res, error.status, { error: error.message })
      send(res, 500, { error: 'Bridge error' })
    })
  })
  server.once('close', () => { queue.close(); db.close() })
  return server
}
