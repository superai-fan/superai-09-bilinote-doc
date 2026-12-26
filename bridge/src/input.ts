import { randomUUID } from 'node:crypto'
import { detectPlatform, type GenerateNoteRequest, type Preset, type PrefetchedTranscript, type ViralStylePreset } from './contract.js'

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message) }
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new HttpError(400, 'Expected an object')
  return value as Record<string, unknown>
}
function text(value: unknown, fallback?: string) {
  if (value === undefined && fallback !== undefined) return fallback
  if (typeof value !== 'string' || (!value.trim() && fallback === undefined)) throw new HttpError(400, 'Expected text')
  return value.trim()
}
function choice<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!allowed.includes(value as T)) throw new HttpError(400, `Expected one of: ${allowed.join(', ')}`)
  return value as T
}
function flag(value: unknown) {
  if (value !== undefined && typeof value !== 'boolean') throw new HttpError(400, 'Expected a boolean')
  return value
}
function positive(value: unknown) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new HttpError(400, 'Expected a positive integer')
  return value
}
export const styles: ViralStylePreset[] = ['xiaohongshu', 'wechat_deep', 'knowledge_note', 'mindmap', 'short_video_script', 'concise_summary', 'academic', 'custom']
export function preset(value: unknown): Preset {
  const p = object(value)
  return { id: randomUUID(), name: text(p.name), style: choice(p.style ?? 'custom', styles), prompt: text(p.prompt ?? p.extras, '') }
}
export function transcript(value: unknown): PrefetchedTranscript {
  const t = object(value)
  if (!Array.isArray(t.segments)) throw new HttpError(400, 'Expected transcript segments')
  const segments = t.segments.map(item => {
    const { start, end, text: line } = object(item)
    if (typeof start !== 'number' || typeof end !== 'number' || !Number.isFinite(start + end) || start < 0 || end < start) {
      throw new HttpError(400, 'Invalid segment times')
    }
    return { start, end, text: text(line, '') }
  })
  return { segments, language: text(t.language, 'auto'), full_text: text(t.full_text, segments.map(s => s.text).join('\n')) }
}
export interface Task {
  engine: 'bilinote' | 'media2doc'
  title: string
  request: GenerateNoteRequest & { style: ViralStylePreset }
}
export function task(value: unknown, lookup: (id: string) => Preset | undefined): Task {
  const p = object(value)
  const selected = p.preset_id === undefined ? undefined : lookup(text(p.preset_id))
  if (p.preset_id !== undefined && !selected) throw new HttpError(404, 'Unknown preset')
  const source = text(p.video_url ?? p.source_url_or_file ?? p.source ?? p.url)
  const platform = choice(p.platform ?? detectPlatform(source), ['bilibili', 'youtube', 'douyin', 'kuaishou', 'xiaoyuzhou', 'local'] as const)
  const engine = choice(p.upstream_engine ?? process.env.UPSTREAM_ENGINE ?? 'bilinote', ['bilinote', 'media2doc'] as const)
  const format = p.format
  if (format !== undefined && !Array.isArray(format)) throw new HttpError(400, 'Expected a format array')
  const grid = p.grid_size
  if (grid !== undefined && (!Array.isArray(grid) || grid.length !== 2)) throw new HttpError(400, 'Invalid grid')
  // Only forward the documented media fields, never a browser settings object.
  return {
    engine, title: text(p.title, source),
    request: {
      video_url: source, platform, quality: choice(p.quality ?? 'fast', ['fast', 'medium', 'slow'] as const),
      style: choice(p.style ?? selected?.style ?? 'knowledge_note', styles),
      extras: text(p.extras, selected?.prompt ?? ''), model_name: text(p.model_name, process.env.MODEL_ID ?? ''),
      provider_id: text(p.provider_id, process.env.PROVIDER_ID ?? ''),
      task_id: p.task_id === undefined ? undefined : text(p.task_id),
      link: flag(p.link), screenshot: flag(p.screenshot), video_understanding: flag(p.video_understanding),
      format: format?.map(v => choice(v, ['toc', 'link', 'screenshot', 'summary'] as const)),
      grid_size: grid && [positive(grid[0]), positive(grid[1])],
      video_interval: p.video_interval === undefined ? undefined : positive(p.video_interval),
      prefetched_transcript: p.prefetched_transcript == null ? undefined : transcript(p.prefetched_transcript),
    },
  }
}
