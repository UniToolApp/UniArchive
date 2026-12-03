/** Scanning from inside the app: scanners come from Windows (WIA) through the Rust side; our own dialog
 * collects the settings, pages arrive one by one, and the result is saved as a single PDF attachment. */
import { invoke, isTauri } from "./native";
import { t, type TKey } from "./i18n";
import { PAPERS, type PaperId } from "./print";

export interface ScannerInfo {
  id: string;
  name: string;
  maker: string;
  flatbed: boolean;
  feeder: boolean;
  duplex: boolean;
}

export type ScanSource = "flatbed" | "feeder" | "duplex";
export type ScanColor = "color" | "gray" | "bw";
export type ScanPaper = PaperId | "full";

export interface ScanSettings {
  device: string | null;
  source: ScanSource;
  color: ScanColor;
  dpi: number;
  paper: ScanPaper;
  brightness: number;
  contrast: number;
  ocr: boolean;
}

export const SCAN_DPI = [150, 200, 300, 600] as const;

export const defaultScanSettings = (): ScanSettings => ({
  device: null,
  source: "flatbed",
  color: "gray",
  dpi: 300,
  paper: "A4",
  brightness: 0,
  contrast: 0,
  ocr: true,
});

const KEY = "uniarchive.scan";
export function loadScanSettings(): ScanSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...defaultScanSettings(), ...(JSON.parse(raw) as Partial<ScanSettings>) } : defaultScanSettings();
  } catch {
    return defaultScanSettings();
  }
}
export function saveScanSettings(s: ScanSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** The dev build in a plain browser gets a pretend scanner so the dialog can be tried without hardware. */
const mock = !isTauri && import.meta.env.DEV;

export async function listScanners(): Promise<ScannerInfo[]> {
  if (mock) return [{ id: "mock", name: "Demo Scanner (dev)", maker: "UniArchive", flatbed: true, feeder: true, duplex: true }];
  if (!isTauri) return [];
  return invoke<ScannerInfo[]>("list_scanners");
}

/** Run one scan. Each page is handed to onPage as soon as it is saved. Resolves with the number of pages. */
export async function scanPages(s: ScanSettings, onPage: (blob: Blob) => void): Promise<number> {
  if (mock) return mockScan(s, onPage);
  const { listen } = await import("@tauri-apps/api/event");
  const seen = new Set<string>();
  const take = async (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    const bytes = await invoke<ArrayBuffer>("read_scan_page", { path });
    onPage(new Blob([bytes], { type: path.toLowerCase().endsWith(".png") ? "image/png" : "image/jpeg" }));
  };
  let chain = Promise.resolve();
  const un = await listen<{ index: number; path: string }>("scan-page", (e) => {
    chain = chain.then(() => take(e.payload.path)).catch(() => {});
  });
  try {
    const size = s.paper === "full" ? { w: 0, h: 0 } : PAPERS[s.paper];
    const paths = await invoke<string[]>("scan", {
      options: {
        deviceId: s.device,
        source: s.source,
        color: s.color,
        dpi: s.dpi,
        widthIn: size.w,
        heightIn: size.h,
        brightness: s.brightness,
        contrast: s.contrast,
        maxPages: 0,
      },
    });
    await chain;
    for (const p of paths) await take(p);
    return paths.length;
  } finally {
    un();
  }
}

export async function cancelScan() {
  if (mock) {
    mockStop = true;
    return;
  }
  if (isTauri) await invoke("cancel_scan");
}

/** A readable message for a scan error code from the Rust side. */
export function scanError(e: unknown): string | null {
  const msg = String(e instanceof Error ? e.message : e);
  if (msg.includes("cancelled")) return null;
  const code = msg.split(":")[0].trim();
  const key = `scan.err.${code}` as TKey;
  const known = ["scanner-missing", "scanner-busy", "scanner-offline", "feeder-empty", "paper-jam", "cover-open", "paper-problem", "scanner-not-ready"];
  return known.includes(code) ? t(key) : t("scan.err.failed");
}

/* ───────── Pages → PDF ───────── */

export interface PdfImage {
  jpeg: Uint8Array;
  /** Pixel size of the JPEG. */
  px: { w: number; h: number };
  /** Page size in PDF points (1/72 in). */
  pt: { w: number; h: number };
}

/** A minimal PDF: one JPEG (DCTDecode) filling each page. */
export function buildPdf(images: PdfImage[]): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let len = 0;
  const push = (x: string | Uint8Array) => {
    const b = typeof x === "string" ? enc.encode(x) : x;
    parts.push(b);
    len += b.length;
  };
  const obj = (id: number, body: () => void) => {
    offsets[id] = len;
    push(`${id} 0 obj\n`);
    body();
    push("\nendobj\n");
  };
  const f = (n: number) => (Math.round(n * 100) / 100).toString();

  push("%PDF-1.4\n%âãÏÓ\n");
  const n = images.length;
  const pageId = (i: number) => 3 + i * 3;
  obj(1, () => push("<< /Type /Catalog /Pages 2 0 R >>"));
  obj(2, () => push(`<< /Type /Pages /Kids [${images.map((_, i) => `${pageId(i)} 0 R`).join(" ")}] /Count ${n} >>`));
  images.forEach((im, i) => {
    const id = pageId(i);
    obj(id, () =>
      push(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(im.pt.w)} ${f(im.pt.h)}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${id + 1} 0 R >>`,
      ),
    );
    const content = `q ${f(im.pt.w)} 0 0 ${f(im.pt.h)} 0 0 cm /Im0 Do Q`;
    obj(id + 1, () => push(`<< /Length ${enc.encode(content).length} >>\nstream\n${content}\nendstream`));
    obj(id + 2, () => {
      push(
        `<< /Type /XObject /Subtype /Image /Width ${im.px.w} /Height ${im.px.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.jpeg.length} >>\nstream\n`,
      );
      push(im.jpeg);
      push("\nendstream");
    });
  });
  const count = 3 + n * 3;
  const xref = len;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}

export interface ScannedPage {
  id: string;
  blob: Blob;
  url: string;
  /** Clockwise quarter turns. */
  rotation: 0 | 90 | 180 | 270;
}

/** Turn the reviewed pages (with their rotation) into one PDF. dpi sets the physical page size. */
export async function pagesToPdf(pages: ScannedPage[], dpi: number): Promise<Blob> {
  const images: PdfImage[] = [];
  for (const p of pages) {
    const bmp = await createImageBitmap(p.blob);
    const turned = p.rotation === 90 || p.rotation === 270;
    const c = document.createElement("canvas");
    c.width = turned ? bmp.height : bmp.width;
    c.height = turned ? bmp.width : bmp.height;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((p.rotation * Math.PI) / 180);
    ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
    bmp.close();
    const jpeg = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.85));
    images.push({
      jpeg: new Uint8Array(await jpeg.arrayBuffer()),
      px: { w: c.width, h: c.height },
      pt: { w: (c.width / dpi) * 72, h: (c.height / dpi) * 72 },
    });
    c.width = c.height = 0;
  }
  return buildPdf(images);
}

/* ───────── Dev-only pretend scanner ───────── */

let mockStop = false;
async function mockScan(s: ScanSettings, onPage: (b: Blob) => void) {
  mockStop = false;
  const count = s.source === "flatbed" ? 1 : 3;
  const paper = s.paper === "full" ? PAPERS.A4 : PAPERS[s.paper];
  for (let i = 0; i < count; i++) {
    await new Promise((r) => setTimeout(r, 900));
    if (mockStop) throw new Error("cancelled");
    const scale = 100;
    const c = document.createElement("canvas");
    c.width = Math.round(paper.w * scale);
    c.height = Math.round(paper.h * scale);
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = s.color === "color" ? "#fbf8f1" : "#fafafa";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#1a1a1a";
    ctx.direction = "rtl";
    ctx.textAlign = "right";
    ctx.font = "bold 34px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText("جامعة بغداد — كلية الهندسة", c.width - 70, 110);
    ctx.font = "26px 'IBM Plex Sans Arabic', sans-serif";
    ctx.fillText(`العدد: ${120 + i} / ش.ط`, c.width - 70, 170);
    ctx.fillText("الموضوع: طلب تمديد الإقامة الدراسية", c.width - 70, 230);
    const body = ["نرفق لكم طيّاً طلب الطالب المذكور أعلاه", "للتفضل بالاطلاع واتخاذ ما يلزم بشأنه", "مع التقدير والاحترام"];
    body.forEach((l, k) => ctx.fillText(l, c.width - 70, 320 + k * 52));
    ctx.textAlign = "left";
    ctx.direction = "ltr";
    ctx.font = "22px sans-serif";
    ctx.fillText(`Page ${i + 1} · ${s.dpi} dpi`, 70, c.height - 70);
    onPage(await new Promise<Blob>((res) => c.toBlob((b) => res(b!), "image/jpeg", 0.9)));
  }
  return count;
}
