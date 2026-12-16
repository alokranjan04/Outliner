import type { OutlineNode, SpaceSummary } from "@outliner/core";

export type SqlValue = string | number | bigint | null;

/**
 * The minimal synchronous SQLite surface the store needs. Each platform
 * (sqlite-wasm in a browser worker, native SQLite in Tauri or Capacitor)
 * provides one, so the schema and queries stay identical everywhere.
 */
export interface SqlDriver {
  exec(sql: string, params?: readonly SqlValue[]): void;
  selectObjects(
    sql: string,
    params?: readonly SqlValue[],
  ): Array<Record<string, SqlValue>>;
  transaction<T>(work: () => T): T;
}

/**
 * Called by {@link SqliteStore} inside its write transaction, so derived
 * data (such as tags) is saved atomically with the node it comes from.
 */
export interface StoreHooks {
  afterPutNode?(node: OutlineNode): void;
  afterDeleteNode?(spaceId: string, nodeId: string): void;
  /** After migrations ran, with the schema versions before and after. */
  afterMigrate?(fromVersion: number, toVersion: number): void;
}

export type StorageOp =
  | { readonly type: "putSpace"; readonly space: SpaceSummary }
  | { readonly type: "putNode"; readonly node: OutlineNode }
  | {
      readonly type: "deleteNode";
      readonly spaceId: string;
      readonly nodeId: string;
    };

/** What happened when text was extracted from a file for search. */
export type AttachmentTextStatus =
  | "indexed"
  | "truncated"
  | "unsupported"
  | "failed";

/** Metadata for a file attached to a row; the bytes are in a BlobStore. */
export interface AttachmentInfo {
  readonly id: string;
  readonly spaceId: string;
  /** Lowercase hex SHA-256 of the bytes; also their blob store key. */
  readonly sha256: string;
  readonly byteSize: number;
  readonly mimeType: string;
  /** The file's name when it was added. */
  readonly name: string;
  readonly textStatus: AttachmentTextStatus;
  readonly createdAt: number;
}

export interface NewAttachment {
  /** Used only if the Space has no file with the same bytes yet. */
  readonly id: string;
  readonly spaceId: string;
  readonly sha256: string;
  readonly byteSize: number;
  readonly mimeType: string;
  readonly name: string;
  readonly textStatus: AttachmentTextStatus;
  readonly text: string | null;
}

/**
 * Content-addressed storage for file bytes, kept outside SQLite
 * (database-design.md). Keys are SHA-256 hashes, so identical bytes are
 * stored once.
 */
export interface BlobStore {
  has(sha256: string): Promise<boolean>;
  write(sha256: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or undefined when they are missing. */
  read(sha256: string): Promise<Uint8Array | undefined>;
}

export interface StoredSpace {
  readonly space: SpaceSummary;
  readonly nodes: readonly OutlineNode[];
  readonly attachments: readonly AttachmentInfo[];
}

/** Whether data written now will still be there after a reload. */
export type StorageMode = "persistent" | "memory";

export interface OpenedStorage {
  readonly mode: StorageMode;
  /** Why storage fell back to memory, when it did. */
  readonly reason?: string;
  readonly spaces: readonly StoredSpace[];
}

/** Asynchronous boundary the app talks to; implementations may use a worker. */
export interface StorageAdapter {
  open(): Promise<OpenedStorage>;
  apply(ops: readonly StorageOp[]): Promise<void>;
}
