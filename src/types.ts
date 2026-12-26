export type Language = 'zh' | 'en'
export type WorkbenchView = 'article' | 'cards' | 'mindmap' | 'transcript' | 'markdown'
export type StylePreset = 'xiaohongshu' | 'wechat_deep' | 'knowledge_note' | 'mindmap' | 'short_video_script' | 'custom'
export type JobStage = 'queued' | 'ingesting' | 'transcribing' | 'screenshotting' | 'synthesizing' | 'indexing' | 'completed'

export interface Settings {
  bilinoteBaseUrl: string
  media2docBaseUrl: string
  bridgeBaseUrl: string
  llmBaseUrl: string
  llmApiKey: string
  llmModel: string
  asrProvider: string
  volcAucAppId: string
  volcAucAccessToken: string
  baiduTtsApiKey: string
  baiduTtsSecretKey: string
  bytedanceVideoApiKey: string
  ocrEndpointUrl: string
  ocrApiKey: string
  bilibiliCookie: string
  httpProxy: string
}

export interface DemoJob {
  id: string
  title: string
  source: string
  platform: string
  style: StylePreset
  stage: JobStage
  progress: number
  ragIndexed: boolean
}
