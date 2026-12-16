import {
  SpaceCatalog,
  generateOrderKeys,
  type OutlineNode,
} from "@outliner/core";
import {
  MAX_FILE_BYTES,
  fileKind,
  formatBytes,
  isSearchable,
  mimeTypeFor,
  sha256Hex,
} from "@outliner/files";
import {
  PersistenceQueue,
  toStorageOp,
  type AttachmentInfo,
  type AttachmentTextStatus,
  type SaveStatus,
  type StorageAdapter,
  type StorageMode,
} from "@outliner/storage";
import type { SearchResult, TagCount } from "@outliner/search";
import {
  WorkerStorageAdapter,
  type FileAdapter,
  type SearchAdapter,
} from "./storage/worker-storage.js";

/** Thrown by `addFile` for files over the size limit. */
export class FileTooLargeError extends Error {
  override readonly name = "FileTooLargeError";
  constructor(fileName: string) {
    super(`${fileName} is larger than ${formatBytes(MAX_FILE_BYTES)}.`);
  }
}

export interface OpenedFile {
  readonly attachment: AttachmentInfo;
  readonly bytes: Uint8Array;
}

const UI_STATE_KEY = "outliner:ui-state";

interface UiState {
  readonly activeSpaceId: string | null;
  readonly selectedNodeId: string | null;
}

export interface SaveState {
  readonly mode: StorageMode;
  readonly reason?: string;
  readonly status: SaveStatus;
}

export interface Workspace {
  readonly catalog: SpaceCatalog;
  /** Current save state; changes are announced to `subscribeSaveState`. */
  getSaveState(): SaveState;
  subscribeSaveState(listener: () => void): () => void;
  /** Remembers which Space and item are open, for the next visit. */
  rememberLocation(): void;
  /** Searches the active Space after saving pending edits. */
  search(query: string): Promise<SearchResult>;
  /** Tags used in the active Space, after saving pending edits. */
  listTags(): Promise<readonly TagCount[]>;
  /** Metadata of a stored file, by attachment id. */
  getAttachment(attachmentId: string): AttachmentInfo | undefined;
  /**
   * Stores a file in a Space and indexes its text, before any row points at
   * it. Identical bytes already in the Space are reused, not stored again.
   */
  addFile(spaceId: string, file: File): Promise<AttachmentInfo>;
  /** A stored file's bytes, for preview and download. */
  readFile(attachmentId: string): Promise<OpenedFile>;
}

/** Loads saved Spaces and starts saving every change to them. */
export async function openWorkspace(
  adapter: StorageAdapter & SearchAdapter & FileAdapter = new WorkerStorageAdapter(
    new Worker(new URL("./storage/sqlite.worker.ts", import.meta.url), {
      type: "module",
    }),
  ),
): Promise<Workspace> {
  void navigator.storage?.persist?.().catch(() => undefined);

  const opened = await adapter.open();
  const listeners = new Set<() => void>();
  let saveState: SaveState = {
    mode: opened.mode,
    ...(opened.reason === undefined ? {} : { reason: opened.reason }),
    status: "saved",
  };
  const setStatus = (status: SaveStatus) => {
    saveState = { ...saveState, status };
    listeners.forEach((listener) => listener());
  };

  const queue = new PersistenceQueue(adapter, {
    onStatus: (status, error) => {
      if (status === "error") {
        console.error("Saving failed; will retry.", error);
      }
      setStatus(status);
    },
  });

  const attachments = new Map<string, AttachmentInfo>();
  for (const { attachments: stored } of opened.spaces) {
    stored.forEach((attachment) => attachments.set(attachment.id, attachment));
  }

  const catalog = new SpaceCatalog();
  // Subscribe before loading so repairs made during load are saved too.
  catalog.subscribe((change) => queue.enqueue(toStorageOp(change)));
  for (const { space, nodes } of opened.spaces) {
    catalog.loadSpace(space.id, space.name, nodes);
  }
  if (catalog.getSpaces().length === 0) {
    catalog.createSpace(crypto.randomUUID(), "Personal");
  }
  restoreLocation(catalog);

  if (import.meta.env.DEV) {
    generateFromUrl(catalog, queue);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      void queue.flush().catch(() => undefined);
    }
  });

  return {
    catalog,
    getSaveState: () => saveState,
    subscribeSaveState(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async search(query) {
      const spaceId = catalog.getActiveSpace()?.id;
      if (!spaceId) {
        return { nodeIds: [], truncated: false };
      }
      // Index updates ride along with saves, so save first: no stale hits.
      await queue.flush().catch(() => undefined);
      return adapter.search(spaceId, query);
    },
    async listTags() {
      const spaceId = catalog.getActiveSpace()?.id;
      if (!spaceId) {
        return [];
      }
      await queue.flush().catch(() => undefined);
      return adapter.listTags(spaceId);
    },
    getAttachment: (attachmentId) => attachments.get(attachmentId),
    async addFile(spaceId, file) {
      if (file.size > MAX_FILE_BYTES) {
        throw new FileTooLargeError(file.name);
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const existing = await adapter.findFile(spaceId, await sha256Hex(bytes));
      if (existing) {
        attachments.set(existing.id, existing);
        return existing;
      }
      const mimeType = mimeTypeFor(file.name, file.type);
      const kind = fileKind(file.name, mimeType);
      let text: string | null = null;
      let textStatus: AttachmentTextStatus = "unsupported";
      if (isSearchable(kind)) {
        try {
          const { extractText } = await import("./files/document-libs.js");
          text = await extractText(kind, bytes);
          textStatus = "indexed";
        } catch (error) {
          // The file is still stored and can be opened; it just isn't searchable.
          console.warn(`Couldn't read the text of ${file.name}:`, error);
          textStatus = "failed";
        }
      }
      const attachment = await adapter.putFile({
        attachmentId: crypto.randomUUID(),
        spaceId,
        name: file.name,
        mimeType,
        bytes: bytes.buffer as ArrayBuffer,
        text,
        textStatus,
      });
      attachments.set(attachment.id, attachment);
      return attachment;
    },
    async readFile(attachmentId) {
      const known = attachments.get(attachmentId);
      if (!known) {
        throw new Error("This file isn't stored on this device.");
      }
      const stored = await adapter.readFile(known.spaceId, attachmentId);
      return { attachment: stored.attachment, bytes: new Uint8Array(stored.bytes) };
    },
    rememberLocation() {
      const state: UiState = {
        activeSpaceId: catalog.getActiveSpace()?.id ?? null,
        selectedNodeId: catalog.getSelectedNodeId(),
      };
      try {
        localStorage.setItem(UI_STATE_KEY, JSON.stringify(state));
      } catch {
        // Location memory is a convenience; ignore storage failures.
      }
    },
  };
}

/**
 * Development aid for performance checks (test case OUT-002-04): opening
 * `/?generate=100000` creates and saves a Space with that many nodes, as 100
 * sections of equal size. The parameter is then removed from the address so a
 * reload doesn't generate it again.
 */
function generateFromUrl(catalog: SpaceCatalog, queue: PersistenceQueue): void {
  const params = new URLSearchParams(location.search);
  const requested = Number(params.get("generate"));
  if (!Number.isInteger(requested) || requested < 100) {
    return;
  }
  const count = Math.min(requested, 500_000);
  const sections = 100;
  const perSection = Math.floor(count / sections) - 1;
  const spaceId = crypto.randomUUID();
  const sectionKeys = generateOrderKeys(sections);
  const itemKeys = generateOrderKeys(perSection);
  const nodes: OutlineNode[] = [];
  for (let s = 0; s < sections; s++) {
    const sectionId = `${spaceId}:s${s}`;
    nodes.push({
      id: sectionId,
      spaceId,
      parentId: null,
      content: `Section ${s + 1}`,
      order: sectionKeys[s]!,
      isComplete: false,
    });
    for (let i = 0; i < perSection; i++) {
      nodes.push({
        id: `${sectionId}:${i}`,
        spaceId,
        parentId: sectionId,
        content: `Item ${s + 1}.${i + 1}`,
        order: itemKeys[i]!,
        isComplete: false,
      });
    }
  }

  const name = `Large outline (${nodes.length.toLocaleString()})`;
  const space = catalog.loadSpace(spaceId, name, nodes);
  catalog.selectSpace(spaceId);
  queue.enqueue({ type: "putSpace", space });
  for (const node of nodes) {
    queue.enqueue({ type: "putNode", node });
  }

  params.delete("generate");
  const query = params.toString();
  history.replaceState(
    null,
    "",
    `${location.pathname}${query ? `?${query}` : ""}${location.hash}`,
  );
}

function restoreLocation(catalog: SpaceCatalog): void {
  let state: Partial<UiState> | undefined;
  try {
    state = JSON.parse(localStorage.getItem(UI_STATE_KEY) ?? "null") ?? undefined;
  } catch {
    return;
  }
  if (!state?.activeSpaceId || !catalog.getSpace(state.activeSpaceId)) {
    return;
  }
  catalog.selectSpace(state.activeSpaceId);
  const nodeId = state.selectedNodeId;
  if (nodeId && catalog.getActiveOutline()?.getNode(nodeId)) {
    catalog.selectNode(nodeId);
  }
}
