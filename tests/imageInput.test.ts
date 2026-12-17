import { afterEach, expect, it, vi } from 'vitest'
import { missingComponents, supportsReferenceImage } from '../src/shared/diffusion'
import { ImageGenManager } from '../src/main/imagegen'
import type { ServerManager } from '../src/main/server'

vi.mock('electron', () => ({ shell: {} }))
afterEach(() => { vi.unstubAllGlobals() })

it('keeps Qwen reference support separate from text-only models', () => {
  expect(['qwen_image', 'qwen_image_2.1', 'qwen_image_2.1_pe_i2i'].every(supportsReferenceImage)).toBe(true)
  expect(['flux', 'sdxl', 'qwen_image_2.1_pe_t2i'].some(supportsReferenceImage)).toBe(false)
})

it('downloads the optional vision encoder separately from required parts', () => {
  const encoder = { role: 'llm_vision' as const, present: false }
  const text = { role: 'llm' as const, present: false }
  expect(missingComponents([text, encoder])).toEqual([text])
  text.present = true
  expect(missingComponents([text, encoder])).toEqual([])
  expect(missingComponents([text, encoder], true)).toEqual([encoder])
})

const params = { prompt: 'change the sky', negativePrompt: '', width: 512, height: 512, seed: 1, steps: 8, cfgScale: 1 }
function manager(referenceImageReady: boolean) {
  const server = { on: vi.fn(), getStatus: () => ({ state: 'running', engine: 'sdcpp', port: 1234, referenceImageReady }) }
  return new ImageGenManager({ server: server as unknown as ServerManager, imagesDir: '' })
}

it('sends a reference only when attached and rejects it without a loaded encoder', async () => {
  const input = 'data:image/png;base64,AAAA'
  const post = vi.fn().mockImplementation(async () => new Response('stop after submission', { status: 400 }))
  vi.stubGlobal('fetch', post)
  await expect(manager(false).generate(params, input)).rejects.toThrow()
  expect(post).not.toHaveBeenCalled()
  await expect(manager(true).generate(params, input)).rejects.toThrow(/400/)
  expect(JSON.parse(post.mock.calls[0][1].body).ref_images).toEqual([input])
  await expect(manager(false).generate(params)).rejects.toThrow(/400/)
  expect(JSON.parse(post.mock.calls[1][1].body)).not.toHaveProperty('ref_images')
})

it.each(['qwen_image', 'qwen_image_2.1', 'qwen_image_2.1_pe_i2i'])('preserves ordered references for %s', async diffusionFamily => {
  const server = { on: vi.fn(), getStatus: () => ({ state: 'running', engine: 'sdcpp', port: 1234, referenceImageReady: true, diffusionFamily }) }
  const manager = new ImageGenManager({ server: server as unknown as ServerManager, imagesDir: '' })
  const refs = ['data:image/png;base64,AAAA', 'data:image/png;base64,BBBB']
  const post = vi.fn().mockImplementation(async () => new Response('', { status: 400 }))
  vi.stubGlobal('fetch', post)
  await expect(manager.generate(params, refs)).rejects.toThrow(/400/)
  expect(JSON.parse(post.mock.calls[0][1].body).ref_images).toEqual(refs)
  await expect(manager.generate(params, Array(11).fill(refs[0]))).rejects.toThrow(/10/)
  expect(post).toHaveBeenCalledTimes(1)
})
