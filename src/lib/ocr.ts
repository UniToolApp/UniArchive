/** Reading text from attachments (OCR), fully offline.
 * PDFs that already carry text are read directly (exact, instant); scanned pages and images go through
 * Tesseract (Arabic + English, bundled in public/ocr). The text is stored on the attachment and searched. */
import { create } from "zustand";
import { useData } from "./store";
import { useJobs, isCancelled } from "./ui";
import { t } from "./i18n";
import { usePrefs } from "./prefs";
import { closePdf, openPdf } from "./print";
import * as db from "./db";
import type { ArchiveDoc, AttachmentMeta } from "./types";

/** Can this file type be read? */
export const ocrable = (type: string) => type === "application/pdf" || (type.startsWith("image/") && type !== "image/svg+xml");

/** Page separator kept in the stored text (form feed); shown as a divider in the text view. */
export const PAGE_BREAK = "\f";

type TWorker = {
  recognize: (img: HTMLCanvasElement | Blob | string) => Promise<{ data: { text: string } }>;
  terminate: () => Promise<unknown>;
};

let workerP: Promise<TWorker> | null = null;
let progressCb: ((p: number) => void) | null = null;
let idleTimer = 0;

async function getWorker(): Promise<TWorker> {
  window.clearTimeout(idleTimer);
  if (!workerP) {
    workerP = (async () => {
      const { createWorker } = await import("tesseract.js");
      const base = new URL("ocr/", new URL(import.meta.env.BASE_URL || "/", location.href)).href;
      const w = await createWorker(["ara", "eng"], 1, {
        workerPath: `${base}worker.min.js`,
        corePath: base,
        langPath: base.replace(/\/$/, ""),
        gzip: true,
        cacheMethod: "none",
        workerBlobURL: false,
        logger: (m: { status: string; progress: number }) => {
          if (m.status === "recognizing text") progressCb?.(m.progress);
        },
      });
      return w as unknown as TWorker;
    })();
    workerP.catch(() => (workerP = null));
  }
  return workerP;
}

/** Free the engine's memory a while after the last job. */
function releaseLater() {
  window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(async () => {
    const w = workerP;
    workerP = null;
    (await w?.catch(() => null))?.terminate();
  }, 60_000);
}

/** Tidy Tesseract output: trim lines, drop empty runs, keep paragraphs. */
export function tidyText(s: string) {
  return s
    .replace(/\r/g, "")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function renderForOcr(doc: Awaited<ReturnType<typeof openPdf>>, n: number) {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  // ~300 dpi is Tesseract's sweet spot; cap very large pages.
  const scale = Math.min(300 / 72, 4200 / Math.max(base.width, base.height));
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
  return c;
}

type PdfTextPage = { getTextContent: () => Promise<{ items: { str?: string; hasEOL?: boolean }[] }> };

/** Text a PDF page already carries (typed PDFs), or "" for scans. */
async function pdfPageText(doc: Awaited<ReturnType<typeof openPdf>>, n: number) {
  const page = (await doc.getPage(n)) as unknown as PdfTextPage;
  const tc = await page.getTextContent();
  return tc.items.map((i) => (i.str ?? "") + (i.hasEOL ? "\n" : " ")).join("").trim();
}

/** Read the text of one file. onProgress gets 0..1. Throws "cancelled" when shouldStop() turns true. */
export async function readText(blob: Blob, type: string, onProgress: (p: number) => void, shouldStop: () => boolean): Promise<string> {
  if (type === "application/pdf") {
    const doc = await openPdf(blob);
    try {
      const out: string[] = [];
      for (let n = 1; n <= doc.numPages; n++) {
        if (shouldStop()) throw new Error("cancelled");
        const typed = await pdfPageText(doc, n);
        // A real text layer has plenty of letters; scans have none (or a few stray marks).
        if (typed.replace(/\s/g, "").length >= 25) out.push(typed);
        else {
          const canvas = await renderForOcr(doc, n);
          const w = await getWorker();
          progressCb = (p) => onProgress((n - 1 + p) / doc.numPages);
          out.push((await w.recognize(canvas)).data.text);
        }
        onProgress(n / doc.numPages);
      }
      return out.map(tidyText).join(`\n${PAGE_BREAK}\n`);
    } finally {
      closePdf(doc);
    }
  }
  const w = await getWorker();
  progressCb = onProgress;
  const { data } = await w.recognize(blob);
  onProgress(1);
  return tidyText(data.text);
}

/* ───────── Queue: one file at a time, in the background, with the job bar ───────── */

interface OcrState {
  /** attachment id → progress 0..1 while reading */
  running: Record<string, number>;
  queued: string[];
}
export const useOcr = create<OcrState>(() => ({ running: {}, queued: [] }));

const queue: { docId: string; attId: string }[] = [];
let busy = false;

async function saveText(docId: string, attId: string, patch: Partial<AttachmentMeta>) {
  const d = useData.getState().docs.find((x) => x.id === docId);
  if (!d) return;
  const next: ArchiveDoc = { ...d, attachments: d.attachments.map((a) => (a.id === attId ? { ...a, ...patch } : a)) };
  // Not an edit the user made: no history entry and no undo step.
  await db.put("docs", next);
  useData.setState((s) => ({ docs: s.docs.map((x) => (x.id === docId ? next : x)) }));
}

async function pump() {
  if (busy) return;
  busy = true;
  try {
    while (queue.length) {
      const { docId, attId } = queue.shift()!;
      useOcr.setState((s) => ({ queued: s.queued.filter((q) => q !== attId) }));
      const doc = useData.getState().docs.find((d) => d.id === docId);
      const att = doc?.attachments.find((a) => a.id === attId);
      const blob = att ? await db.files.get(att.id) : undefined;
      if (!doc || !att || !blob || !ocrable(att.type)) continue;
      const job = useJobs.getState().start(t("ocr.job", { name: att.name }), 100);
      const set = (p: number) => {
        useOcr.setState((s) => ({ running: { ...s.running, [attId]: p } }));
        useJobs.getState().progress(job.id, Math.round(p * 100));
      };
      set(0);
      try {
        const text = await readText(blob.type ? blob : new Blob([blob], { type: att.type }), att.type, set, () => isCancelled(job.id));
        await saveText(docId, attId, { text, ocrAt: Date.now(), ocrFailed: false });
      } catch (e) {
        if (String(e).includes("cancelled")) queue.length = 0;
        else await saveText(docId, attId, { ocrFailed: true, ocrAt: Date.now() });
      } finally {
        useJobs.getState().finish(job.id);
        useOcr.setState((s) => {
          const r = { ...s.running };
          delete r[attId];
          return { running: r };
        });
      }
    }
  } finally {
    busy = false;
    releaseLater();
  }
}

/** Queue attachments for reading. Skips ones already read unless force. */
export function queueOcr(items: { docId: string; att: AttachmentMeta }[], force = false) {
  for (const { docId, att } of items) {
    if (!ocrable(att.type)) continue;
    if (!force && (att.text !== undefined || att.ocrFailed)) continue;
    if (queue.some((q) => q.attId === att.id) || useOcr.getState().running[att.id] !== undefined) continue;
    queue.push({ docId, attId: att.id });
    useOcr.setState((s) => ({ queued: [...s.queued, att.id] }));
  }
  void pump();
}

/** After new files are attached: read them if the setting is on. */
export function autoOcr(docId: string, atts: AttachmentMeta[], want?: boolean) {
  if (!(want ?? usePrefs.getState().autoOcr)) return;
  queueOcr(atts.map((att) => ({ docId, att })));
}

/** Attachments that can be read but have no text yet (for "read all"). */
export function unreadAttachments() {
  return useData
    .getState()
    .docs.filter((d) => !d.deletedAt)
    .flatMap((d) => d.attachments.filter((a) => ocrable(a.type) && a.text === undefined && !a.ocrFailed).map((att) => ({ docId: d.id, att })));
}

/* ───────── Search ───────── */

const searchCache = new WeakMap<ArchiveDoc, string>();
/** Normalised, single-spaced text of everything searchable in a document (cached per version). */
export function searchKey(d: ArchiveDoc, normalize: (s: string) => string) {
  let k = searchCache.get(d);
  if (k === undefined) {
    k = normalize(
      [d.number, d.subject, d.summary, d.party, d.tags.join(" "), ...d.attachments.map((a) => `${a.name} ${a.text ?? ""}`)].join(" "),
    ).replace(/\s+/g, " ");
    searchCache.set(d, k);
  }
  return k;
}

/** Normalise character by character, keeping where each output character came from (diacritics vanish). */
function mapped(flat: string, normalize: (s: string) => string) {
  let out = "";
  const at: number[] = [];
  for (let i = 0; i < flat.length; i++) {
    const c = normalize(flat[i]) || (flat[i] === " " ? " " : "");
    for (let k = 0; k < c.length; k++) at.push(i);
    out += c;
  }
  return { out, at };
}

/** Does the match come from the document's own fields (not only from attachment text)? */
export function matchesFields(d: ArchiveDoc, n: string, normalize: (s: string) => string) {
  return normalize(`${d.number} ${d.subject} ${d.summary} ${d.party} ${d.tags.join(" ")} ${d.attachments.map((a) => a.name).join(" ")}`).replace(/\s+/g, " ").includes(n);
}

/** A short piece of attachment text around the first match, for search results. */
export function snippet(d: ArchiveDoc, n: string, normalize: (s: string) => string, len = 80) {
  if (!n) return null;
  for (const a of d.attachments) {
    if (!a.text) continue;
    const flat = a.text.replace(/\s+/g, " ");
    const { out, at } = mapped(flat, normalize);
    const i = out.indexOf(n);
    if (i < 0) continue;
    const s0 = at[i];
    const s1 = at[i + n.length - 1] + 1;
    const pad = Math.max(10, Math.floor((len - (s1 - s0)) / 2));
    const from = Math.max(0, s0 - pad);
    const to = Math.min(flat.length, s1 + pad);
    return {
      att: a,
      before: (from > 0 ? "…" : "") + flat.slice(from, s0),
      match: flat.slice(s0, s1),
      after: flat.slice(s1, to) + (to < flat.length ? "…" : ""),
    };
  }
  return null;
}
