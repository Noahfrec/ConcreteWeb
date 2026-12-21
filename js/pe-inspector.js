/**
 * Inspects Windows PE / DOS MZ executable headers directly from an ArrayBuffer.
 * Determines exact architecture, subsystem (GUI vs Console), and .NET/CLR usage
 * so the runtime router can choose CheerpX+Wine, DOSBox-Wasm, or v86 automatically.
 */
export function inspectExecutable(buffer, filename = "") {
  const ext = filename.toLowerCase().split(".").pop();

  // Raw DOS .com or .bat scripts have no MZ header
  if (ext === "com" || ext === "bat") {
    return {
      valid: true,
      format: "DOS_SCRIPT_OR_COM",
      arch: "x86-16",
      subsystem: "DOS",
      isDotNet: false,
      recommendedRuntime: "dosbox",
      reason: "16-bit DOS command/script executable",
    };
  }

  if (buffer.byteLength < 64) {
    return { valid: false, reason: "File is smaller than a valid executable header." };
  }

  const view = new DataView(buffer);

  // Check "MZ" signature (0x4D, 0x5A -> little-endian 0x5A4D)
  const mz = view.getUint16(0, true);
  if (mz !== 0x5A4D) {
    return { valid: false, reason: "Missing MZ signature — not a Windows or DOS executable." };
  }

  // Pointer to PE header lives at offset 0x3C
  const peOffset = view.getUint32(0x3C, true);

  // If there is no valid "PE\0\0" header, it is a 16-bit DOS MZ executable
  if (
    peOffset === 0 ||
    peOffset + 24 > buffer.byteLength ||
    view.getUint32(peOffset, true) !== 0x00004550
  ) {
    return {
      valid: true,
      format: "DOS_MZ",
      arch: "x86-16",
      subsystem: "DOS",
      isDotNet: false,
      recommendedRuntime: "dosbox",
      reason: "16-bit DOS MZ executable",
    };
  }

  // COFF File Header: Machine type is at peOffset + 4
  const machine = view.getUint16(peOffset + 4, true);
  const optHeaderSize = view.getUint16(peOffset + 20, true);
  const optOffset = peOffset + 24;

  let subsystem = "GUI";
  let isDotNet = false;

  if (optHeaderSize >= 70 && optOffset + optHeaderSize <= buffer.byteLength) {
    const magic = view.getUint16(optOffset, true);
    // Subsystem field is at OptionalHeader + 68 for both PE32 (0x10B) and PE32+ (0x20B)
    const subCode = view.getUint16(optOffset + 68, true);
    subsystem = subCode === 3 ? "CUI" : "GUI"; // 2 = GUI, 3 = Console (CUI)

    // Check CLR Runtime Header DataDirectory (index 14) to detect .NET binaries
    const dataDirOffset = magic === 0x20B ? optOffset + 112 : optOffset + 96;
    const clrDirRvaOffset = dataDirOffset + 14 * 8;
    if (clrDirRvaOffset + 8 <= buffer.byteLength) {
      const clrRva = view.getUint32(clrDirRvaOffset, true);
      const clrSize = view.getUint32(clrDirRvaOffset + 4, true);
      isDotNet = clrRva !== 0 && clrSize !== 0;
    }
  }

  // 0x014C = Intel 386 (32-bit x86)
  if (machine === 0x014C) {
    return {
      valid: true,
      format: "PE32",
      arch: "x86-32",
      subsystem,
      isDotNet,
      recommendedRuntime: "cheerpx-wine",
      reason: `32-bit Windows ${subsystem}${isDotNet ? " (.NET)" : ""} executable`,
    };
  }

  // 0x8664 = AMD64 (64-bit x64)
  if (machine === 0x8664) {
    return {
      valid: false,
      format: "PE32+",
      arch: "x64",
      subsystem,
      isDotNet,
      recommendedRuntime: "unsupported-x64",
      reason:
        "64-bit (x64) Windows executable detected. Browser x86 runtimes (CheerpX/v86) currently run 32-bit (x86) and 16-bit DOS binaries only. Try picking a 32-bit/x86 release.",
    };
  }

  // 0xAA64 = ARM64
  if (machine === 0xAA64) {
    return {
      valid: false,
      format: "PE32+",
      arch: "ARM64",
      subsystem,
      isDotNet,
      recommendedRuntime: "unsupported-arm64",
      reason: "Windows ARM64 executable detected — not supported by x86 browser runtimes.",
    };
  }

  return {
    valid: false,
    reason: `Unsupported PE machine architecture (0x${machine.toString(16)}).`,
  };
}
