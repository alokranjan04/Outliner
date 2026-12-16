import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

export interface OutlineNode {
  readonly id: string;
  readonly spaceId: string;
  readonly parentId: string | null;
  readonly content: string;
  readonly order: string;
  readonly isComplete: boolean;
  /**
   * The file this row stands for, if any (specs/005-files-and-folders.md).
   * The row's text is its label; the bytes live in the attachment store.
   */
  readonly attachmentId?: string;
}

interface HistoryEntry {
  readonly nodeId: string;
  readonly before: OutlineNode | undefined;
  readonly after: OutlineNode | undefined;
}

/** One undo step: every node change made by a single user action. */
type HistoryStep = readonly HistoryEntry[];

/** A node was written (`node` set) or removed (`node` undefined). */
export interface OutlineChange {
  readonly spaceId: string;
  readonly nodeId: string;
  readonly node: OutlineNode | undefined;
}

export type OutlineChangeListener = (change: OutlineChange) => void;

export class OutlineOperationError extends Error {
  override readonly name = "OutlineOperationError";
}

/** Undo steps kept per outline unless the constructor says otherwise. */
export const DEFAULT_HISTORY_LIMIT = 100;

export interface OutlineDocumentOptions {
  /** How many undo steps to keep; older ones are dropped. */
  readonly historyLimit?: number;
}

export class OutlineDocument {
  private readonly nodes = new Map<string, OutlineNode>();
  /** Parent id (null = top level) to child ids, so lookups avoid full scans. */
  private readonly childIds = new Map<string | null, Set<string>>();
  private readonly undoStack: HistoryStep[] = [];
  private readonly redoStack: HistoryStep[] = [];
  private openStep: HistoryEntry[] | null = null;
  private readonly listeners = new Set<OutlineChangeListener>();
  private readonly historyLimit: number;

  constructor(
    readonly spaceId: string,
    options: OutlineDocumentOptions = {},
  ) {
    if (spaceId.trim() === "") {
      throw new OutlineOperationError("Space ID must not be empty.");
    }
    this.historyLimit = Math.max(1, options.historyLimit ?? DEFAULT_HISTORY_LIMIT);
  }

  /** Listen for every node write, including undo and redo. */
  subscribe(listener: OutlineChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Fills an empty document from saved nodes without recording history or
   * notifying listeners. Nodes whose parent is missing, or that sit in a
   * parent cycle, are moved to the top level (and reported as changes) so
   * nothing becomes unreachable.
   */
  load(nodes: readonly OutlineNode[]): void {
    if (this.nodes.size > 0) {
      throw new OutlineOperationError("Can only load into an empty outline.");
    }
    for (const node of nodes) {
      if (node.spaceId !== this.spaceId) {
        throw new OutlineOperationError(
          `Node "${node.id}" belongs to another Space.`,
        );
      }
      this.put(copyNode(node));
    }

    const repaired: string[] = [];
    for (const node of [...this.nodes.values()].sort((left, right) =>
      compareText(left.id, right.id),
    )) {
      if (!this.isReachableFromRoot(node.id)) {
        const siblings = this.sortedSiblings(null);
        this.put({
          ...node,
          parentId: null,
          order: this.keyAt(siblings, siblings.length),
        });
        repaired.push(node.id);
      }
    }
    repaired.forEach((id) => this.emit(id));
  }

  getNode(id: string): OutlineNode | undefined {
    const node = this.nodes.get(id);
    return node ? copyNode(node) : undefined;
  }

  getChildren(parentId: string | null): readonly OutlineNode[] {
    return this.sortedSiblings(parentId).map(copyNode);
  }

  hasChildren(id: string): boolean {
    return (this.childIds.get(id)?.size ?? 0) > 0;
  }

  get size(): number {
    return this.nodes.size;
  }

  /**
   * Runs `work` as one undo step: every change it makes is undone and redone
   * together. Nested calls join the outer step.
   */
  transaction<T>(work: () => T): T {
    if (this.openStep) {
      return work();
    }
    const step: HistoryEntry[] = [];
    this.openStep = step;
    try {
      return work();
    } finally {
      this.openStep = null;
      if (step.length > 0) {
        this.pushUndoStep(step);
      }
    }
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  createNode(
    id: string,
    content: string,
    parentId: string | null = null,
    index?: number,
    attachmentId?: string,
  ): OutlineNode {
    if (id.trim() === "") {
      throw new OutlineOperationError("Node ID must not be empty.");
    }
    if (this.nodes.has(id)) {
      throw new OutlineOperationError(`Node "${id}" already exists.`);
    }
    this.assertParentExists(parentId);

    const siblings = this.sortedSiblings(parentId);
    const insertionIndex = index ?? siblings.length;
    this.assertValidIndex(insertionIndex, siblings.length);
    const node: OutlineNode = {
      id,
      spaceId: this.spaceId,
      parentId,
      content,
      order: this.keyAt(siblings, insertionIndex),
      isComplete: false,
      ...(attachmentId === undefined ? {} : { attachmentId }),
    };

    this.put(node);
    this.recordChange(id, undefined, node);
    return copyNode(node);
  }

  editContent(id: string, content: string): OutlineNode {
    const before = this.requireNode(id);
    if (before.content === content) {
      return copyNode(before);
    }

    const after = { ...before, content };
    this.put(after);
    this.recordChange(id, before, after);
    return copyNode(after);
  }

  setCompleted(id: string, isComplete: boolean): OutlineNode {
    const before = this.requireNode(id);
    if (before.isComplete === isComplete) {
      return copyNode(before);
    }

    const after = { ...before, isComplete };
    this.put(after);
    this.recordChange(id, before, after);
    return copyNode(after);
  }

  moveNode(id: string, parentId: string | null, index?: number): OutlineNode {
    const before = this.requireNode(id);
    this.assertParentExists(parentId);
    this.assertNoCycle(id, parentId);

    const oldIndex = this.sortedSiblings(before.parentId).findIndex(
      (sibling) => sibling.id === id,
    );
    const targetSiblings = this.sortedSiblings(parentId).filter(
      (sibling) => sibling.id !== id,
    );
    const insertionIndex = index ?? targetSiblings.length;
    this.assertValidIndex(insertionIndex, targetSiblings.length);

    if (before.parentId === parentId && insertionIndex === oldIndex) {
      return copyNode(before);
    }

    const after: OutlineNode = {
      ...before,
      parentId,
      order: this.keyAt(targetSiblings, insertionIndex),
    };
    this.put(after);
    this.recordChange(id, before, after);
    return copyNode(after);
  }

  indentNode(id: string): OutlineNode {
    const node = this.requireNode(id);
    const siblings = this.sortedSiblings(node.parentId);
    const currentIndex = siblings.findIndex((sibling) => sibling.id === id);
    const previousSibling = siblings[currentIndex - 1];
    if (!previousSibling) {
      throw new OutlineOperationError(
        "Cannot indent a node without a preceding sibling.",
      );
    }

    const childCount = this.sortedSiblings(previousSibling.id).length;
    return this.moveNode(id, previousSibling.id, childCount);
  }

  outdentNode(id: string): OutlineNode {
    const node = this.requireNode(id);
    if (node.parentId === null) {
      throw new OutlineOperationError("Cannot outdent a top-level node.");
    }
    const parent = this.requireNode(node.parentId);
    const parentIndex = this.sortedSiblings(parent.parentId).findIndex(
      (sibling) => sibling.id === parent.id,
    );
    return this.moveNode(id, parent.parentId, parentIndex + 1);
  }

  /** Deletes a node, moving its children up into the place it occupied. */
  removeNode(id: string): void {
    this.transaction(() => {
      const node = this.requireNode(id);
      const index = this.sortedSiblings(node.parentId).findIndex(
        (sibling) => sibling.id === id,
      );
      const children = this.sortedSiblings(id);
      children.forEach((child, offset) => {
        // Insert after the node itself so the node keeps its index until deleted.
        this.moveNode(child.id, node.parentId, index + 1 + offset);
      });
      this.deleteNode(id);
    });
  }

  deleteNode(id: string): void {
    const before = this.requireNode(id);
    if (this.hasChildren(id)) {
      throw new OutlineOperationError("Cannot delete a node that has children.");
    }
    this.drop(id);
    this.recordChange(id, before, undefined);
  }

  /** Reverts the last undo step. Returns the ids of the nodes it changed. */
  undo(): readonly string[] | false {
    return this.replay(this.undoStack, this.redoStack, "before");
  }

  /** Re-applies the last undone step. Returns the ids of the nodes it changed. */
  redo(): readonly string[] | false {
    return this.replay(this.redoStack, this.undoStack, "after");
  }

  private replay(
    from: HistoryStep[],
    to: HistoryStep[],
    side: "before" | "after",
  ): readonly string[] | false {
    if (this.openStep) {
      throw new OutlineOperationError("Cannot undo or redo inside a transaction.");
    }
    const step = from.pop();
    if (!step) {
      return false;
    }
    // Undo walks the step backwards; redo walks it forwards.
    const entries = side === "before" ? [...step].reverse() : step;
    const applied: HistoryEntry[] = [];
    try {
      for (const entry of entries) {
        this.restoreNode(entry.nodeId, entry[side]);
        applied.push(entry);
      }
    } catch (error) {
      // Put back what was already replayed so the outline is unchanged.
      const opposite = side === "before" ? "after" : "before";
      for (const entry of applied.reverse()) {
        this.restoreNode(entry.nodeId, entry[opposite]);
      }
      from.push(step);
      throw error;
    }
    to.push(step);
    return entries.map((entry) => entry.nodeId);
  }

  private sortedSiblings(parentId: string | null): OutlineNode[] {
    const ids = this.childIds.get(parentId);
    if (!ids) {
      return [];
    }
    const siblings: OutlineNode[] = [];
    ids.forEach((id) => siblings.push(this.nodes.get(id)!));
    return siblings.sort(
      (left, right) =>
        compareText(left.order, right.order) || compareText(left.id, right.id),
    );
  }

  /** Stores a node, keeping the parent-to-children index in step. */
  private put(node: OutlineNode): void {
    const previous = this.nodes.get(node.id);
    if (previous && previous.parentId !== node.parentId) {
      this.childIds.get(previous.parentId)?.delete(node.id);
    }
    let siblings = this.childIds.get(node.parentId);
    if (!siblings) {
      siblings = new Set();
      this.childIds.set(node.parentId, siblings);
    }
    siblings.add(node.id);
    this.nodes.set(node.id, node);
  }

  private drop(id: string): void {
    const node = this.nodes.get(id);
    if (node) {
      this.childIds.get(node.parentId)?.delete(id);
      this.nodes.delete(id);
    }
  }

  private keyAt(siblings: readonly OutlineNode[], index: number): string {
    return generateKeyBetween(
      siblings[index - 1]?.order ?? null,
      siblings[index]?.order ?? null,
    );
  }

  private assertParentExists(parentId: string | null): void {
    if (parentId !== null && !this.nodes.has(parentId)) {
      throw new OutlineOperationError(`Parent node "${parentId}" does not exist.`);
    }
  }

  private assertNoCycle(nodeId: string, parentId: string | null): void {
    let ancestorId = parentId;
    while (ancestorId !== null) {
      if (ancestorId === nodeId) {
        throw new OutlineOperationError("A node cannot be moved beneath itself.");
      }
      ancestorId = this.requireNode(ancestorId).parentId;
    }
  }

  private assertValidIndex(index: number, siblingCount: number): void {
    if (!Number.isInteger(index) || index < 0 || index > siblingCount) {
      throw new OutlineOperationError(
        `Insertion index must be an integer from 0 to ${siblingCount}.`,
      );
    }
  }

  private requireNode(id: string): OutlineNode {
    const node = this.nodes.get(id);
    if (!node) {
      throw new OutlineOperationError(`Node "${id}" does not exist.`);
    }
    return node;
  }

  private recordChange(
    nodeId: string,
    before: OutlineNode | undefined,
    after: OutlineNode | undefined,
  ): void {
    const entry: HistoryEntry = {
      nodeId,
      before: before ? copyNode(before) : undefined,
      after: after ? copyNode(after) : undefined,
    };
    if (this.openStep) {
      this.openStep.push(entry);
    } else {
      this.pushUndoStep([entry]);
    }
    this.emit(nodeId);
  }

  /** A new change: record it, forget anything undone, respect the limit. */
  private pushUndoStep(step: HistoryStep): void {
    this.undoStack.push(step);
    if (this.undoStack.length > this.historyLimit) {
      this.undoStack.splice(0, this.undoStack.length - this.historyLimit);
    }
    this.redoStack.length = 0;
  }

  private emit(nodeId: string): void {
    if (this.listeners.size === 0) {
      return;
    }
    const node = this.nodes.get(nodeId);
    const change: OutlineChange = {
      spaceId: this.spaceId,
      nodeId,
      node: node ? copyNode(node) : undefined,
    };
    this.listeners.forEach((listener) => listener(change));
  }

  private isReachableFromRoot(id: string): boolean {
    const seen = new Set<string>();
    let current = this.nodes.get(id);
    while (current) {
      if (seen.has(current.id)) {
        return false;
      }
      seen.add(current.id);
      if (current.parentId === null) {
        return true;
      }
      current = this.nodes.get(current.parentId);
    }
    return false;
  }

  private restoreNode(id: string, node: OutlineNode | undefined): void {
    if (!node) {
      if (this.hasChildren(id)) {
        throw new OutlineOperationError(
          "Cannot undo node creation while the node still has children.",
        );
      }
      this.drop(id);
      this.emit(id);
      return;
    }

    this.assertParentExists(node.parentId);
    this.assertNoCycle(id, node.parentId);
    this.put(copyNode(node));
    this.emit(id);
  }
}

function copyNode(node: OutlineNode): OutlineNode {
  return { ...node };
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** `count` ascending order keys, for building many sibling nodes at once. */
export function generateOrderKeys(count: number): string[] {
  return generateNKeysBetween(null, null, count);
}
