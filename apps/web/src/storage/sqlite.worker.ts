/// <reference lib="webworker" />
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { sha256Hex } from "@outliner/files";
import { SearchIndex } from "@outliner/search";
import {
  MemoryBlobStore,
  SqliteStore,
  createSqliteWasmDriver,
  type BlobStore,
  type SqliteWasmDatabase,
  type StorageMode,
} from "@outliner/storage";
import { OpfsBlobStore } from "./opfs-blob-store.js";
import type {
  StorageRequest,
  StorageResponse,
  StorageResult,
} from "./protocol.js";

const scope = self as unknown as DedicatedWorkerGlobalScope;
const LOCK_NAME = "outliner-storage";
const DB_FILE = "/outliner.sqlite3";

interface OpenStore {
  readonly store: SqliteStore;
  readonly search: SearchIndex;
  readonly blobs: BlobStore;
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
  let blobs: BlobStore = new MemoryBlobStore();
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
      blobs = await OpfsBlobStore.open();
    } catch (error) {
      mode = "memory";
      reason = `This browser can't store data for Outliner (${
        error instanceof Error ? error.message : String(error)
      }), so changes won't be saved.`;
      db = new sqlite3.oo1.DB(":memory:");
      blobs = new MemoryBlobStore();
    }
  }

  const driver = createSqliteWasmDriver(db);
  const search = new SearchIndex(driver);
  const store = new SqliteStore(driver, Date.now, search.hooks);
  store.migrate();
  return reason === undefined
    ? { store, search, blobs, mode }
    : { store, search, blobs, mode, reason };
}

async function handle(
  request: StorageRequest,
  { store, search, blobs, mode, reason }: OpenStore,
): Promise<{ result?: StorageResult; transfer?: Transferable[] }> {
  switch (request.type) {
    case "open":
      return {
        result: {
          mode,
          ...(reason === undefined ? {} : { reason }),
          spaces: store.load(),
        },
      };
    case "apply":
      store.apply(request.ops);
      return {};
    case "search":
      return { result: search.search(request.spaceId, request.query) };
    case "listTags":
      return { result: search.listTags(request.spaceId) };
    case "rebuildSearch":
      search.rebuild();
      return {};
    case "findFile": {
      const found = store.findAttachment(request.spaceId, request.sha256);
      // Only reuse a record whose bytes are actually on this device.
      return {
        result: found && (await blobs.has(found.sha256)) ? found : null,
      };
    }
    case "putFile": {
      const bytes = new Uint8Array(request.bytes);
      // Hash here, next to the store, so the key always matches the bytes.
      const sha256 = await sha256Hex(bytes);
      // Bytes first: metadata never points at a file that isn't there.
      await blobs.write(sha256, bytes);
      const { attachment } = store.putAttachment({
        id: request.attachmentId,
        spaceId: request.spaceId,
        sha256,
        byteSize: bytes.byteLength,
        mimeType: request.mimeType,
        name: request.name,
        textStatus: request.textStatus,
        text: request.text,
      });
      return { result: attachment };
    }
    case "readFile": {
      const attachment = store.getAttachment(request.spaceId, request.attachmentId);
      if (!attachment) {
        throw new Error("This file isn't stored in this Space.");
      }
      const bytes = await blobs.read(attachment.sha256);
      if (!bytes) {
        throw new Error("This file's contents are missing on this device.");
      }
      const buffer = bytes.buffer as ArrayBuffer;
      return { result: { attachment, bytes: buffer }, transfer: [buffer] };
    }
  }
}

scope.onmessage = async (event: MessageEvent<StorageRequest>) => {
  const request = event.data;
  let response: StorageResponse;
  let transfer: Transferable[] = [];
  try {
    opening ??= openStore();
    const handled = await handle(request, await opening);
    transfer = handled.transfer ?? [];
    response =
      handled.result === undefined
        ? { id: request.id, ok: true }
        : { id: request.id, ok: true, result: handled.result };
  } catch (error) {
    response = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  scope.postMessage(response, transfer);
};
