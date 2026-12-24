/// <reference lib="webworker" />
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { SearchIndex } from "@outliner/search";
import {
  SqliteStore,
  createSqliteWasmDriver,
  type SqliteWasmDatabase,
  type StorageMode,
} from "@outliner/storage";
import type { StorageRequest, StorageResponse } from "./protocol.js";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const LOCK_NAME = "outliner-storage";
const DB_FILE = "/outliner.sqlite3";

interface OpenStore {
  readonly store: SqliteStore;
  readonly search: SearchIndex;
  readonly mode: StorageMode;
  readonly reason?: string;
}

let opening: Promise<OpenStore> | undefined;

/**
 * Holds an exclusive Web Lock for this worker's lifetime. OPFS files can
 * only be opened by one tab at a time, so a second tab learns up front that
 * it cannot save instead of failing halfway through.
 */
function claimStorageLock(): Promise<boolean> {
  if (!("locks" in navigator)) {
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    void navigator.locks.request(
      LOCK_NAME,
      { ifAvailable: true },
      (lock) => {
        resolve(lock !== null);
        // Never settle: keep the lock until this worker is gone.
        return lock === null ? undefined : new Promise<never>(() => undefined);
      },
    );
  });
}

/**
 * Deletes the OPFS folder where the removed files feature kept file bytes
 * (specs/005, schema v3). Best effort: nothing reads it any more.
 */
async function removeOldFileStore(): Promise<void> {
  try {
    const root = await navigator.storage.getDirectory();
    await root.removeEntry("files", { recursive: true });
  } catch {
    // Not there, or the browser refused; either way there is nothing to do.
  }
}

async function openStore(): Promise<OpenStore> {
  const sqlite3 = await sqlite3InitModule();
  let db: SqliteWasmDatabase;
  let mode: StorageMode = "persistent";
  let reason: string | undefined;

  if (!(await claimStorageLock())) {
    mode = "memory";
    reason =
      "Outliner is already open in another tab, so changes in this tab won't be saved.";
    db = new sqlite3.oo1.DB(":memory:");
  } else {
    try {
      const pool = await sqlite3.installOpfsSAHPoolVfs({ name: "outliner" });
      db = new pool.OpfsSAHPoolDb(DB_FILE);
      await removeOldFileStore();
    } catch (error) {
      mode = "memory";
      reason = `This browser can't store data for Outliner (${
        error instanceof Error ? error.message : String(error)
      }), so changes won't be saved.`;
      db = new sqlite3.oo1.DB(":memory:");
    }
  }

  const driver = createSqliteWasmDriver(db);
  const search = new SearchIndex(driver);
  const store = new SqliteStore(driver, Date.now, search.hooks);
  store.migrate();
  return reason === undefined
    ? { store, search, mode }
    : { store, search, mode, reason };
}

scope.onmessage = async (event: MessageEvent<StorageRequest>) => {
  const request = event.data;
  let response: StorageResponse;
  try {
    opening ??= openStore();
    const { store, search, mode, reason } = await opening;
    if (request.type === "search") {
      response = {
        id: request.id,
        ok: true,
        result: search.search(request.spaceId, request.query),
      };
    } else if (request.type === "listTags") {
      response = { id: request.id, ok: true, result: search.listTags(request.spaceId) };
    } else if (request.type === "rebuildSearch") {
      search.rebuild();
      response = { id: request.id, ok: true };
    } else if (request.type === "open") {
      response = {
        id: request.id,
        ok: true,
        result: {
          mode,
          ...(reason === undefined ? {} : { reason }),
          spaces: store.load(),
        },
      };
    } else {
      store.apply(request.ops);
      response = { id: request.id, ok: true };
    }
  } catch (error) {
    response = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  scope.postMessage(response);
};
