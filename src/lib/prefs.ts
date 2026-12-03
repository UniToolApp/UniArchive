import { create } from "zustand";

export type Theme = "light" | "dark" | "system";
export type Accent = "green" | "blue" | "orange" | "graphite";
export type NavTone = "dark" | "light" | "accent";
export type Backdrop = "none" | "paper" | "dots" | "gradient";
export type Density = "comfortable" | "medium" | "compact";
export type Motion = "system" | "reduce";
export type NavPos = "top" | "start" | "end" | "bottom";
export type NavSize = "full" | "mini" | "auto";

export type PageId =
  | "dashboard" | "profile" | "departments" | "categories"
  | "documents" | "incoming" | "outgoing" | "followup" | "reports"
  | "settings" | "updates" | "trash";

export interface NavLayout {
  layout: 2;
  position: NavPos;
  size: NavSize;
  width: number;
  order: Record<string, PageId[]>;
  hidden: PageId[];
  pinLast: boolean;
  hintSeen: boolean;
}

export const NAV_GROUPS: { id: "setup" | "archive" | "system"; pages: PageId[] }[] = [
  { id: "setup", pages: ["dashboard", "profile", "departments", "categories"] },
  { id: "archive", pages: ["documents", "incoming", "outgoing", "followup", "reports"] },
  { id: "system", pages: ["settings", "updates", "trash"] },
];
export const UNHIDEABLE: PageId[] = ["dashboard", "settings"];

export const defaultNav = (): NavLayout => ({
  layout: 2,
  position: "top",
  size: "full",
  width: 240,
  order: Object.fromEntries(NAV_GROUPS.map((g) => [g.id, [...g.pages]])),
  hidden: [],
  pinLast: true,
  hintSeen: false,
});

const KEY = "uniarchive.";
function load<T>(k: string, fallback: T): T {
  try {
    const v = localStorage.getItem(KEY + k);
    return v == null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function save(k: string, v: unknown) {
  try {
    localStorage.setItem(KEY + k, JSON.stringify(v));
  } catch {
    /* storage full or blocked */
  }
}

function loadNav(): NavLayout {
  const raw = load<Partial<NavLayout> | null>("nav", null);
  const d = defaultNav();
  if (!raw) return d;
  // Migration: layouts saved before `layout: 2` move to the top bar once.
  const migrated = raw.layout === 2 ? raw : { ...raw, layout: 2 as const, position: "top" as NavPos };
  const merged = { ...d, ...migrated } as NavLayout;
  // Keep order lists complete if pages were added in a newer version.
  for (const g of NAV_GROUPS) {
    const cur = (merged.order[g.id] ?? []).filter((p) => g.pages.includes(p));
    for (const p of g.pages) if (!cur.includes(p)) cur.push(p);
    merged.order[g.id] = cur;
  }
  merged.hidden = merged.hidden.filter((p) => !UNHIDEABLE.includes(p));
  save("nav", merged);
  return merged;
}

interface PrefsState {
  theme: Theme;
  accent: Accent;
  navTone: NavTone;
  backdrop: Backdrop;
  density: Density;
  zoom: number;
  motion: Motion;
  lang: "ar" | "en";
  nav: NavLayout;
  autoUpdate: boolean;
  autoOcr: boolean;
  lastDocId: string | null;
  columns: Record<string, string[]>;
  set: <K extends keyof Omit<PrefsState, "set" | "setNav">>(k: K, v: PrefsState[K]) => void;
  setNav: (patch: Partial<NavLayout>) => void;
}

export const usePrefs = create<PrefsState>((setState, get) => ({
  theme: load<Theme>("theme", "light"),
  accent: load<Accent>("accent", "green"),
  navTone: load<NavTone>("navTone", "dark"),
  backdrop: load<Backdrop>("backdrop", "none"),
  density: load<Density>("density", "comfortable"),
  zoom: load<number>("zoom", 100),
  motion: load<Motion>("motion", "system"),
  lang: load<"ar" | "en">("lang", "ar"),
  nav: loadNav(),
  autoUpdate: load<boolean>("autoUpdate", true),
  autoOcr: load<boolean>("autoOcr", true),
  lastDocId: load<string | null>("lastDoc", null),
  columns: load<Record<string, string[]>>("columns", {}),
  set: (k, v) => {
    setState({ [k]: v } as Partial<PrefsState>);
    save(k === "lastDocId" ? "lastDoc" : k, v);
    applyPrefs(k === "theme");
  },
  setNav: (patch) => {
    const nav = { ...get().nav, ...patch };
    setState({ nav });
    save("nav", nav);
  },
}));

const mq = typeof matchMedia !== "undefined" ? matchMedia("(prefers-color-scheme: dark)") : null;

export function resolvedTheme(): "light" | "dark" {
  const th = usePrefs.getState().theme;
  return th === "system" ? (mq?.matches ? "dark" : "light") : th;
}

/** Write the preferences onto <html>. */
export function applyPrefs(fade = false) {
  const d = document.documentElement;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } };
  const next = resolvedTheme();
  // Theme change: one GPU crossfade of the whole window (a View Transition snapshot) instead of
  // transitioning the colours of every element, which made the switch lag.
  if (fade && d.dataset.theme !== next && doc.startViewTransition && !prefersReducedMotion()) {
    d.classList.add("vt-theme");
    const vt = doc.startViewTransition(() => applyNow());
    vt.finished.finally(() => d.classList.remove("vt-theme"));
    return;
  }
  applyNow();
}

function applyNow() {
  const s = usePrefs.getState();
  const d = document.documentElement;
  d.dataset.theme = resolvedTheme();
  d.dataset.accent = s.accent;
  d.dataset.navtone = s.navTone;
  d.dataset.backdrop = s.backdrop;
  d.dataset.density = s.density;
  d.dataset.motion = s.motion;
  d.lang = s.lang;
  d.dir = s.lang === "ar" ? "rtl" : "ltr";
  (d.style as CSSStyleDeclaration & { zoom: string }).zoom = String(s.zoom / 100);
}

mq?.addEventListener("change", () => {
  if (usePrefs.getState().theme === "system") applyPrefs(true);
});

export const ZOOM_STEPS = [80, 90, 100, 110, 120, 130, 140];
export function stepZoom(dir: 1 | -1 | 0) {
  const s = usePrefs.getState();
  if (dir === 0) return s.set("zoom", 100);
  const i = ZOOM_STEPS.indexOf(s.zoom);
  const next = ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, (i < 0 ? 2 : i) + dir))];
  s.set("zoom", next);
  window.dispatchEvent(new CustomEvent("uniarchive:zoom", { detail: next }));
}

export function prefersReducedMotion() {
  return usePrefs.getState().motion === "reduce" || (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches);
}
