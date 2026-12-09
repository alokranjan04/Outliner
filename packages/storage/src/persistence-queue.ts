import type { CatalogChange } from "@outliner/core";
import type { StorageAdapter, StorageOp } from "./types.js";

export type SaveStatus = "saved" | "saving" | "error";

export interface PersistenceQueueOptions {
  /** Wait this long after the last change before writing. Default 50 ms. */
  readonly delayMs?: number;
  readonly onStatus?: (status: SaveStatus, error?: unknown) => void;
}

/** Turns a catalog change into the storage write that records it. */
export function toStorageOp(change: CatalogChange): StorageOp {
  if (change.type === "space") {
    return { type: "putSpace", space: change.space };
  }
  return change.node
    ? { type: "putNode", node: change.node }
    : { type: "deleteNode", spaceId: change.spaceId, nodeId: change.nodeId };
}

function keyOf(op: StorageOp): string {
  switch (op.type) {
    case "putSpace":
      return `space:${op.space.id}`;
    case "putNode":
      return `node:${op.node.spaceId}:${op.node.id}`;
    case "deleteNode":
      return `node:${op.spaceId}:${op.nodeId}`;
  }
}

/**
 * Collects writes, keeps only the latest one per Space or node, and saves
 * them in one batch shortly after editing pauses. Batches never overlap, and
 * a failed batch is put back in front of newer changes and retried.
 */
export class PersistenceQueue {
  private pending = new Map<string, StorageOp>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight: Promise<void> | undefined;
  private status: SaveStatus = "saved";
  private readonly delayMs: number;

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly options: PersistenceQueueOptions = {},
  ) {
    this.delayMs = options.delayMs ?? 50;
  }

  enqueue(op: StorageOp): void {
    const key = keyOf(op);
    // Re-insert so the map's order reflects the latest write.
    this.pending.delete(key);
    this.pending.set(key, op);
    this.setStatus("saving");
    this.schedule();
  }

  /** Writes everything queued so far; resolves when it is saved. */
  async flush(): Promise<void> {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    while (this.inFlight || this.pending.size > 0) {
      if (this.inFlight) {
        await this.inFlight.catch(() => undefined);
        continue;
      }
      const batch = [...this.pending.values()];
      const keys = [...this.pending.keys()];
      this.pending = new Map();
      this.inFlight = this.adapter.apply(batch);
      try {
        await this.inFlight;
      } catch (error) {
        const newer = this.pending;
        this.pending = new Map();
        keys.forEach((key, index) => this.pending.set(key, batch[index]!));
        newer.forEach((op, key) => {
          this.pending.delete(key);
          this.pending.set(key, op);
        });
        this.setStatus("error", error);
        throw error;
      } finally {
        this.inFlight = undefined;
      }
    }
    this.setStatus("saved");
  }

  get hasUnsavedChanges(): boolean {
    return this.pending.size > 0 || this.inFlight !== undefined;
  }

  private schedule(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.flush().catch(() => {
        // Status already reports the error; retry after a pause.
        this.timer = setTimeout(() => this.schedule(), 2000);
      });
    }, this.delayMs);
  }

  private setStatus(status: SaveStatus, error?: unknown): void {
    if (status !== this.status || status === "error") {
      this.status = status;
      this.options.onStatus?.(status, error);
    }
  }
}
