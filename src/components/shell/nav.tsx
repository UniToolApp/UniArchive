import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrowDownCircle, EyeOff, Moon, Pin, Search, Sun, X, type LucideIcon } from "lucide-react";
import { cn } from "../../lib/cn";
import { useT, type TKey } from "../../lib/i18n";
import { APP_VERSION } from "../../lib/native";
import { NAV_GROUPS, UNHIDEABLE, resolvedTheme, usePrefs, type PageId } from "../../lib/prefs";
import { useRouter } from "../../lib/router";
import { useData } from "../../lib/store";
import { openMenu, useOverlay } from "../../lib/ui";
import { useUpdates } from "../../lib/updates";
import { CountBadge, PAGE_ICON, PAGE_LABEL, useBadges, useFlip, useLongPress, useNavGroups } from "./nav-model";
import { WindowButtons } from "./window-buttons";

type Variant = "top" | "side" | "dock";

/** Which nav key is active for the current route. */
function useActiveKey(): string {
  const route = useRouter((s) => s.route);
  const lastDoc = usePrefs((s) => s.lastDocId);
  const pin = usePrefs((s) => s.nav.pinLast);
  if (route.page === "doc") return pin && route.id === lastDoc ? "pinned" : "documents";
  if (route.page === "newDoc") return route.kind === "outgoing" ? "outgoing" : route.kind === "incoming" ? "incoming" : "documents";
  return route.page;
}

function toggleTheme() {
  const s = usePrefs.getState();
  s.set("theme", resolvedTheme() === "dark" ? "light" : "dark");
}

function ThemeIcon({ className }: { className?: string }) {
  usePrefs((s) => s.theme);
  const dark = resolvedTheme() === "dark";
  const I = dark ? Sun : Moon;
  return <I key={dark ? "sun" : "moon"} className={cn("u-pop", className)} />;
}

/* ───────────── One navigation item (all variants) ───────────── */
function NavItem({
  id, label, Icon, variant, mini, active, badge, onClick, group, iconClass, hideable, compact, tight,
}: {
  id: string; label: string; Icon: LucideIcon; variant: Variant; mini?: boolean; active: boolean; badge?: number; compact?: boolean; tight?: boolean;
  onClick: () => void; group?: string; iconClass?: string; hideable?: boolean;
}) {
  const arrange = useOverlay((s) => s.arrange);
  const setOverlay = useOverlay((s) => s.set);
  const t = useT();
  const lp = useLongPress(() => setOverlay({ arrange: true }));
  const setNav = usePrefs((s) => s.setNav);

  const hide = () => {
    const nav = usePrefs.getState().nav;
    if (!nav.hidden.includes(id as PageId)) setNav({ hidden: [...nav.hidden, id as PageId] });
  };

  const dragProps = group && arrange
    ? {
        draggable: true,
        onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("text/x-nav", `${group}:${id}`); e.dataTransfer.effectAllowed = "move"; },
        onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes("text/x-nav")) e.preventDefault(); },
        onDragEnter: (e: React.DragEvent) => {
          e.preventDefault();
          const src = (window as unknown as { __navDrag?: string }).__navDrag;
          if (!src) return;
          const [g, from] = src.split(":");
          if (g !== group || from === id) return;
          const nav = usePrefs.getState().nav;
          const order = [...nav.order[group]];
          const a = order.indexOf(from as PageId), b = order.indexOf(id as PageId);
          if (a < 0 || b < 0) return;
          [order[a], order[b]] = [order[b], order[a]];
          setNav({ order: { ...nav.order, [group]: order } });
        },
        onDrop: (e: React.DragEvent) => e.preventDefault(),
      }
    : {};

  const common = {
    "data-nav": id,
    "data-active": active || undefined,
    "aria-current": active ? ("page" as const) : undefined,
    "aria-label": label,
    title: mini || variant === "dock" || (compact && !active) ? label : undefined,
    onClick: (e: React.MouseEvent) => {
      if (lp.firedRef.current?.fired) { e.preventDefault(); lp.firedRef.current = null; return; }
      if (!arrange) onClick();
    },
    onContextMenu: (e: React.MouseEvent) =>
      openMenu(e, [
        { label: t("common.open"), run: onClick },
        ...(group && hideable ? [{ label: t("nav.hide"), icon: <EyeOff />, run: hide }] : []),
        { label: t("nav.arrange"), run: () => setOverlay({ arrange: true }) },
      ]),
    ...(group ? lp.handlers : {}),
  };

  const ring = lp.progress > 0.12 && (
    <span className="press-ring pointer-events-none absolute -inset-1 rounded-[inherit]" style={{ ["--p" as string]: lp.progress }} />
  );
  const hideBtn = arrange && hideable && (
    <span
      role="button"
      aria-label={t("nav.hide")}
      title={t("nav.hide")}
      onClick={(e) => { e.stopPropagation(); hide(); }}
      className="u-pop absolute -top-1.5 -start-1.5 z-10 grid size-4 place-items-center rounded-full bg-danger text-white shadow"
    >
      <X className="size-2.5" strokeWidth={3} />
    </span>
  );

  if (variant === "top") {
    return (
      <div data-flip={id} className="relative shrink-0" {...dragProps} onDragStart={(e) => { (window as unknown as { __navDrag?: string }).__navDrag = `${group}:${id}`; dragProps.onDragStart?.(e); }}>
        <button
          type="button"
          {...common}
          className={cn(
            "group relative z-[1] flex items-center rounded-md py-1.5 whitespace-nowrap",
            tight ? "gap-1 px-[7px] text-[12px]" : "gap-1.5 px-2.5 text-[12.5px]",
            " outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent-on-dark/60",
            active ? "font-semibold text-sidebar-strong" : "text-sidebar-fg hover:text-sidebar-strong",
            arrange && "u-jiggle",
          )}
        >
          {ring}
          <Icon className={cn("size-4 shrink-0 transition-colors duration-150", active ? "text-accent-on-dark" : "text-sidebar-muted group-hover:text-sidebar-fg", iconClass)} />
          {(!compact || active) && <span className={compact ? "u-nav-label" : undefined}>{label}</span>}
          {!!badge && <CountBadge n={badge} />}
          {hideBtn}
        </button>
      </div>
    );
  }

  if (variant === "side") {
    return (
      <div data-flip={id} className="relative" {...dragProps} onDragStart={(e) => { (window as unknown as { __navDrag?: string }).__navDrag = `${group}:${id}`; dragProps.onDragStart?.(e); }}>
        <button
          type="button"
          {...common}
          className={cn(
            "group relative z-[1] flex w-full items-center gap-3 rounded-md py-2 text-[13.5px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent-on-dark/60",
            mini ? "justify-center px-0" : "ps-3 pe-2",
            active ? "font-semibold text-sidebar-strong" : "text-sidebar-fg hover:text-sidebar-strong",
            arrange && "u-jiggle",
          )}
        >
          {ring}
          <span className="relative shrink-0">
            <Icon className={cn(mini ? "size-[18px]" : "size-4", "transition-colors duration-150", active ? "text-accent-on-dark" : "text-sidebar-muted group-hover:text-sidebar-fg", iconClass)} />
            {mini && !!badge && <CountBadge n={badge} mini />}
          </span>
          {!mini && (
            <>
              <span className="u-nav-label min-w-0 flex-1 truncate text-start">{label}</span>
              {!!badge && <CountBadge n={badge} />}
              <span
                className={cn(
                  "size-[11px] shrink-0 rounded-full border-[1.5px] transition-[transform,background-color,border-color] duration-300 [transition-timing-function:var(--ease-spring)]",
                  active ? "scale-110 border-accent-on-dark bg-accent-on-dark" : "border-sidebar-muted/60 bg-transparent",
                )}
              />
            </>
          )}
          {hideBtn}
        </button>
      </div>
    );
  }

  // dock
  return (
    <div data-flip={id} data-dock-tile className="relative flex flex-col items-center" {...dragProps} onDragStart={(e) => { (window as unknown as { __navDrag?: string }).__navDrag = `${group}:${id}`; dragProps.onDragStart?.(e); }}>
      <button
        type="button"
        {...common}
        data-dock-face
        className={cn(
          "group relative grid size-11 place-items-center rounded-2xl outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-accent-on-dark/60 will-change-transform",
          active ? "bg-accent text-accent-fg" : "bg-[color-mix(in_srgb,var(--sidebar)_86%,white)] text-sidebar-fg hover:bg-[color-mix(in_srgb,var(--sidebar)_76%,white)] hover:text-sidebar-strong",
          arrange && "u-jiggle",
        )}
      >
        {ring}
        <Icon className={cn("size-5", iconClass)} />
        {!!badge && <CountBadge n={badge} mini />}
        {hideBtn}
      </button>
      {!mini && <span className="mt-1 max-w-[72px] truncate text-[10.5px] text-sidebar-muted">{label}</span>}
      <span className={cn("mt-1 size-1 rounded-full bg-accent-on-dark transition-opacity duration-200", active ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

/* ───────────── Items model shared by all bars ───────────── */
function useItems(includeHidden: boolean) {
  const t = useT();
  const groups = useNavGroups(includeHidden);
  const badges = useBadges();
  const go = useRouter((s) => s.go);
  const lastDoc = usePrefs((s) => s.lastDocId);
  const pinLast = usePrefs((s) => s.nav.pinLast);
  const docs = useData((s) => s.docs);
  const pinned = pinLast && lastDoc ? docs.find((d) => d.id === lastDoc && !d.deletedAt) : undefined;
  return {
    groups: groups.map((g) => ({
      ...g,
      title: t(g.title),
      items: g.pages.map((p) => ({
        id: p,
        label: t(PAGE_LABEL(p)),
        Icon: PAGE_ICON[p],
        badge: badges[p],
        onClick: () => go({ page: p }),
        hideable: !UNHIDEABLE.includes(p),
      })),
    })),
    pinned: pinned
      ? { id: "pinned", label: pinned.subject || pinned.number || t("nav.pinned"), Icon: Pin, iconClass: "text-warning", onClick: () => go({ page: "doc", id: pinned.id }) }
      : null,
  };
}

function ArrangeHint() {
  const t = useT();
  const seen = usePrefs((s) => s.nav.hintSeen);
  const setNav = usePrefs((s) => s.setNav);
  if (seen) return null;
  return (
    <div className="u-rise no-print fixed bottom-5 left-1/2 z-[930] flex -translate-x-1/2 items-center gap-3 rounded-full border border-border bg-surface py-1.5 ps-4 pe-1.5 text-[12.5px] shadow-xl">
      {t("nav.arrangeHint")}
      <button type="button" onClick={() => setNav({ hintSeen: true })} className="u-press rounded-full bg-accent px-3 py-1 text-[12px] font-semibold text-accent-fg hover:bg-accent-hover">
        {t("nav.gotIt")}
      </button>
    </div>
  );
}

function useArrangeExit(ref: React.RefObject<HTMLElement | null>) {
  const arrange = useOverlay((s) => s.arrange);
  const set = useOverlay((s) => s.set);
  useEffect(() => {
    if (!arrange) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && set({ arrange: false });
    const down = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) set({ arrange: false }); };
    window.addEventListener("keydown", key);
    document.addEventListener("pointerdown", down, true);
    return () => { window.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down, true); };
  }, [arrange, set, ref]);
  return arrange;
}

/* ───────────── Gliding active pill ───────────── */
function useGlide() {
  const [glide, setGlide] = useState(false);
  useEffect(() => {
    let tm = 0;
    document.fonts.ready.then(() => { tm = window.setTimeout(() => setGlide(true), 120); });
    return () => window.clearTimeout(tm);
  }, []);
  return glide;
}

/** Sum offsetLeft/offsetTop up to the container: CSS pixels, immune to zoom and display scaling. */
function offsetWithin(el: HTMLElement, container: HTMLElement) {
  let x = 0, y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== container) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
    if (n && !container.contains(n)) break;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight };
}

function usePill(container: React.RefObject<HTMLElement | null>, activeKey: string, deps: unknown[]) {
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const measure = useCallback(() => {
    const c = container.current;
    const el = c?.querySelector<HTMLElement>(`[data-nav="${activeKey}"]`);
    setBox(c && el ? offsetWithin(el, c) : null);
  }, [container, activeKey]);
  useLayoutEffect(measure, [measure, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const c = container.current;
    if (!c) return;
    const ro = new ResizeObserver(measure);
    ro.observe(c);
    c.querySelectorAll("[data-nav]").forEach((n) => ro.observe(n));
    document.fonts.ready.then(measure);
    return () => ro.disconnect();
  }, [container, measure, ...deps]); // eslint-disable-line react-hooks/exhaustive-deps
  return box;
}

function ToolButton({ title, onClick, children, className }: { title: string; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className={cn("u-press grid size-9 shrink-0 place-items-center rounded-md text-sidebar-fg transition-colors hover:bg-sidebar-2 hover:text-sidebar-strong [&_svg]:size-4", className)}>
      {children}
    </button>
  );
}

function UpdateButton({ className }: { className?: string }) {
  const t = useT();
  const avail = useUpdates((s) => s.available);
  const go = useRouter((s) => s.go);
  if (!avail) return null;
  return (
    <ToolButton title={`${t("nav.updateAvailable")} (${avail})`} onClick={() => go({ page: "updates" })} className={cn("text-accent-on-dark", className)}>
      <ArrowDownCircle className="u-pop" />
    </ToolButton>
  );
}

/* ───────────── Top bar (default) ───────────── */
export function TopBar({ auto }: { auto?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const arrange = useArrangeExit(ref);
  const setOverlay = useOverlay((s) => s.set);
  const { groups, pinned } = useItems(false);
  const active = useActiveKey();
  const lang = usePrefs((s) => s.lang);
  const order = JSON.stringify(groups.map((g) => g.items.map((i) => i.id)));
  // Icons and labels always; when they don't fit the bar tightens step by step, and only a really small
  // window folds idle items to icons (with tooltips):
  // 0 normal · 1 tighter spacing · 2 the system group (settings, updates, trash) as icons ·
  // 3 the setup group as icons too (the archive pages keep their labels) · 4 every idle item as icons.
  const [level, setLevel] = useState(0);
  const widths = useRef<number[]>([]);
  useLayoutEffect(() => {
    const n = navRef.current;
    if (!n) return;
    const check = () => {
      if (n.scrollWidth > n.clientWidth + 1 && level < 4) {
        widths.current[level] = n.scrollWidth;
        setLevel(level + 1);
      } else if (level > 0 && n.clientWidth >= (widths.current[level - 1] ?? Infinity) + 8) setLevel(level - 1);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(n);
    return () => ro.disconnect();
  }, [level, order, lang, !!pinned]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLevel(0); widths.current = []; }, [order, lang]);
  const tight = level >= 1;
  const compact = level >= 4;
  const box = usePill(navRef, active, [order, lang, !!pinned, arrange, level]);
  const glide = useGlide();
  useFlip(navRef, order);

  return (
    <header
      ref={ref}
      data-tauri-drag-region
      className={cn("chrome no-print relative z-30 flex h-14 w-full shrink-0 select-none items-center gap-3 bg-sidebar pe-2 text-sidebar-fg", document.documentElement.dataset.navtone === "light" && "border-b border-border")}
      style={{ viewTransitionName: auto ? undefined : "nav-top" }}
    >
      <WindowButtons height={56} />
      <div data-tauri-drag-region className="flex shrink-0 flex-col leading-none">
        <span data-tauri-drag-region className="font-display text-[18px] font-bold tracking-tight text-sidebar-strong">UniArchive</span>
        <span data-tauri-drag-region className="tabular mt-0.5 text-[9.5px] text-sidebar-muted" dir="ltr" style={{ textAlign: "start" }}>v{APP_VERSION}</span>
      </div>
      <nav ref={navRef} data-tauri-drag-region className="bar-scroll no-scrollbar relative flex h-full min-w-0 flex-1 items-center overflow-x-auto">
        {box && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-md bg-sidebar-2"
            style={{ left: box.x, width: box.w, top: box.y - 2, height: box.h + 4, transition: glide ? "left 320ms var(--ease-out), width 320ms var(--ease-out)" : "none" }}
          >
            <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-full bg-accent-on-dark" />
          </span>
        )}
        {groups.map((g, gi) => (
          <div key={g.id} data-tauri-drag-region className="flex items-center">
            {gi > 0 && <span className={cn("h-5 w-px shrink-0 bg-white/10", tight ? "mx-1" : "mx-1.5")} />}
            {g.items.map((it) => (
              <NavItem key={it.id} {...it} variant="top" group={g.id} active={active === it.id} tight={tight} compact={!arrange && (compact || (level >= 2 && g.id === "system") || (level >= 3 && g.id === "setup"))} />
            ))}
          </div>
        ))}
        {pinned && (
          <div data-tauri-drag-region className="flex items-center">
            <span className="mx-1.5 h-5 w-px shrink-0 bg-white/10" />
            <NavItem {...pinned} label={truncate(pinned.label, 22)} variant="top" active={active === "pinned"} tight={tight} compact={compact} />
          </div>
        )}
        <span data-tauri-drag-region className="h-full min-w-4 flex-1" />
      </nav>
      {arrange && (
        <button type="button" onClick={() => setOverlay({ arrange: false })} className="u-pop u-press shrink-0 rounded-md bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-accent-fg hover:bg-accent-hover">
          {t("nav.done")}
        </button>
      )}
      <UpdateButton />
      <ToolButton title={`${t("common.search")} (Ctrl K)`} onClick={() => setOverlay({ palette: true })}>
        <Search />
      </ToolButton>
      <ToolButton title={resolvedTheme() === "dark" ? t("nav.themeLight") : t("nav.themeDark")} onClick={toggleTheme}>
        <ThemeIcon />
      </ToolButton>
      <ArrangeHint />
    </header>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

/* ───────────── Side bar (start / end) ───────────── */
export function SideBar({ side, auto }: { side: "start" | "end"; auto?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const arrange = useArrangeExit(ref);
  const setOverlay = useOverlay((s) => s.set);
  const nav = usePrefs((s) => s.nav);
  const setNav = usePrefs((s) => s.setNav);
  const lang = usePrefs((s) => s.lang);
  const mini = nav.size === "mini";
  const width = mini ? 68 : nav.width;
  const { groups, pinned } = useItems(false);
  const active = useActiveKey();
  const order = JSON.stringify(groups.map((g) => g.items.map((i) => i.id)));
  const box = usePill(navRef, active, [order, lang, mini, !!pinned, arrange, width]);
  const glide = useGlide();
  useFlip(navRef, order);

  const onResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const el = ref.current!;
    const rect = el.getBoundingClientRect();
    const z = usePrefs.getState().zoom / 100;
    const atLeft = rect.left < window.innerWidth / 2;
    const move = (ev: PointerEvent) => {
      const w = (atLeft ? ev.clientX - rect.left : rect.right - ev.clientX) / z;
      const cur = usePrefs.getState().nav;
      if (w < 150) { if (cur.size !== "mini") setNav({ size: "mini" }); }
      else setNav({ size: cur.size === "mini" ? "full" : cur.size, width: Math.round(Math.max(200, Math.min(340, w))) });
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); document.body.style.cursor = ""; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    document.body.style.cursor = "col-resize";
  };

  return (
    <aside
      ref={ref}
      className={cn("chrome no-print relative z-30 flex h-full shrink-0 select-none flex-col bg-sidebar text-sidebar-fg transition-[width] duration-300 ease-out", document.documentElement.dataset.navtone === "light" && (side === "start" ? "border-e border-border" : "border-s border-border"))}
      style={{ width, viewTransitionName: auto ? undefined : side === "start" ? (lang === "ar" ? "nav-right" : "nav-left") : lang === "ar" ? "nav-left" : "nav-right" }}
    >
      <div className={cn("shrink-0", mini ? "px-2 pt-5 pb-4 text-center" : "px-5 pt-6 pb-5")}>
        {mini ? (
          <div className="font-display text-[19px] font-bold text-sidebar-strong">U</div>
        ) : (
          <>
            <div className="font-display text-[19px] font-bold leading-tight text-sidebar-strong">UniArchive</div>
            <div className="u-nav-label mt-0.5 text-[11.5px] text-sidebar-muted">{t("app.tagline")}</div>
          </>
        )}
      </div>
      <div className={cn("shrink-0", mini ? "px-3" : "px-3")}>
        <button
          type="button"
          title={mini ? t("common.search") : undefined}
          onClick={() => setOverlay({ palette: true })}
          className={cn("u-press flex w-full items-center gap-2 rounded-md border border-white/[0.07] bg-sidebar-2/60 py-2 text-[12.5px] text-sidebar-muted transition-colors hover:text-sidebar-fg", mini ? "justify-center" : "px-2.5")}
        >
          <Search className="size-3.5 shrink-0" />
          {!mini && (
            <>
              <span className="u-nav-label flex-1 text-start">{t("nav.search")}</span>
              <kbd className="!border-white/10 !bg-transparent !text-sidebar-muted">Ctrl K</kbd>
            </>
          )}
        </button>
      </div>
      <div ref={navRef} className="bar-scroll relative min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {box && (
          <span
            aria-hidden
            className="pointer-events-none absolute rounded-md bg-sidebar-2"
            style={{ top: box.y, height: box.h, insetInline: 12, transition: glide ? "top 320ms var(--ease-out), height 320ms var(--ease-out)" : "none" }}
          >
            <span className="absolute inset-y-2 start-0 w-[3px] rounded-full bg-accent-on-dark" />
          </span>
        )}
        {groups.map((g) => (
          <div key={g.id} className="mt-5">
            {mini ? <div className="mx-2 mb-2 h-px bg-white/10" /> : <div className="u-nav-label px-3 pb-2 text-[11px] font-semibold tracking-wide text-sidebar-muted">{g.title}</div>}
            <div className="flex flex-col gap-0.5">
              {g.items.map((it) => (
                <NavItem key={it.id} {...it} variant="side" mini={mini} group={g.id} active={active === it.id} />
              ))}
            </div>
          </div>
        ))}
        {pinned && (
          <div className="mt-5">
            {mini ? <div className="mx-2 mb-2 h-px bg-white/10" /> : <div className="px-3 pb-2 text-[11px] font-semibold tracking-wide text-sidebar-muted">{t("nav.pinned")}</div>}
            <NavItem {...pinned} variant="side" mini={mini} active={active === "pinned"} />
          </div>
        )}
      </div>
      <div className={cn("flex shrink-0 items-center gap-1 border-t border-white/[0.07] py-3", mini ? "flex-col px-2" : "px-4")}>
        {arrange && (
          <button type="button" onClick={() => setOverlay({ arrange: false })} className="u-pop u-press rounded-md bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-accent-fg">
            {t("nav.done")}
          </button>
        )}
        <UpdateButton />
        <ToolButton title={resolvedTheme() === "dark" ? t("nav.themeLight") : t("nav.themeDark")} onClick={toggleTheme}>
          <ThemeIcon />
        </ToolButton>
        {!mini && <span className="tabular ms-auto text-[11px] text-sidebar-muted" dir="ltr">v{APP_VERSION}</span>}
      </div>
      {!auto && (
        <div
          onPointerDown={onResize}
          onDoubleClick={() => setNav({ size: mini ? "full" : "mini" })}
          className={cn("absolute inset-y-0 z-10 w-2 cursor-col-resize transition-colors hover:bg-accent-on-dark/20", side === "start" ? "-end-1" : "-start-1")}
        />
      )}
      <ArrangeHint />
    </aside>
  );
}

/* ───────────── Dock (bottom) with magnification ───────────── */
const TILE = 44;
const RADIUS = 140;
const MAXS = 1.36;

export function Dock({ auto }: { auto?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const arrange = useArrangeExit(ref);
  const setOverlay = useOverlay((s) => s.set);
  const mini = usePrefs((s) => s.nav.size === "mini");
  const { groups, pinned } = useItems(false);
  const active = useActiveKey();
  const order = JSON.stringify(groups.map((g) => g.items.map((i) => i.id)));
  useFlip(rowRef, order);

  // Magnification: measure centres at rest, spring scales toward the cosine bump, write styles directly.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    let tiles: HTMLElement[] = [];
    let centers: number[] = [];
    let cur: number[] = [];
    let pointer: number | null = null;
    let raf = 0;
    const reduce = () => document.documentElement.dataset.motion === "reduce" || matchMedia("(prefers-reduced-motion: reduce)").matches;
    const measure = () => {
      tiles = Array.from(row.querySelectorAll<HTMLElement>("[data-dock-tile]"));
      tiles.forEach((el) => { el.style.transform = ""; (el.querySelector("[data-dock-face]") as HTMLElement).style.transform = ""; });
      const z = usePrefs.getState().zoom / 100;
      centers = tiles.map((el) => { const r = el.getBoundingClientRect(); return (r.left + r.width / 2) / z; });
      cur = tiles.map(() => 1);
    };
    const frame = () => {
      let moving = false;
      const target = centers.map((c) => {
        if (pointer === null || reduce()) return 1;
        const d = Math.abs(pointer - c);
        return d < RADIUS ? 1 + (MAXS - 1) * ((Math.cos((d / RADIUS) * Math.PI) + 1) / 2) : 1;
      });
      cur = cur.map((v, i) => {
        const n = v + (target[i] - v) * 0.24;
        if (Math.abs(n - target[i]) > 0.001) moving = true;
        return Math.abs(n - target[i]) < 0.001 ? target[i] : n;
      });
      const grow = cur.map((s) => (s - 1) * TILE);
      // Sort by screen x so RTL works the same.
      const idx = centers.map((_, i) => i).sort((a, b) => centers[a] - centers[b]);
      idx.forEach((i, k) => {
        let shift = 0;
        for (let m = 0; m < idx.length; m++) {
          if (m === k) continue;
          const g = grow[idx[m]] / 2;
          shift += m < k ? g : -g;
        }
        shift *= 1.3;
        tiles[i].style.transform = `translateX(${shift.toFixed(2)}px)`;
        (tiles[i].querySelector("[data-dock-face]") as HTMLElement).style.transform = `scale(${cur[i].toFixed(4)})`;
      });
      raf = moving ? requestAnimationFrame(frame) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const z = () => usePrefs.getState().zoom / 100;
    const onMove = (e: PointerEvent) => { pointer = e.clientX / z(); kick(); };
    const onLeave = () => { pointer = null; kick(); };
    measure();
    row.addEventListener("pointermove", onMove);
    row.addEventListener("pointerleave", onLeave);
    const ro = new ResizeObserver(() => { if (pointer === null && !raf) measure(); });
    ro.observe(row);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(raf);
      row.removeEventListener("pointermove", onMove);
      row.removeEventListener("pointerleave", onLeave);
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [order, mini, !!pinned, arrange]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={ref}
      className="chrome no-print pointer-events-auto flex select-none items-end gap-2 rounded-[22px] border border-white/10 bg-sidebar px-3 pt-2 text-sidebar-fg shadow-2xl"
      style={{ viewTransitionName: auto ? undefined : "nav-bottom" }}
    >
      <div className="flex shrink-0 flex-col justify-center self-center pe-2 ps-1">
        <span className="font-display text-[15px] font-bold leading-tight text-sidebar-strong">UniArchive</span>
        <span className="tabular text-[9.5px] text-sidebar-muted" dir="ltr">v{APP_VERSION}</span>
      </div>
      <div ref={rowRef} className="flex items-end gap-2 px-5 py-2">
        {groups.map((g, gi) => (
          <div key={g.id} className="flex items-end gap-2">
            {gi > 0 && <span className="mb-6 h-8 w-px self-end bg-white/10" />}
            {g.items.map((it) => (
              <NavItem key={it.id} {...it} variant="dock" mini={mini} group={g.id} active={active === it.id} />
            ))}
          </div>
        ))}
        {pinned && (
          <>
            <span className="mb-6 h-8 w-px self-end bg-white/10" />
            <NavItem {...pinned} label={truncate(pinned.label, 14)} variant="dock" mini={mini} active={active === "pinned"} />
          </>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-center gap-1 self-center pb-2">
        {arrange ? (
          <button type="button" onClick={() => setOverlay({ arrange: false })} className="u-pop u-press rounded-md bg-accent px-3 py-1.5 text-[12px] font-semibold text-accent-fg">
            {t("nav.done")}
          </button>
        ) : (
          <div className="flex gap-1">
            <UpdateButton />
            <ToolButton title={`${t("common.search")} (Ctrl K)`} onClick={() => setOverlay({ palette: true })}>
              <Search />
            </ToolButton>
            <ToolButton title={resolvedTheme() === "dark" ? t("nav.themeLight") : t("nav.themeDark")} onClick={toggleTheme}>
              <ThemeIcon />
            </ToolButton>
          </div>
        )}
      </div>
      <ArrangeHint />
    </div>
  );
}

/* ───────────── Slim title bar (32 px) ───────────── */
export function TitleBar() {
  return (
    <div data-tauri-drag-region className="chrome no-print flex h-8 shrink-0 select-none items-center gap-2 bg-sidebar pe-3 text-sidebar-fg">
      <WindowButtons height={32} />
      <img src="/app-mark.svg" alt="" className="size-4" draggable={false} />
      <span data-tauri-drag-region className="font-display text-[12.5px] font-bold text-sidebar-strong">UniArchive</span>
      <span data-tauri-drag-region className="tabular text-[11px] text-sidebar-muted" dir="ltr">v{APP_VERSION}</span>
      <span data-tauri-drag-region className="h-full flex-1" />
    </div>
  );
}

export const allNavGroups = NAV_GROUPS;
export type { TKey };
