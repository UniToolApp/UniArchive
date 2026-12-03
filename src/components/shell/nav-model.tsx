import { useEffect, useRef, useState } from "react";
import {
  AlarmClock, Archive, BarChart3, Building2, FolderTree, Inbox, LayoutDashboard, Network, RefreshCw, Send, Settings, Trash2, type LucideIcon,
} from "lucide-react";
import type { PageId } from "../../lib/prefs";
import { NAV_GROUPS, usePrefs } from "../../lib/prefs";
import type { TKey } from "../../lib/i18n";
import { useData, needsFollowup } from "../../lib/store";
import { daysBetween, todayISO } from "../../lib/cn";

export const PAGE_ICON: Record<PageId, LucideIcon> = {
  dashboard: LayoutDashboard,
  profile: Building2,
  departments: Network,
  categories: FolderTree,
  documents: Archive,
  incoming: Inbox,
  outgoing: Send,
  followup: AlarmClock,
  reports: BarChart3,
  settings: Settings,
  updates: RefreshCw,
  trash: Trash2,
};

export const PAGE_LABEL = (p: PageId) => `page.${p}` as TKey;

/** Groups in the user's order with hidden pages removed (unless arranging). */
export function useNavGroups(includeHidden = false) {
  const nav = usePrefs((s) => s.nav);
  return NAV_GROUPS.map((g) => ({
    id: g.id,
    title: `group.${g.id}` as TKey,
    pages: (nav.order[g.id] ?? g.pages).filter((p) => includeHidden || !nav.hidden.includes(p)),
  }));
}

/** Count badges, polled every 8 s and on the `uniarchive:badges` event. */
export function useBadges(): Partial<Record<PageId, number>> {
  const [b, setB] = useState<Partial<Record<PageId, number>>>({});
  useEffect(() => {
    const calc = () => {
      const docs = useData.getState().docs;
      const today = todayISO();
      const follow = docs.filter((d) => needsFollowup(d) && d.dueDate && daysBetween(today, d.dueDate) <= 0).length;
      const trash = docs.filter((d) => d.deletedAt).length;
      setB({ followup: follow, trash: trash || undefined });
    };
    calc();
    const i = window.setInterval(calc, 8000);
    window.addEventListener("uniarchive:badges", calc);
    return () => {
      window.clearInterval(i);
      window.removeEventListener("uniarchive:badges", calc);
    };
  }, []);
  return b;
}

export function CountBadge({ n, mini, tone = "warning" }: { n: number; mini?: boolean; tone?: "warning" | "neutral" }) {
  const [pulse, setPulse] = useState(0);
  const prev = useRef(n);
  useEffect(() => {
    if (prev.current !== n) setPulse((p) => p + 1);
    prev.current = n;
  }, [n]);
  if (!n) return null;
  return (
    <span
      key={pulse}
      className={[
        "tabular inline-flex min-w-[18px] justify-center rounded-full px-1.5 text-[10.5px] font-bold leading-[18px]",
        tone === "warning" ? "bg-warning text-black" : "bg-white/15 text-sidebar-strong",
        pulse ? "u-badge-pulse" : "",
        mini ? "absolute -top-1.5 -end-1.5 h-4 min-w-4 px-1 leading-4" : "",
      ].join(" ")}
      dir="ltr"
    >
      {n > 99 ? "99+" : n}
    </span>
  );
}

/* ───────────── Long-press to arrange (6.6) ───────────── */
export const LONG_PRESS_MS = 480;

export function useLongPress(onLong: () => void) {
  const [progress, setProgress] = useState(0);
  const state = useRef<{ t: number; raf: number; x: number; y: number; fired: boolean } | null>(null);
  const cancel = () => {
    if (state.current) cancelAnimationFrame(state.current.raf);
    state.current = null;
    setProgress(0);
  };
  const tick = () => {
    const s = state.current;
    if (!s) return;
    const p = Math.min(1, (performance.now() - s.t) / LONG_PRESS_MS);
    setProgress(p);
    if (p >= 1) {
      s.fired = true;
      navigator.vibrate?.(18);
      onLong();
      setProgress(0);
      return;
    }
    s.raf = requestAnimationFrame(tick);
  };
  return {
    progress,
    firedRef: state,
    handlers: {
      onPointerDown: (e: React.PointerEvent) => {
        if (e.button !== 0) return;
        state.current = { t: performance.now(), raf: 0, x: e.clientX, y: e.clientY, fired: false };
        // Show the ring only after a short delay so normal clicks don't flash it.
        state.current.raf = requestAnimationFrame(tick);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = state.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 8) cancel();
      },
      onPointerUp: () => {
        if (state.current && !state.current.fired) cancel();
      },
      onPointerLeave: cancel,
    },
  };
}

/** FLIP: animate children with [data-flip] from their previous positions — only when the order really changed. */
export function useFlip(container: React.RefObject<HTMLElement | null>, orderKey: string) {
  const prev = useRef<{ key: string; rects: Map<string, DOMRect> } | null>(null);
  useEffect(() => {
    const el = container.current;
    if (!el) return;
    const items = Array.from(el.querySelectorAll<HTMLElement>("[data-flip]"));
    const rects = new Map(items.map((i) => [i.dataset.flip!, i.getBoundingClientRect()]));
    const p = prev.current;
    if (p && p.key !== orderKey) {
      for (const i of items) {
        const old = p.rects.get(i.dataset.flip!);
        const now = rects.get(i.dataset.flip!);
        if (!old || !now) continue;
        const dx = old.left - now.left, dy = old.top - now.top;
        if (!dx && !dy) continue;
        i.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 260, easing: "cubic-bezier(0.22,1,0.36,1)" });
      }
    }
    prev.current = { key: orderKey, rects };
  });
}
