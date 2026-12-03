import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Minimize2 } from "lucide-react";
import { flushSync } from "react-dom";
import { cn } from "../../lib/cn";
import { useT } from "../../lib/i18n";
import { isTauri, windowCtl } from "../../lib/native";
import { prefersReducedMotion, stepZoom, usePrefs, type NavLayout } from "../../lib/prefs";
import { useRouter } from "../../lib/router";
import { redo, undo } from "../../lib/store";
import { toast, useMenu, useOverlay } from "../../lib/ui";
import { Dock, SideBar, TitleBar, TopBar } from "./nav";
import { zoomFactor } from "../ui/popover";

/* ───────────── Auto-hide wrapper: waits off-screen, slides in at the edge ───────────── */
function AutoHide({ edge, children }: { edge: "top" | "bottom" | "left" | "right"; children: ReactNode }) {
  const [shown, setShown] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const z = zoomFactor();
      const x = e.clientX, y = e.clientY, w = window.innerWidth, h = window.innerHeight;
      const near = edge === "top" ? y < (isTauri ? 32 * z : 0) + 6 : edge === "bottom" ? y > h - 6 : edge === "left" ? x < 6 : x > w - 6;
      if (near) { window.clearTimeout(timer.current); setShown(true); }
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [edge]);
  const hideSoon = () => { timer.current = window.setTimeout(() => { if (!useOverlay.getState().arrange) setShown(false); }, 400); };
  const off = { top: "translateY(-105%)", bottom: "translateY(120%)", left: "translateX(-105%)", right: "translateX(105%)" }[edge];
  const pos = {
    top: "top-0 inset-x-0",
    bottom: "bottom-3 inset-x-0 flex justify-center pointer-events-none",
    left: "left-0 inset-y-0",
    right: "right-0 inset-y-0",
  }[edge];
  const line = { top: "top-0 inset-x-0 h-[3px]", bottom: "bottom-0 inset-x-0 h-[3px]", left: "left-0 inset-y-0 w-[3px]", right: "right-0 inset-y-0 w-[3px]" }[edge];
  return (
    <>
      <div className={cn("no-print pointer-events-none fixed z-40 bg-accent transition-opacity duration-200", line, shown ? "opacity-0" : "opacity-70")} style={edge === "top" && isTauri ? { top: 32 } : undefined} />
      <div
        ref={ref}
        onPointerEnter={() => window.clearTimeout(timer.current)}
        onPointerLeave={hideSoon}
        className={cn("nav-auto fixed z-40", pos)}
        style={{ transform: shown ? "none" : off, opacity: shown ? 1 : 0, ...(edge === "top" && isTauri ? { top: 32 } : {}) }}
      >
        {children}
      </div>
    </>
  );
}

/* ───────────── Swipe navigation (two-finger horizontal) ───────────── */
function SwipeNav() {
  const [s, setS] = useState<{ dir: "back" | "fwd"; p: number } | null>(null);
  const acc = useRef(0);
  const tm = useRef(0);
  const rtl = usePrefs((st) => st.lang === "ar");
  useEffect(() => {
    const TH = 220;
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) * 1.5 || e.ctrlKey) return;
      // Ignore when a horizontally scrollable element can consume it.
      let n = e.target as HTMLElement | null;
      while (n && n !== document.body) {
        if (n.scrollWidth > n.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(n).overflowX)) return;
        n = n.parentElement;
      }
      acc.current += e.deltaX;
      window.clearTimeout(tm.current);
      // In LTR, swiping right (negative deltaX) is back; mirrored in RTL.
      const backward = rtl ? acc.current > 0 : acc.current < 0;
      const p = Math.min(1, Math.abs(acc.current) / TH);
      setS({ dir: backward ? "back" : "fwd", p });
      tm.current = window.setTimeout(() => {
        if (Math.abs(acc.current) >= TH) {
          const r = useRouter.getState();
          if (backward) r.goBack(); else r.goForward();
        }
        acc.current = 0;
        setS(null);
      }, 140);
    };
    window.addEventListener("wheel", wheel, { passive: true });
    return () => window.removeEventListener("wheel", wheel);
  }, [rtl]);
  if (!s || s.p < 0.08) return null;
  const atStart = s.dir === "back";
  const Arrow = (s.dir === "back") !== rtl ? ArrowLeft : ArrowRight;
  return (
    <div
      className={cn("no-print pointer-events-none fixed top-1/2 z-[960] grid size-12 -translate-y-1/2 place-items-center rounded-full bg-surface shadow-xl", atStart ? "start-0" : "end-0")}
      style={{ marginInline: `${-48 + s.p * 72}px`, background: `conic-gradient(var(--accent) ${s.p}turn, var(--surface) 0)` }}
    >
      <span className={cn("grid size-10 place-items-center rounded-full", s.p >= 1 ? "bg-accent text-accent-fg" : "bg-surface text-fg")}>
        <Arrow className="size-5" />
      </span>
    </div>
  );
}

/* ───────────── Keyboard shortcuts ───────────── */
function useShortcuts() {
  const t = useT();
  useEffect(() => {
    const key = async (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = el.isContentEditable || /^(INPUT|TEXTAREA)$/.test(el.tagName);
      const ov = useOverlay.getState();
      const r = useRouter.getState();
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "k") { e.preventDefault(); ov.set({ palette: !ov.palette }); return; }
      if (mod && (e.key === "=" || e.key === "+")) { e.preventDefault(); stepZoom(1); return; }
      if (mod && e.key === "-") { e.preventDefault(); stepZoom(-1); return; }
      if (mod && e.key === "0") { e.preventDefault(); stepZoom(0); return; }
      if (e.key === "F11") { e.preventDefault(); r.setFocus(!r.focus); return; }
      if (e.key === "Escape" && r.focus && !document.querySelector("dialog[open]") && !useMenu.getState().items) { r.setFocus(false); return; }
      if (e.altKey && e.key === "ArrowLeft") { e.preventDefault(); (document.dir === "rtl" ? r.goForward : r.goBack)(); return; }
      if (e.altKey && e.key === "ArrowRight") { e.preventDefault(); (document.dir === "rtl" ? r.goBack : r.goForward)(); return; }
      if (mod && e.key.toLowerCase() === "n" && !e.shiftKey) { e.preventDefault(); r.go({ page: "newDoc" }); return; }
      if (typing) return;
      if (mod && !e.shiftKey && e.key.toLowerCase() === "z") { e.preventDefault(); toast.info((await undo()) ? t("undo.done") : t("undo.nothing")); return; }
      if (mod && (e.key.toLowerCase() === "y" || (e.shiftKey && e.key.toLowerCase() === "z"))) { e.preventDefault(); toast.info((await redo()) ? t("redo.done") : t("redo.nothing")); return; }
      if (e.key === "?" && !document.querySelector("dialog[open]")) { e.preventDefault(); ov.set({ shortcuts: true }); }
    };
    window.addEventListener("keydown", key);
    // Browser chrome off: no default context menu anywhere (inputs keep theirs for copy/paste).
    const ctx = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (!/^(INPUT|TEXTAREA)$/.test(el.tagName)) e.preventDefault();
    };
    window.addEventListener("contextmenu", ctx);
    // Ctrl + wheel zoom maps to our text-size setting.
    const wheel = (e: WheelEvent) => { if (e.ctrlKey) { e.preventDefault(); stepZoom(e.deltaY < 0 ? 1 : -1); } };
    window.addEventListener("wheel", wheel, { passive: false });
    return () => { window.removeEventListener("keydown", key); window.removeEventListener("contextmenu", ctx); window.removeEventListener("wheel", wheel); };
  }, [t]);
}

/** Move the navigation with a View Transition: old bar slides out to its edge, new one slides in. */
export function moveNav(patch: Partial<NavLayout>) {
  const apply = () => flushSync(() => usePrefs.getState().setNav(patch));
  const cur = usePrefs.getState().nav;
  const sizeOnly = patch.position === undefined || patch.position === cur.position;
  const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  if (sizeOnly || !d.startViewTransition || prefersReducedMotion()) return apply();
  d.startViewTransition(apply);
}

/* ───────────── App shell ───────────── */
export function AppShell({ children }: { children: ReactNode }) {
  useShortcuts();
  const t = useT();
  const nav = usePrefs((s) => s.nav);
  const lang = usePrefs((s) => s.lang);
  const focus = useRouter((s) => s.focus);
  const route = useRouter((s) => s.route);
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [route]);
  useEffect(() => { windowCtl.setFullscreen(focus); }, [focus]);

  const pos = nav.position;
  const auto = nav.size === "auto";
  const showTitle = isTauri && (pos !== "top" || auto || focus);
  const sideEdge = (side: "start" | "end"): "left" | "right" => ((side === "start") === (lang === "ar") ? "right" : "left");

  let bar: ReactNode = null;
  if (!focus) {
    if (pos === "top") bar = auto ? <AutoHide edge="top"><TopBar auto /></AutoHide> : <TopBar />;
    else if (pos === "bottom") bar = auto ? <AutoHide edge="bottom"><Dock auto /></AutoHide> : null;
    else bar = auto ? <AutoHide edge={sideEdge(pos)}><div className="h-screen"><SideBar side={pos} auto /></div></AutoHide> : <SideBar side={pos} />;
  }

  return (
    <div className="flex h-full flex-col">
      {showTitle && <TitleBar />}
      <div className={cn("relative flex min-h-0 flex-1", pos === "start" ? "flex-row" : pos === "end" ? "flex-row-reverse" : "flex-col")}>
        {bar}
        <main ref={mainRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto" style={{ scrollbarGutter: "stable", viewTransitionName: "main" }}>
          {children}
        </main>
        {!focus && pos === "bottom" && !auto && (
          <div className="pointer-events-none fixed inset-x-0 bottom-3 z-30 flex justify-center">
            <Dock />
          </div>
        )}
      </div>
      {focus && (
        <button
          type="button"
          onClick={() => useRouter.getState().setFocus(false)}
          className={cn("u-pop u-press no-print fixed end-4 z-50 flex items-center gap-1.5 rounded-full bg-sidebar px-3 py-1.5 text-[12px] font-medium text-sidebar-strong shadow-xl", showTitle ? "top-11" : "top-3")}
        >
          <Minimize2 className="size-3.5" />
          {t("nav.exitFocus")}
        </button>
      )}
      <SwipeNav />
    </div>
  );
}
