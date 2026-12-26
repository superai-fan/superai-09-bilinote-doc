export type SourcePlatform = 'bilibili' | 'youtube' | 'douyin' | 'kuaishou' | 'xiaoyuzhou' | 'local';
export type ViralStylePreset =
  | 'xiaohongshu'
  | 'wechat_deep'
  | 'knowledge_note'
  | 'mindmap'
  | 'short_video_script'
  | 'concise_summary'
  | 'academic'
  | 'custom';

export type OutputFormatOption = 'toc' | 'link' | 'screenshot' | 'summary';
export type DownloadQuality = 'fast' | 'medium' | 'slow';

export interface TranscriptSegment {
  start: number; // seconds
  end: number;   // seconds
  text: string;
}

export interface PrefetchedTranscript {
  language: string;
  full_text: string;
  segments: TranscriptSegment[];
}

/** Matches BiliNote POST /api/generate_note */
export interface GenerateNoteRequest {
  video_url: string;
  platform: SourcePlatform;
  quality: DownloadQuality;
  screenshot?: boolean;
  link?: boolean;
  model_name: string;
  provider_id: string;
  task_id?: string;
  format?: OutputFormatOption[];
  style?: ViralStylePreset | string;
  extras?: string;
  video_understanding?: boolean;
  video_interval?: number;
  grid_size?: [number, number];
  prefetched_transcript?: PrefetchedTranscript | null;
}

/** Matches AI-Media2Doc POST /api/v1/llm/markdown-generation */
export interface Media2DocChatRequest {
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  model?: string | null;
  temperature?: number | null;
  max_tokens?: number | null;
  timeout?: number | null;
}

/** Matches BiliNote POST /api/chat/ask */
export interface RagAskRequest {
  task_id: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  provider_id: string;
  model_name: string;
}

/** SuperAI Unified Bridge Job Model (SSE & REST) */
export interface ViralConversionJob {
  job_id: string;
  upstream_engine: 'bilinote' | 'media2doc' | 'hybrid' | 'mock';
  platform: SourcePlatform;
  source_url_or_file: string;
  title: string;
  cover_url?: string;
  duration_sec?: number;
  style: ViralStylePreset;
  stage: 'queued' | 'ingesting' | 'transcribing' | 'screenshotting' | 'synthesizing' | 'indexing' | 'completed' | 'failed';
  progress: number; // 0..100
  markdown?: string;
  transcript?: PrefetchedTranscript;
  screenshots?: Array<{ timestamp_sec: number; image_url: string; caption?: string }>;
  rag_indexed: boolean;
  created_at: string;
  error?: string | null;
}

export interface Preset {
  id: string
  name: string
  style: ViralStylePreset
  prompt: string
}
export type JobRequest = Partial<Omit<GenerateNoteRequest, 'style'>> & {
  source_url_or_file?: string
  style?: ViralStylePreset
  title?: string
  preset_id?: string
  upstream_engine?: 'bilinote' | 'media2doc'
}
export interface Health {
  status: 'ok'
  mode: 'mock' | 'proxy'
  queue: { queued: number; running: number; concurrency: number }
}

export function detectPlatform(source: string): SourcePlatform {
  let host: string
  try { host = new URL(source.includes('://') ? source : `https://${source}`).hostname }
  catch { return 'local' }
  if (/(^|\.)(bilibili\.com|b23\.tv)$/.test(host)) return 'bilibili'
  if (/(^|\.)(youtube\.com|youtu\.be)$/.test(host)) return 'youtube'
  if (/(^|\.)douyin\.com$/.test(host)) return 'douyin'
  if (/(^|\.)kuaishou\.com$/.test(host)) return 'kuaishou'
  if (/(^|\.)xiaoyuzhoufm\.com$/.test(host)) return 'xiaoyuzhou'
  return 'local'
}
