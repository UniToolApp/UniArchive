import { useMemo, useState } from "react";
import { ScanLine } from "lucide-react";
import { ScanDialog } from "../components/scan-dialog";
import { FilePlus2, FolderInput, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { normalize } from "../lib/cn";
import { searchKey } from "../lib/ocr";
import { useT } from "../lib/i18n";
import { pickFiles } from "../lib/native";
import { navigate } from "../lib/router";
import { liveDocs, needsFollowup, useData } from "../lib/store";
import { DOC_KINDS, STATUSES, type ArchiveDoc, type DocKind, type DocStatus } from "../lib/types";
import { importFiles } from "../lib/io";
import { createDemo } from "../lib/demo";
import { Button } from "../components/ui/button";
import { Card, Page, PageHeader } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Select } from "../components/ui/select";
import { DatePicker } from "../components/ui/datepicker";
import { Switch } from "../components/ui/toggles";
import { EmptyState } from "../components/ui/empty";
import { SkeletonRows } from "../components/ui/skeleton";
import { Dot } from "../components/ui/badge";
import { DocTable, DropOverlay, useFileDrop } from "./common";
import { usePrefs } from "../lib/prefs";

type Preset = "documents" | "incoming" | "outgoing" | "followup";
type Sort = "newest" | "oldest" | "number" | "subject" | "due";

export function DocumentsPage({ preset }: { preset: Preset }) {
  const t = useT();
  const { docs, ready, departments, categories } = useData();
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<DocKind | null>(null);
  const [status, setStatus] = useState<DocStatus | null>(null);
  const [dept, setDept] = useState<string | null>(null);
  const [cat, setCat] = useState<string | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [starred, setStarred] = useState(false);
  const [sort, setSort] = useState<Sort>(preset === "followup" ? "due" : "newest");
  const [showFilters, setShowFilters] = useState(false);

  const fixedKind: DocKind | null = preset === "incoming" ? "incoming" : preset === "outgoing" ? "outgoing" : null;
  const dropKind: DocKind = fixedKind ?? "incoming";
  const dragging = useFileDrop((f) => importFiles(f, dropKind));
  const [scanOpen, setScanOpen] = useState(false);

  const base = useMemo(() => {
    let l = liveDocs(docs);
    if (fixedKind) l = l.filter((d) => d.kind === fixedKind);
    if (preset === "followup") l = l.filter(needsFollowup);
    return l;
  }, [docs, fixedKind, preset]);

  const filtered = useMemo(() => {
    const n = normalize(q);
    const catIds = cat ? new Set([cat, ...categories.filter((c) => c.parentId === cat).map((c) => c.id)]) : null;
    const out = base.filter((d) => {
      if (kind && d.kind !== kind) return false;
      if (status && d.status !== status) return false;
      if (dept && d.departmentId !== dept) return false;
      if (catIds && (!d.categoryId || !catIds.has(d.categoryId))) return false;
      if (from && d.date < from) return false;
      if (to && d.date > to) return false;
      if (starred && !d.starred) return false;
      if (n && !searchKey(d, normalize).includes(n)) return false;
      return true;
    });
    const cmp: Record<Sort, (a: ArchiveDoc, b: ArchiveDoc) => number> = {
      newest: (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
      oldest: (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
      number: (a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }),
      subject: (a, b) => a.subject.localeCompare(b.subject, "ar"),
      due: (a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"),
    };
    return out.sort(cmp[sort]);
  }, [base, q, kind, status, dept, cat, from, to, starred, sort, categories]);

  const activeFilters = [kind, status, dept, cat, from, to].filter(Boolean).length + (starred ? 1 : 0);
  const clear = () => { setKind(null); setStatus(null); setDept(null); setCat(null); setFrom(null); setTo(null); setStarred(false); setQ(""); };

  const catOptions = useMemo(() => {
    const roots = categories.filter((c) => !c.parentId);
    return roots.flatMap((r) => [
      { value: r.id, label: `${r.code} · ${r.name}` },
      ...categories.filter((c) => c.parentId === r.id).map((c) => ({ value: c.id, label: `${c.code} · ${c.name}`, depth: 1 })),
    ]);
  }, [categories]);

  const sorts: { value: Sort; label: string }[] = [
    { value: "newest", label: t("list.sortNewest") },
    { value: "oldest", label: t("list.sortOldest") },
    { value: "number", label: t("list.sortNumber") },
    { value: "subject", label: t("list.sortSubject") },
    ...(preset === "followup" ? [{ value: "due" as Sort, label: t("doc.dueDate") }] : []),
  ];

  return (
    <Page dockPad={dock}>
      <PageHeader
        title={t(`page.${preset}`)}
        subtitle={t(`sub.${preset}`)}
        actions={
          <>
            <Button onClick={() => setScanOpen(true)} title={t("scan.newDoc")}>
              <ScanLine />
              {t("scan.button")}
            </Button>
            <Button onClick={async () => importFiles(await pickFiles(), dropKind)} title={t("list.bulkImportHint")}>
              <FolderInput />
              {t("list.bulkImport")}
            </Button>
            <Button variant="primary" onClick={() => navigate({ page: "newDoc", kind: fixedKind ?? undefined })}>
              <FilePlus2 />
              {t("page.newDoc")}
            </Button>
          </>
        }
      />

      <Card className="mb-4">
        <div className="flex flex-wrap items-center gap-2 p-3">
          <Input
            icon={<Search />}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("list.searchPlaceholder")}
            className="min-w-64 flex-1"
            end={q ? <button type="button" aria-label={t("common.clear")} onClick={() => setQ("")} className="grid size-6 place-items-center rounded text-muted hover:bg-surface-2"><X className="size-3.5" /></button> : undefined}
          />
          <Select<Sort> value={sort} onChange={(v) => v && setSort(v)} options={sorts} className="w-44" aria-label={t("list.sort")} />
          <Button variant={showFilters || activeFilters ? "subtle" : "secondary"} onClick={() => setShowFilters((s) => !s)}>
            <SlidersHorizontal />
            {t("common.filter")}
            {activeFilters > 0 && <span className="tabular rounded-full bg-accent px-1.5 text-[11px] leading-[18px] text-accent-fg">{activeFilters}</span>}
          </Button>
        </div>
        {showFilters && (
          <div className="u-stagger grid grid-cols-1 gap-3 border-t border-border p-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
            {!fixedKind && (
              <Select<DocKind> value={kind} onChange={setKind} clearable placeholder={t("list.anyKind")} options={DOC_KINDS.map((k) => ({ value: k, label: t(`kind.${k}`) }))} />
            )}
            <Select<DocStatus> value={status} onChange={setStatus} clearable placeholder={t("list.anyStatus")} options={STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) }))} />
            <Select value={dept} onChange={setDept} clearable searchable placeholder={t("list.anyDepartment")} options={departments.map((d) => ({ value: d.id, label: d.name, icon: <Dot color={d.color} /> }))} />
            <Select value={cat} onChange={setCat} clearable searchable placeholder={t("list.anyCategory")} options={catOptions} />
            <DatePicker value={from} onChange={setFrom} clearable placeholder={t("list.from")} />
            <DatePicker value={to} onChange={setTo} clearable placeholder={t("list.to")} />
            <div className="flex items-center justify-between gap-2 rounded-md border border-border px-3">
              <Switch checked={starred} onChange={setStarred} label={t("list.starredOnly")} />
            </div>
            {activeFilters > 0 && (
              <Button variant="ghost" onClick={clear} className="justify-self-start">
                <X />
                {t("common.clear")}
              </Button>
            )}
          </div>
        )}
      </Card>

      <Card className="overflow-hidden">
        {!ready ? (
          <SkeletonRows />
        ) : base.length === 0 ? (
          <EmptyState
            title={t("list.empty")}
            body={t("list.emptyBody")}
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={() => navigate({ page: "newDoc", kind: fixedKind ?? undefined })}><FilePlus2 />{t("page.newDoc")}</Button>
                <Button onClick={() => createDemo()}><Sparkles />{t("dash.tryExample")}</Button>
              </div>
            }
          />
        ) : filtered.length === 0 ? (
          <EmptyState title={t("list.noMatch")} body={t("list.noMatchBody")} action={<Button onClick={clear}>{t("common.clear")}</Button>} />
        ) : (
          <DocTable docs={filtered} tableId={preset} query={q} />
        )}
      </Card>
      <DropOverlay show={dragging} title={t("drop.title")} body={t("drop.body")} />
      <ScanDialog
        open={scanOpen}
        onClose={() => setScanOpen(false)}
        onSave={(file, o) => importFiles([file], dropKind, { scanned: true, subject: t("scan.title"), ocr: o.ocr })}
      />
    </Page>
  );
}
