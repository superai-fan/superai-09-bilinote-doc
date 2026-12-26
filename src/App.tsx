import React, { useEffect, useRef, useState } from 'react'
import { defaultBridgeUrl, detectPlatform, LiveBridgeAdapter, type JobRequest, type Preset } from './api/bridge'
import { useBridge, type StudioJob } from './api/useBridge'
import { Activity, ArrowUpRight, Check, ChevronDown, CircleHelp, Copy as CopyIcon, Download, FileText, FolderOpen, Gauge, Globe2, Image, Languages, Link2, LoaderCircle, LockKeyhole, MessageCircle, Mic2, MoreHorizontal, Play, Plus, RotateCcw, Send, Settings as SettingsIcon, Sparkles, Square, SlidersHorizontal, Upload, X, Zap } from 'lucide-react'
import { copy } from './i18n'
import type { Copy } from './i18n'
import type { DemoJob, JobStage, Language, Settings, StylePreset, WorkbenchView } from './types'

const defaultSettings: Settings = {
  bilinoteBaseUrl: '', media2docBaseUrl: '', bridgeBaseUrl: '', llmBaseUrl: '', llmApiKey: '', llmModel: '', asrProvider: '', volcAucAppId: '', volcAucAccessToken: '', baiduTtsApiKey: '', baiduTtsSecretKey: '', bytedanceVideoApiKey: '', ocrEndpointUrl: '', ocrApiKey: '', bilibiliCookie: '', httpProxy: '',
}
const stages: JobStage[] = ['ingesting', 'transcribing', 'screenshotting', 'synthesizing', 'indexing']
const stageKeys: Record<JobStage, keyof Copy> = { queued: 'queued', ingesting: 'stage1', transcribing: 'stage2', screenshotting: 'stage3', synthesizing: 'stage4', indexing: 'stage5', completed: 'completed' }
const styleKeys: Record<StylePreset, keyof Copy> = { xiaohongshu: 'cards', wechat_deep: 'rendered', knowledge_note: 'transform', mindmap: 'mindmap', short_video_script: 'publish', custom: 'prompt' }
const settingsGroups: Array<{ title: keyof Copy; fields: Array<{ key: keyof Settings; label: keyof Copy; type?: string; placeholder?: string }> }> = [
  { title: 'upstream', fields: [{ key: 'bilinoteBaseUrl', label: 'baseUrl', placeholder: 'http://127.0.0.1:8483' }, { key: 'media2docBaseUrl', label: 'baseUrl', placeholder: 'http://127.0.0.1:8080' }, { key: 'bridgeBaseUrl', label: 'baseUrl', placeholder: defaultBridgeUrl }] },
  { title: 'llm', fields: [{ key: 'llmBaseUrl', label: 'baseUrl', placeholder: 'https://api.example.com/v1' }, { key: 'llmApiKey', label: 'apiKey', type: 'password', placeholder: 'sk-...' }, { key: 'llmModel', label: 'llmModel', placeholder: 'model-id' }] },
  { title: 'speech', fields: [{ key: 'asrProvider', label: 'asrProvider', placeholder: 'fast-whisper | groq | volcengine-auc' }, { key: 'volcAucAppId', label: 'volcAucAppId' }, { key: 'volcAucAccessToken', label: 'volcAucAccessToken', type: 'password' }] },
  { title: 'extensions', fields: [{ key: 'baiduTtsApiKey', label: 'baiduTtsApiKey', type: 'password' }, { key: 'baiduTtsSecretKey', label: 'baiduTtsSecretKey', type: 'password' }, { key: 'bytedanceVideoApiKey', label: 'bytedanceVideoApiKey', type: 'password' }] },
  { title: 'ocr', fields: [{ key: 'ocrEndpointUrl', label: 'ocrEndpointUrl' }, { key: 'ocrApiKey', label: 'ocrApiKey', type: 'password' }] },
  { title: 'network', fields: [{ key: 'bilibiliCookie', label: 'bilibiliCookie', type: 'password' }, { key: 'httpProxy', label: 'httpProxy', placeholder: 'http://127.0.0.1:7890' }] },
]

function stageForProgress(progress: number): JobStage {
  if (progress >= 100) return 'completed'
  return stages[Math.min(stages.length - 1, Math.floor(progress / 20))]
}
function safeSettings(): Settings {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem('superai-settings') ?? '{}') } } catch { return { ...defaultSettings } }
}

export default function App() {
  const [language, setLanguage] = useState<Language>('zh')
  const [view, setView] = useState<WorkbenchView>('article')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [presetsOpen, setPresetsOpen] = useState(false)
  const [batchOpen, setBatchOpen] = useState(false)
  const [settings, setSettings] = useState<Settings>(() => safeSettings())
  const [presets, setPresets] = useState<Preset[]>(() => {
    try { return JSON.parse(localStorage.getItem('superai-presets') ?? '[]') } catch { return [] }
  })
  const [batchItems, setBatchItems] = useState<Array<{ id: string; source: string; status: 'queued' | 'submitted' | 'completed' | 'failed'; jobId?: string }>>([])
  const [presetError, setPresetError] = useState('')
  const batchSourceRef = useRef<HTMLInputElement>(null)
  const [saved, setSaved] = useState(false)
  const [source, setSource] = useState('')
  const [style, setStyle] = useState<StylePreset>('xiaohongshu')
  const [job, setJob] = useState<StudioJob | null>(null)
  const bridge = useBridge(settings.bridgeBaseUrl, language, setJob)
  const { mode } = bridge
  const [quality, setQuality] = useState<NonNullable<JobRequest['quality']>>('fast')
  const [screenshot, setScreenshot] = useState(true)
  const [link, setLink] = useState(true)
  const [multimodal, setMultimodal] = useState(false)
  const [custom, setCustom] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [question, setQuestion] = useState('')
  const [asked, setAsked] = useState(false)
  const [exported, setExported] = useState(false)
  const c = copy[language]
  const isRunning = bridge.submitting || Boolean(job && job.progress < 100)
  const progress = job?.progress ?? 0

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setShortcutsOpen(true) }
      if (event.key === '?' && !['INPUT', 'TEXTAREA'].includes((event.target as HTMLElement).tagName)) setShortcutsOpen(true)
      if (event.key === 'Escape') { setSettingsOpen(false); setShortcutsOpen(false); setPresetsOpen(false); setBatchOpen(false) }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => { localStorage.setItem('superai-presets', JSON.stringify(presets)) }, [presets])

  useEffect(() => {
    if (!job || job.live || job.progress >= 100) return
    const timer = window.setInterval(() => setJob(current => current && current.progress < 100 ? { ...current, progress: Math.min(100, current.progress + 10), stage: stageForProgress(Math.min(100, current.progress + 10)), ragIndexed: current.progress >= 90 } : current), 350)
    return () => window.clearInterval(timer)
  }, [job?.id, job ? job.progress >= 100 : false])

  const startDemo = () => {
    const next: DemoJob = { id: `mock-${Date.now().toString(36)}`, title: c.sampleTitle, source: source.trim() || c.sampleSource, platform: 'Bilibili', style, stage: 'ingesting', progress: 8, ragIndexed: false }
    setJob(next); setExported(false); setAsked(false)
  }
  const resetJob = bridge.reset
  const run = () => {
    if (mode === 'demo') return startDemo()
    const video_url = source.trim() || c.sampleSource
    setAsked(false); setExported(false)
    void bridge.start({ video_url, platform: detectPlatform(video_url), style, quality, screenshot, link,
      video_understanding: multimodal, extras: custom ? prompt : undefined, model_name: settings.llmModel || undefined }, startDemo)
  }
  const addBatchItems = (value: string) => {
    const items = value.split(/[\\n,]/).map(item => item.trim()).filter(Boolean)
    setBatchItems(current => [...current, ...items.map(item => ({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`, source: item, status: 'queued' as const }))])
  }
  const submitBatch = async () => {
    const pending = batchItems.filter(item => item.status === 'queued' || item.status === 'failed')
    if (!pending.length) return
    setBatchItems(current => current.map(item => pending.some(next => next.id === item.id) ? { ...item, status: 'submitted' } : item))
    if (mode === 'demo') {
      window.setTimeout(() => setBatchItems(current => current.map(item => pending.some(next => next.id === item.id) ? { ...item, status: 'completed' } : item)), 500)
      return
    }
    try {
      const jobs = await new LiveBridgeAdapter(settings.bridgeBaseUrl).batch(pending.map(item => ({ video_url: item.source, platform: detectPlatform(item.source), style, quality, screenshot, link, video_understanding: multimodal, extras: custom ? prompt : undefined })))
      setBatchItems(current => current.map((item, index) => pending.some(next => next.id === item.id) ? { ...item, status: 'submitted', jobId: jobs[index]?.job_id } : item))
    } catch { setBatchItems(current => current.map(item => pending.some(next => next.id === item.id) ? { ...item, status: 'failed' } : item)) }
  }
  const clearCompleted = () => setBatchItems(current => current.filter(item => item.status !== 'completed'))
  const retryFailed = () => setBatchItems(current => current.map(item => item.status === 'failed' ? { ...item, status: 'queued' } : item))
  const exportPreset = (preset: Preset) => {
    const blob = new Blob([JSON.stringify(preset, null, 2)], { type: 'application/json' })
    const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `${preset.name || 'superai-preset'}.json`; link.click(); URL.revokeObjectURL(link.href)
  }
  const importPreset = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => { try { const value = JSON.parse(String(reader.result)); if (!value || typeof value.name !== 'string' || !['xiaohongshu', 'wechat_deep', 'knowledge_note', 'mindmap', 'short_video_script', 'custom'].includes(value.style)) throw new Error(); setPresets(current => [...current, { id: `preset-${Date.now()}`, name: value.name.trim(), style: value.style, prompt: typeof value.prompt === 'string' ? value.prompt : '' }]); setPresetError('') } catch { setPresetError(c.importPreset) } }
    reader.readAsText(file)
  }
  const applyPreset = (preset: Preset) => { setStyle(preset.style as StylePreset); setPrompt(preset.prompt); setCustom(Boolean(preset.prompt)); setPresetsOpen(false) }
  const output = job?.live ? (view === 'transcript' ? job.live.transcript?.full_text : job.live.markdown) ?? '' : c.transcriptText
  const saveSettings = () => { localStorage.setItem('superai-settings', JSON.stringify(settings)); setSaved(true); window.setTimeout(() => setSaved(false), 2200); setSettingsOpen(false) }
  const changeSetting = (key: keyof Settings, value: string) => setSettings(current => ({ ...current, [key]: value }))
  const styleOptions: Array<[StylePreset, keyof Copy]> = [['xiaohongshu', 'cards'], ['wechat_deep', 'rendered'], ['knowledge_note', 'transform'], ['mindmap', 'mindmap'], ['short_video_script', 'publish'], ['custom', 'prompt']]
  const viewOptions: Array<[WorkbenchView, keyof Copy, typeof FileText]> = [['article', 'rendered', FileText], ['cards', 'cards', Image], ['mindmap', 'mindmap', Sparkles], ['transcript', 'transcript', Mic2], ['markdown', 'markdown', FileText]]

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand-wrap"><div className="brand-mark"><Sparkles size={16} /></div><div><div className="brand-name">{c.brand}</div><div className="brand-subtitle">{c.subtitle}</div></div></div>
      <div className="topbar-actions">
        <div className="adapter-pill" aria-label={c.mode}><span className="pulse-dot" /> <button className={mode === 'demo' ? 'active' : ''} onClick={() => bridge.select('demo')}>{c.demo}</button><span>/</span><button className={mode === 'live' ? 'active' : ''} onClick={() => bridge.select('live')}>{c.live}</button></div>
        <button className="health-pill" aria-label={c.health}><Activity size={13} /><span className="health-label">{mode === 'demo' ? c.connected : `${c.live} · ${bridge.health?.mode ?? '…'}`}</span></button>
        <button className="icon-button language-button" onClick={() => setLanguage(language === 'zh' ? 'en' : 'zh')} aria-label={c.lightMode}><Languages size={16} /><span>中文 / EN</span></button>
        <button className="icon-button" onClick={() => setSettingsOpen(true)} aria-label={c.settings}><SettingsIcon size={17} /></button>
      </div>
    </header>

    <div className="workspace">
      <aside className="left-rail" aria-label={c.workflow}>
        <button className="new-task-button" onClick={resetJob}><Plus size={16} />{c.newTask}</button>
        <div className="rail-label">{c.workflow}</div>
        <nav className="rail-nav">
          <button className="rail-item active"><Gauge size={16} /><span>{c.overview}</span><ArrowUpRight size={13} /></button>
          <button className="rail-item"><Upload size={16} /><span>{c.ingest}</span></button>
          <button className="rail-item"><Sparkles size={16} /><span>{c.transform}</span></button>
          <button className="rail-item"><Download size={16} /><span>{c.publish}</span></button>
        </nav>
        <div className="rail-label recent-label">{c.recent}</div>
        {job ? <button className="history-card" onClick={() => setView('article')}><span className="history-status"><Check size={11} /></span><span className="history-text"><strong>{job.title}</strong><small>{job.id} · {job.progress}%</small></span><MoreHorizontal size={14} /></button> : <div className="empty-history"><FolderOpen size={20} /><span>{c.noTasks}</span></div>}
        <div className="rail-bottom"><div className="license-dot" /><span>{c.demoDescription}</span></div>
      </aside>

      <main className="main-canvas">
        <section className="page-heading"><div><div className="eyebrow"><Zap size={12} /> SESSION A / FLAGSHIP WORKBENCH</div><h1>{c.newTask}</h1><p>{mode === 'demo' ? c.demoDescription : c.live}</p></div><div className="heading-meta"><span className="live-dot" />{c.ready}<span className="meta-divider" /><span>v0.1.0</span></div></section>
        {bridge.notice && <p role="status">{bridge.notice}</p>}
        <section className="ingest-card panel">
          <div className="section-title"><div className="title-icon lime"><Link2 size={16} /></div><div><h2>{c.source}</h2><span>{c.detect}: <b>{source ? detectPlatform(source.trim()) : '—'}</b></span></div></div>
          <div className="source-row"><input aria-label={c.source} value={source} onChange={event => setSource(event.target.value)} placeholder={c.sourcePlaceholder} /><button className="drop-button" aria-label={c.ingest}><Upload size={16} /><span>{c.ingest}</span></button></div>
          <div className="ingest-footer"><div className="file-hint"><FolderOpen size={14} /> MP4 · MP3 · M4A · WAV <span>•</span> <span>{c.sourcePlatform}: Bilibili / YouTube / Douyin</span></div><button className="link-action"><CircleHelp size={14} /> {c.advanced}</button></div>
        </section>
        <section className="controls-grid">
          <div className="panel control-panel"><div className="panel-heading"><div><span className="eyebrow">01</span><h3>{c.preset}</h3></div><SlidersHorizontal size={16} /></div><div className="style-grid">{styleOptions.map(([value, label]) => <button key={value} className={`style-option ${style === value ? 'selected' : ''}`} onClick={() => setStyle(value)}><span className="style-radio" />{c[label]}</button>)}</div></div>
          <div className="panel control-panel"><div className="panel-heading"><div><span className="eyebrow">02</span><h3>{c.options}</h3></div><Sparkles size={16} /></div><div className="toggle-list"><Toggle label={c.smartFrame} checked={screenshot} change={setScreenshot} /><Toggle label={c.timestamp} checked={link} change={setLink} /><Toggle label={c.multimodal} checked={multimodal} change={setMultimodal} /><Toggle label={c.prompt} checked={custom} change={setCustom} /></div>
          {custom && <div className="source-row"><input aria-label={c.prompt} value={prompt} placeholder={c.prompt} onChange={e => setPrompt(e.target.value)} /></div>}<div className="quality-row"><span>{c.quality}</span><div className="segmented">{(['fast', 'medium', 'slow'] as const).map(q => <button key={q} className={quality === q ? 'selected' : ''} onClick={() => setQuality(q)}>{c[q]}</button>)}</div></div></div>
        </section>
        <div className="power-toolbar" aria-label={c.shortcuts}>
          <button className="power-button" onClick={() => setPresetsOpen(true)}><Sparkles size={14} />{c.presetsLibrary}</button>
          <button className="power-button" onClick={() => setBatchOpen(true)}><Upload size={14} />{c.batch}</button>
          <button className="power-button" onClick={() => setShortcutsOpen(true)}><CircleHelp size={14} />{c.shortcuts} <kbd>Ctrl+K</kbd></button>
        </div>
        <button className={`run-button ${isRunning ? 'running' : ''}`} onClick={run} disabled={isRunning || (mode === 'live' && bridge.health?.mode === 'proxy' && !source.trim())}><span className="run-icon">{isRunning ? <LoaderCircle className="spin" size={17} /> : <Play size={15} fill="currentColor" />}</span>{isRunning ? `${c.running} · ${progress}%` : mode === 'demo' ? c.run : language === 'zh' ? '运行实时任务' : 'Run live job'}<ArrowUpRight size={16} /></button>

        <section className="pipeline panel"><div className="pipeline-head"><div><span className="eyebrow cyan-text">{c.pipeline}</span><h2>{job ? job.title : c.ready}</h2></div><div className="pipeline-actions">{job && <><span className="task-id">{c.taskId} {job.id}</span><button className="small-action" onClick={resetJob}><Square size={11} /> {c.cancel}</button></>}</div></div><div className="progress-track"><span style={{ width: `${progress}%` }} /></div><div className="stages">{(['ingesting', 'transcribing', 'screenshotting', 'synthesizing', 'indexing'] as JobStage[]).map((stage, index) => { const done = progress >= (index + 1) * 20; const current = job?.stage === stage && !done; return <div className={`stage ${done ? 'done' : ''} ${current ? 'current' : ''}`} key={stage}><div className="stage-marker">{done ? <Check size={12} /> : <span>{String(index + 1).padStart(2, '0')}</span>}</div><span>{c[stageKeys[stage]]}</span></div> })}</div><div className="pipeline-foot"><span>{job?.stage ? c[job.stage === 'completed' ? 'completed' : stageKeys[job.stage]] : c.queued}</span><span>{job && progress < 100 ? `${c.eta} 00:0${Math.max(1, Math.ceil((100 - progress) / 30))}` : `${progress}%`}</span></div></section>

        <section className="studio panel"><div className="studio-head"><div><span className="eyebrow">OUTPUT STUDIO</span><h2>{job ? c.previewLabel : c.ready}</h2></div><div className="studio-actions"><button className="small-action" onClick={() => navigator.clipboard?.writeText(output)}><CopyIcon size={13} /> {c.copy}</button><button className="export-button" onClick={() => setExported(true)}><Download size={13} /> {exported ? c.exportDone : c.export}</button></div></div><div className="view-tabs" role="tablist" aria-label={c.previewLabel}>{viewOptions.map(([value, label, Icon]) => <button role="tab" aria-selected={view === value} className={view === value ? 'active' : ''} key={value} onClick={() => setView(value)}><Icon size={14} />{c[label]}</button>)}</div><OutputView view={view} c={c} job={job} /></section>
      </main>

      <aside className="right-inspector" aria-label={c.inspector}><div className="inspector-head"><div><span className="eyebrow cyan-text">{c.inspector}</span><h2>{c.rag}</h2></div><button className="icon-button"><MoreHorizontal size={16} /></button></div><div className="rag-card"><div className="rag-status"><span className="live-dot cyan" />{job?.ragIndexed ? c.stage5 : c.ready}<span className="rag-source">RAG</span></div><div className="question-bubble">{c.askDemo}</div><div className="answer-bubble">{asked ? c.answer : c.notes}<span className="citation-pill"><Link2 size={11} /> {c.citation}</span></div><div className="question-form"><input aria-label={c.ask} value={question} onChange={event => setQuestion(event.target.value)} placeholder={c.askPlaceholder} onKeyDown={event => { if (event.key === 'Enter') setAsked(true) }} /><button aria-label={c.ask} onClick={() => setAsked(true)}><Send size={14} /></button></div></div><div className="inspector-section"><div className="inspector-section-title"><SlidersHorizontal size={14} />{c.params}<ChevronDown size={13} /></div><div className="param-row"><span>{c.sourcePlatform}</span><b>{job?.platform ?? 'Bilibili'}</b></div><div className="param-row"><span>{c.duration}</span><b>{job?.live ? (job.live.duration_sec == null ? '—' : `${job.live.duration_sec}s`) : '42:18'}</b></div><div className="param-row"><span>{c.preset}</span><b>{c[styleKeys[style]]}</b></div></div><div className="inspector-section screenshot-section"><div className="inspector-section-title"><Image size={14} />{c.screenshots}<ChevronDown size={13} /></div><div className="screenshot-placeholder"><Image size={20} /><span>{c.noScreenshots}</span></div></div></aside>
    </div>
    <footer className="app-footer"><span><LockKeyhole size={12} /> {c.attribution}</span><span>MIT LICENSES · <a href="https://github.com/JefferyHcool/BiliNote" target="_blank" rel="noreferrer">BiliNote</a> + <a href="https://github.com/hanshuaikang/AI-Media2Doc" target="_blank" rel="noreferrer">AI-Media2Doc</a></span></footer>
    {settingsOpen && <SettingsModal c={c} settings={settings} onChange={changeSetting} onClose={() => setSettingsOpen(false)} onSave={saveSettings} saved={saved} />}
    {shortcutsOpen && <ShortcutsModal c={c} onClose={() => setShortcutsOpen(false)} run={() => { setShortcutsOpen(false); run() }} batch={() => { setShortcutsOpen(false); setBatchOpen(true) }} presets={() => { setShortcutsOpen(false); setPresetsOpen(true) }} language={() => setLanguage(language === 'zh' ? 'en' : 'zh')} />}
    {presetsOpen && <PresetsModal c={c} presets={presets} error={presetError} onClose={() => setPresetsOpen(false)} onApply={applyPreset} onExport={exportPreset} onImport={importPreset} onCreate={() => { const item = { id: `preset-${Date.now()}`, name: `${c.presetsLibrary} ${presets.length + 1}`, style, prompt }; setPresets(current => [...current, item]); setPresetError('') }} onDelete={id => setPresets(current => current.filter(item => item.id !== id))} />}
    {batchOpen && <BatchModal c={c} items={batchItems} sourceRef={batchSourceRef} onClose={() => setBatchOpen(false)} onAdd={value => { addBatchItems(value); if (batchSourceRef.current) batchSourceRef.current.value = '' }} onSubmit={submitBatch} onRetry={retryFailed} onClear={clearCompleted} onRemove={id => setBatchItems(current => current.filter(item => item.id !== id))} />}
  </div>
}

function Toggle({ label, checked: on, change }: { label: string; checked: boolean; change: (checked: boolean) => void }) { return <button className="toggle-row" role="switch" aria-checked={on} onClick={() => change(!on)}><span>{label}</span><span className={`switch ${on ? 'on' : ''}`}><span /></span></button> }
function OutputView({ view, c, job }: { view: WorkbenchView; c: Copy; job: StudioJob | null }) {
  if (job?.live) {
    const content = view === 'transcript' ? job.live.transcript?.full_text : job.live.markdown
    return <div className="article-preview"><div className="article-kicker">{job.platform} · {job.live.upstream_engine}</div>
      <h3>{job.title}</h3><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{content ?? (job.progress < 100 ? c.running : '—')}</p></div>
  }
  if (!job) return <div className="output-empty"><Sparkles size={24} /><p>{c.ready}</p><span>{c.demoDescription}</span></div>; if (view === 'cards') return <div className="cards-preview"><div className="cover-card"><span className="cover-kicker">SUPERAI · 01</span><h3>{c.sampleTitle}</h3><p>{c.transcriptText}</p><div className="cover-footer"><span>爆文转化器</span><span>01 / 08</span></div></div><div className="score-card"><span>{c.score}</span><strong>{c.scoreValue}</strong><div className="score-bar"><span /></div></div></div>; if (view === 'mindmap') return <div className="mindmap"><div className="mind-root">AI 工作流</div><div className="mind-branches"><span>素材采集<small>链接 / 音频</small></span><span>内容理解<small>ASR / 关键帧</small></span><span>爆文输出<small>风格 / 分发</small></span></div></div>; if (view === 'transcript') return <div className="transcript-view"><div><time>00:03:18</time><p>{c.transcriptText}</p></div><div><time>00:08:42</time><p>{c.notes}</p></div></div>; return <div className={`article-preview ${view === 'markdown' ? 'raw-markdown' : ''}`}><div className="article-kicker">{c.sampleSource} · 42:18</div><h3>{c.sampleTitle}</h3><p>{c.transcriptText}</p><h4>01 / 核心框架：让每一步产生确定性</h4><p>{c.answer}</p><div className="article-tags"><span>#AI工作流</span><span>#效率提升</span><span>#内容创作</span></div></div> }
function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className="settings-modal power-modal" role="dialog" aria-modal="true" aria-label={title}><div className="modal-head"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>{children}</section></div>
}

function ShortcutsModal({ c, onClose, run, batch, presets, language }: { c: Copy; onClose: () => void; run: () => void; batch: () => void; presets: () => void; language: () => void }) {
  return <ModalShell title={c.shortcutsTitle} onClose={onClose}><div className="shortcut-list"><button onClick={run}><Play size={14} />{c.shortcutRun}<kbd>Enter</kbd></button><button onClick={batch}><Upload size={14} />{c.shortcutBatch}<kbd>B</kbd></button><button onClick={presets}><Sparkles size={14} />{c.shortcutPresets}<kbd>P</kbd></button><button onClick={language}><Languages size={14} />{c.shortcutLanguage}<kbd>L</kbd></button></div><p className="modal-hint">{c.shortcutKeyHint}</p></ModalShell>
}

function PresetsModal({ c, presets, error, onClose, onApply, onExport, onImport, onCreate, onDelete }: { c: Copy; presets: Preset[]; error: string; onClose: () => void; onApply: (preset: Preset) => void; onExport: (preset: Preset) => void; onImport: (file: File) => void; onCreate: () => void; onDelete: (id: string) => void }) {
  return <ModalShell title={c.presetsLibrary} onClose={onClose}><div className="modal-toolbar"><button className="small-action" onClick={onCreate}><Plus size={13} />{c.presetsLibrary}</button><label className="small-action"><Upload size={13} />{c.importPreset}<input hidden type="file" accept="application/json,.json" onChange={event => { const file = event.target.files?.[0]; if (file) onImport(file); event.currentTarget.value = '' }} /></label></div>{error && <p role="alert" className="modal-error">{error}</p>}<div className="preset-list">{presets.length ? presets.map(preset => <div className="preset-row" key={preset.id}><div><strong>{preset.name}</strong><small>{preset.style} · {preset.prompt || c.empty}</small></div><button className="small-action" onClick={() => onApply(preset)}>{c.applyPreset}</button><button className="small-action" onClick={() => onExport(preset)}>{c.exportPreset}</button><button className="icon-button" onClick={() => onDelete(preset.id)} aria-label={c.remove}><X size={14} /></button></div>) : <p className="modal-hint">{c.noPresets}</p>}</div></ModalShell>
}

function BatchModal({ c, items, sourceRef, onClose, onAdd, onSubmit, onRetry, onClear, onRemove }: { c: Copy; items: Array<{ id: string; source: string; status: 'queued' | 'submitted' | 'completed' | 'failed'; jobId?: string }>; sourceRef: React.RefObject<HTMLInputElement | null>; onClose: () => void; onAdd: (value: string) => void; onSubmit: () => void; onRetry: () => void; onClear: () => void; onRemove: (id: string) => void }) {
  const statusLabel = (status: string) => ({ queued: c.queuedBatch, submitted: c.submittedBatch, completed: c.completedBatch, failed: c.failedBatch }[status] ?? status)
  return <ModalShell title={c.batch} onClose={onClose}><div className="batch-add"><input ref={sourceRef} aria-label={c.source} placeholder={c.sourceBatchPlaceholder} onKeyDown={event => { if (event.key === 'Enter') { onAdd(event.currentTarget.value); event.currentTarget.value = '' } }} /><button className="small-action" onClick={() => { onAdd(sourceRef.current?.value ?? ''); if (sourceRef.current) sourceRef.current.value = '' }}><Plus size={13} />{c.addToBatch}</button></div><div className="batch-actions"><button className="small-action" onClick={onRetry}>{c.retryFailed}</button><button className="small-action" onClick={onClear}>{c.clearCompleted}</button><button className="save-button" onClick={onSubmit}>{c.runBatch}</button></div><div className="batch-list">{items.length ? items.map(item => <div className="batch-row" key={item.id}><span>{item.source}</span><small className={`batch-status ${item.status}`}>{statusLabel(item.status)}</small><button className="icon-button" onClick={() => onRemove(item.id)} aria-label={c.remove}><X size={13} /></button></div>) : <p className="modal-hint">{c.batchEmpty}</p>}</div></ModalShell>
}

function SettingsModal({ c, settings, onChange, onClose, onSave, saved }: { c: Copy; settings: Settings; onChange: (key: keyof Settings, value: string) => void; onClose: () => void; onSave: () => void; saved: boolean }) {
  const [connection, setConnection] = useState('')
  const testConnection = async () => {
    setConnection('…')
    try { setConnection((await new LiveBridgeAdapter(settings.bridgeBaseUrl).health()).mode) }
    catch { setConnection('Offline') }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}><section className="settings-modal" role="dialog" aria-modal="true" aria-labelledby="settings-title"><div className="modal-head"><div><span className="eyebrow">SUPERAI / CONFIG</span><h2 id="settings-title">{c.settingsTitle}</h2><p>{c.settingsHint}</p></div><button className="icon-button" onClick={onClose} aria-label={c.close}><X size={18} /></button></div><div className="settings-scroll">{settingsGroups.map(group => <div className="settings-group" key={group.title}><h3>{c[group.title]}</h3><div className="settings-fields">{group.fields.map(field => <label key={field.key}><span>{c[field.label] ?? field.label}</span><input type={field.type ?? 'text'} value={settings[field.key]} onChange={event => onChange(field.key, event.target.value)} placeholder={field.placeholder ?? c.empty} autoComplete="off" /></label>)}</div></div>)}</div><div className="modal-foot"><button className="small-action" onClick={onClose}>{c.close}</button><button className="test-button" onClick={testConnection}><Activity size={14} />{c.testConnection} {connection}</button><button className="save-button" onClick={onSave}>{saved ? <Check size={14} /> : <LockKeyhole size={14} />}{saved ? c.saved : c.save}</button></div></section></div> }
