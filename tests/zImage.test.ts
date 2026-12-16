import { describe, expect, it } from 'vitest'
import { COMPONENT_CATALOG, detectDiffusion, familyDefaults, refineFamilyByName } from '../src/shared/diffusion'

describe('Z-Image checkpoint selection', () => {
  it.each([
    ['z_image_bf16.safetensors', 'z_image', 20, 4],
    ['Z-Image-Turbo-Q5_K_M.gguf', 'z_image_turbo', 9, 1],
  ] as const)('selects the encoder, VAE and preset for %s', (name, family, steps, cfgScale) => {
    for (const info of [detectDiffusion('z_image'), detectDiffusion('lumina2'),
      detectDiffusion(undefined, ['all_x_embedder.2-1.weight', 'noise_refiner.0.attention'])]) {
      expect(refineFamilyByName(info, name)).toEqual({ family, singleFile: false })
    }
    expect(familyDefaults(family)).toMatchObject({ steps, cfgScale, width: 1024, height: 1024 })
    expect(COMPONENT_CATALOG[family].map(part => part.role)).toEqual(['vae', 'llm'])
  })
})
