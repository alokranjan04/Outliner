import type { SearchResult, TagCount } from "@outliner/search";
import type {
  AttachmentInfo,
  OpenedStorage,
  StorageAdapter,
  StorageOp,
} from "@outliner/storage";
import type {
  PutFileRequest,
  RequestBody,
  StorageRequest,
  StorageResponse,
  StoredFile,
} from "./protocol.js";

type Pending = {
  resolve: (response: StorageResponse & { ok: true }) => void;
  reject: (error: Error) => void;
};

/** Search and tag queries answered by the same worker that stores data. */
export interface SearchAdapter {
  search(spaceId: string, query: string): Promise<SearchResult>;
  listTags(spaceId: string): Promise<readonly TagCount[]>;
}

/** Saves and reads file bytes next to the outline (specs/005). */
export interface FileAdapter {
  /** The Space's file with these bytes, if it has one stored. */
  findFile(spaceId: string, sha256: string): Promise<AttachmentInfo | null>;
  /** Stores bytes and metadata; returns the existing record for duplicates. */
  putFile(file: PutFileRequest): Promise<AttachmentInfo>;
  readFile(spaceId: string, attachmentId: string): Promise<StoredFile>;
}

/** Talks to the SQLite worker; requests are answered in order. */
export class WorkerStorageAdapter
  implements StorageAdapter, SearchAdapter, FileAdapter
{
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();

  constructor(private readonly worker: Worker) {
    worker.onmessage = (event: MessageEvent<StorageResponse>) => {
      const response = event.data;
      const waiter = this.pending.get(response.id);
      if (!waiter) {
        return;
      }
      this.pending.delete(response.id);
      if (response.ok) {
        waiter.resolve(response);
      } else {
        waiter.reject(new Error(response.error));
      }
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || "Storage worker failed.");
      this.pending.forEach((waiter) => waiter.reject(error));
      this.pending.clear();
    };
  }

  async open(): Promise<OpenedStorage> {
    const response = await this.send({ type: "open" });
    if (!response.result) {
      throw new Error("Storage worker returned no data.");
    }
    return response.result as OpenedStorage;
  }

  async search(spaceId: string, query: string): Promise<SearchResult> {
    const response = await this.send({ type: "search", spaceId, query });
    return response.result as SearchResult;
  }

  async listTags(spaceId: string): Promise<readonly TagCount[]> {
    const response = await this.send({ type: "listTags", spaceId });
    return response.result as readonly TagCount[];
  }

  async rebuildSearch(): Promise<void> {
    await this.send({ type: "rebuildSearch" });
  }

  async apply(ops: readonly StorageOp[]): Promise<void> {
    await this.send({ type: "apply", ops });
  }

  async findFile(spaceId: string, sha256: string): Promise<AttachmentInfo | null> {
    const response = await this.send({ type: "findFile", spaceId, sha256 });
    return (response.result as AttachmentInfo | null | undefined) ?? null;
  }

  async putFile(file: PutFileRequest): Promise<AttachmentInfo> {
    // Transfer the bytes rather than copying them.
    const response = await this.send({ type: "putFile", ...file }, [file.bytes]);
    return response.result as AttachmentInfo;
  }

  async readFile(spaceId: string, attachmentId: string): Promise<StoredFile> {
    const response = await this.send({ type: "readFile", spaceId, attachmentId });
    return response.result as StoredFile;
  }

  private send(body: RequestBody, transfer: Transferable[] = []) {
    const id = this.nextId++;
    const request = { id, ...body } as StorageRequest;
    return new Promise<StorageResponse & { ok: true }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage(request, transfer);
    });
  }
}
