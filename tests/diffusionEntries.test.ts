import { expect, it } from 'vitest'
import { buildDiffusionEntries } from '../src/shared/quant'

it('lists standalone checkpoints with their download paths and skips components and shards', () => {
  const standalone = ['turbo.gguf', 'diffusion_models/model.safetensors', 'split_files/diffusion_models/base.gguf']
  const files = [...standalone, 'split_files/vae/vae.safetensors', 'text_encoder/model.safetensors',
    'transformer/diffusion_pytorch_model.safetensors', 'model-00001-of-00002.safetensors',
    'diffusion_models/model-00002-of-00002.gguf'].map(path => ({ path, size: 2e9 }))
  expect(buildDiffusionEntries(files).map(e => e.files[0].path).sort()).toEqual(standalone.sort())
})
