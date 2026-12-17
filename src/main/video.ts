import { randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { L } from '@shared/i18n'
import { sleep } from '@shared/async'
import { A14B, I14B, isA14B, WAN, VIDEO_FORMATS, validateVideo, type VideoClip, type VideoProgress, type VideoRequest } from '@shared/video'
import { loraRequest } from './lora'
import type { ServerManager } from './server'

interface Caps {
  features_by_mode?: { vid_gen?: { high_noise_sample_params?: boolean } }
  supported_modes?: string[]
  output_formats_by_mode?: { vid_gen?: string[] }
  loras?: { path: string }[]
}
interface Job {
  id: string
  status: string
  progress?: VideoProgress
  error?: { message?: string }
  result?: { b64_json: string; output_format: string; frame_count?: number; fps?: number }
}

export const clipName = (name: string) => /^\d{13}-[a-f0-9-]{36}\.(mp4|webm|webp)$/.test(name)

async function request<T>(url: string, body?: object): Promise<T> {
  const res = await fetch(url, {
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(60000), redirect: 'error',
  })
  if (!res.ok) throw new Error(`sd-server HTTP ${res.status} · ${(await res.text()).slice(0, 300)}`)
  return res.json() as Promise<T>
}

function formats(c: Caps, dual: boolean) {
  if (dual && c.features_by_mode?.vid_gen?.high_noise_sample_params === false)
    throw new Error(L('高ノイズモデルを確認してください', 'The server did not enable the high-noise expert. Check both checkpoints and the launch command.'))
  const supported = VIDEO_FORMATS.filter(f => c.output_formats_by_mode?.vid_gen?.includes(f))
  if (!supported.length || !c.supported_modes?.includes('vid_gen'))
    throw new Error(L('動画対応の sd-server に更新してください', 'This server does not advertise compatible video output. Update stable-diffusion.cpp in Settings.'))
  return supported
}

export class VideoManager {
  private active?: { url?: string; cancelled: boolean }

  constructor(private server: ServerManager, readonly dir: string) {}

  private base() {
    const s = this.server.getStatus()
    if (!s.video || s.state !== 'running' || !s.port) throw new Error(L('Wan 2.2 TI2V 5B を起動してください', 'Launch Wan 2.2 TI2V 5B first.'))
    return `http://127.0.0.1:${s.port}/sdcpp/v1`
  }

  async formats() {
    return formats(await request<Caps>(this.base() + '/capabilities'), isA14B(this.server.getStatus().videoFamily))
  }

  async cancel() {
    const job = this.active
    if (!job || job.cancelled) return
    job.cancelled = true
    if (job.url) {
      try {
        await this.stop(job.url)
      } catch (err) {
        job.cancelled = false
        throw err
      }
    }
  }

  private async stop(url: string) {
    const res = await fetch(url + '/cancel', { method: 'POST', signal: AbortSignal.timeout(10000), redirect: 'error' })
    if (!res.ok) throw new Error(`Cancel · HTTP ${res.status}`)
  }

  async generate(p: VideoRequest, progress: (s: VideoProgress) => void): Promise<VideoClip | null> {
    if (this.active) throw new Error(L('生成中です', 'A video is already being generated.'))
    const family = this.server.getStatus().videoFamily ?? WAN
    const dual = isA14B(family)
    if (p.family && p.family !== family) throw new Error(L('動画モデルが変わりました', 'The video model changed. Check your settings.'))
    validateVideo(p, dual, family === I14B)
    const base = this.base()
    const active: { url?: string; cancelled: boolean } = { cancelled: false }
    this.active = active
    try {
      const caps = await request<Caps>(base + '/capabilities')
      if (!formats(caps, dual).includes(p.format)) throw new Error(L('動画形式が非対応です', 'Unsupported video format.'))
      if (active.cancelled) return null
      const { start, end, ...params } = p
      params.family = family
      const available = caps.loras?.map(l => l.path)
      const lora = loraRequest(p.loras, available)
      if (dual) {
        for (const adapter of loraRequest(p.highLoras ?? [], available)) lora.push({ ...adapter, is_high_noise: true })
      }
      if (params.seed === -1) params.seed = Math.floor(Math.random() * 2 ** 31)
      // sd-server adds explicit high steps to sample_steps. The UI always shows total steps.
      const high = dual ? p.highSteps! : -1
      const body = {
        prompt: p.prompt, negative_prompt: p.negativePrompt, seed: params.seed,
        width: p.width, height: p.height, video_frames: p.frames, fps: p.fps, output_format: p.format,
        init_image: start, end_image: end,
        sample_params: { sample_method: 'euler', sample_steps: p.steps - Math.max(high, 0), flow_shift: p.shift, guidance: { txt_cfg: p.cfg } },
        ...(dual ? { high_noise_sample_params: { sample_steps: high }, moe_boundary: p.boundary } : {}),
        lora,
        vae_tiling_params: { enabled: true },
      }
      const { id } = await request<Job>(base + '/vid_gen', body)
      if (!/^[a-zA-Z0-9_-]+$/.test(id || '')) throw new Error('Invalid video job ID')
      active.url = base + '/jobs/' + id
      if (active.cancelled) await this.stop(active.url)
      for (;;) {
        const job = await request<Job>(active.url)
        if (job.status === 'cancelled') return null
        if (job.status === 'completed') {
          if (active.cancelled) return null
          const result = job.result
          if (!result?.b64_json || result.output_format !== params.format) throw new Error(L('動画データが不正です', 'Missing or unexpected video output.'))
          const data = Buffer.from(result.b64_json, 'base64')
          if (!data.length) throw new Error('Empty video')
          const name = Date.now() + '-' + randomUUID() + '.' + params.format
          const clip = { name, params, inputs: end ? 2 : start ? 1 : 0 }
          await fs.mkdir(this.dir, { recursive: true })
          const file = path.join(this.dir, name)
          await fs.writeFile(file, data)
          await fs.writeFile(file + '.json', JSON.stringify(clip))
          return clip
        }
        if (!['queued', 'generating', 'running'].includes(job.status)) throw new Error(job.error?.message || `Video job: ${job.status}`)
        progress(job.progress ?? { stage: job.status })
        await sleep(800)
      }
    } finally {
      this.active = undefined
    }
  }

  file(name: string) {
    if (!clipName(name)) throw new Error('Invalid clip name')
    return path.join(this.dir, name)
  }

  async list(): Promise<VideoClip[]> {
    await fs.mkdir(this.dir, { recursive: true })
    const files = (await fs.readdir(this.dir)).filter(clipName).sort().reverse()
    const clips: VideoClip[] = []
    for (const name of files) {
      try {
        const clip: VideoClip = JSON.parse(await fs.readFile(this.file(name) + '.json', 'utf8'))
        if (clip.name === name && clip.params?.format && Array.isArray(clip.params.loras)) clips.push(clip)
      } catch { /* Ignore incomplete or externally edited sidecars. */ }
    }
    return clips
  }
}
