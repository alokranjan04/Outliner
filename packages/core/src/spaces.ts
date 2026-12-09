import {
  OutlineDocument,
  OutlineOperationError,
  type OutlineChange,
  type OutlineNode,
} from "./outline.js";

export interface SpaceSummary {
  readonly id: string;
  readonly name: string;
}

interface SpaceEntry {
  name: string;
  readonly outline: OutlineDocument;
  selectedNodeId: string | null;
  navigationHistory: Array<string | null>;
  historyIndex: number;
}

/** A Space was created or renamed, or a node inside a Space changed. */
export type CatalogChange =
  | { readonly type: "space"; readonly space: SpaceSummary }
  | ({ readonly type: "node" } & OutlineChange);

export type CatalogChangeListener = (change: CatalogChange) => void;

export class SpaceNavigationError extends Error {
  override readonly name = "SpaceNavigationError";
}

export class SpaceCatalog {
  private readonly spaces = new Map<string, SpaceEntry>();
  private activeSpaceId: string | null = null;
  private readonly listeners = new Set<CatalogChangeListener>();

  /** Listen for Space and node changes across every Space. */
  subscribe(listener: CatalogChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  createSpace(id: string, name: string): SpaceSummary {
    const summary = this.addSpace(id, name, []);
    this.activeSpaceId = id;
    this.emit({ type: "space", space: summary });
    return summary;
  }

  /**
   * Adds a saved Space and its nodes without reporting them as changes.
   * The first loaded Space becomes active if none is.
   */
  loadSpace(id: string, name: string, nodes: readonly OutlineNode[]): SpaceSummary {
    const summary = this.addSpace(id, name, nodes);
    this.activeSpaceId ??= id;
    return summary;
  }

  renameSpace(id: string, name: string): SpaceSummary {
    const space = this.requireSpace(id);
    space.name = this.normalizeName(name);
    const summary = this.toSummary(id, space);
    this.emit({ type: "space", space: summary });
    return summary;
  }

  getSpaces(): readonly SpaceSummary[] {
    return [...this.spaces].map(([id, space]) => this.toSummary(id, space));
  }

  getSpace(id: string): SpaceSummary | undefined {
    const space = this.spaces.get(id);
    return space ? this.toSummary(id, space) : undefined;
  }

  getActiveSpace(): SpaceSummary | undefined {
    if (this.activeSpaceId === null) {
      return undefined;
    }
    return this.getSpace(this.activeSpaceId);
  }

  getActiveOutline(): OutlineDocument | undefined {
    return this.activeSpaceId === null
      ? undefined
      : this.spaces.get(this.activeSpaceId)?.outline;
  }

  selectSpace(id: string): SpaceSummary {
    const space = this.requireSpace(id);
    this.activeSpaceId = id;
    return this.toSummary(id, space);
  }

  selectNode(id: string | null): void {
    const activeSpace = this.getActiveEntry();
    if (!activeSpace) {
      throw new SpaceNavigationError("Create or select a Space first.");
    }
    if (id !== null && !activeSpace.outline.getNode(id)) {
      throw new OutlineOperationError(
        `Node "${id}" does not exist in the active Space.`,
      );
    }
    if (activeSpace.selectedNodeId === id) {
      return;
    }

    activeSpace.navigationHistory = activeSpace.navigationHistory.slice(
      0,
      activeSpace.historyIndex + 1,
    );
    activeSpace.navigationHistory.push(id);
    activeSpace.historyIndex = activeSpace.navigationHistory.length - 1;
    activeSpace.selectedNodeId = id;
  }

  canGoBack(): boolean {
    const activeSpace = this.getActiveEntry();
    return activeSpace !== undefined && activeSpace.historyIndex > 0;
  }

  canGoForward(): boolean {
    const activeSpace = this.getActiveEntry();
    return (
      activeSpace !== undefined &&
      activeSpace.historyIndex < activeSpace.navigationHistory.length - 1
    );
  }

  goBack(): boolean {
    const activeSpace = this.getActiveEntry();
    if (!activeSpace || activeSpace.historyIndex === 0) {
      return false;
    }
    activeSpace.historyIndex -= 1;
    activeSpace.selectedNodeId =
      activeSpace.navigationHistory[activeSpace.historyIndex] ?? null;
    return true;
  }

  goForward(): boolean {
    const activeSpace = this.getActiveEntry();
    if (
      !activeSpace ||
      activeSpace.historyIndex >= activeSpace.navigationHistory.length - 1
    ) {
      return false;
    }
    activeSpace.historyIndex += 1;
    activeSpace.selectedNodeId =
      activeSpace.navigationHistory[activeSpace.historyIndex] ?? null;
    return true;
  }

  goHome(): void {
    this.selectNode(null);
  }

  getSelectedNodeId(): string | null {
    return this.getActiveEntry()?.selectedNodeId ?? null;
  }

  getBreadcrumbs(): readonly OutlineNode[] {
    const activeSpace = this.getActiveEntry();
    if (!activeSpace || activeSpace.selectedNodeId === null) {
      return [];
    }

    const path: OutlineNode[] = [];
    let node = activeSpace.outline.getNode(activeSpace.selectedNodeId);
    while (node) {
      path.push(node);
      node = node.parentId === null
        ? undefined
        : activeSpace.outline.getNode(node.parentId);
    }
    return path.reverse();
  }

  private addSpace(
    id: string,
    name: string,
    nodes: readonly OutlineNode[],
  ): SpaceSummary {
    if (id.trim() === "") {
      throw new SpaceNavigationError("Space ID must not be empty.");
    }
    if (this.spaces.has(id)) {
      throw new SpaceNavigationError(`Space "${id}" already exists.`);
    }

    const outline = new OutlineDocument(id);
    // Subscribe first so any repairs made while loading are reported.
    outline.subscribe((change) => this.emit({ type: "node", ...change }));
    outline.load(nodes);
    const entry: SpaceEntry = {
      name: this.normalizeName(name),
      outline,
      selectedNodeId: null,
      navigationHistory: [null],
      historyIndex: 0,
    };
    this.spaces.set(id, entry);
    return this.toSummary(id, entry);
  }

  private emit(change: CatalogChange): void {
    this.listeners.forEach((listener) => listener(change));
  }

  private getActiveEntry(): SpaceEntry | undefined {
    return this.activeSpaceId === null
      ? undefined
      : this.spaces.get(this.activeSpaceId);
  }

  private requireSpace(id: string): SpaceEntry {
    const space = this.spaces.get(id);
    if (!space) {
      throw new SpaceNavigationError(`Space "${id}" does not exist.`);
    }
    return space;
  }

  private normalizeName(name: string): string {
    const normalized = name.trim();
    if (normalized === "") {
      throw new SpaceNavigationError("Space name must not be empty.");
    }
    return normalized;
  }

  private toSummary(id: string, space: SpaceEntry): SpaceSummary {
    return { id, name: space.name };
  }
}
