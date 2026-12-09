import {
  OutlineDocument,
  OutlineOperationError,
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

export class SpaceNavigationError extends Error {
  override readonly name = "SpaceNavigationError";
}

export class SpaceCatalog {
  private readonly spaces = new Map<string, SpaceEntry>();
  private activeSpaceId: string | null = null;

  createSpace(id: string, name: string): SpaceSummary {
    if (id.trim() === "") {
      throw new SpaceNavigationError("Space ID must not be empty.");
    }
    if (this.spaces.has(id)) {
      throw new SpaceNavigationError(`Space "${id}" already exists.`);
    }

    const entry: SpaceEntry = {
      name: this.normalizeName(name),
      outline: new OutlineDocument(id),
      selectedNodeId: null,
      navigationHistory: [null],
      historyIndex: 0,
    };
    this.spaces.set(id, entry);
    this.activeSpaceId = id;
    return this.toSummary(id, entry);
  }

  renameSpace(id: string, name: string): SpaceSummary {
    const space = this.requireSpace(id);
    space.name = this.normalizeName(name);
    return this.toSummary(id, space);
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
