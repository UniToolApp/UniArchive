import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, FilePlus2, FileText, Keyboard, Moon, Search, Sparkles, Maximize2 } from "lucide-react";
import { cn, normalize } from "../../lib/cn";
import { matchesFields, searchKey, snippet } from "../../lib/ocr";
import { fmtDate, useT } from "../../lib/i18n";
import { NAV_GROUPS, resolvedTheme, usePrefs } from "../../lib/prefs";
import { navigate, useRouter } from "../../lib/router";
import { useData } from "../../lib/store";
import { useOverlay } from "../../lib/ui";
import { createDemo } from "../../lib/demo";
import { Dialog } from "../ui/dialog";
import { PAGE_ICON, PAGE_LABEL } from "./nav-model";

interface Row { key: string; group: "pages" | "docs" | "actions"; label: string; hint?: string; icon: React.ReactNode; run: () => void }

export function CommandPalette() {
  const open = useOverlay((s) => s.palette);
  const set = useOverlay((s) => s.set);
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const docs = useData((s) => s.docs);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) { setQ(""); setActive(0); } }, [open]);
  const close = () => set({ palette: false });
  const Arrow = lang === "ar" ? ArrowLeft : ArrowRight;

  const rows = useMemo<Row[]>(() => {
    const n = normalize(q);
    const match = (s: string) => !n || normalize(s).includes(n);
    const pages: Row[] = NAV_GROUPS.flatMap((g) => g.pages).map((p) => {
      const I = PAGE_ICON[p];
      return { key: `p:${p}`, group: "pages" as const, label: t(PAGE_LABEL(p)), icon: <I />, run: () => navigate({ page: p }) };
    }).filter((r) => match(r.label));
    const actions: Row[] = [
      { key: "a:new", group: "actions" as const, label: t("page.newDoc"), hint: "Ctrl N", icon: <FilePlus2 />, run: () => navigate({ page: "newDoc" }) },
      { key: "a:theme", group: "actions" as const, label: resolvedTheme() === "dark" ? t("nav.themeLight") : t("nav.themeDark"), icon: <Moon />, run: () => usePrefs.getState().set("theme", resolvedTheme() === "dark" ? "light" : "dark") },
      { key: "a:focus", group: "actions" as const, label: t("sc.focus"), hint: "F11", icon: <Maximize2 />, run: () => useRouter.getState().setFocus(true) },
      { key: "a:keys", group: "actions" as const, label: t("sc.title"), hint: "?", icon: <Keyboard />, run: () => set({ shortcuts: true }) },
      { key: "a:demo", group: "actions" as const, label: t("dash.tryExample"), icon: <Sparkles />, run: () => createDemo() },
    ].filter((r) => match(r.label));
    const docRows: Row[] = (n
      ? docs.filter((d) => !d.deletedAt && searchKey(d, normalize).includes(n))
      : [...docs].filter((d) => !d.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)
    )
      .slice(0, 8)
      .map((d) => ({
        key: `d:${d.id}`,
        group: "docs" as const,
        label: d.subject || t("doc.untitled"),
        hint: (() => { const h = n && !matchesFields(d, n, normalize) ? snippet(d, n, normalize, 40) : null; return h ? `${h.before}${h.match}${h.after}` : `${d.number} · ${fmtDate(d.date, lang)}`; })(),
        icon: <FileText />,
        run: () => navigate({ page: "doc", id: d.id }),
      }));
    return [...pages, ...docRows, ...actions];
  }, [q, docs, t, lang, set]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const runRow = (r: Row) => { close(); r.run(); };
  let lastGroup = "";

  return (
    <Dialog open={open} onClose={close} title={<span className="flex items-center gap-2"><Search className="size-4 text-muted" />{t("common.search")}</span>} className="self-start mt-[12vh]">
      <input
        autoFocus
        value={q}
        onChange={(e) => { setQ(e.target.value); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(rows.length - 1, a + 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
          if (e.key === "Enter" && rows[active]) { e.preventDefault(); runRow(rows[active]); }
        }}
        placeholder={t("palette.placeholder")}
        className="mb-3 h-11 w-full rounded-lg border border-border-strong/80 bg-surface px-3.5 text-[14.5px] outline-none focus:border-accent focus:ring-2 focus:ring-ring/40"
      />
      <div ref={listRef} className="-mx-2 max-h-[50vh] overflow-y-auto">
        {rows.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-muted">{t("common.noResults")}</div>}
        {rows.map((r, i) => {
          const head = r.group !== lastGroup ? t(`palette.${r.group}` as const) : null;
          lastGroup = r.group;
          return (
            <div key={r.key}>
              {head && <div className="px-3 pt-2 pb-1 text-[11px] font-semibold tracking-wide text-muted">{head}</div>}
              <button
                type="button"
                data-i={i}
                onPointerMove={() => setActive(i)}
                onClick={() => runRow(r)}
                className={cn("flex w-full items-center gap-3 rounded-md px-3 py-2 text-start text-[13.5px] [&_svg]:size-4", i === active ? "bg-accent-soft text-accent-strong" : "text-fg")}
              >
                <span className={cn("shrink-0", i !== active && "text-muted")}>{r.icon}</span>
                <span className="min-w-0 flex-1 truncate" dir="auto">{r.label}</span>
                {r.hint && <span className="tabular shrink-0 text-[11.5px] text-muted" dir="auto">{r.hint}</span>}
                {i === active && <Arrow className="shrink-0" />}
              </button>
            </div>
          );
        })}
      </div>
      <div className="mt-3 border-t border-border pt-2 text-center text-[11.5px] text-muted">{t("palette.hint")}</div>
    </Dialog>
  );
}

export function ShortcutsPanel() {
  const open = useOverlay((s) => s.shortcuts);
  const set = useOverlay((s) => s.set);
  const t = useT();
  const groups: { title: string; rows: [string[], string][] }[] = [
    { title: t("sc.general"), rows: [[["Ctrl", "K"], t("sc.search")], [["?"], t("sc.panel")], [["F11"], t("sc.focus")], [["Esc"], t("sc.close")], [["Ctrl", "+"], t("sc.zoom")], [["Ctrl", "0"], t("common.reset")]] },
    { title: t("sc.nav"), rows: [[["Alt", "←"], t("sc.back")], [["Enter"], t("sc.next")], [["↑", "↓"], t("sc.rows")], [["Enter"], t("sc.openRow")]] },
    { title: t("sc.editing"), rows: [[["Ctrl", "N"], t("sc.newDoc")], [["Ctrl", "S"], t("sc.save")], [["Ctrl", "Z"], t("sc.undo")], [["Ctrl", "Y"], t("common.redo")], [["S"], t("sc.star")]] },
    { title: "✋", rows: [[["⇆"], t("sc.swipe")], [["⏱"], t("sc.longPress")], [["🖱"], t("sc.rightClick")]] },
  ];
  return (
    <Dialog open={open} onClose={() => set({ shortcuts: false })} title={t("sc.title")} wide>
      <div className="grid gap-6 sm:grid-cols-2">
        {groups.map((g) => (
          <div key={g.title}>
            <h4 className="mb-2 text-[12px] font-semibold tracking-wide text-muted">{g.title}</h4>
            <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
              {g.rows.map(([keys, label], i) => (
                <div key={i} className="flex items-center justify-between gap-3 px-3 py-2 text-[13px]">
                  <span>{label}</span>
                  <span className="flex gap-1" dir="ltr">{keys.map((k) => <kbd key={k}>{k}</kbd>)}</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
