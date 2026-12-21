/**
 * Central configuration for ConcreteWeb.
 */
export const CONFIG = {
  // Hard 1 GB file size cap enforced both in GitHub Actions and in-browser
  MAX_FILE_BYTES: 1024 * 1024 * 1024,

  // Static index generated daily by .github/workflows/update-index.yml
  INDEX_URL: "./apps.json",

  // Same-origin 32-bit Debian + WineHQ .ext2 image deployed by .github/workflows/deploy.yml
  WINE_IMAGE_URL: "./wine-i386.ext2",

  // CheerpX 1.2.8 official ESM runtime CDN (free for personal/open-source use)
  CHEERPX_ESM_URL: "https://cxrtnc.leaningtech.com/1.2.8/cx.esm.js",

  // v86 0.5.494 official jsDelivr ESM & assets (fallback x86 PC emulator)
  V86_ESM_URL: "https://cdn.jsdelivr.net/npm/v86@0.5.494/+esm",
  V86_WASM_URL: "https://cdn.jsdelivr.net/npm/v86@0.5.494/build/v86.wasm",
  V86_SEABIOS_URL: "https://cdn.jsdelivr.net/npm/v86@0.5.494/bios/seabios.bin",
  V86_VGABIOS_URL: "https://cdn.jsdelivr.net/npm/v86@0.5.494/bios/vgabios.bin",

  // fflate (fast in-browser ZIP decompression for archives up to 1 GB)
  FFLATE_ESM_URL: "https://cdn.jsdelivr.net/npm/fflate@0.8.2/+esm",

  // Optional CORS Relay URL (e.g. "https://concreteweb-relay.yourname.workers.dev/?url=")
  // Leave empty ("") for a 100% GitHub-only setup with graceful download-and-open fallback.
  CORS_RELAY_URL: "",

  // Prefer WebGPU hardware-accelerated presentation compositor when supported
  ENABLE_WEBGPU: true,

  // Preferred scaling filter for WebGPU compositor ("linear" or "nearest")
  GPU_FILTER: "linear",
};
