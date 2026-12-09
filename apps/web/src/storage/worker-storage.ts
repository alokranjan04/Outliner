import type {
  OpenedStorage,
  StorageAdapter,
  StorageOp,
} from "@outliner/storage";
import type { StorageRequest, StorageResponse } from "./protocol.js";

type Pending = {
  resolve: (response: StorageResponse & { ok: true }) => void;
  reject: (error: Error) => void;
};

type RequestBody =
  | { readonly type: "open" }
  | { readonly type: "apply"; readonly ops: readonly StorageOp[] };

/** Talks to the SQLite worker; requests are answered in order. */
export class WorkerStorageAdapter implements StorageAdapter {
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
    return response.result;
  }

  async apply(ops: readonly StorageOp[]): Promise<void> {
    await this.send({ type: "apply", ops });
  }

  private send(body: RequestBody) {
    const id = this.nextId++;
    const request = { id, ...body } as StorageRequest;
    return new Promise<StorageResponse & { ok: true }>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage(request);
    });
  }
}
