export type DocKind = "incoming" | "outgoing" | "internal" | "decision" | "circular" | "certificate";
export type DocStatus = "open" | "inProgress" | "done" | "archived";
export type Secrecy = "normal" | "confidential" | "secret";
export type Priority = "normal" | "urgent" | "veryUrgent";

export interface AttachmentMeta {
  id: string;
  name: string;
  type: string;
  size: number;
  addedAt: number;
  /** Text read from the file (OCR or the PDF's own text). Pages separated by \f. */
  text?: string;
  ocrAt?: number;
  ocrFailed?: boolean;
  /** Came from the scanner inside the app. */
  scanned?: boolean;
}

export interface HistoryEntry {
  at: number;
  action: "created" | "edited" | "status" | "attached" | "detached" | "restored" | "trashed";
  note?: string;
}

export interface ArchiveDoc {
  id: string;
  kind: DocKind;
  /** Letter / reference number, e.g. "ت/1234". */
  number: string;
  /** ISO yyyy-mm-dd */
  date: string;
  subject: string;
  summary: string;
  /** The outside party: sender for incoming, recipient for outgoing. */
  party: string;
  departmentId: string | null;
  categoryId: string | null;
  tags: string[];
  secrecy: Secrecy;
  priority: Priority;
  status: DocStatus;
  dueDate: string | null;
  location: { cabinet: string; shelf: string; box: string };
  refs: string[];
  attachments: AttachmentMeta[];
  starred: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  history: HistoryEntry[];
}

export interface Department {
  id: string;
  name: string;
  code: string;
  head: string;
  color: string;
  order: number;
}

export interface Category {
  id: string;
  name: string;
  code: string;
  color: string;
  parentId: string | null;
  retentionYears: number;
  order: number;
}

export interface UniversityProfile {
  name: string;
  nameEn: string;
  unit: string;
  president: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  logo: string | null;
  incomingPrefix: string;
  outgoingPrefix: string;
}

export const emptyProfile: UniversityProfile = {
  name: "",
  nameEn: "",
  unit: "",
  president: "",
  address: "",
  phone: "",
  email: "",
  website: "",
  logo: null,
  incomingPrefix: "و/",
  outgoingPrefix: "ص/",
};

export const DOC_KINDS: DocKind[] = ["incoming", "outgoing", "internal", "decision", "circular", "certificate"];
export const STATUSES: DocStatus[] = ["open", "inProgress", "done", "archived"];
export const SECRECY: Secrecy[] = ["normal", "confidential", "secret"];
export const PRIORITIES: Priority[] = ["normal", "urgent", "veryUrgent"];
export const SWATCHES = ["#2e7d57", "#2b5fb3", "#c25e10", "#7c4dbb", "#b42318", "#0e7c86", "#9a5b0b", "#4a5363"];
