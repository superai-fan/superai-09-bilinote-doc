import { setTimeout as delay } from 'node:timers/promises'
import type { Media2DocChatRequest, PrefetchedTranscript, ViralConversionJob } from './contract.js'
import { object, transcript, type Task } from './input.js'

type Stage = Exclude<ViralConversionJob['stage'], 'queued' | 'completed' | 'failed'>
type Report = (stage: Stage, progress: number) => void
type Result = Pick<ViralConversionJob, 'title' | 'markdown' | 'transcript' | 'cover_url' | 'duration_sec' | 'screenshots' | 'rag_indexed'>
export interface AdapterOptions { upstreamBaseUrl?: string; stepMs?: number; pollMs?: number }

async function simulate({ request, title }: Task, report: Report, signal: AbortSignal, step: number): Promise<Result> {
  const stages = ['ingesting', 'transcribing', 'screenshotting', 'synthesizing', 'indexing'] as const
  for (const [i, stage] of stages.entries()) {
    report(stage, 5 + 20 * i)
    await delay(step, undefined, { signal })
  }
  const line = `Offline preview · ${request.platform} · ${request.style}`
  const speech = request.prefetched_transcript ?? { language: 'en', full_text: line, segments: [{ start: 0, end: 5, text: line }] }
  return { title, markdown: `# ${title}\n\n${line}\n\n${speech.full_text}`, transcript: speech, rag_indexed: true }
}

function unwrap(value: unknown): unknown {
  const envelope = object(value)
  if (envelope.success === false || (typeof envelope.code === 'number' && envelope.code >= 400)) throw new Error('Upstream rejected request')
  return envelope.data ?? envelope
}
function taskId(data: Record<string, unknown>) {
  if (typeof data.task_id !== 'string' || !data.task_id) throw new Error('Missing upstream task ID')
  return encodeURIComponent(data.task_id)
}
function requireMarkdown(content: unknown): string {
  if (typeof content !== 'string' || !content.trim()) throw new Error('Missing upstream Markdown')
  return content
}
function contentFrom(value: unknown): unknown {
  if (typeof value === 'string') return value
  const data = object(value)
  if (Array.isArray(data.choices) && data.choices.length) {
    const choice = object(data.choices[0])
    return object(choice.message ?? choice.delta ?? {}).content
  }
  return data.markdown ?? data.content ?? data.text
}
async function markdown(response: Response) {
  const type = response.headers.get('content-type') ?? ''
  if (type.includes('application/json')) return requireMarkdown(contentFrom(unwrap(await response.json())))
  const body = await response.text()
  if (!type.includes('text/event-stream')) return requireMarkdown(body)
  const parts: string[] = []
  for (const line of body.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).replace(/^ /, '')
    if (data.trim() === '[DONE]') break
    if (!data.startsWith('{')) { parts.push(data); continue }
    const chunk = contentFrom(unwrap(JSON.parse(data)))
    if (typeof chunk === 'string') parts.push(chunk)
  }
  return requireMarkdown(parts.join(''))
}
const biliStages: Record<string, [Stage, number]> = {
  PENDING: ['ingesting', 5], PARSING: ['ingesting', 10], DOWNLOADING: ['ingesting', 15],
  TRANSCRIBING: ['transcribing', 30], SCREENSHOTTING: ['screenshotting', 50],
  SUMMARIZING: ['synthesizing', 65], FORMATTING: ['synthesizing', 75], SAVING: ['indexing', 90],
}
function mediaTranscript(value: unknown): PrefetchedTranscript {
  const data = object(value)
  if (!Array.isArray(data.utterances)) return transcript(data)
  // Volcengine utterance offsets are milliseconds; bridge times are seconds.
  const segments = data.utterances.map(item => {
    const u = object(item)
    return { start: Number(u.start_time) / 1000, end: Number(u.end_time) / 1000, text: u.text }
  })
  return transcript({ segments, language: data.language, full_text: data.text })
}

export function createAdapter(options: AdapterOptions) {
  const base = (options.upstreamBaseUrl ?? process.env.UPSTREAM_BASE_URL ?? '').trim().replace(/\/+$/, '')
  const mode = base ? 'proxy' : 'mock'
  async function run(task: Task, report: Report, abort: AbortSignal): Promise<Result> {
    if (!base) return simulate(task, report, abort, options.stepMs ?? 450)
    const signal = AbortSignal.any([abort, AbortSignal.timeout(30 * 60_000)])
    const wait = () => delay(options.pollMs ?? 1000, undefined, { signal })
    async function call(path: string, body?: unknown) {
      const response = await fetch(base + path, {
        signal, redirect: 'error', method: body ? 'POST' : 'GET',
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
      if (!response.ok) {
        await response.body?.cancel()
        throw new Error(`Upstream HTTP ${response.status}`)
      }
      return response
    }
    async function json(path: string, body?: unknown) {
      return object(unwrap(await (await call(path, body)).json()))
    }
    const { request, title } = task
    report('ingesting', 5)
    if (task.engine === 'media2doc') {
      let speech = request.prefetched_transcript
      if (!speech) {
        // The filename refers to an asset already uploaded to Media2Doc storage.
        const path = '/api/v1/audio/transcription-tasks'
        const id = taskId(await json(path, { filename: request.video_url }))
        report('transcribing', 25)
        while (!speech) {
          const data = await json(`${path}/${id}`)
          const status = String(data.status).toUpperCase()
          if (['FAILED', 'ERROR', 'CANCELLED'].includes(status)) throw new Error('ASR failed')
          if (data.result || data.utterances || data.transcript || ['SUCCESS', 'COMPLETED'].includes(status)) {
            speech = mediaTranscript(data.result ?? data.transcript ?? data)
          } else await wait()
        }
      }
      report('synthesizing', 65)
      const chat: Media2DocChatRequest = {
        model: request.model_name || undefined,
        messages: [
          { role: 'system', content: `Create a ${request.style} Markdown article. ${request.extras ?? ''}` },
          { role: 'user', content: speech.full_text },
        ],
      }
      const output = await markdown(await call('/api/v1/llm/markdown-generation', chat))
      return { title, transcript: speech, markdown: output, rag_indexed: false }
    }
    const id = taskId(await json('/api/generate_note', request))
    for (;;) {
      const data = await json(`/api/task_status/${id}`)
      const status = String(data.status).toUpperCase()
      if (status === 'SUCCESS') {
        const result = object(data.result ?? data)
        const info = object(result.video_info ?? result.metadata ?? result)
        return {
          title: typeof info.title === 'string' ? info.title : title,
          cover_url: typeof info.cover_url === 'string' ? info.cover_url : undefined,
          duration_sec: typeof info.duration_sec === 'number' ? info.duration_sec : undefined,
          markdown: requireMarkdown(result.markdown ?? result.note),
          transcript: result.transcript ? transcript(result.transcript) : request.prefetched_transcript ?? undefined,
          rag_indexed: result.rag_indexed === true,
        }
      }
      const stage = biliStages[status]
      if (!stage) throw new Error('Note generation failed')
      report(...stage)
      await wait()
    }
  }
  return { mode, run } as const
}
