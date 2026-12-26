import { useEffect, useMemo, useRef, useState } from 'react'
import type { DemoJob, Language, StylePreset } from '../types'
import { LiveBridgeAdapter, type Health, type JobRequest, type ViralConversionJob } from './bridge'

export type StudioJob = DemoJob & { live?: ViralConversionJob }
interface Subscription { close?: () => void; cancel?: () => Promise<ViralConversionJob> }

export function useBridge(url: string, language: Language, setJob: (job: StudioJob | null) => void) {
  const client = useMemo(() => new LiveBridgeAdapter(url), [url])
  const [mode, setMode] = useState<'demo' | 'live'>('demo')
  const [health, setHealth] = useState<Health | null>(null)
  const [notice, setNotice] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const active = useRef<Subscription | null>(null)
  const zh = language === 'zh'
  const offline = zh ? '桥接不可用，已切回演示模式。' : 'Bridge unavailable. Switched to Demo.'
  const failed = zh ? '桥接任务失败，请重试。' : 'Bridge job failed. Please retry.'

  useEffect(() => () => { active.current?.close?.(); active.current = null }, [])
  useEffect(() => {
    if (mode !== 'live') return
    let current = true
    setHealth(null)
    client.health().then(value => { if (current) setHealth(value) }).catch(() => {
      if (current && !active.current) { setMode('demo'); setNotice(offline) }
    })
    return () => { current = false }
  }, [mode, client, offline])

  function reset() {
    const previous = active.current
    active.current = null
    previous?.close?.()
    previous?.cancel?.().catch(() => setNotice(zh ? '未能确认取消。' : 'Cancellation not confirmed.'))
    setSubmitting(false)
    setJob(null)
    setNotice('')
  }
  function select(next: 'demo' | 'live') {
    if (mode === next) return
    reset()
    setMode(next)
  }
  async function start(input: JobRequest & { style: StylePreset }, fallback: () => void) {
    const session: Subscription = {}
    active.current = session
    setNotice('')
    setSubmitting(true)
    setJob(null)
    try {
      if (!health) setHealth(await client.health())
      if (typeof EventSource === 'undefined') throw new Error('SSE unavailable')
    } catch {
      if (active.current !== session) return
      active.current = null
      setMode('demo'); setNotice(offline); setSubmitting(false); fallback()
      return
    }
    if (active.current !== session) return
    function update(value: ViralConversionJob) {
      if (active.current !== session) return
      if (value.stage === 'failed') {
        active.current = null
        setJob(null); setNotice(value.error === 'cancelled' ? (zh ? '已取消' : 'Cancelled') : failed)
        return
      }
      if (value.stage === 'completed') active.current = null
      setJob({ id: value.job_id, title: value.title, platform: value.platform, source: value.source_url_or_file,
        stage: value.stage, style: input.style, progress: value.progress, ragIndexed: value.rag_indexed, live: value })
    }
    function lost() {
      if (active.current !== session) return
      active.current = null
      setSubmitting(false); setJob(null); setNotice(failed)
    }
    try {
      const initial = await client.enqueue(input)
      const id = initial.job_id
      if (active.current !== session) { await client.cancel(id); return }
      setSubmitting(false)
      session.cancel = () => client.cancel(id)
      update(initial)
      if (active.current !== session) return
      session.close = client.subscribe(id, update, () => {
        // A disconnect can race the last SSE frame. Recover a persisted result, never fabricate one.
        client.job(id).then(value => {
          if (value.stage === 'completed' || value.stage === 'failed') update(value)
          else lost()
        }).catch(lost)
      })
    } catch { lost() }
  }
  return { mode, select, reset, start, health, notice, submitting }
}
