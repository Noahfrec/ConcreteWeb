import { inspectExecutable } from "../pe-inspector.js";
import { launchCheerpXWine } from "./cheerpx-wine.js";
import { launchDosBoxWasm } from "./dosbox-wasm.js";
import { launchV86Fallback } from "./v86-runtime.js";

/**
 * Runtime Router:
 * Inspects the binary header and dispatches to the best execution & translation stack:
 * - 32-bit Windows PE (GUI or CUI) -> CheerpX + Wine (WineHQ 12 RC / 11 Stable) + WebGPU
 * - 16-bit DOS MZ / .com / .bat    -> DOSBox-Wasm (js-dos v8), with v86 fallback
 * - 64-bit x64 / ARM64             -> Clean error explaining browser architecture limits
 */
export async function launchExecutable({
  files,
  entryExe,
  dom,
  onReady,
  onExit,
}) {
  const entryBytes = files.get(entryExe);
  if (!entryBytes) {
    throw new Error(`Executable not found in payload: ${entryExe}`);
  }

  const peInfo = inspectExecutable(entryBytes.buffer.slice(
    entryBytes.byteOffset,
    entryBytes.byteOffset + entryBytes.byteLength
  ), entryExe);

  if (!peInfo.valid) {
    throw new Error(peInfo.reason);
  }

  if (peInfo.recommendedRuntime === "cheerpx-wine") {
    return await launchCheerpXWine({
      files,
      entryExe,
      peInfo,
      dom,
      onReady,
      onExit,
    });
  }

  if (peInfo.recommendedRuntime === "dosbox") {
    try {
      return await launchDosBoxWasm({
        files,
        entryExe,
        dom,
        onReady,
        onExit,
      });
    } catch (err) {
      console.warn("[Router] DOSBox-Wasm failed, falling back to v86:", err);
      return await launchV86Fallback({
        files,
        entryExe,
        dom,
        onReady,
        onExit,
      });
    }
  }

  throw new Error(`No compatible browser runtime for ${peInfo.arch}.`);
}
