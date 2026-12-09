/// <reference lib="webworker" />
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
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
    } catch (error) {
      mode = "memory";
      reason = `This browser can't store data for Outliner (${
        error instanceof Error ? error.message : String(error)
      }), so changes won't be saved.`;
      db = new sqlite3.oo1.DB(":memory:");
    }
  }

  const store = new SqliteStore(createSqliteWasmDriver(db));
  store.migrate();
  return reason === undefined ? { store, mode } : { store, mode, reason };
}

scope.onmessage = async (event: MessageEvent<StorageRequest>) => {
  const request = event.data;
  let response: StorageResponse;
  try {
    opening ??= openStore();
    const { store, mode, reason } = await opening;
    if (request.type === "open") {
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
