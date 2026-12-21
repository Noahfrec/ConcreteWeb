import { CONFIG } from "../config.js";
import { WebGPUCompositor } from "../gpu-compositor.js";
import { attachInputBridge } from "../input-bridge.js";

/**
 * v86 (0.5.x) Full x86 Hardware Emulator Fallback Runtime.
 * Used as a lightweight fallback if DOSBox-Wasm is unavailable or when booting
 * raw x86 FreeDOS / classic images with WebGPU display compositing.
 */
export async function launchV86Fallback({
  files,
  entryExe,
  dom,
  onReady,
  onExit,
}) {
  const mod = await import(CONFIG.V86_ESM_URL);
  const V86 = mod.V86 || mod.default;

  dom.dosboxContainer.hidden = true;
  dom.consoleSurface.hidden = true;
  dom.runtimeCanvas.hidden = false;

  // Create an invisible container for v86's VGA canvas, then composite via WebGPU
  const screenHolder = document.createElement("div");
  screenHolder.style.cssText = "position:fixed;left:-9999px;top:-9999px;";
  const v86TextDiv = document.createElement("div");
  const v86Canvas = document.createElement("canvas");
  screenHolder.append(v86TextDiv, v86Canvas);
  document.body.appendChild(screenHolder);

  const emulator = new V86({
    wasm_path: CONFIG.V86_WASM_URL,
    memory_size: 128 * 1024 * 1024,
    vga_memory_size: 8 * 1024 * 1024,
    screen_container: screenHolder,
    bios: { url: CONFIG.V86_SEABIOS_URL },
    vga_bios: { url: CONFIG.V86_VGABIOS_URL },
    // Expose unpacked files via 9p virtual filesystem when using a Linux/FreeDOS image
    filesystem: {},
    autostart: true,
  });

  // Load files into v86's 9p filesystem once ready
  emulator.add_listener("emulator-ready", async () => {
    for (const [relPath, uint8] of files.entries()) {
      try {
        await emulator.create_file(`/${relPath}`, uint8);
      } catch {}
    }
  });

  const compositor = new WebGPUCompositor(dom.gpuCanvas, v86Canvas);
  const gpuOk = await compositor.init();

  if (gpuOk) {
    dom.gpuCanvas.hidden = false;
    dom.runtimeCanvas.hidden = true;
  } else {
    screenHolder.style.cssText = "position:fixed;inset:0;width:100vw;height:100dvh;";
    v86Canvas.style.cssText = "width:100%;height:100%;display:block;";
  }

  const activeSurface = gpuOk ? dom.gpuCanvas : v86Canvas;
  onReady();
  activeSurface.focus();

  const detachInput = attachInputBridge({
    surfaceEl: activeSurface,
    targetEl: v86Canvas,
    touchKbdProxy: dom.touchKbdProxy,
    onExit,
  });

  return () => {
    detachInput?.();
    compositor?.destroy();
    try {
      emulator.destroy();
    } catch {}
    screenHolder.remove();
  };
}
