# MiniMax-H3-Image

This feature builds on the FLUX.3 reference-image workflow in commit b888d3c.

Install a recent stable-diffusion.cpp with MiniMax-H3-Image and INT8 ConvRot support. Search for Comfy-Org/MiniMax-H3-Image and choose the single-file pruned checkpoint with the PDD heads included. The standard diffusion_models folder is discoverable in the integrated build.

Download the dedicated MiniMax-H3-Image VAE and the P-H3-Image text encoder through Get components. The encoder bundles Qwen3-VL 4B, its connector and vision tower. Component sizes are approximate. The backend documents this encoder as an alternative to the much larger MiniMax-H3 32B encoder.

Generate at 1024 × 1024 with six steps, CFG 1 and Euler. HF Runner applies the checkpoint's seven sigma values for its six-step schedule. Other step counts are rejected. Dimensions are rounded to multiples of 32.

For editing, attach up to 16 reference images and describe the change. Reattach references when reusing settings. Keep the original checkpoint filename so model detection can distinguish the image checkpoint.

The video VAE and P-H3-Image VAE are incompatible with this image checkpoint. Backend details and component filenames are documented at https://github.com/leejet/stable-diffusion.cpp/blob/master/docs/models/minimax_h3_image.md.
