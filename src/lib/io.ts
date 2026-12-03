import * as db from "./db";
import { sleep, todayISO, uid } from "./cn";
import { dictionaries, translate, t, type Lang } from "./i18n";
import { saveExport } from "./native";
import { useData, newDoc, guessType } from "./store";
import type { ArchiveDoc, AttachmentMeta, Category, Department, DocKind } from "./types";
import { isCancelled, toast, useJobs, useOverlay } from "./ui";
import { navigate } from "./router";

const MAX_FILE = 200 * 1024 * 1024;

/** Each dropped/picked file becomes a new document with the file attached. */
export async function importFiles(files: File[], kind: DocKind = "incoming", opts: { scanned?: boolean; subject?: string; ocr?: boolean } = {}) {
  const ok = files.filter((f) => {
    if (f.size > MAX_FILE) { toast.error(t("doc.fileTooBig", { name: f.name })); return false; }
    return true;
  });
  if (!ok.length) return;
  const job = useJobs.getState().start(t("job.importing"), ok.length);
  const created: ArchiveDoc[] = [];
  try {
    for (const f of ok) {
      if (isCancelled(job.id)) { toast.info(t("job.cancelled")); break; }
      const m: AttachmentMeta = { id: uid(), name: f.name, type: f.type || guessType(f.name), size: f.size, addedAt: Date.now(), ...(opts.scanned ? { scanned: true } : {}) };
      await db.files.put(m.id, f);
      const subject = opts.subject ?? f.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
      const d = newDoc(kind, { subject, attachments: [m], history: [{ at: Date.now(), action: "created" }] });
      await db.put("docs", d);
      created.push(d);
      useJobs.getState().progress(job.id, created.length);
      await sleep(0);
    }
  } finally {
    useJobs.getState().finish(job.id);
  }
  if (!created.length) return;
  useData.setState((s) => ({ docs: [...created, ...s.docs] }));
  window.dispatchEvent(new Event("uniarchive:badges"));
  const { autoOcr } = await import("./ocr");
  for (const d of created) autoOcr(d.id, d.attachments, opts.ocr);
  if (created.length === 1) navigate({ page: "doc", id: created[0].id });
  else useOverlay.getState().set({ celebrate: { title: t("celebrate.title"), body: t("celebrate.body", { n: created.length }) } });
}

/* ───────── Backup ───────── */
interface Backup {
  app: "UniArchive";
  format: 1;
  exportedAt: string;
  profile: unknown;
  departments: Department[];
  categories: Category[];
  docs: ArchiveDoc[];
  files: Record<string, { type: string; data: string }>;
  prefs: Record<string, string>;
}

const toB64 = (blob: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).split(",")[1] ?? "");
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
const fromB64 = (b64: string, type: string) => {
  const bin = atob(b64);
  const u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type });
};

export async function exportBackup() {
  const { docs, departments, categories, profile } = useData.getState();
  const atts = docs.flatMap((d) => d.attachments);
  const job = useJobs.getState().start(t("job.backup"), atts.length + 1);
  try {
    const files: Backup["files"] = {};
    let n = 0;
    for (const a of atts) {
      if (isCancelled(job.id)) { toast.info(t("job.cancelled")); return; }
      const b = await db.files.get(a.id);
      if (b) files[a.id] = { type: a.type, data: await toB64(b) };
      useJobs.getState().progress(job.id, ++n);
    }
    const prefs: Record<string, string> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (k.startsWith("uniarchive.")) prefs[k] = localStorage.getItem(k)!;
    }
    const data: Backup = { app: "UniArchive", format: 1, exportedAt: new Date().toISOString(), profile, departments, categories, docs, files, prefs };
    await saveExport(`UniArchive-backup-${todayISO()}.json`, new Blob([JSON.stringify(data)], { type: "application/json" }));
  } finally {
    useJobs.getState().finish(job.id);
  }
}

export async function importBackup(file: File) {
  let data: Backup;
  try {
    data = JSON.parse(await file.text());
    if (data.app !== "UniArchive" || !Array.isArray(data.docs)) throw new Error("bad");
  } catch {
    toast.error(t("settings.badBackup"));
    return;
  }
  const ids = Object.keys(data.files ?? {});
  const job = useJobs.getState().start(t("job.restore"), ids.length + 1);
  try {
    await useData.getState().wipe();
    let n = 0;
    for (const id of ids) {
      const f = data.files[id];
      await db.files.put(id, fromB64(f.data, f.type));
      useJobs.getState().progress(job.id, ++n);
      if (n % 10 === 0) await sleep(0);
    }
    await db.putMany("docs", data.docs);
    await db.putMany("departments", data.departments ?? []);
    await db.putMany("categories", data.categories ?? []);
    if (data.profile) await db.put("meta", data.profile, "profile");
    await useData.getState().load();
    toast.success(t("settings.imported"));
  } finally {
    useJobs.getState().finish(job.id);
  }
}

/* ───────── Excel (CSV with BOM, opens in Excel with Arabic intact) ───────── */
export async function exportRegister(docs: ArchiveDoc[], lang: Lang) {
  const tr = (k: Parameters<typeof translate>[1]) => translate(lang, k);
  const { departments, categories } = useData.getState();
  const dn = (id: string | null) => departments.find((d) => d.id === id)?.name ?? "";
  const cn = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "";
  const cols: [string, (d: ArchiveDoc) => string][] = [
    [tr("doc.number"), (d) => d.number],
    [tr("doc.date"), (d) => d.date],
    [tr("doc.kind"), (d) => tr(`kind.${d.kind}`)],
    [tr("doc.subject"), (d) => d.subject],
    [tr("doc.party"), (d) => d.party],
    [tr("doc.department"), (d) => dn(d.departmentId)],
    [tr("doc.category"), (d) => cn(d.categoryId)],
    [tr("doc.status"), (d) => tr(`status.${d.status}`)],
    [tr("doc.secrecy"), (d) => tr(`secrecy.${d.secrecy}`)],
    [tr("doc.dueDate"), (d) => d.dueDate ?? ""],
    [tr("doc.tags"), (d) => d.tags.join("، ")],
    [tr("doc.location"), (d) => [d.location.cabinet, d.location.shelf, d.location.box].filter(Boolean).join(" / ")],
    [tr("doc.attachments"), (d) => String(d.attachments.length)],
  ];
  const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const lines = [cols.map((c) => esc(c[0])).join(","), ...docs.map((d) => cols.map((c) => esc(c[1](d))).join(","))];
  const blob = new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  await saveExport(`${tr("reports.register")}-${todayISO()}.csv`, blob);
}

export const _dicts = dictionaries;
