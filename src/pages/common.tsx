import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown, ArrowUp, Columns3, Copy, ExternalLink, FileText, Lock, Paperclip, RotateCcw, Star, Trash2, Upload, CheckCircle2, ScanText,
} from "lucide-react";
import { cn, daysBetween, normalize, todayISO } from "../lib/cn";
import { matchesFields, snippet } from "../lib/ocr";
import { fmtDate, useT, type TKey } from "../lib/i18n";
import { usePrefs } from "../lib/prefs";
import { navigate } from "../lib/router";
import { useData, newDoc } from "../lib/store";
import type { ArchiveDoc, DocStatus } from "../lib/types";
import { openMenu, toast, type MenuEntry } from "../lib/ui";
import { exportRegister } from "../lib/io";
import { Badge, Dot } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Checkbox } from "../components/ui/toggles";
import { Popover } from "../components/ui/popover";

export const statusTone: Record<DocStatus, "warning" | "accent" | "success" | "neutral"> = {
  open: "warning",
  inProgress: "accent",
  done: "success",
  archived: "neutral",
};

export function StatusBadge({ s }: { s: DocStatus }) {
  const t = useT();
  return <Badge tone={statusTone[s]}>{t(`status.${s}`)}</Badge>;
}

export function DueLabel({ due, status }: { due: string | null; status: DocStatus }) {
  const t = useT();
  if (!due || status === "done" || status === "archived") return <span className="text-muted/60">—</span>;
  const n = daysBetween(todayISO(), due);
  if (n < 0) return <Badge tone="danger">{t("doc.overdueBy", { n: -n })}</Badge>;
  if (n === 0) return <Badge tone="warning">{t("doc.dueToday")}</Badge>;
  return <span className="tabular text-[12.5px] text-muted">{t("doc.dueIn", { n })}</span>;
}

/* ───────────── Document table ───────────── */
export type ColId = "star" | "number" | "date" | "kind" | "subject" | "party" | "department" | "category" | "status" | "due" | "files" | "deleted";
const COL_LABEL: Record<ColId, TKey> = {
  star: "common.star", number: "doc.number", date: "doc.date", kind: "doc.kind", subject: "doc.subject", party: "doc.party",
  department: "doc.department", category: "doc.category", status: "doc.status", due: "doc.dueDate", files: "doc.attachments", deleted: "trash.deletedAt",
};
const DEFAULT_COLS: ColId[] = ["star", "number", "date", "kind", "subject", "party", "department", "status", "due", "files"];

export function useColumns(tableId: string, defaults: ColId[] = DEFAULT_COLS) {
  const saved = usePrefs((s) => s.columns[tableId]) as ColId[] | undefined;
  const set = usePrefs((s) => s.set);
  const cols = saved?.length ? saved : defaults;
  return [cols, (c: ColId[]) => set("columns", { ...usePrefs.getState().columns, [tableId]: c })] as const;
}

function ColumnsButton({ cols, setCols, all }: { cols: ColId[]; setCols: (c: ColId[]) => void; all: ColId[] }) {
  const t = useT();
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const ordered = [...cols, ...all.filter((c) => !cols.includes(c))];
  const move = (c: ColId, d: -1 | 1) => {
    const i = cols.indexOf(c);
    const j = i + d;
    if (i < 0 || j < 0 || j >= cols.length) return;
    const n = [...cols];
    [n[i], n[j]] = [n[j], n[i]];
    setCols(n);
  };
  return (
    <>
      <Button ref={btn} variant="ghost" size="sm" onClick={() => setOpen((o) => !o)} title={t("common.columns")}>
        <Columns3 />
        {t("common.columns")}
      </Button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={260} className="p-2">
        {ordered.map((c) => {
          const on = cols.includes(c);
          return (
            <div key={c} className="flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-surface-2">
              <Checkbox
                checked={on}
                onChange={(v) => setCols(v ? [...cols, c] : cols.filter((x) => x !== c))}
                label={<span className="text-[13px]">{t(COL_LABEL[c])}</span>}
                className="flex-1"
                disabled={c === "subject"}
              />
              {on && (
                <>
                  <button type="button" aria-label={t("common.moveUp")} onClick={() => move(c, -1)} className="grid size-6 place-items-center rounded text-muted hover:bg-surface hover:text-fg"><ArrowUp className="size-3.5" /></button>
                  <button type="button" aria-label={t("common.moveDown")} onClick={() => move(c, 1)} className="grid size-6 place-items-center rounded text-muted hover:bg-surface hover:text-fg"><ArrowDown className="size-3.5" /></button>
                </>
              )}
            </div>
          );
        })}
      </Popover>
    </>
  );
}

export function DocTable({
  docs, tableId, trash, defaults, toolbar, query,
}: { docs: ArchiveDoc[]; tableId: string; trash?: boolean; defaults?: ColId[]; toolbar?: ReactNode; query?: string }) {
  const qn = query ? normalize(query).replace(/\s+/g, " ") : "";
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const { departments, categories, saveDoc, trash: trashDocs, restore } = useData();
  const allCols: ColId[] = trash ? ["number", "date", "kind", "subject", "party", "department", "category", "status", "deleted", "files"] : ["star", "number", "date", "kind", "subject", "party", "department", "category", "status", "due", "files"];
  const [cols, setCols] = useColumns(tableId, defaults ?? (trash ? ["number", "date", "kind", "subject", "party", "deleted"] : DEFAULT_COLS));
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [cursor, setCursor] = useState(-1);
  const [limit, setLimit] = useState(100);
  const body = useRef<HTMLTableSectionElement>(null);
  const dep = useMemo(() => new Map(departments.map((d) => [d.id, d])), [departments]);
  const cat = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  useEffect(() => { setSel((s) => new Set([...s].filter((id) => docs.some((d) => d.id === id)))); }, [docs]);
  useEffect(() => { setLimit(100); setCursor(-1); }, [docs.length]);

  const shown = docs.slice(0, limit);
  const allSel = shown.length > 0 && shown.every((d) => sel.has(d.id));
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const doTrash = async (ids: string[]) => {
    await trashDocs(ids);
    setSel(new Set());
    toast.success(ids.length === 1 ? t("doc.trashed_toast") : t("doc.trashedMany_toast", { n: ids.length }), { label: t("common.undo"), run: () => restore(ids) });
  };
  const doRestore = async (ids: string[]) => {
    await restore(ids);
    setSel(new Set());
    toast.success(t("trash.restored", { n: ids.length }), { label: t("common.undo"), run: () => trashDocs(ids) });
  };
  const duplicate = async (d: ArchiveDoc) => {
    const copy = newDoc(d.kind, { ...d, id: newDoc().id, number: "", attachments: [], refs: [d.id], history: [], starred: false, createdAt: Date.now() });
    await saveDoc(copy, "created");
    navigate({ page: "doc", id: copy.id });
  };

  const rowMenu = (e: React.MouseEvent, d: ArchiveDoc) => {
    const items: MenuEntry[] = trash
      ? [
          { label: t("common.restore"), icon: <RotateCcw />, run: () => doRestore([d.id]) },
        ]
      : [
          { label: t("common.open"), icon: <ExternalLink />, shortcut: "Enter", run: () => navigate({ page: "doc", id: d.id }) },
          { label: d.starred ? t("common.unstar") : t("common.star"), icon: <Star />, shortcut: "S", run: () => saveDoc({ ...d, starred: !d.starred }) },
          ...(d.status !== "done" ? [{ label: t("doc.markDone"), icon: <CheckCircle2 />, run: () => saveDoc({ ...d, status: "done" }, "status") }] : []),
          { label: t("common.duplicate"), icon: <Copy />, run: () => duplicate(d) },
          "sep",
          { label: t("common.delete"), icon: <Trash2 />, danger: true, shortcut: "Del", run: () => doTrash(sel.has(d.id) && sel.size > 1 ? [...sel] : [d.id]) },
        ];
    openMenu(e, items);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === "INPUT") return;
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(shown.length - 1, c + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(0, c - 1)); }
    else if (e.key === "Enter" && shown[cursor]) { e.preventDefault(); if (!trash) navigate({ page: "doc", id: shown[cursor].id }); }
    else if (e.key === " " && shown[cursor]) { e.preventDefault(); toggle(shown[cursor].id); }
    else if (e.key.toLowerCase() === "s" && shown[cursor] && !trash && !e.ctrlKey) { const d = shown[cursor]; saveDoc({ ...d, starred: !d.starred }); }
    else if (e.key === "Delete" && (sel.size || shown[cursor])) { e.preventDefault(); const ids = sel.size ? [...sel] : [shown[cursor].id]; if (trash) return; doTrash(ids); }
  };
  useEffect(() => { body.current?.querySelector<HTMLElement>(`[data-row="${cursor}"]`)?.scrollIntoView({ block: "nearest" }); }, [cursor]);

  const cell = (c: ColId, d: ArchiveDoc): ReactNode => {
    switch (c) {
      case "star":
        return (
          <button type="button" aria-label={d.starred ? t("common.unstar") : t("common.star")} onClick={(e) => { e.stopPropagation(); saveDoc({ ...d, starred: !d.starred }); }} className="grid size-6 place-items-center rounded hover:bg-surface-2">
            <Star className={cn("size-4 transition-colors", d.starred ? "u-pop fill-warning text-warning" : "text-muted/50")} />
          </button>
        );
      case "number": return <span className="tabular font-medium" dir="auto">{d.number || "—"}</span>;
      case "date": return <span className="tabular whitespace-nowrap text-muted">{fmtDate(d.date, lang)}</span>;
      case "kind": return <span className="whitespace-nowrap text-muted">{t(`kind.${d.kind}`)}</span>;
      case "subject":
        return (
          <span className="flex min-w-0 items-center gap-2">
            {d.secrecy !== "normal" && <span title={t(`secrecy.${d.secrecy}`)}><Lock className="size-3.5 shrink-0 text-danger" /></span>}
            {d.priority !== "normal" && <Badge tone="danger">{t(`priority.${d.priority}`)}</Badge>}
            <span className="min-w-0">
              <span className="block truncate font-medium" dir="auto">{d.subject || <span className="text-muted">{t("doc.untitled")}</span>}</span>
              {qn && !matchesFields(d, qn, normalize) && (() => {
                const h = snippet(d, qn, normalize);
                return h ? (
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11.5px] text-muted" title={t("ocr.foundIn", { name: h.att.name })}>
                    <ScanText className="size-3 shrink-0 text-accent" />
                    <span className="truncate" dir="auto">{h.before}<mark className="rounded-sm bg-accent-soft px-0.5 text-accent-strong">{h.match}</mark>{h.after}</span>
                  </span>
                ) : null;
              })()}
            </span>
          </span>
        );
      case "party": return <span className="block max-w-56 truncate text-muted" dir="auto">{d.party || "—"}</span>;
      case "department": {
        const x = d.departmentId ? dep.get(d.departmentId) : undefined;
        return x ? <span className="flex items-center gap-1.5 whitespace-nowrap"><Dot color={x.color} />{x.name}</span> : <span className="text-muted/60">—</span>;
      }
      case "category": {
        const x = d.categoryId ? cat.get(d.categoryId) : undefined;
        return x ? <span className="whitespace-nowrap text-muted"><span className="tabular me-1 text-[11px]">{x.code}</span>{x.name}</span> : <span className="text-muted/60">—</span>;
      }
      case "status": return <StatusBadge s={d.status} />;
      case "due": return <DueLabel due={d.dueDate} status={d.status} />;
      case "files": return d.attachments.length ? <span className="tabular inline-flex items-center gap-1 text-muted"><Paperclip className="size-3.5" />{d.attachments.length}</span> : <span className="text-muted/50">—</span>;
      case "deleted": return <span className="tabular whitespace-nowrap text-muted">{d.deletedAt ? fmtDate(d.deletedAt, lang) : ""}</span>;
    }
  };

  return (
    <div className="relative">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <span className="tabular text-[12.5px] text-muted">{t("list.count", { n: docs.length })}</span>
        <div className="flex items-center gap-1">
          {toolbar}
          <ColumnsButton cols={cols} setCols={setCols} all={allCols} />
        </div>
      </div>
      <div className="overflow-x-auto" tabIndex={0} onKeyDown={onKey} aria-label={t("page.documents")} style={{ outline: "none" }}>
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-border bg-surface-2/60 text-start text-[12px] text-muted">
              <th className="w-10 px-3 py-2.5 text-start">
                <Checkbox checked={allSel} indeterminate={!allSel && shown.some((d) => sel.has(d.id))} onChange={(v) => setSel(v ? new Set(shown.map((d) => d.id)) : new Set())} aria-label={t("common.all")} />
              </th>
              {cols.map((c) => (
                <th key={c} className={cn("px-3 py-2.5 text-start font-medium whitespace-nowrap", c === "star" && "w-8 px-1")}>
                  {c === "star" ? <Star className="size-3.5" /> : t(COL_LABEL[c])}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body} className="u-stagger">
            {shown.map((d, i) => (
              <tr
                key={d.id}
                data-row={i}
                onClick={() => (trash ? toggle(d.id) : navigate({ page: "doc", id: d.id }))}
                onContextMenu={(e) => rowMenu(e, d)}
                onMouseDown={() => setCursor(i)}
                className={cn(
                  "cursor-pointer border-b border-border transition-colors duration-100 last:border-b-0 hover:bg-surface-2",
                  sel.has(d.id) && "bg-accent-soft/60 hover:bg-accent-soft",
                  cursor === i && "shadow-[inset_3px_0_0_var(--accent)] rtl:shadow-[inset_-3px_0_0_var(--accent)]",
                )}
              >
                <td className="row-y px-3" onClick={(e) => e.stopPropagation()}>
                  <Checkbox checked={sel.has(d.id)} onChange={() => toggle(d.id)} aria-label={d.subject} />
                </td>
                {cols.map((c) => (
                  <td key={c} className={cn("row-y px-3", c === "subject" && "max-w-[28rem]", c === "star" && "px-1")}>{cell(c, d)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {docs.length > limit && (
        <div className="border-t border-border p-3 text-center">
          <Button variant="ghost" size="sm" onClick={() => setLimit((l) => l + 200)}>
            {t("common.items", { n: docs.length - limit })} …
          </Button>
        </div>
      )}
      {sel.size > 0 && (
        <div className="u-rise no-print fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-border bg-surface p-1.5 ps-4 shadow-2xl">
          <span className="tabular me-2 text-[13px] font-semibold">{t("common.selected", { n: sel.size })}</span>
          <span className="mx-1 h-5 w-px bg-border" />
          {trash ? (
            <Button size="sm" variant="ghost" onClick={() => doRestore([...sel])}><RotateCcw />{t("common.restore")}</Button>
          ) : (
            <>
              <Button size="sm" variant="ghost" onClick={() => exportRegister(docs.filter((d) => sel.has(d.id)), lang)}><Upload />{t("common.export")}</Button>
              <Button size="sm" variant="ghost" onClick={async () => { for (const d of docs.filter((x) => sel.has(x.id))) await saveDoc({ ...d, status: "done" }, "status"); setSel(new Set()); }}><CheckCircle2 />{t("doc.markDone")}</Button>
              <Button size="sm" variant="danger" className="border-transparent" onClick={() => doTrash([...sel])}><Trash2 />{t("common.delete")}</Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>{t("common.cancel")}</Button>
        </div>
      )}
    </div>
  );
}

/* ───────────── Full-page file drop overlay ───────────── */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true) {
  const [over, setOver] = useState(false);
  const depth = useRef(0);
  const cb = useRef(onFiles);
  cb.current = onFiles;
  useEffect(() => {
    if (!enabled) return;
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (!hasFiles(e)) return; e.preventDefault(); depth.current++; setOver(true); };
    const leave = (e: DragEvent) => { if (!hasFiles(e)) return; depth.current = Math.max(0, depth.current - 1); if (!depth.current) setOver(false); };
    const overH = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth.current = 0;
      setOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) cb.current(files);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", overH);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", overH);
      window.removeEventListener("drop", drop);
    };
  }, [enabled]);
  return over;
}

export function DropOverlay({ show, title, body }: { show: boolean; title: string; body?: string }) {
  if (!show) return null;
  return (
    <div className="no-print pointer-events-none fixed inset-0 z-[945] grid place-items-center bg-accent/10 p-6 backdrop-blur-[2px]" style={{ animation: "u-fade 150ms var(--ease-out) both" }}>
      <div className="u-pop flex h-full max-h-[460px] w-full max-w-[720px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed border-accent bg-surface/90 text-center">
        <span className="u-float grid size-16 place-items-center rounded-2xl bg-accent-soft text-accent"><Upload className="size-7" /></span>
        <h3 className="font-display text-[18px] font-bold">{title}</h3>
        {body && <p className="text-[13.5px] text-muted">{body}</p>}
      </div>
    </div>
  );
}

export function DocIcon({ type, className }: { type: string; className?: string }) {
  return <FileText className={cn(type.startsWith("image/") ? "text-accent" : type === "application/pdf" ? "text-danger" : "text-muted", className)} />;
}
