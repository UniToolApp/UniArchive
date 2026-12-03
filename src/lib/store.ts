import { create } from "zustand";
import * as db from "./db";
import { uid, todayISO } from "./cn";
import { emptyProfile, type ArchiveDoc, type AttachmentMeta, type Category, type Department, type DocKind, type HistoryEntry, type UniversityProfile } from "./types";

interface DataState {
  ready: boolean;
  docs: ArchiveDoc[];
  departments: Department[];
  categories: Category[];
  profile: UniversityProfile;
  load: () => Promise<void>;
  saveDoc: (doc: ArchiveDoc, action?: HistoryEntry["action"], opts?: { silentUndo?: boolean }) => Promise<ArchiveDoc>;
  trash: (ids: string[]) => Promise<void>;
  restore: (ids: string[]) => Promise<void>;
  purge: (ids: string[]) => Promise<void>;
  attach: (docId: string, files: File[], opts?: { scanned?: boolean; ocr?: boolean }) => Promise<void>;
  detach: (docId: string, attId: string) => Promise<void>;
  saveDepartment: (d: Department) => Promise<void>;
  deleteDepartment: (id: string) => Promise<void>;
  saveCategory: (c: Category) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveProfile: (p: UniversityProfile) => Promise<void>;
  wipe: () => Promise<void>;
}

export function newDoc(kind: DocKind = "incoming", patch: Partial<ArchiveDoc> = {}): ArchiveDoc {
  const now = Date.now();
  return {
    id: uid(),
    kind,
    number: "",
    date: todayISO(),
    subject: "",
    summary: "",
    party: "",
    departmentId: null,
    categoryId: null,
    tags: [],
    secrecy: "normal",
    priority: "normal",
    status: kind === "incoming" ? "open" : "archived",
    dueDate: null,
    location: { cabinet: "", shelf: "", box: "" },
    refs: [],
    attachments: [],
    starred: false,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    history: [],
    ...patch,
  };
}

/* ───────────── Undo / redo stack (Ctrl+Z / Ctrl+Y) ───────────── */
interface UndoEntry { undo: () => Promise<void> | void; redo: () => Promise<void> | void }
const undoStack: UndoEntry[] = [];
const redoStack: UndoEntry[] = [];
export function pushUndo(e: UndoEntry) {
  undoStack.push(e);
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
}
export async function undo() {
  const e = undoStack.pop();
  if (!e) return false;
  await e.undo();
  redoStack.push(e);
  return true;
}
export async function redo() {
  const e = redoStack.pop();
  if (!e) return false;
  await e.redo();
  undoStack.push(e);
  return true;
}

const notifyBadges = () => window.dispatchEvent(new Event("uniarchive:badges"));

export const useData = create<DataState>((set, get) => ({
  ready: false,
  docs: [],
  departments: [],
  categories: [],
  profile: emptyProfile,

  load: async () => {
    const [docs, departments, categories, profile] = await Promise.all([
      db.getAll<ArchiveDoc>("docs"),
      db.getAll<Department>("departments"),
      db.getAll<Category>("categories"),
      db.meta.getProfile(),
    ]);
    set({
      ready: true,
      docs,
      departments: departments.sort((a, b) => a.order - b.order),
      categories: categories.sort((a, b) => a.order - b.order),
      profile: { ...emptyProfile, ...(profile ?? {}) },
    });
    notifyBadges();
  },

  saveDoc: async (doc, action = "edited", opts) => {
    const prev = get().docs.find((d) => d.id === doc.id);
    const entry: HistoryEntry = { at: Date.now(), action };
    if (action === "status") entry.note = doc.status;
    const next: ArchiveDoc = { ...doc, updatedAt: Date.now(), history: [...doc.history, entry].slice(-200) };
    await db.put("docs", next);
    set((s) => ({ docs: prev ? s.docs.map((d) => (d.id === doc.id ? next : d)) : [next, ...s.docs] }));
    if (!opts?.silentUndo) {
      pushUndo({
        undo: async () => {
          if (prev) {
            await db.put("docs", prev);
            set((s) => ({ docs: s.docs.map((d) => (d.id === prev.id ? prev : d)) }));
          } else {
            await db.del("docs", next.id);
            set((s) => ({ docs: s.docs.filter((d) => d.id !== next.id) }));
          }
          notifyBadges();
        },
        redo: async () => {
          await db.put("docs", next);
          set((s) => ({ docs: s.docs.some((d) => d.id === next.id) ? s.docs.map((d) => (d.id === next.id ? next : d)) : [next, ...s.docs] }));
          notifyBadges();
        },
      });
    }
    notifyBadges();
    return next;
  },

  trash: async (ids) => {
    const now = Date.now();
    const changed = get().docs.filter((d) => ids.includes(d.id)).map((d) => ({ ...d, deletedAt: now, history: [...d.history, { at: now, action: "trashed" as const }] }));
    await db.putMany("docs", changed);
    set((s) => ({ docs: s.docs.map((d) => changed.find((c) => c.id === d.id) ?? d) }));
    pushUndo({ undo: () => get().restore(ids), redo: () => get().trash(ids) });
    notifyBadges();
  },

  restore: async (ids) => {
    const now = Date.now();
    const changed = get().docs.filter((d) => ids.includes(d.id)).map((d) => ({ ...d, deletedAt: null, history: [...d.history, { at: now, action: "restored" as const }] }));
    await db.putMany("docs", changed);
    set((s) => ({ docs: s.docs.map((d) => changed.find((c) => c.id === d.id) ?? d) }));
    notifyBadges();
  },

  purge: async (ids) => {
    const victims = get().docs.filter((d) => ids.includes(d.id));
    for (const d of victims) {
      for (const a of d.attachments) await db.files.del(a.id);
      await db.del("docs", d.id);
    }
    set((s) => ({ docs: s.docs.filter((d) => !ids.includes(d.id)) }));
    notifyBadges();
  },

  attach: async (docId, files, opts) => {
    const doc = get().docs.find((d) => d.id === docId);
    if (!doc) return;
    const metas: AttachmentMeta[] = [];
    for (const f of files) {
      const m: AttachmentMeta = { id: uid(), name: f.name, type: f.type || guessType(f.name), size: f.size, addedAt: Date.now(), ...(opts?.scanned ? { scanned: true } : {}) };
      await db.files.put(m.id, f);
      metas.push(m);
    }
    await get().saveDoc({ ...doc, attachments: [...doc.attachments, ...metas] }, "attached", { silentUndo: true });
    // Read the new files' text in the background (loaded lazily: the OCR engine is large).
    import("./ocr").then((m) => m.autoOcr(docId, metas, opts?.ocr));
  },

  detach: async (docId, attId) => {
    const doc = get().docs.find((d) => d.id === docId);
    if (!doc) return;
    const att = doc.attachments.find((a) => a.id === attId);
    const blob = att ? await db.files.get(att.id) : undefined;
    await db.files.del(attId);
    await get().saveDoc({ ...doc, attachments: doc.attachments.filter((a) => a.id !== attId) }, "detached", { silentUndo: true });
    if (att && blob)
      pushUndo({
        undo: async () => {
          await db.files.put(att.id, blob);
          const cur = get().docs.find((d) => d.id === docId);
          if (cur) await get().saveDoc({ ...cur, attachments: [...cur.attachments, att] }, "attached", { silentUndo: true });
        },
        redo: () => get().detach(docId, attId),
      });
  },

  saveDepartment: async (d) => {
    await db.put("departments", d);
    set((s) => ({ departments: (s.departments.some((x) => x.id === d.id) ? s.departments.map((x) => (x.id === d.id ? d : x)) : [...s.departments, d]).sort((a, b) => a.order - b.order) }));
  },
  deleteDepartment: async (id) => {
    const dep = get().departments.find((d) => d.id === id);
    await db.del("departments", id);
    set((s) => ({ departments: s.departments.filter((d) => d.id !== id) }));
    if (dep) pushUndo({ undo: () => get().saveDepartment(dep), redo: () => get().deleteDepartment(id) });
  },
  saveCategory: async (c) => {
    await db.put("categories", c);
    set((s) => ({ categories: (s.categories.some((x) => x.id === c.id) ? s.categories.map((x) => (x.id === c.id ? c : x)) : [...s.categories, c]).sort((a, b) => a.order - b.order) }));
  },
  deleteCategory: async (id) => {
    const cats = get().categories;
    const removed = cats.filter((c) => c.id === id || c.parentId === id);
    for (const c of removed) await db.del("categories", c.id);
    set((s) => ({ categories: s.categories.filter((c) => !removed.includes(c)) }));
    pushUndo({ undo: async () => { for (const c of removed) await get().saveCategory(c); }, redo: () => get().deleteCategory(id) });
  },
  saveProfile: async (p) => {
    await db.meta.setProfile(p);
    set({ profile: p });
  },
  wipe: async () => {
    for (const s of ["docs", "departments", "categories", "files", "meta"] as const) await db.clear(s);
    undoStack.length = 0;
    redoStack.length = 0;
    set({ docs: [], departments: [], categories: [], profile: emptyProfile });
    notifyBadges();
  },
}));

export function guessType(name: string) {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf") return "application/pdf";
  if (["png", "jpg", "jpeg", "gif", "webp", "bmp"].includes(ext)) return `image/${ext === "jpg" ? "jpeg" : ext}`;
  if (["tif", "tiff"].includes(ext)) return "image/tiff";
  return "application/octet-stream";
}

export const liveDocs = (docs: ArchiveDoc[]) => docs.filter((d) => !d.deletedAt);

export function nextNumber(docs: ArchiveDoc[], kind: DocKind, prefix: string) {
  const year = new Date().getFullYear();
  let max = 0;
  for (const d of docs) {
    if (d.kind !== kind || !d.date.startsWith(String(year))) continue;
    const m = d.number.match(/(\d+)\s*$/);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix}${max + 1}`;
}

export function needsFollowup(d: ArchiveDoc) {
  return !d.deletedAt && (d.status === "open" || d.status === "inProgress");
}
