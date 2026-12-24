import type { OpenedStorage, StorageOp } from "@outliner/storage";
import type { SearchResult, TagCount } from "@outliner/search";

export type StorageRequest =
  | { readonly id: number; readonly type: "open" }
  | { readonly id: number; readonly type: "apply"; readonly ops: readonly StorageOp[] }
  | {
      readonly id: number;
      readonly type: "search";
      readonly spaceId: string;
      readonly query: string;
    }
  | { readonly id: number; readonly type: "listTags"; readonly spaceId: string }
  | { readonly id: number; readonly type: "rebuildSearch" };

export type StorageResult = OpenedStorage | SearchResult | readonly TagCount[];

export type StorageResponse =
  | { readonly id: number; readonly ok: true; readonly result?: StorageResult }
  | { readonly id: number; readonly ok: false; readonly error: string };
