import {
  SpaceCatalog,
  generateOrderKeys,
  type OutlineNode,
} from "@outliner/core";
import {
  PersistenceQueue,
  toStorageOp,
  type SaveStatus,
  type StorageAdapter,
  type StorageMode,
} from "@outliner/storage";
import type { SearchResult, TagCount } from "@outliner/search";
import {
  WorkerStorageAdapter,
  type SearchAdapter,
} from "./storage/worker-storage.js";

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
}

/** Loads saved Spaces and starts saving every change to them. */
export async function openWorkspace(
  adapter: StorageAdapter & SearchAdapter = new WorkerStorageAdapter(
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
