import fs from 'node:fs/promises'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { VideoManager, clipName } from '../src/main/video'
import type { ServerManager } from '../src/main/server'
import { COMPONENT_CATALOG, detectDiffusion, refineFamilyByName } from '../src/shared/diffusion'
import { WAN, VIDEO_PRESETS, validateVideo, type VideoRequest } from '../src/shared/video'

const defaults: VideoRequest = {
  ...VIDEO_PRESETS[0], fps: 16, cfg: 5, shift: 5, seed: -1, prompt: 'waves', negativePrompt: 'flicker', format: 'webm', loras: [],
}
const cleanup: (() => Promise<void>)[] = []
afterEach(async () => { for (const fn of cleanup.splice(0)) await fn() })

async function fixture(result: object, formats = ['webm', 'mp4']) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hfr-video-'))
  const calls: string[] = []
  const bodies: Record<string, unknown>[] = []
  const server = http.createServer(async (req, res) => {
    const route = req.url!.replace('/sdcpp/v1/', '')
    calls.push(route)
    let body = ''
    for await (const chunk of req) body += chunk
    if (body) bodies.push(JSON.parse(body))
    const response = route === 'capabilities' ? {
      supported_modes: ['vid_gen'], output_formats_by_mode: { vid_gen: formats }, loras: [{ path: 'a'.repeat(64) + '.safetensors' }],
    } : route === 'vid_gen' ? { id: 'job_1' }
      : route.endsWith('/cancel') || calls.includes('jobs/job_1/cancel') ? { status: 'cancelled' }
      : result
    res.end(JSON.stringify(response))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanup.push(async () => {
    server.close()
    server.closeAllConnections()
    await fs.rm(dir, { recursive: true, force: true })
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Missing test port')
  const status = { video: true, state: 'running', port: address.port }
  return { dir, calls, bodies, status, manager: new VideoManager({ getStatus: () => status } as unknown as ServerManager, dir) }
}

describe('Wan 2.2 TI2V', () => {
  it('routes only the 5B TI2V variant and selects two components', () => {
    const wan = detectDiffusion('wan')
    for (const name of ['Wan2.2-TI2V-5B-Q4_K_M.gguf', 'wan2.2_ti2v_5B_fp16.safetensors'])
      expect(refineFamilyByName(wan, name)).toEqual({ family: WAN, singleFile: false })
    for (const name of ['Wan2.2-T2V-A14B-HighNoise.gguf', 'wan2.1_t2v_1.3B.safetensors', 'Wan2.2-TI2V-5B-LoRA.safetensors'])
      expect(refineFamilyByName(wan, name)?.family).not.toBe(WAN)
    expect(COMPONENT_CATALOG[WAN].map(s => s.options[0].path)).toEqual(['umt5-xxl-encoder-Q4_K_M.gguf', 'split_files/vae/wan2.2_vae.safetensors'])
  })

  it('checks frame alignment, reference input, seed and every preset', () => {
    for (const preset of VIDEO_PRESETS) validateVideo({ ...defaults, ...preset })
    for (const change of [{ frames: 16 }, { width: 513 }, { end: 'data:image/png;base64,AAA=' }, { start: 'https://example.com/' }, { seed: NaN }])
      expect(() => validateVideo({ ...defaults, ...change })).toThrow()
  })

  it('submits a single sequence with ordered frames and LoRA and restores settings without image data', async () => {
    const result = { output_format: 'webm', b64_json: 'GkXfow==' }
    const { manager, calls, bodies, dir } = await fixture({ status: 'completed', result })
    const start = 'data:image/png;base64,QUJD'
    const end = 'data:image/png;base64,REVG'
    const adapter = { enabled: true, strength: 0.6, name: 'style', path: 'a'.repeat(64) + '.safetensors' }
    const clip = await manager.generate({ ...defaults, start, end, loras: [adapter] }, () => {})
    expect(calls).toEqual(['capabilities', 'vid_gen', 'jobs/job_1'])
    expect(bodies[0]).toMatchObject({ init_image: start, end_image: end, video_frames: 17, fps: 16,
      sample_params: { sample_steps: 10, flow_shift: 5, guidance: { txt_cfg: 5 } }, lora: [{ multiplier: 0.6 }] })
    expect(bodies[0]).not.toHaveProperty('batch_count')
    expect(clip!.params.seed).toBeGreaterThanOrEqual(0)
    expect(clip!.params).not.toHaveProperty('start')
    expect(clip!.params).not.toHaveProperty('end')
    expect(await manager.list()).toEqual([clip])
    expect(await fs.readFile(path.join(dir, clip!.name))).toEqual(Buffer.from(result.b64_json, 'base64'))
    expect(clipName('../' + clip!.name)).toBe(false)
  })

  it('reports stage progress and cancels without saving a partial clip', async () => {
    const { manager, calls, bodies } = await fixture({ status: 'generating', progress: { stage: 'sampling', completed: 2, total: 10 } })
    const job = manager.generate(defaults, p => {
      expect(p.stage).toBe('sampling')
      void manager.cancel()
    })
    await expect(manager.generate(defaults, () => {})).rejects.toThrow()
    expect(await job).toBeNull()
    expect(bodies[0]).not.toHaveProperty('init_image')
    expect(calls).toContain('jobs/job_1/cancel')
    expect(await manager.list()).toEqual([])
  })

  it('rejects unavailable formats, reports server errors and refuses image-only servers', async () => {
    const { manager, status } = await fixture({ status: 'failed', error: { message: 'Out of memory' } }, ['webm'])
    expect(await manager.formats()).toEqual(['webm'])
    await expect(manager.generate({ ...defaults, format: 'mp4' }, () => {})).rejects.toThrow()
    await expect(manager.generate(defaults, () => {})).rejects.toThrow('Out of memory')
    status.video = false
    await expect(manager.formats()).rejects.toThrow()
  })
})
