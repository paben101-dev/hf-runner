import { expect, it } from 'vitest'
import { COMPONENT_CATALOG, H3_IMAGE_SIGMAS, familyDefaults, refineFamilyByName, supportsReferenceImage } from '../src/shared/diffusion'

it('recognizes the pruned image checkpoint and keeps video and P-H3 checkpoints separate', () => {
  expect(refineFamilyByName(null, 'minimax_h3_image_pruned_bf16.safetensors')).toEqual({ family: 'minimax_h3_image', singleFile: false })
  expect(refineFamilyByName(null, 'minimax_h3_video.safetensors')).toBeNull()
  expect(refineFamilyByName(null, 'p_h3_image.safetensors')).toBeNull()
  expect(familyDefaults('minimax_h3_image')).toMatchObject({ steps: 6, cfgScale: 1 })
  expect(H3_IMAGE_SIGMAS).toHaveLength(7)
  expect(supportsReferenceImage('minimax_h3_image')).toBe(true)
  expect(COMPONENT_CATALOG.minimax_h3_image.map(c => c.role)).toEqual(['vae', 'llm'])
})
