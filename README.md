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
