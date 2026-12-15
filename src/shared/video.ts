import type { ImageLora } from './types'
import { L } from './i18n'

export const WAN = 'wan22_ti2v_5b'
export const WAN_REPO = 'QuantStack/Wan2.2-TI2V-5B-GGUF'
export const VIDEO_PRESETS = [
  { width: 512, height: 288, frames: 17, steps: 10 },
  { width: 832, height: 480, frames: 33, steps: 20 },
  { width: 1280, height: 704, frames: 81, steps: 20 },
]
export const VIDEO_FORMATS = ['mp4', 'webm', 'webp'] as const
export type VideoFormat = typeof VIDEO_FORMATS[number]
export interface VideoParams {
  prompt: string
  negativePrompt: string
  width: number
  height: number
  frames: number
  fps: number
  steps: number
  seed: number
  cfg: number
  shift: number
  format: VideoFormat
  loras: ImageLora[]
}
export interface VideoRequest extends VideoParams {
  start?: string
  end?: string
}
export interface VideoClip {
  name: string
  params: VideoParams
  inputs: number
}
export interface VideoProgress {
  stage: string
  completed?: number
  total?: number
}

export function validateVideo(p: VideoRequest) {
  const int = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max
  if (!p.prompt.trim() || !VIDEO_FORMATS.includes(p.format) ||
      !int(p.width, 64, 1280) || !int(p.height, 64, 1280) || p.width % 32 || p.height % 32 ||
      !int(p.frames, 5, 81) || (p.frames - 1) % 4 || !int(p.steps, 1, 100) ||
      !int(p.fps, 1, 60) || !int(p.seed, -1, 2147483647) ||
      ![p.cfg, p.shift].every(v => Number.isFinite(v) && v >= 0 && v <= 30))
    throw new Error(L('動画設定を確認してください', 'Check prompt, dimensions (multiples of 32), frames (4n + 1) and sampling settings.'))
  if (p.end && !p.start) throw new Error(L('開始画像が必要です', 'Choose a start image before an end image.'))
  for (const image of [p.start, p.end]) {
    if (image !== undefined && (image.length > 16 * 1024 * 1024 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)))
      throw new Error(L('画像が無効です', 'Use a PNG, JPEG or WebP under 12 MB.'))
  }
}
