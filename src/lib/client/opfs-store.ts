"use client";

import { workspaceSchema, type Workspace } from "@/lib/domain";

export type LocalWorkspaceRecord = {
  userId: string;
  state: Workspace;
  baseRevision: number;
  dirtyLocal: boolean;
  updatedAt: string;
};

const DB_NAME = "videlity-hybrid-store";
const STORE_NAME = "workspaces";
const OPFS_PREFIX = "videlity-workspace-";

function safeUserKey(userId: string): string | null {
  return /^[0-9a-f-]{36}$/i.test(userId) || /^[a-zA-Z0-9_-]{3,80}$/.test(userId)
    ? userId
    : null;
}

async function readOpfs(userId: string): Promise<LocalWorkspaceRecord | null> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== "function"
  )
    return null;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(`${OPFS_PREFIX}${userId}.json`);
    const file = await handle.getFile();
    const parsed = JSON.parse(await file.text()) as LocalWorkspaceRecord;
    if (parsed?.userId !== userId) return null;
    return {
      ...parsed,
      state: workspaceSchema.parse(parsed.state),
    };
  } catch {
    return null;
  }
}

async function writeOpfs(record: LocalWorkspaceRecord): Promise<boolean> {
  if (
    typeof navigator === "undefined" ||
    !navigator.storage ||
    typeof navigator.storage.getDirectory !== "function"
  )
    return false;
  try {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle(`${OPFS_PREFIX}${record.userId}.json`, {
      create: true,
    });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(record));
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

function openIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE_NAME)) {
          req.result.createObjectStore(STORE_NAME, { keyPath: "userId" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdb(userId: string): Promise<LocalWorkspaceRecord | null> {
  const db = await openIdb();
  if (!db) return null;
  try {
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(userId);
      req.onsuccess = () => {
        const value = req.result as LocalWorkspaceRecord | undefined;
        if (!value || value.userId !== userId) {
          resolve(null);
          return;
        }
        try {
          resolve({ ...value, state: workspaceSchema.parse(value.state) });
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } finally {
    db.close();
  }
}

async function writeIdb(record: LocalWorkspaceRecord): Promise<void> {
  const db = await openIdb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
}

function parseTimestamp(iso: string | undefined): number {
  const value = iso ? Date.parse(iso) : 0;
  return Number.isFinite(value) ? value : 0;
}

export async function readLocalWorkspace(
  userId: string,
): Promise<LocalWorkspaceRecord | null> {
  const safeId = safeUserKey(userId);
  if (!safeId) return null;
  const [opfsRecord, idbRecord] = await Promise.all([
    readOpfs(safeId),
    readIdb(safeId),
  ]);
  if (opfsRecord && idbRecord) {
    return parseTimestamp(idbRecord.updatedAt) >
      parseTimestamp(opfsRecord.updatedAt)
      ? idbRecord
      : opfsRecord;
  }
  return opfsRecord ?? idbRecord;
}

export async function writeLocalWorkspace(
  record: LocalWorkspaceRecord,
): Promise<void> {
  const safeId = safeUserKey(record.userId);
  if (!safeId) return;
  const normalized: LocalWorkspaceRecord = {
    ...record,
    userId: safeId,
    state: workspaceSchema.parse(record.state),
  };
  await Promise.all([writeOpfs(normalized), writeIdb(normalized)]);
}
