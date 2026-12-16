import type { BlobStore } from "./types.js";

/** Keeps file bytes in memory: for tests and when the browser can't store files. */
export class MemoryBlobStore implements BlobStore {
  private readonly blobs = new Map<string, Uint8Array>();

  async has(sha256: string): Promise<boolean> {
    return this.blobs.has(sha256);
  }

  async write(sha256: string, bytes: Uint8Array): Promise<void> {
    if (!this.blobs.has(sha256)) {
      this.blobs.set(sha256, bytes.slice());
    }
  }

  async read(sha256: string): Promise<Uint8Array | undefined> {
    return this.blobs.get(sha256)?.slice();
  }

  get size(): number {
    return this.blobs.size;
  }
}
