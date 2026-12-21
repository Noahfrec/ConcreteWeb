import { CONFIG } from "../config.js";
import { WebGPUCompositor } from "../gpu-compositor.js";
import { attachInputBridge } from "../input-bridge.js";

/**
 * CheerpX 1.2.8 + Wine (WineHQ 12 RC / 11 Stable) + Xorg KMS Runtime.
 *
 * Mounts all unpacked files (.exe + companion DLLs/assets) into /data inside
 * the virtual 32-bit Debian+Wine environment and executes them either:
 * - Edge-to-edge graphical KMS/Xorg + Openbox + WebGPU compositor (GUI apps)
 * - Edge-to-edge full-screen console (CUI console apps)
 */
export async function launchCheerpXWine({
  files,
  entryExe,
  peInfo,
  dom,
  onReady,
  onExit,
}) {
  if (!window.crossOriginIsolated) {
    throw new Error(
      "Cross-Origin Isolation is not active yet. Reload the page once so coi-serviceworker activates."
    );
  }

  // Dynamically load CheerpX 1.2.8 ESM runtime
  const CheerpX = await import(CONFIG.CHEERPX_ESM_URL);

  // Mount read-only .ext2 Wine image + persistent IndexedDB overlay + in-memory app files
  const blockDevice = await CheerpX.HttpBytesDevice.create(CONFIG.WINE_IMAGE_URL);
  const idbDevice = await CheerpX.IDBDevice.create("concreteweb-wine-overlay-v1");
  const overlayDevice = await CheerpX.OverlayDevice.create(blockDevice, idbDevice);
  const dataDevice = await CheerpX.DataDevice.create();

  // Write the .exe and every extracted companion file (DLLs, configs, assets) into /data
  for (const [relPath, uint8] of files.entries()) {
    await dataDevice.writeFile(`/${relPath}`, uint8);
  }

  const cx = await CheerpX.Linux.create({
    mounts: [
      { type: "ext2", path: "/", dev: overlayDevice },
      { type: "dir", path: "/data", dev: dataDevice },
      { type: "devs", path: "/dev" },
      { type: "proc", path: "/proc" },
    ],
  });

  const isConsoleApp = peInfo.subsystem === "CUI";
  let compositor = null;
  let detachInput = null;

  if (isConsoleApp) {
    // ---- Edge-to-Edge Console Mode ----
    dom.gpuCanvas.hidden = true;
    dom.runtimeCanvas.hidden = true;
    dom.dosboxContainer.hidden = true;
    dom.consoleSurface.hidden = false;
    dom.consoleSurface.textContent = "";

    cx.setConsole(dom.consoleSurface);
    onReady();
    dom.consoleSurface.focus();

    detachInput = attachInputBridge({
      surfaceEl: dom.consoleSurface,
      targetEl: dom.consoleSurface,
      touchKbdProxy: dom.touchKbdProxy,
      onExit,
    });

    await cx.run("/usr/bin/wine", [`/data/${entryExe}`], {
      env: [
        "HOME=/root",
        "TERM=xterm",
        "WINEARCH=win32",
        "WINEPREFIX=/root/.wine",
        "WINEDEBUG=-all",
      ],
      cwd: `/data/${dirname(entryExe)}`,
      uid: 0,
      gid: 0,
    });
  } else {
    // ---- Edge-to-Edge GUI Mode (KMS Xorg + Borderless Openbox + Wine + WebGPU Compositor) ----
    const width = Math.max(640, window.innerWidth);
    const height = Math.max(480, window.innerHeight);

    dom.dosboxContainer.hidden = true;
    dom.consoleSurface.hidden = true;

    dom.runtimeCanvas.width = width;
    dom.runtimeCanvas.height = height;

    // Bind CheerpX Kernel Mode Setting framebuffer to runtimeCanvas
    cx.setKmsCanvas(dom.runtimeCanvas, width, height);

    // Initialize WebGPU hardware compositor over the KMS framebuffer
    compositor = new WebGPUCompositor(dom.gpuCanvas, dom.runtimeCanvas);
    const gpuOk = await compositor.init();

    if (gpuOk) {
      dom.gpuCanvas.hidden = false;
      dom.runtimeCanvas.hidden = true;
    } else {
      dom.gpuCanvas.hidden = true;
      dom.runtimeCanvas.hidden = false;
    }

    const activeSurface = gpuOk ? dom.gpuCanvas : dom.runtimeCanvas;

    onReady();
    activeSurface.focus();

    detachInput = attachInputBridge({
      surfaceEl: activeSurface,
      targetEl: dom.runtimeCanvas,
      touchKbdProxy: dom.touchKbdProxy,
      onExit,
    });

    // Launch Xorg + borderless maximized Openbox + Wine via helper script baked into Dockerfile.wine
    await cx.run("/usr/local/bin/start-wine-app.sh", [`/data/${entryExe}`], {
      env: [
        "HOME=/root",
        "DISPLAY=:0",
        "WINEARCH=win32",
        "WINEPREFIX=/root/.wine",
        "WINEDEBUG=-all",
        // Enable software OpenGL via Mesa llvmpipe for Direct3D -> OpenGL (WineD3D)
        "LIBGL_ALWAYS_SOFTWARE=1",
        "MESA_GL_VERSION_OVERRIDE=3.3",
      ],
      cwd: `/data/${dirname(entryExe)}`,
      uid: 0,
      gid: 0,
    });
  }

  return () => {
    detachInput?.();
    compositor?.destroy();
  };
}

function dirname(p) {
  const idx = p.lastIndexOf("/");
  return idx === -1 ? "" : p.slice(0, idx);
}
