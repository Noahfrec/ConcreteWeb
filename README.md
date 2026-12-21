# ConcreteWeb

> **concrete** *(adj.)* — *"existing in a material or physical form; real or solid; not abstract."*  
> **concrete** *(n.)* — *"a heavy, rough building material made from a mixture of broken stone or gravel, sand, cement, and water."*

**ConcreteWeb** takes software that is traditionally locked to physical desktop operating systems—real, *concrete* Windows `.exe` binaries—and pours it into a solid, ready-to-run foundation directly inside your web browser.

---

## Why ConcreteWeb?

- **100% Static & GitHub-Only:** Runs completely on **GitHub Pages** and **GitHub Actions** with no external backend servers, no Cloudflare Workers, and no paid hosting.
- **Instant, Rate-Limit-Free Search:** A scheduled GitHub Action scans open-source GitHub Releases daily, filters out repositories without an `.exe` asset, and saves the verified list into `apps.json` for instant client-side filtering.
- **Zero-Install Browser Execution:** Click a repository from the search bar—or drop a local `.exe` file onto the launcher—and it opens in a dedicated runner tab powered by **CheerpX + Wine**.
- **No Unnecessary Downloads:** GitHub-hosted releases are fetched directly into browser memory (`ArrayBuffer` / IndexedDB) without cluttering your local Downloads folder.
- **Clean Compatibility Model:** ConcreteWeb does not host, mirror, modify, or redistribute third-party software. Binaries are pulled directly from their original public GitHub Releases at runtime.

---

## How It Works

1. **Automated Indexing (`.github/workflows/update-index.yml`):**  
   Runs `scripts/build-index.mjs` on a daily schedule (or manually) to find public repositories whose latest release contains an `.exe` asset and writes them to `apps.json`.
2. **Launcher (`index.html`):**  
   Filters `apps.json` in real time as you type, includes a fallback button to run a live GitHub Search API query, and offers a local drag-and-drop zone for testing your own files.
3. **Runner Tab (`run.html`):**  
   Verifies the Windows PE (`MZ`) header and architecture (32-bit x86), mounts the executable into a virtual `/data` directory using **CheerpX** (`DataDevice`), and executes it under **Wine** right inside the browser tab.
4. **Cross-Origin Isolation (`coi-serviceworker.js`):**  
   Enables `SharedArrayBuffer` on GitHub Pages so CheerpX can run client-side without custom server headers.

---

## Project Structure

```text
ConcreteWeb/
├── index.html                        # Search bar (apps.json), live search fallback, & local dropzone
├── run.html                          # Dedicated CheerpX + Wine runner tab
├── coi-serviceworker.js              # Enables SharedArrayBuffer on GitHub Pages
├── apps.json                         # Verified .exe index (auto-updated by GitHub Actions)
├── Dockerfile.wine                   # Builds the 32-bit Debian + Wine .ext2 image
├── scripts/
│   └── build-index.mjs               # Queries GitHub API & filters for .exe releases
└── .github/
    └── workflows/
        └── update-index.yml          # Daily Action to refresh apps.json
