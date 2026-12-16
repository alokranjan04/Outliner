import type { AttachmentInfo, OpenedStorage, StorageOp } from "@outliner/storage";
import type { SearchResult, TagCount } from "@outliner/search";

/** A file to save, sent from the page with its bytes transferred. */
export interface PutFileRequest {
  readonly attachmentId: string;
  readonly spaceId: string;
  readonly name: string;
  readonly mimeType: string;
  readonly bytes: ArrayBuffer;
  readonly text: string | null;
  readonly textStatus: AttachmentInfo["textStatus"];
}

export interface StoredFile {
  readonly attachment: AttachmentInfo;
  readonly bytes: ArrayBuffer;
}

export type RequestBody =
  | { readonly type: "open" }
  | { readonly type: "apply"; readonly ops: readonly StorageOp[] }
  | { readonly type: "search"; readonly spaceId: string; readonly query: string }
  | { readonly type: "listTags"; readonly spaceId: string }
  | { readonly type: "rebuildSearch" }
  | { readonly type: "findFile"; readonly spaceId: string; readonly sha256: string }
  | ({ readonly type: "putFile" } & PutFileRequest)
  | { readonly type: "readFile"; readonly spaceId: string; readonly attachmentId: string };

export type StorageRequest = RequestBody & { readonly id: number };

export type StorageResult =
  | OpenedStorage
  | SearchResult
  | readonly TagCount[]
  | AttachmentInfo
  | StoredFile
  | null;

export type StorageResponse =
  | { readonly id: number; readonly ok: true; readonly result?: StorageResult }
  | { readonly id: number; readonly ok: false; readonly error: string };
