import { create } from "zustand";
import { APP_VERSION, REPO, invoke, isTauri } from "./native";
import { usePrefs } from "./prefs";
import { cmpVersion, notesOf } from "./version";

export { cmpVersion, notesOf };

export interface Release {
  version: string;
  name: string;
  notes: string;
  publishedAt: string;
  url: string;
  installer: { name: string; url: string; size: number } | null;
  sumsUrl: string | null;
}

export type UpdErr = "offline" | "rate" | "cert" | "dns" | "timeout" | "blocked" | "damaged" | "notfound" | "install" | "installCancelled" | "unknown";

interface UpdState {
  checking: boolean;
  releases: Release[];
  available: string | null;
  lastChecked: number | null;
  error: { code: UpdErr; detail: string } | null;
  download: { received: number; total: number; phase: "downloading" | "verifying" | "ready"; file?: string } | null;
  installing: boolean;
  check: (force?: boolean) => Promise<void>;
  downloadLatest: () => Promise<void>;
  install: () => Promise<void>;
}

function classify(e: unknown): { code: UpdErr; detail: string } {
  const detail = e instanceof Error ? e.message : String(e);
  const s = detail.toLowerCase();
  if (typeof navigator !== "undefined" && !navigator.onLine) return { code: "offline", detail };
  if (s.includes("rate limit") || s.includes("403")) return { code: "rate", detail };
  if (s.includes("certificate") || s.includes("ssl") || s.includes("tls")) return { code: "cert", detail };
  if (s.includes("dns") || s.includes("resolve") || s.includes("lookup")) return { code: "dns", detail };
  if (s.includes("timed out") || s.includes("timeout")) return { code: "timeout", detail };
  if (s.includes("refused") || s.includes("blocked") || s.includes("proxy")) return { code: "blocked", detail };
  if (s.includes("damaged") || s.includes("sha")) return { code: "damaged", detail };
  if (s.includes("404") || s.includes("not found")) return { code: "notfound", detail };
  if (s.includes("failed to fetch") || s.includes("network")) return { code: "offline", detail };
  return { code: "unknown", detail };
}

interface GhAsset { name: string; browser_download_url: string; size: number }
interface GhRelease { tag_name: string; name: string; body: string; published_at: string; html_url: string; draft: boolean; prerelease: boolean; assets: GhAsset[] }

function fromGh(r: GhRelease): Release {
  const exe = r.assets.find((a) => /_x64-setup\.exe$/i.test(a.name)) ?? r.assets.find((a) => /\.exe$/i.test(a.name));
  const sums = r.assets.find((a) => a.name === "SHA256SUMS.txt");
  return {
    version: r.tag_name.replace(/^v/, ""),
    name: r.name || r.tag_name,
    notes: notesOf(r.body),
    publishedAt: r.published_at,
    url: r.html_url,
    installer: exe ? { name: exe.name, url: exe.browser_download_url, size: exe.size } : null,
    sumsUrl: sums?.browser_download_url ?? null,
  };
}

/** Browser fallback (dev): GitHub API supports CORS. The desktop app uses the Rust engine, which also reads the Atom feed. */
async function fetchReleasesWeb(): Promise<Release[]> {
  const ctl = new AbortController();
  const tm = setTimeout(() => ctl.abort(new Error("timed out")), 15000);
  try {
    const h = { Accept: "application/vnd.github+json" };
    const [list, latest] = await Promise.all([
      fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, { headers: h, signal: ctl.signal }),
      fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: h, signal: ctl.signal }),
    ]);
    if (list.status === 403) throw new Error("403 rate limit");
    if (!list.ok) throw new Error(`HTTP ${list.status}`);
    const arr = ((await list.json()) as GhRelease[]).filter((r) => !r.draft);
    if (latest.ok) {
      const l = (await latest.json()) as GhRelease;
      if (!arr.some((r) => r.tag_name === l.tag_name)) arr.unshift(l);
    }
    return arr.map(fromGh);
  } finally {
    clearTimeout(tm);
  }
}

const CACHE_MS = 10 * 60 * 1000;
let cache: { at: number; releases: Release[] } | null = null;

export const useUpdates = create<UpdState>((set, get) => ({
  checking: false,
  releases: [],
  available: (() => {
    const v = localStorage.getItem("uniarchive.updAvail");
    return v && cmpVersion(v, APP_VERSION) > 0 ? v : null;
  })(),
  lastChecked: Number(localStorage.getItem("uniarchive.updChecked")) || null,
  error: null,
  download: null,
  installing: false,

  check: async (force = false) => {
    if (get().checking) return;
    set({ checking: true, error: null });
    try {
      let releases: Release[];
      if (!force && cache && Date.now() - cache.at < CACHE_MS) releases = cache.releases;
      else {
        releases = isTauri ? await invoke<Release[]>("check_updates", { repo: REPO }) : await fetchReleasesWeb();
        cache = { at: Date.now(), releases };
      }
      releases.sort((a, b) => cmpVersion(b.version, a.version));
      const newest = releases[0];
      const now = Date.now();
      localStorage.setItem("uniarchive.updChecked", String(now));
      const available = newest && cmpVersion(newest.version, APP_VERSION) > 0 ? newest.version : null;
      localStorage.setItem("uniarchive.updAvail", available ?? "");
      set({ releases, lastChecked: now, available });
    } catch (e) {
      set({ error: classify(e) });
    } finally {
      set({ checking: false });
    }
  },

  downloadLatest: async () => {
    const rel = get().releases[0];
    if (!rel?.installer || !isTauri) return;
    set({ download: { received: 0, total: rel.installer.size, phase: "downloading" }, error: null });
    const { listen } = await import("@tauri-apps/api/event");
    const un = await listen<{ received: number; total: number; phase: "downloading" | "verifying" }>("update-progress", (e) =>
      set({ download: { ...e.payload } }),
    );
    try {
      const file = await invoke<string>("download_update", { url: rel.installer.url, sumsUrl: rel.sumsUrl, fileName: rel.installer.name });
      set({ download: { received: rel.installer.size, total: rel.installer.size, phase: "ready", file } });
    } catch (e) {
      set({ download: null, error: classify(e) });
    } finally {
      un();
    }
  },

  install: async () => {
    const f = get().download?.file;
    if (!f || get().installing) return;
    set({ installing: true, error: null });
    try {
      // On success the app closes and the installer reopens it when done.
      await invoke("install_update", { fileName: f });
    } catch (e) {
      const detail = e instanceof Error ? e.message : String(e);
      const gone = detail.includes("installer not found");
      set({
        installing: false,
        // A missing file means the download has to be done again.
        download: gone ? null : get().download,
        error: { code: detail.includes("cancelled") ? "installCancelled" : gone ? "damaged" : "install", detail },
      });
    }
  },
}));

const SIX_HOURS = 6 * 60 * 60 * 1000;
/** 4 s after start, at most once every 6 hours, unless turned off. */
export function scheduleAutoCheck() {
  window.setTimeout(() => {
    if (!usePrefs.getState().autoUpdate) return;
    const last = useUpdates.getState().lastChecked ?? 0;
    // A previous check's result is kept, so the icon still shows in between.
    if (Date.now() - last < SIX_HOURS) return;
    useUpdates.getState().check();
  }, 4000);
}
