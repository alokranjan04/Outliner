import type { OpenedStorage, StorageOp } from "@outliner/storage";

export type StorageRequest =
  | { readonly id: number; readonly type: "open" }
  | { readonly id: number; readonly type: "apply"; readonly ops: readonly StorageOp[] };

export type StorageResponse =
  | { readonly id: number; readonly ok: true; readonly result?: OpenedStorage }
  | { readonly id: number; readonly ok: false; readonly error: string };
