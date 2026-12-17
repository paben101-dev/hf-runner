# Supported image and video models

HF Runner uses stable-diffusion.cpp for both tabs. Install a recent build in **Settings**. When downloading a checkpoint, include its recommended components. For a model already in the **Library**, choose **Get components** if any are missing.

## Image generation

For image editing, choose a row that accepts reference images. A checkpoint trained only for text prompts may share a family name with an editing model.

| Model or variant | Input | Components for the standard checkpoint |
| --- | --- | --- |
| Stable Diffusion 1.x and 2.x | Text | Use a complete single-file checkpoint with the encoder and VAE included |
| Stable Diffusion XL (SDXL) | Text | Use a complete single-file checkpoint with the encoders and VAE included |
| Stable Diffusion 3 and 3.5 | Text | Checkpoint with VAE, plus CLIP-L, CLIP-G and T5-XXL |
| FLUX.1, including schnell and dev | Text | FLUX.1 VAE, CLIP-L and T5-XXL |
| FLUX.3 Image Klein and Klein Base | Text and up to 10 optional reference images | FLUX.2 VAE and Qwen3-VL 4B |
| Z-Image Base and Turbo | Text | FLUX VAE and Qwen3 4B |
| Qwen-Image and Qwen-Image Edit | Text for generation or one image and an edit instruction for Edit | Qwen-Image VAE and Qwen2.5-VL 7B |
| Qwen-Image 2.1, including Turbo | Text and one optional reference image | Qwen-Image 2.1 VAE and Qwen3-VL 8B |
| Qwen-Image 2.1 PE-T2I | Text only | Qwen-Image 2.1 VAE and the Qwen3.5 9B PE-T2I encoder |
| Qwen-Image 2.1 PE-I2I | One image and an edit instruction | Qwen-Image 2.1 VAE and the Qwen3.5 9B PE-I2I encoder |

- **Qwen image inputs** — For Edit and standard 2.1 or Turbo, choose **Add image input** in the Library to install the matching vision projector, then reload the model. PE-I2I uses its dedicated encoder.
- **FLUX.3** — Keep the repository folder name when using a generic filename such as `model.safetensors` so HF Runner can distinguish Klein Base. Neither Klein variant needs a separate vision projector.
- **Prompt translation** — The built-in Qwen3 models and custom local GGUFs translate prompts. Changing the translator leaves the required diffusion encoder in place.

See the [image generation guide](../README.md#4-image-generation) for editing controls, sampling defaults and LoRAs.

MiniMax-H3-Image supports text prompts and up to 16 reference images with its dedicated image VAE and P-H3 Qwen3-VL 4B encoder. See [setup details](MINIMAX_H3_IMAGE.md).

## Video generation

| Model | Input | Checkpoints | Components |
| --- | --- | --- | --- |
| [Wan 2.2 TI2V 5B](https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF) | Text, optionally with a start frame or both start and end frames | One TI2V 5B checkpoint | UMT5-XXL and **Wan 2.2 VAE** |
| [Wan 2.2 T2V A14B](https://huggingface.co/QuantStack/Wan2.2-T2V-A14B-GGUF) | Text only | Matching high-noise and low-noise T2V experts with the same quantization | UMT5-XXL and **Wan 2.1 VAE** |

You can reuse UMT5-XXL across both workflows. Switch VAEs when switching models. For local A14B files, keep both original filenames in one folder. The A14B I2V checkpoints belong to a different workflow.

See the [video generation guide](VIDEO_GENERATION.md) for memory presets, expert switching and stage-specific LoRAs.

Wan 2.2 I2V A14B is also supported with a matching I2V expert pair, UMT5-XXL, Wan 2.1 VAE and one required starting image.

## Compatibility limits

Use compatible GGUF or safetensors checkpoints. HF Runner does not load a Diffusers folder as a generation model. Fine-tunes need to retain the supported architecture and component requirements. A LoRA needs a compatible base model.

HF Runner can recognize some architectures, including FLUX.2, HunyuanVideo and LTX, without providing a complete generation workflow. Seeing a family name in the Library alone does not guarantee support.

For maintainers, update this list when changing the [image families and component catalog](../src/shared/diffusion.ts) or [video workflows](../src/shared/video.ts).
