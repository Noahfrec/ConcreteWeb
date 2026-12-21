/**
 * Daily Open-Source GitHub .exe & .zip Release Indexer
 *
 * - Strictly excludes closed-source repos (OSI SPDX license allowlist only)
 * - Enforces 1 GB (1,073,741,824 bytes) asset size limit
 * - Collects multiple release versions per repo (for the release dropdown)
 * - Inspects .zip files via HTTP Range requests (last 64 KB Central Directory)
 *   to verify they actually contain an .exe without downloading the whole archive
 * - Merges new discoveries into apps.json every day so the catalog grows daily
 */
import fs from "node:fs";

const TOKEN = process.env.GITHUB_TOKEN;
const MAX_BYTES = 1024 * 1024 * 1024; // 1 GB hard limit
const MAX_RELEASES_PER_REPO = 8;

// OSI-approved open-source SPDX identifiers (closed-source / NOASSERTION excluded)
const OPEN_SOURCE_LICENSES = new Set([
  "MIT", "MIT-0", "Apache-2.0", "GPL-2.0", "GPL-2.0-only", "GPL-2.0-or-later",
  "GPL-3.0", "GPL-3.0-only", "GPL-3.0-or-later", "LGPL-2.1", "LGPL-3.0",
  "AGPL-3.0", "BSD-2-Clause", "BSD-3-Clause", "ISC", "MPL-2.0", "Unlicense",
  "0BSD", "Zlib", "CC0-1.0", "BSL-1.0", "EPL-2.0", "EUPL-1.2",
]);

const headers = {
  Accept: "application/vnd.github+json",
  "User-Agent": "ConcreteWeb-Indexer",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

// Rotate search page daily based on day-of-year so fresh repos are discovered every day
const dayOfYear = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0)) / 86400000);
const page = (dayOfYear % 5) + 1;

const QUERIES = [
  "windows portable exe stars:>50",
  "win32 tool language:C stars:>100",
  "win32 utility language:C++ stars:>100",
  "windows cli language:Rust stars:>100",
  "dos game OR freedos language:C stars:>20",
  "windows app language:Go stars:>150",
];

/**
 * Peeks at the last 64 KB of a remote .zip file using an HTTP Range request
 * to check if its Central Directory lists any .exe/.com/.bat files.
 */
async function zipContainsExecutable(url) {
  try {
    const res = await fetch(url, {
      headers: { Range: "bytes=-65536", "User-Agent": "ConcreteWeb-Indexer" },
      redirect: "follow",
    });
    if (!res.ok) return false;

    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const view = new DataView(buf);
    const decoder = new TextDecoder("utf-8", { fatal: false });

    // Scan for ZIP Central Directory File Header signature: 0x02014b50 ("PK\x01\x02")
    for (let i = 0; i <= bytes.length - 46; i++) {
      if (view.getUint32(i, true) === 0x02014b50) {
        const nameLen = view.getUint16(i + 28, true);
        if (i + 46 + nameLen <= bytes.length) {
          const name = decoder.decode(bytes.subarray(i + 46, i + 46 + nameLen)).toLowerCase();
          if (name.endsWith(".exe") || name.endsWith(".com") || name.endsWith(".bat")) {
            return true;
          }
        }
      }
    }
    return false;
  } catch {
    return false;
  }
}

function detectArchHint(assetName) {
  const n = assetName.toLowerCase();
  if (/x86_64|amd64|win64|x64/.test(n)) return "x64";
  if (/arm64|aarch64/.test(n)) return "ARM64";
  if (/win32|x86|i386|i686|32bit|32-bit/.test(n)) return "x86 (32-bit)";
  if (/dos|dos16|16bit/.test(n)) return "DOS (16-bit)";
  return "";
}

async function collectRepoReleases(fullName) {
  const res = await fetch(
    `https://api.github.com/repos/${fullName}/releases?per_page=${MAX_RELEASES_PER_REPO}`,
    { headers }
  );
  if (!res.ok) return [];

  const releases = await res.json();
  const validReleases = [];

  for (const rel of releases) {
    if (rel.draft) continue;

    const candidates = (rel.assets || []).filter((a) => {
      if (!a.size || a.size > MAX_BYTES) return false;
      const lower = a.name.toLowerCase();
      return lower.endsWith(".exe") || lower.endsWith(".zip");
    });

    if (candidates.length === 0) continue;

    // Sort so 32-bit / portable .exe binaries rank first, avoiding x64-only & installers when possible
    candidates.sort((a, b) => rankAsset(b.name) - rankAsset(a.name));

    for (const asset of candidates) {
      const lower = asset.name.toLowerCase();
      const isZip = lower.endsWith(".zip");

      // For .zip archives, confirm via HTTP Range peek that an executable is actually inside
      if (isZip) {
        const hasExe = await zipContainsExecutable(asset.browser_download_url);
        if (!hasExe) continue;
      }

      validReleases.push({
        tag: rel.tag_name,
        assetName: asset.name,
        size: asset.size,
        isZip,
        archHint: detectArchHint(asset.name),
        downloadUrl: asset.browser_download_url,
      });
      break; // Keep the best compatible asset per release version
    }
  }

  return validReleases;
}

function rankAsset(name) {
  const n = name.toLowerCase();
  let score = 0;
  if (n.endsWith(".exe")) score += 20;
  if (/portable/.test(n)) score += 25;
  if (/win32|x86|i386|i686|32/.test(n) && !/x86_64|64/.test(n)) score += 40;
  if (/dos/.test(n)) score += 15;
  if (/x64|amd64|win64|arm64/.test(n)) score -= 30;
  if (/setup|installer/.test(n)) score -= 15;
  return score;
}

async function main() {
  // Preserve existing verified repos so daily runs continuously expand the catalog
  const existingMap = new Map();
  if (fs.existsSync("apps.json")) {
    try {
      const prev = JSON.parse(fs.readFileSync("apps.json", "utf8"));
      for (const item of prev) existingMap.set(item.repo, item);
    } catch {}
  }

  for (const q of QUERIES) {
    const res = await fetch(
      `https://api.github.com/search/repositories?q=${encodeURIComponent(q)}&sort=stars&per_page=25&page=${page}`,
      { headers }
    );
    if (!res.ok) continue;

    const { items = [] } = await res.json();

    for (const repo of items) {
      if (repo.archived || repo.private) continue;

      // Enforce open-source license requirement (exclude closed-source repos)
      const spdx = repo.license?.spdx_id;
      if (!spdx || !OPEN_SOURCE_LICENSES.has(spdx)) continue;

      const releases = await collectRepoReleases(repo.full_name);
      if (releases.length === 0) continue;

      existingMap.set(repo.full_name, {
        repo: repo.full_name,
        name: repo.name,
        description: repo.description || "",
        avatar: repo.owner?.avatar_url || "",
        stars: repo.stargazers_count,
        license: spdx,
        repoUrl: repo.html_url,
        releases,
      });
    }
  }

  const finalCatalog = Array.from(existingMap.values()).sort((a, b) => b.stars - a.stars);
  fs.writeFileSync("apps.json", JSON.stringify(finalCatalog, null, 2));
  console.log(`Indexed ${finalCatalog.length} verified open-source repositories.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
