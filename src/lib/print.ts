/** Printing: our own print dialog feeds these settings to WebView2, which prints the page's print stage
 * straight to the chosen printer (no browser print dialog). In a plain browser (dev) it falls back to window.print(). */
import { invoke, isTauri } from "./native";

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
  offline: boolean;
  status: number;
  driver: string;
  port: string;
  network: boolean;
  color: boolean;
  duplex: boolean;
  papers: string[];
}

export type PaperId = "A4" | "A3" | "A5" | "B5" | "Letter" | "Legal";
/** Width × height in inches (portrait). */
export const PAPERS: Record<PaperId, { w: number; h: number; mm: string }> = {
  A4: { w: 8.27, h: 11.69, mm: "210 × 297" },
  A3: { w: 11.69, h: 16.54, mm: "297 × 420" },
  A5: { w: 5.83, h: 8.27, mm: "148 × 210" },
  B5: { w: 6.93, h: 9.84, mm: "176 × 250" },
  Letter: { w: 8.5, h: 11, mm: "216 × 279" },
  Legal: { w: 8.5, h: 14, mm: "216 × 356" },
};

export type MarginPreset = "none" | "narrow" | "normal" | "wide" | "custom";
export const MARGIN_IN: Record<Exclude<MarginPreset, "custom">, number> = { none: 0, narrow: 0.25, normal: 0.4, wide: 0.75 };

export interface PrintSettings {
  printer: string | null;
  copies: number;
  collate: boolean;
  color: "color" | "mono";
  duplex: "one" | "long" | "short";
  landscape: boolean;
  paper: PaperId;
  margins: MarginPreset;
  /** Custom margins in millimetres: top, right, bottom, left. */
  customMm: [number, number, number, number];
  scaleMode: "fit" | "actual" | "custom";
  scalePct: number;
  perSheet: 1 | 2 | 4 | 6 | 9 | 16;
}

export const defaultPrintSettings = (): PrintSettings => ({
  printer: null,
  copies: 1,
  collate: true,
  color: "color",
  duplex: "one",
  landscape: false,
  paper: "A4",
  margins: "normal",
  customMm: [10, 10, 10, 10],
  scaleMode: "fit",
  scalePct: 100,
  perSheet: 1,
});

const KEY = "uniarchive.print";
export function loadPrintSettings(): PrintSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...defaultPrintSettings(), ...(JSON.parse(raw) as Partial<PrintSettings>) } : defaultPrintSettings();
  } catch {
    return defaultPrintSettings();
  }
}
export function savePrintSettings(s: PrintSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Does a printer's paper list (Windows names like "A4", "B5 (JIS)", "Letter") include this size? Empty list = unknown = yes. */
export function printerHasPaper(p: PrinterInfo | undefined, id: PaperId) {
  if (!p || !p.papers.length) return true;
  return p.papers.some((n) => n.trim().toLowerCase().startsWith(id.toLowerCase()));
}

/** Parse "1-3, 5, 8" (Arabic or Western digits, Arabic comma) into sorted unique pages, or null if invalid. */
export function parseRange(text: string, max: number): number[] | null {
  const norm = text
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .replace(/[،؛;]/g, ",")
    .replace(/[–—]/g, "-")
    .trim();
  if (!norm) return null;
  const out = new Set<number>();
  for (const part of norm.split(",").map((s) => s.trim()).filter(Boolean)) {
    const m = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < 1 || a > max || b > max) return null;
    for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i);
  }
  return out.size ? [...out].sort((x, y) => x - y) : null;
}

export function marginsIn(s: PrintSettings): [number, number, number, number] {
  if (s.margins === "custom") return s.customMm.map((mm) => Math.max(0, mm) / 25.4) as [number, number, number, number];
  const v = MARGIN_IN[s.margins];
  return [v, v, v, v];
}

/** Paper as printed: width × height in inches with the orientation applied. */
export function sheetIn(s: PrintSettings) {
  const p = PAPERS[s.paper];
  return s.landscape ? { w: p.h, h: p.w } : { w: p.w, h: p.h };
}

/** Number of physical sheets for the summary line. */
export function sheetCount(pages: number, s: PrintSettings) {
  const sides = Math.ceil(pages / s.perSheet);
  return s.duplex === "one" ? sides : Math.ceil(sides / 2);
}

export async function listPrinters(): Promise<PrinterInfo[]> {
  if (!isTauri) return [];
  return invoke<PrinterInfo[]>("list_printers");
}

/* ───────── Pages: what goes on paper ───────── */

export interface PrintPage {
  url: string;
  /** Size at 100 % in inches (PDF points / 72, image pixels / 96). */
  wIn: number;
  hIn: number;
}

type PdfDoc = { numPages: number; getPage: (n: number) => Promise<PdfPage>; loadingTask?: { destroy: () => Promise<void> } };
type PdfPage = { getViewport: (o: { scale: number }) => { width: number; height: number }; render: (o: { canvasContext: CanvasRenderingContext2D; viewport: unknown; canvas: HTMLCanvasElement }) => { promise: Promise<void> } };

export async function openPdf(blob: Blob): Promise<PdfDoc> {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  return (await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise) as unknown as PdfDoc;
}

/** Free a document (pdf.js 6 keeps destroy() on its loading task). */
export function closePdf(doc: PdfDoc | null | undefined) {
  doc?.loadingTask?.destroy().catch(() => {});
}

/** Render one PDF page to a PNG object URL. dpi ≈ output resolution, capped so canvases stay reasonable. */
export async function renderPdfPage(doc: PdfDoc, n: number, dpi: number): Promise<PrintPage> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(dpi / 72, 5000 / Math.max(base.width, base.height));
  const vp = page.getViewport({ scale });
  const c = document.createElement("canvas");
  c.width = Math.round(vp.width);
  c.height = Math.round(vp.height);
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp, canvas: c }).promise;
  const blob = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/png"));
  return { url: URL.createObjectURL(blob), wIn: base.width / 72, hIn: base.height / 72 };
}

export async function imagePage(blob: Blob): Promise<PrintPage> {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  await img.decode();
  return { url, wIn: img.naturalWidth / 96, hIn: img.naturalHeight / 96 };
}

/* ───────── Sending to the printer ───────── */

function mountStage(pages: PrintPage[], s: PrintSettings) {
  const sheet = sheetIn(s);
  const [mt, , mb] = marginsIn(s);
  const boxH = Math.max(0.5, sheet.h - mt - mb - 0.06);
  const stage = document.createElement("div");
  stage.id = "print-stage";
  stage.setAttribute("aria-hidden", "true");
  for (const p of pages) {
    const box = document.createElement("div");
    box.className = "pp";
    box.style.height = `${boxH}in`;
    const img = document.createElement("img");
    img.src = p.url;
    img.alt = "";
    if (s.scaleMode === "fit") img.className = "fit";
    else {
      img.style.width = `${p.wIn}in`;
      img.style.height = `${p.hIn}in`;
    }
    box.appendChild(img);
    stage.appendChild(box);
  }
  document.body.appendChild(stage);
  document.documentElement.classList.add("printing");
  return () => {
    document.documentElement.classList.remove("printing");
    stage.remove();
  };
}

/** Print prepared pages with the settings. Resolves "ok" or throws an Error whose message is a reason code or text. */
export async function printPages(pages: PrintPage[], s: PrintSettings): Promise<void> {
  const unmount = mountStage(pages, s);
  try {
    await Promise.all(Array.from(document.querySelectorAll<HTMLImageElement>("#print-stage img")).map((i) => i.decode().catch(() => {})));
    if (isTauri) {
      const sheet = PAPERS[s.paper];
      await invoke<string>("print_page", {
        options: {
          printer: s.printer,
          copies: s.copies,
          collate: s.collate,
          color: s.color,
          duplex: s.duplex,
          landscape: s.landscape,
          // WebView2 takes the paper in portrait and applies the orientation itself.
          pageWidth: sheet.w,
          pageHeight: sheet.h,
          margins: marginsIn(s),
          scale: s.scaleMode === "custom" ? Math.min(2, Math.max(0.1, s.scalePct / 100)) : 1,
          pagesPerSide: s.perSheet,
        },
      });
    } else {
      await new Promise<void>((res) => {
        window.addEventListener("afterprint", () => res(), { once: true });
        window.print();
        setTimeout(res, 1500);
      });
    }
  } finally {
    unmount();
  }
}
