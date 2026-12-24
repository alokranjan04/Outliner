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

export interface StoredSpace {
  readonly space: SpaceSummary;
  readonly nodes: readonly OutlineNode[];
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
