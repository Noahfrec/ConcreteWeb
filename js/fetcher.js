import { CONFIG } from "./config.js";

/**
 * Handles binary downloads (strict 1 GB cap), IndexedDB caching,
 * and fast client-side ZIP extraction via fflate.
 */

const DB_NAME = "concreteweb-cache-v1";
const STORE_NAME = "binaries";

let fflateModule = null;

async function getFflate() {
  if (!fflateModule) {
    fflateModule = await import(CONFIG.FFLATE_ESM_URL);
  }
  return fflateModule;
}

/**
 * Open lightweight IndexedDB binary cache so repeated launches are instant.
 */
function openCacheDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function readCache(key) {
  try {
    const db = await openCacheDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function writeCache(key, bytes) {
  // Skip caching massive files (>200 MB) to avoid blowing browser storage quotas
  if (bytes.byteLength > 200 * 1024 * 1024) return;
  try {
    const db = await openCacheDB();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(bytes, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // Non-fatal: cache miss simply refetches next time
  }
}

/**
 * Downloads a release asset with strict 1 GB enforcement.
 * Uses optional CORS relay if configured, otherwise attempts direct fetch.
 * Throws error.code = "CORS_BLOCKED" when GitHub release CDN blocks direct fetch.
 */
export async function fetchAssetBytes(asset) {
  if (asset.size && asset.size > CONFIG.MAX_FILE_BYTES) {
    throw new Error(`File exceeds ConcreteWeb's 1 GB limit.`);
  }

  const cached = await readCache(asset.downloadUrl);
  if (cached) return cached;

  const targetUrl = CONFIG.CORS_RELAY_URL
    ? `${CONFIG.CORS_RELAY_URL}${encodeURIComponent(asset.downloadUrl)}`
    : asset.downloadUrl;

  let res;
  try {
    res = await fetch(targetUrl, { redirect: "follow" });
  } catch {
    const err = new Error("CORS blocked direct download from GitHub Releases.");
    err.code = "CORS_BLOCKED";
    throw err;
  }

  if (!res.ok) {
    throw new Error(`Download failed with HTTP ${res.status}.`);
  }

  const contentLength = Number(res.headers.get("content-length") || 0);
  if (contentLength > CONFIG.MAX_FILE_BYTES) {
    throw new Error("File exceeds ConcreteWeb's 1 GB limit.");
  }

  // Stream chunks while strictly enforcing the 1 GB ceiling
  const reader = res.body?.getReader();
  let bytes;
  if (reader) {
    const chunks = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > CONFIG.MAX_FILE_BYTES) {
        reader.cancel();
        throw new Error("Stream aborted: file exceeded 1 GB limit.");
      }
      chunks.push(value);
    }
    bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const buf = await res.arrayBuffer();
    if (buf.byteLength > CONFIG.MAX_FILE_BYTES) {
      throw new Error("File exceeds ConcreteWeb's 1 GB limit.");
    }
    bytes = new Uint8Array(buf);
  }

  await writeCache(asset.downloadUrl, bytes);
  return bytes;
}

/**
 * Unpacks a .zip archive or wraps a standalone .exe/.com/.bat into a uniform
 * virtual filesystem map: { files: Map<relativePath, Uint8Array>, executables: string[] }
 */
export async function unpackPayload(filename, bytes) {
  const lower = filename.toLowerCase();

  // Standalone executable
  if (!lower.endsWith(".zip")) {
    const safePath = sanitizePath(filename);
    const files = new Map([[safePath, bytes]]);
    return { files, executables: [safePath] };
  }

  // ZIP archive: decompress via fflate while capping extracted total at 1 GB
  const { unzipSync } = await getFflate();
  const unzipped = unzipSync(bytes);
  const files = new Map();
  const executables = [];
  let totalUnpacked = 0;

  for (const [rawPath, content] of Object.entries(unzipped)) {
    // Skip directory entries and macOS metadata folders
    if (rawPath.endsWith("/") || rawPath.startsWith("__MACOSX/")) continue;

    totalUnpacked += content.byteLength;
    if (totalUnpacked > CONFIG.MAX_FILE_BYTES) {
      throw new Error("Uncompressed ZIP contents exceed ConcreteWeb's 1 GB limit.");
    }

    const cleanPath = sanitizePath(rawPath);
    files.set(cleanPath, content);

    const low = cleanPath.toLowerCase();
    if (low.endsWith(".exe") || low.endsWith(".com") || low.endsWith(".bat")) {
      executables.push(cleanPath);
    }
  }

  if (executables.length === 0) {
    throw new Error("No .exe, .com, or .bat executable found inside this ZIP archive.");
  }

  // Sort candidate executables so main app binaries come before uninstallers/updaters
  executables.sort((a, b) => scoreExe(b) - scoreExe(a));

  return { files, executables };
}

function scoreExe(path) {
  const name = path.split("/").pop().toLowerCase();
  let score = 0;
  // Prefer executables closer to the archive root
  score -= (path.split("/").length - 1) * 5;
  // Deprioritize helper/uninstaller binaries
  if (/unins|uninstall|setup|update|crash|helper|cli-helper/.test(name)) score -= 50;
  if (name.endsWith(".exe")) score += 10;
  return score;
}

function sanitizePath(rawPath) {
  return rawPath
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .map((seg) => seg.replace(/[^a-zA-Z0-9._ -]/g, "_"))
    .join("/");
}
