import { useEffect, useMemo, useState } from "react";
import { Building2, ChevronDown, FolderTree, ImagePlus, Network, Pencil, Plus, Save, Trash2 } from "lucide-react";
import { cn, uid } from "../lib/cn";
import { useT } from "../lib/i18n";
import { pickFiles } from "../lib/native";
import { usePrefs } from "../lib/prefs";
import { navigate } from "../lib/router";
import { liveDocs, useData } from "../lib/store";
import { SWATCHES, type Category, type Department, type UniversityProfile } from "../lib/types";
import { openMenu, toast } from "../lib/ui";
import { undo } from "../lib/store";
import { Button } from "../components/ui/button";
import { Card, CardBody, CardHeader, Page, PageHeader } from "../components/ui/card";
import { Field, Input } from "../components/ui/input";
import { Dialog } from "../components/ui/dialog";
import { EmptyState } from "../components/ui/empty";
import { Select } from "../components/ui/select";
import { Swatches } from "../components/ui/swatches";
import { Badge, Dot } from "../components/ui/badge";

/* ───────────── University profile ───────────── */
export function ProfilePage() {
  const t = useT();
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { profile, saveProfile } = useData();
  const [p, setP] = useState<UniversityProfile>(profile);
  useEffect(() => setP(profile), [profile]);
  const dirty = JSON.stringify(p) !== JSON.stringify(profile);
  const set = <K extends keyof UniversityProfile>(k: K, v: UniversityProfile[K]) => setP((x) => ({ ...x, [k]: v }));
  const save = async () => {
    const prev = profile;
    await saveProfile(p);
    toast.success(t("common.saved"), { label: t("common.undo"), run: () => saveProfile(prev) });
  };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); save(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });
  const pickLogo = async () => {
    const [f] = await pickFiles("image/*", false);
    if (!f) return;
    const r = new FileReader();
    r.onload = () => set("logo", String(r.result));
    r.readAsDataURL(f);
  };
  const text = (k: keyof UniversityProfile, label: string, ltr = false) => (
    <Field label={label} htmlFor={`p-${k}`}>
      <Input id={`p-${k}`} value={(p[k] as string) ?? ""} onChange={(e) => set(k, e.target.value as never)} dir={ltr ? "ltr" : "auto"} />
    </Field>
  );
  return (
    <Page dockPad={dock}>
      <PageHeader title={t("page.profile")} subtitle={t("sub.profile")} actions={<Button variant="primary" disabled={!dirty} onClick={save}><Save />{t("common.save")}</Button>} />
      <div className="u-stagger grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title={t("profile.identity")} icon={<Building2 />} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {text("name", t("profile.name"))}
              {text("nameEn", t("profile.nameEn"), true)}
              {text("unit", t("profile.unit"))}
              {text("president", t("profile.president"))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("profile.contact")} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {text("address", t("profile.address"))}
              {text("phone", t("profile.phone"), true)}
              {text("email", t("profile.email"), true)}
              {text("website", t("profile.website"), true)}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={t("profile.numbering")} />
            <CardBody className="grid gap-4 sm:grid-cols-2">
              {text("incomingPrefix", t("profile.incomingPrefix"))}
              {text("outgoingPrefix", t("profile.outgoingPrefix"))}
            </CardBody>
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader title={t("profile.logo")} description={t("profile.logoHint")} />
          <CardBody className="flex flex-col items-center gap-4">
            <div className="grid size-40 place-items-center overflow-hidden rounded-xl border border-border bg-canvas">
              {p.logo ? <img src={p.logo} alt="" className="u-pop max-h-full max-w-full object-contain" /> : <img src="/app-mark.svg" alt="" className="size-20 opacity-40 grayscale" />}
            </div>
            <div className="flex gap-2">
              <Button onClick={pickLogo}><ImagePlus />{t("profile.changeLogo")}</Button>
              {p.logo && <Button variant="danger" onClick={() => set("logo", null)}>{t("profile.removeLogo")}</Button>}
            </div>
            <div className="w-full border-t border-border pt-4 text-center">
              <div className="font-display text-[16px] font-bold">{p.name || "—"}</div>
              <div className="text-[12px] text-muted" dir="ltr">{p.nameEn}</div>
            </div>
          </CardBody>
        </Card>
      </div>
    </Page>
  );
}

/* ───────────── Departments ───────────── */
export function DepartmentsPage() {
  const t = useT();
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { departments, docs, saveDepartment, deleteDepartment } = useData();
  const [edit, setEdit] = useState<Department | null>(null);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of liveDocs(docs)) if (d.departmentId) m.set(d.departmentId, (m.get(d.departmentId) ?? 0) + 1);
    return m;
  }, [docs]);
  const blank = (): Department => ({ id: uid(), name: "", code: "", head: "", color: SWATCHES[departments.length % SWATCHES.length], order: departments.length });
  const remove = async (d: Department) => {
    await deleteDepartment(d.id);
    toast.success(t("common.deleted"), { label: t("common.undo"), run: () => undo() });
  };
  return (
    <Page dockPad={dock}>
      <PageHeader title={t("page.departments")} subtitle={t("sub.departments")} actions={<Button variant="primary" onClick={() => setEdit(blank())}><Plus />{t("dept.new")}</Button>} />
      {departments.length === 0 ? (
        <Card><EmptyState art={<Network className="u-float size-16 text-accent" strokeWidth={1.3} />} title={t("dept.empty")} body={t("dept.emptyBody")} action={<Button variant="primary" onClick={() => setEdit(blank())}><Plus />{t("dept.new")}</Button>} /></Card>
      ) : (
        <div className="u-stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {departments.map((d) => (
            <div
              key={d.id}
              role="button"
              tabIndex={0}
              onClick={() => setEdit(d)}
              onKeyDown={(e) => e.key === "Enter" && setEdit(d)}
              onContextMenu={(e) => openMenu(e, [
                { label: t("common.edit"), icon: <Pencil />, run: () => setEdit(d) },
                { label: t("page.documents"), icon: <Network />, run: () => navigate({ page: "documents" }) },
                "sep",
                { label: t("common.delete"), icon: <Trash2 />, danger: true, run: () => remove(d) },
              ])}
              className="u-lift cursor-pointer overflow-hidden rounded-lg border border-border bg-surface outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="h-1.5" style={{ background: d.color }} />
              <div className="flex items-start gap-3 p-5">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg text-[13px] font-bold text-white" style={{ background: d.color }}>{d.code.slice(0, 3) || d.name.slice(0, 1)}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="truncate text-[14.5px] font-semibold">{d.name}</h3>
                  <p className="truncate text-[12.5px] text-muted">{d.head || "—"}</p>
                </div>
                <Badge><span className="tabular">{counts.get(d.id) ?? 0}</span> {t("dept.docs")}</Badge>
              </div>
            </div>
          ))}
        </div>
      )}
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit && departments.some((d) => d.id === edit.id) ? t("dept.edit") : t("dept.new")}
        footer={
          <>
            {edit && departments.some((d) => d.id === edit.id) && <Button variant="danger" className="me-auto" onClick={() => { remove(edit); setEdit(null); }}><Trash2 />{t("common.delete")}</Button>}
            <Button onClick={() => setEdit(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" disabled={!edit?.name.trim()} onClick={async () => { await saveDepartment({ ...edit!, name: edit!.name.trim() }); setEdit(null); toast.success(t("common.saved")); }}>{t("common.save")}</Button>
          </>
        }
      >
        {edit && (
          <form className="grid gap-4 sm:grid-cols-[1fr_8rem]" onSubmit={(e) => { e.preventDefault(); }}>
            <Field label={t("dept.name")}><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label={t("dept.code")}><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} dir="ltr" /></Field>
            <Field label={t("dept.head")} className="sm:col-span-2"><Input value={edit.head} onChange={(e) => setEdit({ ...edit, head: e.target.value })} /></Field>
            <Field label={t("dept.color")} className="sm:col-span-2"><Swatches value={edit.color} onChange={(c) => setEdit({ ...edit, color: c })} /></Field>
          </form>
        )}
      </Dialog>
    </Page>
  );
}

/* ───────────── Categories (tree) ───────────── */
export function CategoriesPage() {
  const t = useT();
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { categories, docs, saveCategory, deleteCategory } = useData();
  const [edit, setEdit] = useState<Category | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const roots = categories.filter((c) => !c.parentId);
  const live = useMemo(() => liveDocs(docs), [docs]);
  const count = (id: string) => live.filter((d) => d.categoryId === id || categories.find((c) => c.id === d.categoryId)?.parentId === id).length;
  const now = new Date();
  const expired = (c: Category) =>
    c.retentionYears > 0 ? live.filter((d) => d.categoryId === c.id && new Date(d.date).getFullYear() + c.retentionYears < now.getFullYear()).length : 0;
  const blank = (parentId: string | null = null): Category => ({ id: uid(), name: "", code: "", color: SWATCHES[categories.length % SWATCHES.length], parentId, retentionYears: 10, order: categories.length });
  const remove = async (c: Category) => {
    await deleteCategory(c.id);
    toast.success(t("common.deleted"), { label: t("common.undo"), run: () => undo() });
  };
  const menu = (e: React.MouseEvent, c: Category) =>
    openMenu(e, [
      { label: t("common.edit"), icon: <Pencil />, run: () => setEdit(c) },
      ...(!c.parentId ? [{ label: t("cat.addChild"), icon: <Plus />, run: () => setEdit(blank(c.id)) }] : []),
      "sep",
      { label: t("common.delete"), icon: <Trash2 />, danger: true, run: () => remove(c) },
    ]);
  const row = (c: Category, depth: number) => {
    const kids = categories.filter((x) => x.parentId === c.id);
    const exp = expired(c);
    return (
      <div key={c.id}>
        <div
          onContextMenu={(e) => menu(e, c)}
          onClick={() => setEdit(c)}
          className="row-y group flex cursor-pointer items-center gap-3 border-b border-border px-4 transition-colors hover:bg-surface-2"
          style={{ paddingInlineStart: 16 + depth * 28 }}
        >
          {kids.length > 0 ? (
            <button type="button" aria-label="toggle" onClick={(e) => { e.stopPropagation(); setCollapsed((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; }); }} className="grid size-6 place-items-center rounded text-muted hover:bg-surface">
              <ChevronDown className={cn("size-4 transition-transform duration-200", collapsed.has(c.id) && "-rotate-90 rtl:rotate-90")} />
            </button>
          ) : <span className="size-6" />}
          <Dot color={c.color} />
          <span className="tabular w-12 text-[12px] text-muted" dir="ltr" style={{ textAlign: "start" }}>{c.code}</span>
          <span className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{c.name}</span>
          {exp > 0 && <Badge tone="warning">{t("cat.dueForReview", { n: exp })}</Badge>}
          <span className="hidden text-[12px] text-muted sm:block">{c.retentionYears ? `${c.retentionYears} ${t("cat.retention").split("(")[1]?.replace(")", "") ?? ""}` : t("cat.retentionForever")}</span>
          <Badge><span className="tabular">{count(c.id)}</span></Badge>
          {!c.parentId && (
            <button type="button" title={t("cat.addChild")} aria-label={t("cat.addChild")} onClick={(e) => { e.stopPropagation(); setEdit(blank(c.id)); }} className="grid size-7 place-items-center rounded text-muted opacity-0 hover:bg-surface hover:text-fg group-hover:opacity-100">
              <Plus className="size-4" />
            </button>
          )}
        </div>
        {!collapsed.has(c.id) && kids.map((k) => row(k, depth + 1))}
      </div>
    );
  };
  const isExisting = edit && categories.some((c) => c.id === edit.id);
  return (
    <Page dockPad={dock}>
      <PageHeader title={t("page.categories")} subtitle={t("sub.categories")} actions={<Button variant="primary" onClick={() => setEdit(blank())}><Plus />{t("cat.new")}</Button>} />
      <Card className="overflow-hidden">
        {roots.length === 0 ? (
          <EmptyState art={<FolderTree className="u-float size-16 text-accent" strokeWidth={1.3} />} title={t("cat.empty")} body={t("cat.emptyBody")} action={<Button variant="primary" onClick={() => setEdit(blank())}><Plus />{t("cat.new")}</Button>} />
        ) : (
          <div className="u-stagger">{roots.map((r) => row(r, 0))}</div>
        )}
      </Card>
      <Dialog
        open={!!edit}
        onClose={() => setEdit(null)}
        title={isExisting ? t("cat.edit") : t("cat.new")}
        footer={
          <>
            {isExisting && <Button variant="danger" className="me-auto" onClick={() => { remove(edit!); setEdit(null); }}><Trash2 />{t("common.delete")}</Button>}
            <Button onClick={() => setEdit(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" disabled={!edit?.name.trim()} onClick={async () => { await saveCategory({ ...edit!, name: edit!.name.trim() }); setEdit(null); toast.success(t("common.saved")); }}>{t("common.save")}</Button>
          </>
        }
      >
        {edit && (
          <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
            <Field label={t("cat.name")}><Input autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label={t("cat.code")}><Input value={edit.code} onChange={(e) => setEdit({ ...edit, code: e.target.value })} dir="ltr" className="tabular" /></Field>
            <Field label={t("cat.parent")} className="sm:col-span-2">
              <Select
                value={edit.parentId ?? "__root"}
                onChange={(v) => setEdit({ ...edit, parentId: !v || v === "__root" ? null : v })}
                options={[{ value: "__root", label: t("cat.root") }, ...roots.filter((r) => r.id !== edit.id).map((r) => ({ value: r.id, label: `${r.code} · ${r.name}` }))]}
              />
            </Field>
            <Field label={t("cat.retention")} hint={`0 = ${t("cat.retentionForever")}`} className="sm:col-span-2">
              <NumberStepper value={edit.retentionYears} onChange={(v) => setEdit({ ...edit, retentionYears: v })} min={0} max={100} />
            </Field>
            <Field label={t("cat.color")} className="sm:col-span-2"><Swatches value={edit.color} onChange={(c) => setEdit({ ...edit, color: c })} /></Field>
          </div>
        )}
      </Dialog>
    </Page>
  );
}

/** Custom number field with − / + buttons (no browser spinners). */
export function NumberStepper({ value, onChange, min = 0, max = 999 }: { value: number; onChange: (v: number) => void; min?: number; max?: number }) {
  const clampV = (v: number) => Math.max(min, Math.min(max, v));
  const btn = "u-press grid h-9 w-9 shrink-0 place-items-center text-[16px] text-muted hover:bg-surface-2 hover:text-fg disabled:opacity-40";
  return (
    <div className="inline-flex w-40 items-stretch overflow-hidden rounded-md border border-border-strong/80 bg-surface focus-within:border-accent focus-within:ring-2 focus-within:ring-ring/40">
      <button type="button" aria-label="−" className={btn} disabled={value <= min} onClick={() => onChange(clampV(value - 1))}>−</button>
      <input
        inputMode="numeric"
        value={value}
        onChange={(e) => { const n = parseInt(e.target.value.replace(/[^\d]/g, "")); onChange(clampV(isNaN(n) ? 0 : n)); }}
        onKeyDown={(e) => { if (e.key === "ArrowUp") { e.preventDefault(); onChange(clampV(value + 1)); } if (e.key === "ArrowDown") { e.preventDefault(); onChange(clampV(value - 1)); } }}
        className="tabular min-w-0 flex-1 border-x border-border bg-transparent text-center text-sm outline-none"
        dir="ltr"
      />
      <button type="button" aria-label="+" className={btn} disabled={value >= max} onClick={() => onChange(clampV(value + 1))}>+</button>
    </div>
  );
}
