import { useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2, Download, Eye, FileX2, History, Link2, Lock, MapPin, MoreHorizontal, Paperclip, Plus, RotateCcw, Save, Star, Trash2, X,
  Printer,
} from "lucide-react";
import { cn, formatBytes, normalize } from "../lib/cn";
import { fmtDate, useT } from "../lib/i18n";
import * as db from "../lib/db";
import { pickFiles, saveExport } from "../lib/native";
import { usePrefs } from "../lib/prefs";
import { navigate, useRouter } from "../lib/router";
import { needsFollowup, newDoc, nextNumber, undo, useData } from "../lib/store";
import { DOC_KINDS, PRIORITIES, SECRECY, STATUSES, type ArchiveDoc, type DocKind } from "../lib/types";
import { openMenu, toast } from "../lib/ui";
import { Button } from "../components/ui/button";
import { Card, CardBody, CardHeader, Page } from "../components/ui/card";
import { Field, Input, Textarea } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { DatePicker } from "../components/ui/datepicker";
import { Combobox, TagInput } from "../components/ui/combobox";
import { Segmented } from "../components/ui/toggles";
import { Dialog } from "../components/ui/dialog";
import { EmptyState } from "../components/ui/empty";
import { Badge, Dot } from "../components/ui/badge";
import { Popover } from "../components/ui/popover";
import { PdfViewer } from "../components/ui/pdf-viewer";
import { PrintDialog } from "../components/print-dialog";
import { DocIcon, DropOverlay, StatusBadge, useFileDrop } from "./common";

/* ───────────── Open-document tabs (gliding underline, middle-click closes, drag to reorder) ───────────── */
function DocTabs({ current }: { current: string | null }) {
  const t = useT();
  const { tabs, closeTab, moveTab, go } = useRouter();
  const docs = useData((s) => s.docs);
  const ref = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ x: number; w: number } | null>(null);
  const [glide, setGlide] = useState(false);
  const dragFrom = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-tab="${current}"]`);
    setLine(el ? { x: el.offsetLeft, w: el.offsetWidth } : null);
    const tm = window.setTimeout(() => setGlide(true), 50);
    return () => window.clearTimeout(tm);
  }, [current, tabs, docs]);

  const open = tabs.map((id) => docs.find((d) => d.id === id)).filter((d): d is ArchiveDoc => !!d && !d.deletedAt);
  if (open.length < 2) return null;
  return (
    <div ref={ref} role="tablist" aria-label={t("doc.openTabs")} className="no-scrollbar relative -mt-2 mb-5 flex overflow-x-auto border-b border-border">
      {open.map((d, i) => (
        <div
          key={d.id}
          data-tab={d.id}
          role="tab"
          aria-selected={d.id === current}
          draggable
          onDragStart={() => (dragFrom.current = i)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => { if (dragFrom.current !== null && dragFrom.current !== i) moveTab(dragFrom.current, i); dragFrom.current = null; }}
          onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(d.id); } }}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onClick={() => go({ page: "doc", id: d.id })}
          title={t("doc.closeTab")}
          className={cn("group flex max-w-56 shrink-0 cursor-pointer items-center gap-2 px-3 py-2.5 text-[13px] transition-colors", d.id === current ? "font-semibold text-fg" : "text-muted hover:text-fg")}
        >
          <span className="truncate" dir="auto">{d.subject || d.number || t("doc.untitled")}</span>
          <button type="button" aria-label={t("common.close")} onClick={(e) => { e.stopPropagation(); closeTab(d.id); }} className="grid size-5 place-items-center rounded opacity-0 hover:bg-surface-2 group-hover:opacity-100">
            <X className="size-3" />
          </button>
        </div>
      ))}
      {line && <span className="absolute bottom-0 h-[2px] rounded-full bg-accent" style={{ left: line.x, width: line.w, transition: glide ? "left 300ms var(--ease-out), width 300ms var(--ease-out)" : "none" }} />}
    </div>
  );
}

/* ───────────── Attachment preview ───────────── */
function Preview({ att, onClose }: { att: { id: string; name: string; type: string } | null; onClose: () => void }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [page, setPage] = useState(1);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!att) return;
    let u: string | null = null;
    setPage(1);
    db.files.get(att.id).then((b) => { if (b) { const typed = b.type ? b : new Blob([b], { type: att.type }); setBlob(typed); u = URL.createObjectURL(typed); setUrl(u); } });
    return () => { if (u) URL.revokeObjectURL(u); setUrl(null); setBlob(null); };
  }, [att]);
  const save = async () => { if (!att) return; const b = await db.files.get(att.id); if (b) await saveExport(att.name, b); };
  const isImage = !!att && att.type.startsWith("image/") && att.type !== "image/tiff";
  const isPdf = att?.type === "application/pdf";
  const canPrint = !!blob && (isImage || isPdf);
  // Ctrl+P prints the open attachment with our dialog (never the browser's).
  useEffect(() => {
    if (!att) return;
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "p") { e.preventDefault(); e.stopPropagation(); if (canPrint) setPrinting(true); }
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [att, canPrint]);
  return (
    <>
      <Dialog
        open={!!att}
        onClose={onClose}
        wide
        className="w-[min(96vw,1000px)]"
        title={<span dir="auto">{att?.name}</span>}
        footer={<>
          <Button onClick={save}><Download />{t("doc.saveCopy")}</Button>
          {canPrint && <Button onClick={() => setPrinting(true)} title={`${t("common.print")} (Ctrl P)`}><Printer />{t("common.print")}</Button>}
          <Button variant="primary" onClick={onClose}>{t("common.close")}</Button>
        </>}
      >
        <div className="grid min-h-[60vh] place-items-center rounded-lg bg-canvas p-3">
          {!url ? (
            <div className="u-skel h-[60vh] w-full" />
          ) : isImage ? (
            <img src={url} alt={att?.name} className="u-pop max-h-[70vh] rounded shadow-xl" />
          ) : isPdf && blob ? (
            <PdfViewer blob={blob} onPage={setPage} />
          ) : (
            <EmptyState art={<FileX2 className="size-14 text-muted" />} title={att?.name ?? ""} body={t("print.unsupported")} action={<Button onClick={save}><Download />{t("doc.saveCopy")}</Button>} />
          )}
        </div>
      </Dialog>
      <PrintDialog open={printing && canPrint} onClose={() => setPrinting(false)} blob={blob} kind={isPdf ? "pdf" : "image"} name={att?.name ?? ""} currentPage={page} />
    </>
  );
}

/* ───────────── Link documents ───────────── */
function RefPicker({ doc, onAdd }: { doc: ArchiveDoc; onAdd: (id: string) => void }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const docs = useData((s) => s.docs);
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const n = normalize(q);
    return docs.filter((d) => !d.deletedAt && d.id !== doc.id && !doc.refs.includes(d.id) && (!n || normalize(`${d.number} ${d.subject} ${d.party}`).includes(n))).slice(0, 8);
  }, [docs, q, doc]);
  return (
    <>
      <Button ref={btn} size="sm" variant="ghost" onClick={() => { setQ(""); setOpen((o) => !o); }}><Plus />{t("doc.addRef")}</Button>
      <Popover anchor={btn} open={open} onClose={() => setOpen(false)} width={340} className="p-2">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("doc.searchRefs")} className="mb-1 h-8 w-full rounded-md bg-surface-2 px-2.5 text-[13px] outline-none" />
        <div className="max-h-64 overflow-y-auto">
          {list.length === 0 && <div className="px-2 py-3 text-center text-[12.5px] text-muted">{t("common.noResults")}</div>}
          {list.map((d) => (
            <button key={d.id} type="button" onClick={() => { onAdd(d.id); setOpen(false); }} className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-start hover:bg-surface-2">
              <span className="w-full truncate text-[13px] font-medium" dir="auto">{d.subject || t("doc.untitled")}</span>
              <span className="tabular text-[11.5px] text-muted">{d.number} · {fmtDate(d.date, lang)}</span>
            </button>
          ))}
        </div>
      </Popover>
    </>
  );
}

/* ───────────── The page ───────────── */
export function DocPage({ id, kind }: { id?: string; kind?: string }) {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { docs, departments, categories, profile, saveDoc, trash, restore, attach, detach, ready } = useData();
  const stored = id ? docs.find((d) => d.id === id) : undefined;
  const isNew = !id;

  const makeNew = () => {
    const k = (DOC_KINDS.includes(kind as DocKind) ? kind : "incoming") as DocKind;
    const prefix = k === "incoming" ? profile.incomingPrefix : k === "outgoing" ? profile.outgoingPrefix : "";
    return newDoc(k, { number: k === "incoming" || k === "outgoing" ? nextNumber(docs, k, prefix) : "" });
  };
  const [draft, setDraft] = useState<ArchiveDoc | null>(() => stored ?? (isNew ? makeNew() : null));
  const [errors, setErrors] = useState<{ subject?: boolean }>({});
  const [preview, setPreview] = useState<ArchiveDoc["attachments"][number] | null>(null);

  // Reload when switching documents; follow outside changes (attachments, undo) when not dirty.
  const dirtyRef = useRef(false);
  useEffect(() => { setDraft(stored ?? (isNew ? makeNew() : null)); dirtyRef.current = false; setErrors({}); }, [id, kind]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (stored && !dirtyRef.current) setDraft(stored);
    else if (stored && draft) setDraft((d) => (d ? { ...d, attachments: stored.attachments, history: stored.history, starred: stored.starred } : d));
  }, [stored]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof ArchiveDoc>(k: K, v: ArchiveDoc[K]) => { dirtyRef.current = true; setDraft((d) => (d ? { ...d, [k]: v } : d)); };
  const dirty = dirtyRef.current;

  const save = async (silent = false): Promise<ArchiveDoc | null> => {
    if (!draft) return null;
    if (!draft.subject.trim()) {
      setErrors({ subject: true });
      if (!silent) toast.error(`${t("doc.subject")}: ${t("common.required")}`);
      return null;
    }
    const statusChanged = stored && stored.status !== draft.status;
    const saved = await saveDoc({ ...draft, subject: draft.subject.trim(), history: isNew ? [] : draft.history }, isNew ? "created" : statusChanged ? "status" : "edited");
    dirtyRef.current = false;
    setErrors({});
    if (isNew) {
      toast.success(t("doc.created_toast"), { label: t("common.undo"), run: () => trash([saved.id]) });
      navigate({ page: "doc", id: saved.id });
    } else if (!silent) toast.success(t("common.saved"));
    return saved;
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  // Save on leaving the page so nothing typed is lost.
  useEffect(() => () => { if (dirtyRef.current && !isNew) saveRef.current(true); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); saveRef.current(); return; }
      const el = e.target as HTMLElement;
      if (el.isContentEditable || /^(INPUT|TEXTAREA|BUTTON)$/.test(el.tagName) || document.querySelector("dialog[open]")) return;
      if (e.key === "Enter" && id) {
        // Next document that needs follow-up.
        const list = useData.getState().docs.filter(needsFollowup).sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));
        const i = list.findIndex((d) => d.id === id);
        const next = list[(i + 1) % Math.max(1, list.length)];
        if (next && next.id !== id) { e.preventDefault(); navigate({ page: "doc", id: next.id }); }
      }
      if (e.key.toLowerCase() === "s" && !e.ctrlKey && stored) saveDoc({ ...stored, starred: !stored.starred });
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [id, stored, saveDoc]);

  const addFiles = async (files: File[]) => {
    const big = files.filter((f) => f.size > 200 * 1024 * 1024);
    big.forEach((f) => toast.error(t("doc.fileTooBig", { name: f.name })));
    files = files.filter((f) => !big.includes(f));
    if (!files.length || !draft) return;
    let target = stored;
    if (!target) {
      // Save the new document first, using the first file name as subject if empty.
      const subj = draft.subject.trim() || files[0].name.replace(/\.[^.]+$/, "");
      target = await saveDoc({ ...draft, subject: subj }, "created");
      dirtyRef.current = false;
      navigate({ page: "doc", id: target.id });
    }
    await attach(target.id, files);
    toast.success(`${t("doc.attached")}: ${files.length}`);
  };
  const dragging = useFileDrop(addFiles, ready);

  if (!ready) return <Page><div className="u-skel h-96" /></Page>;
  if (!draft) {
    return (
      <Page>
        <EmptyState title={t("doc.notFound")} body={t("doc.notFoundBody")} action={<Button onClick={() => navigate({ page: "documents" })}>{t("page.documents")}</Button>} />
      </Page>
    );
  }

  const parties = [...new Set(docs.map((d) => d.party).filter(Boolean))];
  const allTags = [...new Set(docs.flatMap((d) => d.tags))];
  const catOptions = categories.filter((c) => !c.parentId).flatMap((r) => [
    { value: r.id, label: `${r.code} · ${r.name}` },
    ...categories.filter((c) => c.parentId === r.id).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, depth: 1 })),
  ]);
  const deleted = !!stored?.deletedAt;
  const refs = draft.refs.map((r) => docs.find((d) => d.id === r)).filter((d): d is ArchiveDoc => !!d);
  const backRefs = stored ? docs.filter((d) => !d.deletedAt && d.refs.includes(stored.id) && !draft.refs.includes(d.id)) : [];
  const partyLabel = draft.kind === "incoming" ? t("doc.partyFrom") : draft.kind === "outgoing" ? t("doc.partyTo") : t("doc.party");

  const moreMenu = (e: React.MouseEvent) =>
    openMenu(e, [
      { label: stored?.starred ? t("common.unstar") : t("common.star"), icon: <Star />, shortcut: "S", disabled: !stored, run: () => stored && saveDoc({ ...stored, starred: !stored.starred }) },
      { label: t("common.duplicate"), icon: <Plus />, disabled: !stored, run: async () => { const c = await saveDoc({ ...draft, id: newDoc().id, number: "", attachments: [], refs: [draft.id], history: [], createdAt: Date.now() }, "created"); navigate({ page: "doc", id: c.id }); } },
      "sep",
      { label: t("common.delete"), icon: <Trash2 />, danger: true, disabled: !stored || deleted, run: async () => { await trash([stored!.id]); toast.success(t("doc.trashed_toast"), { label: t("common.undo"), run: () => restore([stored!.id]) }); useRouter.getState().closeTab(stored!.id); } },
    ]);

  return (
    <Page dockPad={dock}>
      {stored && <DocTabs current={stored.id} />}
      {/* Header */}
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2">
            <Badge tone="accent">{t(`kind.${draft.kind}`)}</Badge>
            {stored && <StatusBadge s={stored.status} />}
            {draft.secrecy !== "normal" && <Badge tone="danger"><Lock />{t(`secrecy.${draft.secrecy}`)}</Badge>}
            {deleted && <Badge tone="danger"><Trash2 />{t("doc.trashed")}</Badge>}
            {dirty && !isNew && <Badge tone="warning">{t("doc.unsaved")}</Badge>}
          </div>
          <h1 className="font-display text-[22px] font-bold leading-snug" dir="auto">{draft.subject || (isNew ? t("page.newDoc") : t("doc.untitled"))}</h1>
          {draft.number && <p className="tabular mt-1 text-[13.5px] text-muted" dir="auto">{draft.number} · {fmtDate(draft.date, lang)}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {deleted ? (
            <Button variant="primary" onClick={() => restore([stored!.id])}><RotateCcw />{t("common.restore")}</Button>
          ) : (
            <>
              {stored && (
                <Button size="icon" variant="ghost" title={stored.starred ? t("common.unstar") : t("common.star")} aria-label={t("common.star")} onClick={() => saveDoc({ ...stored, starred: !stored.starred })}>
                  <Star className={cn(stored.starred && "u-pop fill-warning text-warning")} />
                </Button>
              )}
              {stored && (stored.status === "open" || stored.status === "inProgress") && (
                <Button variant="subtle" onClick={async () => { await saveDoc({ ...stored, status: "done" }, "status"); toast.success(t("status.done"), { label: t("common.undo"), run: () => saveDoc({ ...stored }, "status", { silentUndo: true }) }); }}>
                  <CheckCircle2 />{t("doc.markDone")}
                </Button>
              )}
              <Button size="icon" variant="ghost" aria-label="…" title="…" onClick={moreMenu}><MoreHorizontal /></Button>
              <Button variant="primary" onClick={() => save()} title="Ctrl S"><Save />{t("common.save")}</Button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="u-stagger flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader title={t("page.doc")} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label={t("doc.kind")} className="sm:col-span-2">
                <Segmented<DocKind>
                  value={draft.kind}
                  onChange={(k) => set("kind", k)}
                  options={DOC_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))}
                  className="flex w-full flex-wrap"
                  size="sm"
                />
              </Field>
              <Field label={t("doc.number")} htmlFor="f-num">
                <Input id="f-num" value={draft.number} onChange={(e) => set("number", e.target.value)} dir="auto" className="tabular" />
              </Field>
              <Field label={t("doc.date")}>
                <DatePicker value={draft.date} onChange={(v) => v && set("date", v)} />
              </Field>
              <Field label={t("doc.subject")} htmlFor="f-subj" className="sm:col-span-2" error={errors.subject ? t("common.required") : null}>
                <Input id="f-subj" autoFocus={isNew} value={draft.subject} aria-invalid={errors.subject || undefined} onChange={(e) => { set("subject", e.target.value); if (errors.subject) setErrors({}); }} dir="auto" />
              </Field>
              <Field label={partyLabel} htmlFor="f-party" className="sm:col-span-2">
                <Combobox id="f-party" value={draft.party} onChange={(v) => set("party", v)} suggestions={parties} />
              </Field>
              <Field label={t("doc.summary")} className="sm:col-span-2">
                <Textarea value={draft.summary} onChange={(e) => set("summary", e.target.value)} rows={4} dir="auto" />
              </Field>
              <Field label={t("doc.tags")} hint={t("doc.tagsHint")} className="sm:col-span-2">
                <TagInput value={draft.tags} onChange={(v) => set("tags", v)} suggestions={allTags} />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("doc.status")} />
            <CardBody className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Field label={t("doc.department")}>
                <Select value={draft.departmentId} onChange={(v) => set("departmentId", v)} clearable searchable options={departments.map((d) => ({ value: d.id, label: d.name, icon: <Dot color={d.color} /> }))} />
              </Field>
              <Field label={t("doc.category")}>
                <Select value={draft.categoryId} onChange={(v) => set("categoryId", v)} clearable searchable options={catOptions} />
              </Field>
              <Field label={t("doc.status")}>
                <Select value={draft.status} onChange={(v) => v && set("status", v)} options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))} />
              </Field>
              <Field label={t("doc.dueDate")}>
                <DatePicker value={draft.dueDate} onChange={(v) => set("dueDate", v)} clearable />
              </Field>
              <Field label={t("doc.priority")}>
                <Select value={draft.priority} onChange={(v) => v && set("priority", v)} options={PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))} />
              </Field>
              <Field label={t("doc.secrecy")}>
                <Select value={draft.secrecy} onChange={(v) => v && set("secrecy", v)} options={SECRECY.map((p) => ({ value: p, label: t(`secrecy.${p}`), icon: p !== "normal" ? <Lock className="text-danger" /> : undefined }))} />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("doc.location")} icon={<MapPin />} />
            <CardBody className="grid gap-4 sm:grid-cols-3">
              {(["cabinet", "shelf", "box"] as const).map((k) => (
                <Field key={k} label={t(`doc.${k}`)}>
                  <Input value={draft.location[k]} onChange={(e) => set("location", { ...draft.location, [k]: e.target.value })} dir="auto" className="tabular" />
                </Field>
              ))}
            </CardBody>
          </Card>
        </div>

        <div className="u-stagger flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader title={t("doc.attachments")} icon={<Paperclip />} actions={draft.attachments.length ? <span className="tabular text-[12px] text-muted">{draft.attachments.length}</span> : undefined} />
            <CardBody className="flex flex-col gap-3">
              <button
                type="button"
                disabled={deleted}
                onClick={async () => addFiles(await pickFiles())}
                className="u-press flex flex-col items-center gap-1.5 rounded-lg border-2 border-dashed border-border-strong/70 px-4 py-6 text-center transition-colors hover:border-accent hover:bg-accent-soft/40 disabled:opacity-50"
              >
                <Paperclip className="size-5 text-accent" />
                <span className="text-[13px] font-medium">{t("doc.dropFiles")}</span>
                <span className="text-[11.5px] text-muted">{t("doc.dropHint")}</span>
              </button>
              {draft.attachments.length === 0 ? (
                <p className="py-2 text-center text-[12.5px] text-muted">{t("doc.noAttachments")}</p>
              ) : (
                <ul className="u-stagger flex flex-col gap-1">
                  {draft.attachments.map((a) => (
                    <li
                      key={a.id}
                      onContextMenu={(e) => openMenu(e, [
                        { label: t("doc.preview"), icon: <Eye />, run: () => setPreview(a) },
                        { label: t("doc.saveCopy"), icon: <Download />, run: async () => { const b = await db.files.get(a.id); if (b) await saveExport(a.name, b); } },
                        "sep",
                        { label: t("common.delete"), icon: <Trash2 />, danger: true, run: async () => { await detach(draft.id, a.id); toast.success(t("doc.detached"), { label: t("common.undo"), run: () => undo() }); } },
                      ])}
                      className="group flex items-center gap-3 rounded-md px-2 py-2 hover:bg-surface-2"
                    >
                      <DocIcon type={a.type} className="size-5 shrink-0" />
                      <button type="button" onClick={() => setPreview(a)} className="min-w-0 flex-1 text-start">
                        <span className="block truncate text-[13px] font-medium" dir="auto">{a.name}</span>
                        <span className="tabular block text-[11.5px] text-muted" dir="ltr" style={{ textAlign: "start" }}>{formatBytes(a.size)}</span>
                      </button>
                      <Button size="icon" variant="ghost" className="size-8 opacity-0 group-hover:opacity-100" aria-label={t("doc.preview")} title={t("doc.preview")} onClick={() => setPreview(a)}><Eye /></Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("doc.refs")} icon={<Link2 />} actions={!deleted && <RefPicker doc={draft} onAdd={(rid) => set("refs", [...draft.refs, rid])} />} />
            <CardBody className="flex flex-col gap-1 py-3">
              {refs.length + backRefs.length === 0 && <p className="py-2 text-center text-[12.5px] text-muted">—</p>}
              {[...refs, ...backRefs].map((d) => (
                <div key={d.id} className="group flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2">
                  <Link2 className="size-3.5 shrink-0 text-muted" />
                  <button type="button" onClick={() => navigate({ page: "doc", id: d.id })} className="min-w-0 flex-1 text-start">
                    <span className="block truncate text-[13px]" dir="auto">{d.subject || t("doc.untitled")}</span>
                    <span className="tabular block text-[11.5px] text-muted" dir="auto">{d.number} · {t(`kind.${d.kind}`)}</span>
                  </button>
                  {draft.refs.includes(d.id) && (
                    <button type="button" aria-label={t("common.delete")} onClick={() => set("refs", draft.refs.filter((x) => x !== d.id))} className="grid size-6 place-items-center rounded text-muted opacity-0 hover:bg-surface hover:text-danger group-hover:opacity-100">
                      <X className="size-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </CardBody>
          </Card>

          {stored && stored.history.length > 0 && (
            <Card>
              <CardHeader title={t("doc.history")} icon={<History />} />
              <CardBody className="py-3">
                <ol className="relative flex flex-col gap-3 border-s border-border ps-4">
                  {[...stored.history].reverse().slice(0, 12).map((h, i) => (
                    <li key={i} className="relative text-[12.5px]">
                      <span className="absolute -start-[21px] top-1 size-2.5 rounded-full border-2 border-surface bg-accent" />
                      <span className="font-medium">{t(`doc.${h.action === "status" ? "statusChanged" : h.action}`)}</span>
                      {h.note && <span className="text-muted"> · {t(`status.${h.note as ArchiveDoc["status"]}`)}</span>}
                      <span className="tabular block text-[11.5px] text-muted">{fmtDate(h.at, lang, { dateStyle: "medium", timeStyle: "short" })}</span>
                    </li>
                  ))}
                </ol>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
      <Preview att={preview} onClose={() => setPreview(null)} />
      <DropOverlay show={dragging} title={t("drop.attach")} />
    </Page>
  );
}
