import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PersistenceQueue,
  type SaveStatus,
  type StorageAdapter,
  type StorageOp,
} from "../src/index.js";

const space = (name: string): StorageOp => ({
  type: "putSpace",
  space: { id: "s1", name },
});
const nodeOp = (id: string, content: string): StorageOp => ({
  type: "putNode",
  node: {
    id,
    spaceId: "s1",
    parentId: null,
    content,
    order: "a0",
    isComplete: false,
  },
});

function fakeAdapter() {
  const batches: StorageOp[][] = [];
  let failNext = false;
  const adapter: StorageAdapter = {
    open: vi.fn(),
    apply: vi.fn(async (ops: readonly StorageOp[]) => {
      if (failNext) {
        failNext = false;
        throw new Error("disk full");
      }
      batches.push([...ops]);
    }),
  };
  return { adapter, batches, failOnce: () => (failNext = true) };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("PersistenceQueue", () => {
  it("batches changes after a pause and keeps the latest per key", async () => {
    const { adapter, batches } = fakeAdapter();
    const statuses: SaveStatus[] = [];
    const queue = new PersistenceQueue(adapter, {
      delayMs: 50,
      onStatus: (status) => statuses.push(status),
    });

    queue.enqueue(space("One"));
    queue.enqueue(nodeOp("n", "first"));
    queue.enqueue(nodeOp("n", "second"));
    expect(batches).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(60);
    expect(batches).toEqual([[space("One"), nodeOp("n", "second")]]);
    expect(statuses).toEqual(["saving", "saved"]);
    expect(queue.hasUnsavedChanges).toBe(false);
  });

  it("keeps a failed batch, reports the error, and saves it on retry", async () => {
    const { adapter, batches, failOnce } = fakeAdapter();
    const statuses: SaveStatus[] = [];
    const queue = new PersistenceQueue(adapter, {
      onStatus: (status) => statuses.push(status),
    });

    failOnce();
    queue.enqueue(nodeOp("a", "A"));
    await expect(queue.flush()).rejects.toThrow("disk full");
    expect(queue.hasUnsavedChanges).toBe(true);

    queue.enqueue(nodeOp("b", "B"));
    await queue.flush();
    expect(batches).toEqual([[nodeOp("a", "A"), nodeOp("b", "B")]]);
    expect(statuses).toEqual(["saving", "error", "saving", "saved"]);
  });
});
