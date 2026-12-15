import { afterEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { EventEmitter } from 'node:events'
import { importLora, loraRequest } from '../src/main/lora'
import { ImageGenManager } from '../src/main/imagegen'
import type { ServerManager } from '../src/main/server'

vi.mock('electron', () => ({ shell: {} }))

const roots: string[] = []
afterEach(async () => {
  vi.unstubAllGlobals()
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true })
})

async function fixture(a = 'down', b = 'up', bytes = 8) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'hfr-lora-'))
  roots.push(root)
  const file = path.join(root, 'style.safetensors')
  const dir = path.join(root, 'managed')
  const json = Buffer.from(JSON.stringify({
    __metadata__: { ss_base_model_version: 'sdxl_base_v1-0' },
    ['layer.lora_' + a + '.weight']: { dtype: 'F32', shape: [1, 1], data_offsets: [0, 4] },
    ['layer.lora_' + b + '.weight']: { dtype: 'F32', shape: [1, 1], data_offsets: [4, 8] },
  }))
  const size = Buffer.alloc(8)
  size.writeBigUInt64LE(BigInt(json.length))
  await fs.writeFile(file, Buffer.concat([size, json, Buffer.alloc(bytes)]))
  return { file, dir }
}

describe('image LoRAs', () => {
  it.each([['A', 'B'], ['down', 'up']])('imports %s/%s pairs once and preserves the original', async (a, b) => {
    const { file, dir } = await fixture(a, b)
    const item = await importLora(file, dir)
    expect(item.family).toBe('sdxl')
    expect(await importLora(file, dir)).toEqual(item)
    expect(await fs.readdir(dir)).toEqual([item.path])
    expect(await fs.readFile(path.join(dir, item.path))).toEqual(await fs.readFile(file))
  })

  it.each([['down', 'wrong', 8], ['down', 'up', 4]] as const)('rejects invalid pairs or truncated files (%s/%s, %i bytes)', async (a, b, bytes) => {
    const { file, dir } = await fixture(a, b, bytes)
    await expect(importLora(file, dir)).rejects.toThrow()
  })

  it('sends only active catalog entries, without changing the prompt', async () => {
    const { file, dir } = await fixture()
    const item = await importLora(file, dir)
    const second = { ...item, path: 'a'.repeat(64) + '.safetensors', strength: -0.4 }
    const server = Object.assign(new EventEmitter(), { getStatus: () => ({ state: 'running', engine: 'sdcpp', port: 1234 }) })
    const images = new ImageGenManager({ server: server as unknown as ServerManager, imagesDir: dir, loraDir: dir })
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ loras: [item, second] }))
      .mockResolvedValueOnce(new Response('adapter load failure', { status: 400 }))
    vi.stubGlobal('fetch', fetch)
    const loras = [item, second, { ...item, enabled: false }, { ...item, strength: 0 }]
    await expect(images.generate({ prompt: 'sky', negativePrompt: '', steps: 2, cfgScale: 1, width: 512, height: 512, seed: 1, loras })).rejects.toThrow('adapter load failure')
    expect(images.getStatus().state).toBe('error')
    expect(JSON.parse(fetch.mock.calls[1][1].body)).toMatchObject({
      prompt: 'sky', lora: [{ path: item.path, multiplier: 1 }, { path: second.path, multiplier: -0.4 }],
    })
    expect(() => loraRequest([item], [])).toThrow()
    expect(() => loraRequest([item, item], [item.path])).toThrow()
    expect(() => loraRequest([{ ...item, strength: NaN }], [item.path])).toThrow()
    expect(() => loraRequest([{ ...item, path: '../bad' }], ['../bad'])).toThrow()
  })
})
