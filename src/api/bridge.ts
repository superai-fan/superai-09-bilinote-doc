import type { Health, JobRequest, Preset, ViralConversionJob } from '../../bridge/src/contract'
export { detectPlatform } from '../../bridge/src/contract'
export type { Health, JobRequest, Preset, ViralConversionJob }

export const defaultBridgeUrl = 'http://127.0.0.1:8787'
export class LiveBridgeAdapter {
  private readonly base: string
  constructor(baseUrl = '') {
    this.base = (baseUrl.trim() || defaultBridgeUrl).replace(/\/+$/, '') + '/api'
  }
  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(this.base + path, {
      method, signal: AbortSignal.timeout(5000),
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`Bridge HTTP ${response.status}`)
    return response.status === 204 ? undefined as T : response.json()
  }
  async health() {
    const health = await this.request<Health>('/health')
    if (health.status !== 'ok' || !['mock', 'proxy'].includes(health.mode)) throw new Error('Invalid bridge')
    return health
  }
  presets() { return this.request<Preset[]>('/presets') }
  createPreset(preset: Omit<Preset, 'id'>) { return this.request<Preset>('/presets', 'POST', preset) }
  deletePreset(id: string) { return this.request<void>(`/presets/${encodeURIComponent(id)}`, 'DELETE') }
  jobs() { return this.request<ViralConversionJob[]>('/jobs') }
  job(id: string) { return this.request<ViralConversionJob>(`/jobs/${encodeURIComponent(id)}`) }
  enqueue(input: JobRequest) { return this.request<ViralConversionJob>('/jobs', 'POST', input) }
  batch(jobs: JobRequest[]) { return this.request<ViralConversionJob[]>('/batch', 'POST', { jobs }) }
  cancel(id: string) { return this.request<ViralConversionJob>(`/jobs/${encodeURIComponent(id)}/cancel`, 'POST') }
  subscribe(id: string, update: (job: ViralConversionJob) => void, disconnected: () => void) {
    const stream = new EventSource(`${this.base}/jobs/${encodeURIComponent(id)}/events`)
    const close = () => stream.close()
    const fail = () => { close(); disconnected() }
    for (const event of ['progress', 'completed', 'failed', 'cancelled']) {
      stream.addEventListener(event, message => {
        try {
          const job: ViralConversionJob = JSON.parse((message as MessageEvent).data)
          if (job.job_id !== id) return
          if (event !== 'progress') close()
          update(job)
        } catch { fail() }
      })
    }
    stream.onerror = fail
    return close
  }
}
