import { CONFIG } from "../config.js";
import { attachInputBridge } from "../input-bridge.js";

/**
 * DOSBox-Wasm (js-dos v8) Runtime.
 * Automatically packages unpacked 16-bit DOS .exe/.com/.bat files + assets into
 * a live .jsdos bundle in memory and runs it edge-to-edge with mouse/keyboard/touch.
 */
export async function launchDosBoxWasm({
  files,
  entryExe,
  dom,
  onReady,
  onExit,
}) {
  if (typeof window.Dos !== "function") {
    throw new Error("js-dos (DOSBox-Wasm) failed to load from CDN.");
  }

  const { zipSync, strToU8 } = await import(CONFIG.FFLATE_ESM_URL);

  // Build an in-memory .jsdos bundle with DOSBox autoexec launching the selected binary
  const bundleFiles = {};
  for (const [relPath, uint8] of files.entries()) {
    bundleFiles[relPath] = uint8;
  }

  const dosPath = entryExe.replace(/\//g, "\\");
  const lastSlash = dosPath.lastIndexOf("\\");
  const dirCmd = lastSlash !== -1 ? `cd ${dosPath.slice(0, lastSlash)}\n` : "";
  const exeCmd = lastSlash !== -1 ? dosPath.slice(lastSlash + 1) : dosPath;

  const dosboxConf = [
    "[sdl]",
    "autolock=false",
    "[cpu]",
    "core=auto",
    "cycles=max",
    "[autoexec]",
    "@echo off",
    "mount c .",
    "c:",
    dirCmd + exeCmd,
  ].join("\n");

  bundleFiles[".jsdos/dosbox.conf"] = strToU8(dosboxConf);

  const bundleBytes = zipSync(bundleFiles, { level: 0 });
  const bundleUrl = URL.createObjectURL(new Blob([bundleBytes], { type: "application/zip" }));

  // Show only DOSBox container edge-to-edge
  dom.gpuCanvas.hidden = true;
  dom.runtimeCanvas.hidden = true;
  dom.consoleSurface.hidden = true;
  dom.dosboxContainer.hidden = false;
  dom.dosboxContainer.innerHTML = "";

  onReady();

  const dosInstance = window.Dos(dom.dosboxContainer, {
    url: bundleUrl,
    kiosk: true, // Hides all js-dos toolbars so only the app window fills the screen
    autoStart: true,
    theme: "dark",
  });

  const detachInput = attachInputBridge({
    surfaceEl: dom.dosboxContainer,
    targetEl: dom.dosboxContainer,
    touchKbdProxy: dom.touchKbdProxy,
    onExit,
  });

  return () => {
    detachInput?.();
    try {
      dosInstance?.stop?.();
    } catch {}
    URL.revokeObjectURL(bundleUrl);
    dom.dosboxContainer.innerHTML = "";
  };
}
