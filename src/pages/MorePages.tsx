import { useMemo, useState } from "react";
import { FileSpreadsheet, Printer, RotateCcw, Trash2 } from "lucide-react";
import { todayISO } from "../lib/cn";
import { fmtDate, translate, useT, type Lang } from "../lib/i18n";
import { usePrefs } from "../lib/prefs";
import { liveDocs, useData } from "../lib/store";
import { DOC_KINDS, STATUSES } from "../lib/types";
import { confirmDialog, toast } from "../lib/ui";
import { exportRegister } from "../lib/io";
import { Button } from "../components/ui/button";
import { Card, CardBody, CardHeader, Page, PageHeader } from "../components/ui/card";
import { Segmented } from "../components/ui/toggles";
import { EmptyState } from "../components/ui/empty";
import { Dialog } from "../components/ui/dialog";
import { Field } from "../components/ui/input";
import { HBars, MonthBars } from "./Dashboard";
import { DocTable } from "./common";
import { statusTone } from "./common";

/* ───────────── Reports ───────────── */
type Range = "year" | "last12" | "all";

export function ReportsPage() {
  const t = useT();
  const lang = usePrefs((s) => s.lang);
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { docs: all, departments, profile } = useData();
  const [range, setRange] = useState<Range>("last12");
  const [exportOpen, setExportOpen] = useState<null | "excel" | "print">(null);
  const [exportLang, setExportLang] = useState<Lang>(lang);

  const docs = useMemo(() => {
    const l = liveDocs(all);
    const now = new Date();
    if (range === "year") return l.filter((d) => d.date.startsWith(String(now.getFullYear())));
    if (range === "last12") {
      const from = new Date(now.getFullYear(), now.getMonth() - 11, 1).toISOString().slice(0, 10);
      return l.filter((d) => d.date >= from);
    }
    return l;
  }, [all, range]);

  const months = useMemo(() => {
    const now = new Date();
    const n = range === "year" ? now.getMonth() + 1 : 12;
    const start = range === "year" ? new Date(now.getFullYear(), 0, 1) : new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const f = new Intl.DateTimeFormat(lang === "ar" ? "ar-IQ-u-nu-latn" : "en-GB", { month: "short" });
    return Array.from({ length: range === "all" ? 12 : n }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
      const key = d.toISOString().slice(0, 7);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const m = docs.filter((x) => x.date.startsWith(k || key));
      return { label: f.format(d), a: m.filter((x) => x.kind === "incoming").length, b: m.filter((x) => x.kind !== "incoming").length };
    });
  }, [docs, range, lang]);

  const parties = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of docs) if (d.party) m.set(d.party, (m.get(d.party) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([label, value]) => ({ label, value }));
  }, [docs]);

  const toneColor = { warning: "var(--warning)", accent: "var(--accent)", success: "var(--success)", neutral: "var(--muted)" } as const;
  const tr = (k: Parameters<typeof translate>[1]) => translate(exportLang, k);

  const doPrint = () => {
    setExportOpen(null);
    document.documentElement.dataset.printLang = exportLang;
    setTimeout(() => window.print(), 60);
  };

  return (
    <Page dockPad={dock}>
      <div className="no-print">
        <PageHeader
          title={t("page.reports")}
          subtitle={t("sub.reports")}
          actions={
            <>
              <Segmented<Range> value={range} onChange={setRange} options={[{ value: "last12", label: t("reports.last12") }, { value: "year", label: t("reports.thisYear") }, { value: "all", label: t("reports.allTime") }]} />
              <Button onClick={() => setExportOpen("print")}><Printer />{t("common.print")}</Button>
              <Button variant="primary" onClick={() => setExportOpen("excel")}><FileSpreadsheet />{t("reports.exportExcel")}</Button>
            </>
          }
        />
        <div className="u-stagger grid gap-6 xl:grid-cols-2">
          <Card className="xl:col-span-2">
            <CardHeader title={t("reports.byMonth")} />
            <CardBody><MonthBars data={months} height={220} /></CardBody>
          </Card>
          <Card>
            <CardHeader title={t("reports.byKind")} />
            <CardBody><HBars rows={DOC_KINDS.map((k) => ({ label: t(`kind.${k}`), value: docs.filter((d) => d.kind === k).length }))} /></CardBody>
          </Card>
          <Card>
            <CardHeader title={t("reports.byStatus")} />
            <CardBody><HBars rows={STATUSES.map((s) => ({ label: t(`status.${s}`), value: docs.filter((d) => d.status === s).length, color: toneColor[statusTone[s]] }))} /></CardBody>
          </Card>
          <Card>
            <CardHeader title={t("reports.byDepartment")} />
            <CardBody>{departments.length ? <HBars rows={departments.map((d) => ({ label: d.name, value: docs.filter((x) => x.departmentId === d.id).length, color: d.color }))} /> : <p className="text-[13px] text-muted">—</p>}</CardBody>
          </Card>
          <Card>
            <CardHeader title={t("reports.topParties")} />
            <CardBody>{parties.length ? <HBars rows={parties} /> : <p className="text-[13px] text-muted">—</p>}</CardBody>
          </Card>
        </div>
      </div>

      {/* Print-only register, in the export language chosen. */}
      <div className="print-area hidden print:block" dir={exportLang === "ar" ? "rtl" : "ltr"}>
        <div className="mb-4 flex items-center gap-4 border-b-2 border-black pb-3">
          {profile.logo && <img src={profile.logo} alt="" className="h-16" />}
          <div>
            <div className="font-display text-[18px] font-bold">{exportLang === "ar" ? profile.name : profile.nameEn || profile.name}</div>
            <div className="text-[12px]">{tr("reports.register")} — {translate(exportLang, "reports.generated", { date: fmtDate(todayISO(), exportLang) })}</div>
          </div>
        </div>
        <table className="w-full border-collapse text-[11px]">
          <thead>
            <tr>{(["doc.number", "doc.date", "doc.kind", "doc.subject", "doc.party", "doc.status"] as const).map((k) => <th key={k} className="border border-black/40 bg-black/5 px-2 py-1 text-start">{tr(k)}</th>)}</tr>
          </thead>
          <tbody>
            {[...docs].sort((a, b) => a.date.localeCompare(b.date)).map((d) => (
              <tr key={d.id}>
                <td className="border border-black/30 px-2 py-1">{d.number}</td>
                <td className="border border-black/30 px-2 py-1 whitespace-nowrap">{d.date}</td>
                <td className="border border-black/30 px-2 py-1">{tr(`kind.${d.kind}`)}</td>
                <td className="border border-black/30 px-2 py-1">{d.subject}</td>
                <td className="border border-black/30 px-2 py-1">{d.party}</td>
                <td className="border border-black/30 px-2 py-1">{tr(`status.${d.status}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Dialog
        open={!!exportOpen}
        onClose={() => setExportOpen(null)}
        title={exportOpen === "print" ? t("common.print") : t("reports.exportExcel")}
        footer={
          <>
            <Button onClick={() => setExportOpen(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" onClick={() => (exportOpen === "print" ? doPrint() : (exportRegister(docs, exportLang), setExportOpen(null)))}>
              {exportOpen === "print" ? <Printer /> : <FileSpreadsheet />}
              {exportOpen === "print" ? t("common.print") : t("common.export")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label={t("reports.exportLang")}>
            <Segmented<Lang> value={exportLang} onChange={setExportLang} options={[{ value: "ar", label: "العربية" }, { value: "en", label: "English" }]} />
          </Field>
          <p className="text-[13px] text-muted">{t("list.count", { n: docs.length })}</p>
        </div>
      </Dialog>
    </Page>
  );
}

/* ───────────── Trash ───────────── */
export function TrashPage() {
  const t = useT();
  const dock = usePrefs((s) => s.nav.position === "bottom");
  const { docs, purge, restore } = useData();
  const deleted = useMemo(() => docs.filter((d) => d.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)), [docs]);
  const emptyAll = async () => {
    const ok = await confirmDialog({ title: t("trash.confirmTitle"), body: t("trash.confirmBody", { n: deleted.length }), confirmLabel: t("trash.deleteForever"), danger: true });
    if (ok) { await purge(deleted.map((d) => d.id)); toast.success(t("common.deleted")); }
  };
  return (
    <Page dockPad={dock}>
      <PageHeader
        title={t("page.trash")}
        subtitle={t("sub.trash")}
        actions={deleted.length > 0 && (
          <>
            <Button onClick={async () => { const ids = deleted.map((d) => d.id); await restore(ids); toast.success(t("trash.restored", { n: ids.length })); }}><RotateCcw />{t("common.restore")} ({deleted.length})</Button>
            <Button variant="danger" onClick={emptyAll}><Trash2 />{t("trash.emptyAll")}</Button>
          </>
        )}
      />
      <Card className="overflow-hidden">
        {deleted.length === 0 ? <EmptyState art={<Trash2 className="u-float size-14 text-accent" strokeWidth={1.3} />} title={t("trash.empty")} body={t("trash.emptyBody")} /> : <DocTable docs={deleted} tableId="trash" trash />}
      </Card>
    </Page>
  );
}
