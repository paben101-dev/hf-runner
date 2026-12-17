import type { ImageLora } from './types'
import { L } from './i18n'

export const WAN = 'wan22_ti2v_5b'
export const WAN_REPO = 'QuantStack/Wan2.2-TI2V-5B-GGUF'
export const A14B = 'wan22_t2v_a14b'
export const I14B = 'wan22_i2v_a14b'
export const I14B_REPO = 'QuantStack/Wan2.2-I2V-A14B-GGUF'
export const isA14B = (family?: string) => family === A14B || family === I14B
export const I14B_DEFAULTS = { cfg: 3.5, shift: 5, boundary: 0.9, highSteps: -1 }
export const A14B_REPO = 'QuantStack/Wan2.2-T2V-A14B-GGUF'
export const isVideoFamily = (family?: string) => family === WAN || isA14B(family)
export const A14B_DEFAULTS = { cfg: 3, shift: 12, boundary: 0.875, highSteps: -1 }

// Match the entire relative path except the expert marker, keeping variants,
// quantizations and file formats separate even in mixed repositories.
export function wanExpert(file: string) {
  const path = file.replace(/\\/g, '/').toLowerCase()
  const base = path.split('/').pop()!
  const name = base.replace(/[-_. ]/g, '')
  if (!/^wan22([ti]2va14b|a14b[ti]2v|[ti]2v(high|low)noise14b|[ti]2v14b)/.test(name) || !/\.(gguf|safetensors)$/.test(base) ||
      /vace|lora|lightning|distill|control/.test(name)) return
  const stage = /(?:^|[-_. ])(low|high)[-_. ]?noise(?=[-_. ])/.exec(base)?.[1]
  if (!stage) return
  return { stage, family: /i2v/.test(name) ? I14B : A14B, key: path.replace(/(?:low|high)[-_. ]?noise/g, 'expert') }
}

export function highExpert(low: string, files: string[]) {
  const primary = wanExpert(low)
  if (primary?.stage !== 'low') return
  const matches = files.filter(file => {
    const other = wanExpert(file)
    return other?.stage === 'high' && other.key === primary.key
  })
  return matches.length === 1 ? matches[0] : undefined
}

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
  highLoras?: ImageLora[]
  boundary?: number
  highSteps?: number
  family?: string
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

export function validateVideo(p: VideoRequest, dual = false, i2v = false) {
  const int = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max
  if (dual) {
    if (i2v && (!p.start || p.end)) throw new Error(L('開始画像を1枚選択してください', 'A14B I2V requires one start image and does not accept an end image.'))
    if (!i2v && (p.start || p.end)) throw new Error(L('A14B T2V はテキスト専用です', 'A14B T2V accepts text only.'))
    const { highSteps, boundary } = p
    if (highSteps === undefined || (highSteps !== -1 && !int(highSteps, 1, p.steps - 1)) ||
        typeof boundary !== 'number' || !(boundary > 0 && boundary < 1))
      throw new Error(L('ノイズ設定を確認してください', 'Choose a boundary between 0 and 1 and leave at least one step for each expert.'))
  }
  if (!p.prompt.trim() || !VIDEO_FORMATS.includes(p.format) ||
      !int(p.width, 64, 1280) || !int(p.height, 64, 1280) || p.width % 32 || p.height % 32 ||
      !int(p.frames, 1, 81) || (p.frames - 1) % 4 || !int(p.steps, 1, 100) ||
      !int(p.fps, 1, 60) || !int(p.seed, -1, 2147483647) ||
      ![p.cfg, p.shift].every(v => Number.isFinite(v) && v >= 0 && v <= 30))
    throw new Error(L('動画設定を確認してください', 'Check prompt, dimensions (multiples of 32), frames (4n + 1) and sampling settings.'))
  if (p.end && !p.start) throw new Error(L('開始画像が必要です', 'Choose a start image before an end image.'))
  for (const image of [p.start, p.end]) {
    if (image !== undefined && (image.length > 16 * 1024 * 1024 || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(image)))
      throw new Error(L('画像が無効です', 'Use a PNG, JPEG or WebP under 12 MB.'))
  }
}
