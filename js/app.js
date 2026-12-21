import { CONFIG } from "./config.js";
import { fetchAssetBytes, unpackPayload } from "./fetcher.js";
import { launchExecutable } from "./runtimes/router.js";

/**
 * ConcreteWeb UI Controller
 *
 * State Flow:
 * 1. "search"   -> Big centered search bar + repo dropdown (avatar left, name right)
 * 2. "releases" -> Search bar transforms into selected repo; dropdown lists release versions
 * 3. "loading"  -> Search bar replaced by centered "Loading..." message
 * 4. "running"  -> Launcher hidden; edge-to-edge .exe window fills 100vw x 100vh
 */

const dom = {
  launcher: document.getElementById("launcher"),
  brand: document.getElementById("brand"),
  searchShell: document.getElementById("search-shell"),
  searchBarWrap: document.getElementById("search-bar-wrap"),
  searchInput: document.getElementById("search-input"),
  selectedRepoBar: document.getElementById("selected-repo-bar"),
  selectedRepoImg: document.getElementById("selected-repo-img"),
  selectedRepoName: document.getElementById("selected-repo-name"),
  clearRepoBtn: document.getElementById("clear-repo-btn"),
  dropdown: document.getElementById("dropdown"),
  loadingView: document.getElementById("loading-view"),
  loadingText: document.getElementById("loading-text"),
  corsFallback: document.getElementById("cors-fallback"),
  fallbackMessage: document.getElementById("fallback-message"),
  fallbackDownloadLink: document.getElementById("fallback-download-link"),
  fallbackFileInput: document.getElementById("fallback-file-input"),
  fallbackBackBtn: document.getElementById("fallback-back-btn"),
  exePicker: document.getElementById("exe-picker"),
  exePickerList: document.getElementById("exe-picker-list"),
  exePickerBackBtn: document.getElementById("exe-picker-back-btn"),
  viewport: document.getElementById("viewport"),
  gpuCanvas: document.getElementById("gpu-canvas"),
  runtimeCanvas: document.getElementById("runtime-canvas"),
  dosboxContainer: document.getElementById("dosbox-container"),
  consoleSurface: document.getElementById("console-surface"),
  touchKbdProxy: document.getElementById("touch-kbd-proxy"),
};

let catalog = [];
let selectedRepo = null;
let activeCleanup = null;
let pendingUnpacked = null;

// ---- Initialize Catalog ----
async function init() {
  try {
    const res = await fetch(CONFIG.INDEX_URL, { cache: "no-store" });
    catalog = res.ok ? await res.json() : [];
  } catch {
    catalog = [];
  }
  bindEvents();
}

function bindEvents() {
  // Show repo dropdown on focus or typing
  dom.searchInput.addEventListener("focus", () => {
    if (!selectedRepo) renderRepoDropdown(dom.searchInput.value);
  });

  dom.searchInput.addEventListener("input", () => {
    if (!selectedRepo) renderRepoDropdown(dom.searchInput.value);
  });

  // Clear selected repo and return to repo search
  dom.clearRepoBtn.addEventListener("click", resetToSearch);

  // Close dropdown when clicking outside searchShell (only in search mode)
  document.addEventListener("click", (e) => {
    if (!selectedRepo && !dom.searchShell.contains(e.target)) {
      dom.dropdown.hidden = true;
      dom.searchInput.setAttribute("aria-expanded", "false");
    }
  });

  // Escape key resets from release selector back to search
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && dom.viewport.hidden && selectedRepo) {
      resetToSearch();
    }
  });

  // CORS fallback file picker (100% GitHub-only path)
  dom.fallbackFileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    dom.fallbackFileInput.value = "";
    if (!file) return;
    if (file.size > CONFIG.MAX_FILE_BYTES) {
      showFallbackError("Selected file exceeds ConcreteWeb's 1 GB limit.");
      return;
    }
    showLoading();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      await prepareAndBoot(file.name, bytes);
    } catch (err) {
      showFallbackError(err.message || "Failed to launch selected file.");
    }
  });

  dom.fallbackBackBtn.addEventListener("click", () => {
    dom.corsFallback.hidden = true;
    dom.searchShell.hidden = false;
    dom.brand.hidden = false;
  });

  dom.exePickerBackBtn.addEventListener("click", () => {
    pendingUnpacked = null;
    dom.exePicker.hidden = true;
    dom.searchShell.hidden = false;
    dom.brand.hidden = false;
  });
}

// ---- Mode A: Repo Search Dropdown (Image Left, Name Beside It) ----
function renderRepoDropdown(rawQuery) {
  const q = rawQuery.trim().toLowerCase();
  const matches = q
    ? catalog.filter(
        (r) =>
          r.repo.toLowerCase().includes(q) ||
          r.name.toLowerCase().includes(q) ||
          (r.description || "").toLowerCase().includes(q)
      )
    : catalog;

  dom.dropdown.innerHTML = "";

  if (matches.length === 0) {
    const li = document.createElement("li");
    li.className = "dropdown-empty";
    li.textContent =
      catalog.length === 0
        ? "No repositories indexed yet — run the Update Index GitHub Action."
        : "No matching open-source .exe repositories.";
    dom.dropdown.appendChild(li);
  } else {
    for (const repo of matches.slice(0, 30)) {
      const li = document.createElement("li");
      li.className = "dropdown-item";
      li.role = "option";
      li.tabIndex = 0;

      const img = document.createElement("img");
      img.className = "repo-avatar";
      img.src = repo.avatar;
      img.alt = "";
      img.loading = "lazy";

      const main = document.createElement("div");
      main.className = "item-main";

      const title = document.createElement("span");
      title.className = "item-title";
      title.textContent = repo.repo;

      const sub = document.createElement("span");
      sub.className = "item-sub";
      sub.textContent = `${repo.license} · ${repo.releases.length} release${
        repo.releases.length === 1 ? "" : "s"
      }`;

      main.append(title, sub);
      li.append(img, main);

      const pick = () => selectRepo(repo);
      li.addEventListener("click", pick);
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          pick();
        }
      });

      dom.dropdown.appendChild(li);
    }
  }

  dom.dropdown.hidden = false;
  dom.searchInput.setAttribute("aria-expanded", "true");
}

// ---- Mode B: Transform Search Bar into Chosen Repo & Dropdown into Releases ----
function selectRepo(repo) {
  selectedRepo = repo;
  dom.searchBarWrap.hidden = true;
  dom.selectedRepoBar.hidden = false;
  dom.selectedRepoImg.src = repo.avatar;
  dom.selectedRepoName.textContent = repo.repo;

  dom.dropdown.innerHTML = "";

  for (const rel of repo.releases) {
    const li = document.createElement("li");
    li.className = "dropdown-item";
    li.role = "option";
    li.tabIndex = 0;

    const main = document.createElement("div");
    main.className = "item-main";

    const title = document.createElement("span");
    title.className = "item-title";
    title.textContent = `${rel.tag} — ${rel.assetName}`;

    const sizeMB = (rel.size / (1024 * 1024)).toFixed(2);
    const kind = rel.isZip ? "ZIP" : "EXE";
    const sub = document.createElement("span");
    sub.className = "item-sub";
    sub.textContent = `${kind} · ${sizeMB} MB${rel.archHint ? ` · ${rel.archHint}` : ""}`;

    main.append(title, sub);
    li.appendChild(main);

    const pick = () => selectRelease(rel);
    li.addEventListener("click", pick);
    li.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick();
      }
    });

    dom.dropdown.appendChild(li);
  }

  dom.dropdown.hidden = false;
}

function resetToSearch() {
  selectedRepo = null;
  dom.selectedRepoBar.hidden = true;
  dom.searchBarWrap.hidden = false;
  dom.searchInput.value = "";
  dom.searchInput.focus();
  renderRepoDropdown("");
}

// ---- Mode C: "Loading..." Replaces the Search Bar ----
function showLoading() {
  dom.searchShell.hidden = true;
  dom.corsFallback.hidden = true;
  dom.exePicker.hidden = true;
  dom.brand.hidden = true;
  dom.loadingText.textContent = "Loading…";
  dom.loadingView.hidden = false;
}

async function selectRelease(release) {
  showLoading();

  try {
    const bytes = await fetchAssetBytes(release);
    await prepareAndBoot(release.assetName, bytes);
  } catch (err) {
    dom.loadingView.hidden = true;

    if (err.code === "CORS_BLOCKED") {
      dom.brand.hidden = false;
      dom.fallbackDownloadLink.href = release.downloadUrl;
      dom.fallbackDownloadLink.hidden = false;
      dom.fallbackMessage.textContent =
        "GitHub Releases blocked direct browser fetch (CORS). Download the official release file below and open it here to run edge-to-edge:";
      dom.corsFallback.hidden = false;
      return;
    }

    showFallbackError(err.message || "Unable to launch this release.");
  }
}

async function prepareAndBoot(filename, bytes) {
  const unpacked = await unpackPayload(filename, bytes);

  // If a ZIP archive has multiple .exe files, let the user choose which one to launch
  if (unpacked.executables.length > 1) {
    pendingUnpacked = unpacked;
    dom.loadingView.hidden = true;
    dom.brand.hidden = false;
    dom.exePickerList.innerHTML = "";

    for (const exePath of unpacked.executables) {
      const li = document.createElement("li");
      li.className = "dropdown-item";
      li.tabIndex = 0;
      li.textContent = exePath;
      const runThis = () => {
        const payload = pendingUnpacked;
        pendingUnpacked = null;
        showLoading();
        bootIntoViewport(payload.files, exePath);
      };
      li.addEventListener("click", runThis);
      li.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          runThis();
        }
      });
      dom.exePickerList.appendChild(li);
    }

    dom.exePicker.hidden = false;
    return;
  }

  await bootIntoViewport(unpacked.files, unpacked.executables[0]);
}

// ---- Mode D: Edge-to-Edge .exe Window Only ----
async function bootIntoViewport(files, entryExe) {
  try {
    activeCleanup = await launchExecutable({
      files,
      entryExe,
      dom,
      onReady: () => {
        dom.loadingView.hidden = true;
        dom.launcher.hidden = true;
        dom.viewport.hidden = false;
      },
      onExit: exitViewport,
    });
  } catch (err) {
    exitViewport();
    showFallbackError(err.message || "Runtime failed to start.");
  }
}

function exitViewport() {
  if (activeCleanup) {
    activeCleanup();
    activeCleanup = null;
  }
  dom.viewport.hidden = true;
  dom.launcher.hidden = false;
  dom.loadingView.hidden = true;
  dom.brand.hidden = false;
  dom.searchShell.hidden = false;
}

function showFallbackError(message) {
  dom.loadingView.hidden = true;
  dom.brand.hidden = false;
  dom.fallbackDownloadLink.hidden = true;
  dom.fallbackMessage.textContent = message;
  dom.corsFallback.hidden = false;
}

init();
