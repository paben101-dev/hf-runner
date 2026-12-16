import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { L } from '@shared/i18n'
import type { ImageLora } from '@shared/types'
import { readTensorIndex } from './safetensors'

function familyOf(value: string): string | undefined {
  const s = value.toLowerCase().replace(/[-_. /]/g, '')
  if (/wan2/.test(s)) return 'wan'
  if (/zimage/.test(s)) return s.includes('turbo') ? 'z_image_turbo' : 'z_image'
  if (/qwenimage/.test(s)) return 'qwen_image'
  if (/flux[23]/.test(s)) return s.includes('flux3') ? 'flux3' : 'flux2'
  if (/flux/.test(s)) return 'flux'
  if (/sdxl|stablediffusionxl/.test(s)) return 'sdxl'
  const version = /(?:sdv?|stablediffusionv?)([123])/.exec(s)
  return version ? 'sd' + version[1] : undefined
}

// Publish only complete copies. sd-server resolves paths inside one directory.
export async function importLora(file: string, dir: string): Promise<ImageLora> {
  const name = path.basename(file)
  const invalid = () => new Error(L('有効な LoRA ではありません: ', 'Invalid LoRA file: ') + name)
  if (!/\.safetensors$/i.test(name)) throw invalid()
  const stat = await fs.stat(file)
  if (!stat.isFile()) throw invalid()
  const { index, dataBytes } = await readTensorIndex(file)
  const keys = Object.keys(index)
  const pair = keys.some(k => {
    const match = /^(.*)\.lora_(down|A)(.*)\.weight$/i.exec(k)
    if (!match) return false
    const other = match[1] + '.lora_' + (match[2].toUpperCase() === 'A' ? 'B' : 'up') + match[3] + '.weight'
    return [k, other].every(key => {
      const offsets = index[key]?.data_offsets
      return Array.isArray(offsets) && offsets.length === 2 && offsets.every(Number.isSafeInteger) && offsets[0] >= 0 && offsets[1] > offsets[0] && offsets[1] <= dataBytes
    })
  })
  if (!pair) throw invalid()
  const meta = index.__metadata__
  const family = familyOf([meta?.ss_base_model_version, meta?.['modelspec.architecture'], meta?.ss_sd_model_name].join(' '))
  const id = createHash('sha256').update(JSON.stringify([file, stat.size, stat.mtimeMs])).digest('hex')
  const relative = id + '.safetensors'
  const target = path.join(dir, relative)
  await fs.mkdir(dir, { recursive: true })
  if (!(await fs.stat(target).catch(() => null))) {
    const tmp = path.join(dir, randomUUID() + '.part')
    try {
      await fs.copyFile(file, tmp, fs.constants.COPYFILE_FICLONE)
      await fs.rename(tmp, target)
    } finally {
      await fs.unlink(tmp).catch(() => {})
    }
  }
  return { name, path: relative, family, enabled: true, strength: 1 }
}

export function loraRequest(items: ImageLora[], available?: string[]) {
  const seen = new Set<string>()
  return items.filter(item => item.enabled && item.strength !== 0).map(item => {
    if (!Number.isFinite(item.strength) || Math.abs(item.strength) > 2 || seen.has(item.path))
      throw new Error(L('LoRA の強度または重複を確認してください', 'Check LoRA strengths and duplicate adapters'))
    if (!/^[a-f0-9]{64}\.safetensors$/.test(item.path) || !available?.includes(item.path))
      throw new Error(L('LoRA を再追加するか無効にしてください: ', 'LoRA unavailable. Reimport or disable it and check the sd-server version and LoRA directory: ') + item.name)
    seen.add(item.path)
    return { path: item.path, multiplier: item.strength, is_high_noise: false }
  })
}
