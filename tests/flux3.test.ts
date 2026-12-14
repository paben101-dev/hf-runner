import { afterEach, expect, it, vi } from 'vitest'
import { COMPONENT_CATALOG, detectDiffusion, familyDefaults, refineFamilyByName, supportsReferenceImage } from '../src/shared/diffusion'
import { diffusionInfoFromHeader, parseSafetensorsHeaderJson } from '../src/main/safetensors'
import { buildDiffusionEntries } from '../src/shared/quant'
import { ImageGenManager } from '../src/main/imagegen'
import type { ServerManager } from '../src/main/server'

vi.mock('electron', () => ({ shell: {} }))
afterEach(() => { vi.unstubAllGlobals() })

it('recognizes FLUX.3 signatures, including wrapped tensor names and generic Base filenames', () => {
  const header = parseSafetensorsHeaderJson({
    'model.diffusion_model.emb_in.image.weight': { dtype: 'BF16' },
    'model.diffusion_model.single_blocks.0.qkv.weight': { dtype: 'BF16' },
  })
  expect(diffusionInfoFromHeader(header, 'flux-3-image-klein-base/model.safetensors')?.family).toBe('flux3_base')
  expect(diffusionInfoFromHeader(header, 'flux-3-image-klein/model.safetensors')?.family).toBe('flux3')
  expect(detectDiffusion('flux', ['emb_in.image.weight', 'txt_mode_blocks.0.q_proj.weight'])?.family).toBe('flux3')
  expect(detectDiffusion('flux3_klein')?.family).toBe('flux3')
  expect(refineFamilyByName(detectDiffusion('flux'), 'flux-3-image-klein-base-Q4_K_M.gguf')?.family).toBe('flux3_base')
  expect(detectDiffusion('flux', ['single_blocks.0.qkv'])?.family).toBe('flux')
})

it('offers the main checkpoint and shares the VAE and text encoder between variants', () => {
  const files = ['model.safetensors', 'ae.safetensors'].map((path) => ({ path, size: 400_000_000 }))
  expect(buildDiffusionEntries(files, 'black-forest-labs/flux-3-image-klein').map((e) => e.files[0].path)).toEqual(['model.safetensors'])
  expect(COMPONENT_CATALOG.flux3.map((p) => p.role)).toEqual(['vae', 'llm'])
  expect(COMPONENT_CATALOG.flux3_base).toEqual(COMPONENT_CATALOG.flux3)
  expect(familyDefaults('flux3')).toMatchObject({ steps: 16, cfgScale: 1 })
  expect(familyDefaults('flux3_base')).toMatchObject({ steps: 20, cfgScale: 3.5 })
})

it.each(['flux3', 'flux3_base'])('submits text and ordered edits for %s with the proper grid and scheduler', async (family) => {
  expect(supportsReferenceImage(family)).toBe(true)
  const server = { on: vi.fn(), getStatus: () => ({
    state: 'running', engine: 'sdcpp', port: 1234, diffusionFamily: family, referenceImageReady: true,
  }) }
  const manager = new ImageGenManager({ server: server as unknown as ServerManager, imagesDir: '' })
  const post = vi.fn().mockImplementation(async () => new Response('stop after submission', { status: 400 }))
  vi.stubGlobal('fetch', post)
  const params = { ...familyDefaults(family), width: 1016, prompt: 'change colors', negativePrompt: '', seed: 42, sampler: 'euler' }
  const refs = Array.from({ length: 10 }, (_, i) => 'data:image/png;base64,' + btoa(String(i)))
  await expect(manager.generate(params, [...refs, refs[0]])).rejects.toThrow(/10/)
  expect(post).not.toHaveBeenCalled()
  await expect(manager.generate(params)).rejects.toThrow(/400/)
  const text = JSON.parse(post.mock.calls[0][1].body)
  expect(text).not.toHaveProperty('ref_images')
  expect(text.sample_params.guidance).not.toHaveProperty('img_cfg')
  expect(text).toMatchObject({ width: 1024, sample_params: { scheduler: 'discrete', flow_shift: 6.93, sample_method: 'euler' } })
  await expect(manager.generate({ ...params, flowShift: 5, imageCfg: 2 }, refs)).rejects.toThrow(/400/)
  expect(JSON.parse(post.mock.calls[1][1].body)).toMatchObject({
    ref_images: refs, sample_params: { flow_shift: 5, guidance: { img_cfg: 2, txt_cfg: params.cfgScale } },
  })
})

it('limits gallery references to regular PNG files inside the gallery', async () => {
  const { mkdtemp, rm, writeFile } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const imagesDir = await mkdtemp(join(tmpdir(), 'hf-gallery-'))
  try {
    const server = { on: vi.fn() } as unknown as ServerManager
    const gallery = new ImageGenManager({ server, imagesDir })
    await writeFile(join(imagesDir, 'result.png'), Buffer.from('sample'))
    expect(Buffer.from(await gallery.readReference('result.png')).toString()).toBe('sample')
    for (const name of ['../result.png', '..\\result.png', 'result.json', 'C:result.png']) {
      await expect(gallery.readReference(name)).rejects.toThrow('Invalid gallery image')
    }
  } finally {
    await rm(imagesDir, { recursive: true })
  }
})
