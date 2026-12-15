# Video generation with Wan 2.2 TI2V 5B

The Video generation tab uses one checkpoint for text and image inputs. The same model handles the entire sampling process. Keep the original checkpoint filename so HF Runner can distinguish it from the other Wan variants.

## First clip

1. Install or update stable-diffusion.cpp in Settings. Choose CUDA for an NVIDIA GPU. The server must advertise the native `vid_gen` API.
2. Open **Video generation → Find Wan 2.2**. In the [QuantStack repository](https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF), choose a TI2V 5B Q4_K_M GGUF. Leave component downloads enabled. If you already have the model locally, use **Get components** in the Library.
3. Launch the model. Start with **Preview** and leave both reference frames empty. Try “A small wooden boat rocks gently on a calm lake at sunrise. The camera slowly moves forward.”
4. Choose **Generate video**. Watch the current stage and step count. Decoding and encoding can take time after the last sampling step.
5. Review the clip in **Video gallery**. Use **Export** to copy the encoded file or **Open folder** to see the originals and their settings.

## Files and memory

| Slot | Default file | Source |
| --- | --- | --- |
| Diffusion model | Wan2.2-TI2V-5B Q4_K_M GGUF | [QuantStack](https://huggingface.co/QuantStack/Wan2.2-TI2V-5B-GGUF) |
| Text encoder | umt5-xxl-encoder-Q4_K_M.gguf | [city96](https://huggingface.co/city96/umt5-xxl-encoder-gguf) |
| VAE | split_files/vae/wan2.2_vae.safetensors | [Comfy-Org](https://huggingface.co/Comfy-Org/Wan_2.2_ComfyUI_Repackaged) |

The library also recognizes the standard `wan2.2_ti2v_5B_fp16.safetensors` checkpoint. FP16 needs more memory. Use the Wan **2.2** VAE and the multilingual UMT5 encoder. The A14B high/low noise pairs, FastWan, VACE, and Wan 2.1 workflows are outside this profile.

| Preset | Dimensions | Frames | Playback at 16 FPS | Steps |
| --- | --- | --- | --- | --- |
| Preview | 512 × 288 | 17 | 1.06 s | 10 |
| Balanced | 832 × 480 | 33 | 2.06 s | 20 |
| Quality (experimental) | 1280 × 704 | 81 | 5.06 s | 20 |

The app enables CPU offload, flash attention and VAE tiling. Offload uses system RAM. Peak VRAM depends on the backend and clip size. On a 16 GB card, test Preview first and increase one setting at a time. If memory runs out, reduce frames or resolution and disable LoRAs. Changing FPS alone changes playback speed without reducing the number of frames generated.

## Controls

- **Start frame** conditions the opening image. Add an **end frame** to guide the transition when supported by the runtime. Use PNG, JPEG or WebP files under 12 MB. Removing the start frame clears both.
- **Frames** follows Wan’s 4n + 1 rule from 5 to 81. **FPS** controls playback. The default sampler is Euler with CFG 5 and flow shift 5. Set a fixed seed to compare variations. A seed of −1 picks and records a random seed.
- **LoRA** uses the same local importer as Image generation. Use adapters trained for Wan 2.2 TI2V 5B. Metadata warnings cannot guarantee compatibility. Removing an adapter leaves the managed copy on disk.
- **Output** lists the formats advertised by sd-server that the gallery can display. MP4 requires an FFmpeg-enabled server. WebM and animated WebP are alternatives when advertised. Export copies the selected format without transcoding.
- **Reuse settings** restores prompts, seed, sampling controls and adapters. Attach reference frames again. The app stores clips and JSON sidecars under the app data `videos` directory. Sidecars contain prompts but omit the reference image bytes.

## Development

The video branch depends on `feat/image-lora-support` for adapter management. Video jobs use [the sd-server API](https://github.com/leejet/stable-diffusion.cpp/blob/master/examples/server/api.md) on loopback. See the [Wan model guide](https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/wan.md) for backend details. Run `npm test -- tests/video.test.ts` for local HTTP fixture tests. Confirm actual generation, playback and memory use on the intended GPU before relying on a preset.
