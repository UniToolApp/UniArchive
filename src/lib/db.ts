/** Tiny IndexedDB layer. Everything stays on this computer (offline). */
import type { ArchiveDoc, Category, Department, UniversityProfile } from "./types";

const DB_NAME = "uniarchive";
const VERSION = 1;
export type StoreName = "docs" | "departments" | "categories" | "files" | "meta";

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of ["docs", "departments", "categories"] as const)
        if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: "id" });
      if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store: StoreName, mode: IDBTransactionMode) {
  const db = await open();
  return db.transaction(store, mode).objectStore(store);
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  return wrap((await tx(store, "readonly")).getAll()) as Promise<T[]>;
}
export async function get<T>(store: StoreName, key: string): Promise<T | undefined> {
  return wrap((await tx(store, "readonly")).get(key)) as Promise<T | undefined>;
}
export async function put<T>(store: StoreName, value: T, key?: string) {
  const s = await tx(store, "readwrite");
  await wrap(key === undefined ? s.put(value) : s.put(value, key));
}
export async function putMany<T>(store: StoreName, values: T[]) {
  const db = await open();
  const t = db.transaction(store, "readwrite");
  const s = t.objectStore(store);
  for (const v of values) s.put(v);
  await new Promise<void>((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
  });
}
export async function del(store: StoreName, key: string) {
  await wrap((await tx(store, "readwrite")).delete(key));
}
export async function clear(store: StoreName) {
  await wrap((await tx(store, "readwrite")).clear());
}

export const files = {
  put: (id: string, blob: Blob) => put("files", blob, id),
  get: (id: string) => get<Blob>("files", id),
  del: (id: string) => del("files", id),
};

export const meta = {
  getProfile: () => get<UniversityProfile>("meta", "profile"),
  setProfile: (p: UniversityProfile) => put("meta", p, "profile"),
};

export type { ArchiveDoc, Category, Department };
