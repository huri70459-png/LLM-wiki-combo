// Server-only AI helpers for the AI-powered mounted apps.
// Uses z-ai-web-dev-sdk for VLM, ASR, and image generation.

import 'server-only'
import ZAI from 'z-ai-web-dev-sdk'
import { exec } from 'child_process'
import { promisify } from 'util'
import fs from 'fs'
import path from 'path'
import os from 'os'

const execAsync = promisify(exec)

let zaiInstance: Awaited<ReturnType<typeof ZAI.create>> | null = null
async function getZai() {
  if (!zaiInstance) zaiInstance = await ZAI.create()
  return zaiInstance
}

/**
 * Describe an image via the Vision Language Model.
 * Pass a base64-encoded image + mime type + optional prompt.
 */
export async function describeImage(params: {
  image: string        // base64 (no data: prefix)
  mime: string          // e.g. 'image/png'
  prompt?: string
}): Promise<string> {
  const zai = await getZai()
  const dataUrl = `data:${params.mime};base64,${params.image}`
  const prompt = params.prompt || 'Describe this image in detail. Extract any visible text. Note key objects, people, scenes, colors, and any useful metadata. Be concise but thorough.'
  const response = await zai.chat.completions.createVision({
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
    thinking: { type: 'disabled' },
  })
  return response.choices[0]?.message?.content ?? ''
}

/**
 * Transcribe audio via ASR.
 * Pass a base64-encoded audio file.
 */
export async function transcribeAudio(params: {
  audio: string        // base64
}): Promise<string> {
  const zai = await getZai()
  const result: any = await (zai as any).audio.asr.create({ file_base64: params.audio })
  return result.text ?? JSON.stringify(result)
}

/**
 * Generate an image from a text prompt.
 * Returns base64-encoded PNG (no data: prefix).
 */
export async function generateImage(params: {
  prompt: string
  size?: '1024x1024' | '768x1344' | '864x1152' | '1344x768' | '1152x864' | '1440x720' | '720x1440'
}): Promise<string> {
  const zai = await getZai()
  const response: any = await (zai as any).images.generations.create({
    prompt: params.prompt,
    size: params.size || '1024x1024',
  })
  return response?.data?.[0]?.base64 ?? ''
}

/**
 * Convert text to speech. Returns base64-encoded WAV audio.
 */
export async function speak(params: {
  text: string
  voice?: string
  speed?: number
  format?: 'wav' | 'mp3' | 'pcm'
}): Promise<string> {
  const zai = await getZai()
  const response: any = await (zai as any).audio.tts.create({
    input: params.text,
    voice: params.voice || 'tongtong',
    speed: params.speed ?? 1.0,
    response_format: params.format || 'wav',
    stream: false,
  })
  const arrayBuffer = await response.arrayBuffer()
  return Buffer.from(new Uint8Array(arrayBuffer)).toString('base64')
}

/**
 * Understand a video via the vision model. The video must be at a publicly
 * accessible URL (the model fetches it). Returns a text description/answer.
 */
export async function understandVideo(params: {
  videoUrl: string
  prompt?: string
}): Promise<string> {
  const zai = await getZai()
  const prompt = params.prompt || 'Analyze this video and describe the main events, actions, and key moments in chronological order.'
  const response = await zai.chat.completions.createVision({
    model: 'glm-4.6v',
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'video_url' as any, video_url: { url: params.videoUrl } },
        ],
      },
    ],
    thinking: { type: 'disabled' },
  } as any)
  return response.choices[0]?.message?.content ?? ''
}

/**
 * Search the web for images matching a query. Uses the z-ai image-search CLI
 * (ZAI's in-house image search service). Returns an array of results with
 * OSS-hosted embeddable URLs + captions.
 */
export async function searchImages(params: {
  query: string
  count?: number
}): Promise<any[]> {
  const count = Math.min(20, Math.max(1, params.count ?? 6))
  const tmpFile = path.join(os.tmpdir(), `imgsearch-${Date.now()}-${Math.random().toString(36).slice(2)}.json`)
  try {
    // shell-escape the query by passing as a single-quoted string
    const safeQuery = params.query.replace(/'/g, "'\\''")
    await execAsync(`z-ai image-search -q '${safeQuery}' -c ${count} -o ${tmpFile}`, { timeout: 90000 })
    const data = JSON.parse(fs.readFileSync(tmpFile, 'utf8'))
    return data.results || []
  } catch (e: any) {
    return []
  } finally {
    try { fs.unlinkSync(tmpFile) } catch {}
  }
}

/**
 * Edit an image via AI. The image can be a URL or a base64 data URL.
 * Returns base64-encoded PNG of the edited image.
 */
export async function editImage(params: {
  image: string   // URL or data:image/...;base64,...
  prompt: string
  size?: '1024x1024' | '768x1344' | '864x1152' | '1344x768' | '1152x864' | '1440x720' | '720x1440'
}): Promise<string> {
  const zai = await getZai()
  const response: any = await (zai as any).images.generations.edit({
    prompt: params.prompt,
    images: [{ url: params.image }],
    size: params.size || '1024x1024',
  })
  return response?.data?.[0]?.base64 ?? ''
}
