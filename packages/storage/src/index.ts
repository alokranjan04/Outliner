export { MIGRATIONS, SCHEMA_VERSION } from "./schema.js";
export {
  MAX_ATTACHMENT_TEXT,
  SqliteStore,
  StorageError,
} from "./sqlite-store.js";
export { MemoryBlobStore } from "./memory-blob-store.js";
export {
  createSqliteWasmDriver,
  type SqliteWasmDatabase,
} from "./sqlite-wasm-driver.js";
export {
  PersistenceQueue,
  toStorageOp,
  type PersistenceQueueOptions,
  type SaveStatus,
} from "./persistence-queue.js";
export type {
  AttachmentInfo,
  AttachmentTextStatus,
  BlobStore,
  NewAttachment,
  OpenedStorage,
  SqlDriver,
  SqlValue,
  StorageAdapter,
  StorageMode,
  StorageOp,
  StoreHooks,
  StoredSpace,
} from "./types.js";
