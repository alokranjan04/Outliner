/// <reference lib="webworker" />
import type { BlobStore } from "@outliner/storage";

const DIRECTORY = "files";

type MovableHandle = FileSystemFileHandle & {
  move?: (name: string) => Promise<void>;
};

/**
 * File bytes in the Origin Private File System, one file per SHA-256 hash
 * (content-addressed, so identical bytes are stored once). Runs in the
 * storage worker, where synchronous access handles are available.
 */
export class OpfsBlobStore implements BlobStore {
  private constructor(private readonly directory: FileSystemDirectoryHandle) {}

  static async open(): Promise<OpfsBlobStore> {
    const root = await navigator.storage.getDirectory();
    return new OpfsBlobStore(
      await root.getDirectoryHandle(DIRECTORY, { create: true }),
    );
  }

  async has(sha256: string): Promise<boolean> {
    return (await this.handle(sha256)) !== undefined;
  }

  async write(sha256: string, bytes: Uint8Array): Promise<void> {
    if (await this.has(sha256)) {
      return;
    }
    // Write under a temporary name, then rename, so a crash never leaves a
    // half-written file under the real hash.
    const partName = `${sha256}.part`;
    const part = (await this.directory.getFileHandle(partName, {
      create: true,
    })) as MovableHandle;
    const access = await part.createSyncAccessHandle();
    try {
      access.truncate(0);
      let offset = 0;
      while (offset < bytes.byteLength) {
        offset += access.write(bytes.subarray(offset), { at: offset });
      }
      access.flush();
    } finally {
      access.close();
    }
    if (typeof part.move === "function") {
      await part.move(sha256);
      return;
    }
    // No rename support: write the final name directly.
    const target = await this.directory.getFileHandle(sha256, { create: true });
    const direct = await target.createSyncAccessHandle();
    try {
      direct.truncate(0);
      direct.write(bytes, { at: 0 });
      direct.flush();
    } finally {
      direct.close();
    }
    await this.directory.removeEntry(partName).catch(() => undefined);
  }

  async read(sha256: string): Promise<Uint8Array | undefined> {
    const handle = await this.handle(sha256);
    if (!handle) {
      return undefined;
    }
    return new Uint8Array(await (await handle.getFile()).arrayBuffer());
  }

  private async handle(sha256: string): Promise<FileSystemFileHandle | undefined> {
    try {
      return await this.directory.getFileHandle(sha256);
    } catch {
      return undefined;
    }
  }
}
