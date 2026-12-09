import { generateKeyBetween } from "fractional-indexing";

export interface OutlineNode {
  readonly id: string;
  readonly spaceId: string;
  readonly parentId: string | null;
  readonly content: string;
  readonly order: string;
  readonly isComplete: boolean;
}

interface HistoryEntry {
  readonly nodeId: string;
  readonly before: OutlineNode | undefined;
  readonly after: OutlineNode | undefined;
}

export class OutlineOperationError extends Error {
  override readonly name = "OutlineOperationError";
}

export class OutlineDocument {
  private readonly nodes = new Map<string, OutlineNode>();
  private readonly undoStack: HistoryEntry[] = [];
  private readonly redoStack: HistoryEntry[] = [];

  constructor(readonly spaceId: string) {
    if (spaceId.trim() === "") {
      throw new OutlineOperationError("Space ID must not be empty.");
    }
  }

  getNode(id: string): OutlineNode | undefined {
    const node = this.nodes.get(id);
    return node ? copyNode(node) : undefined;
  }

  getChildren(parentId: string | null): readonly OutlineNode[] {
    return this.sortedSiblings(parentId).map(copyNode);
  }

  createNode(
    id: string,
    content: string,
    parentId: string | null = null,
    index?: number,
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
    };

    this.nodes.set(id, node);
    this.recordChange(id, undefined, node);
    return copyNode(node);
  }

  editContent(id: string, content: string): OutlineNode {
    const before = this.requireNode(id);
    if (before.content === content) {
      return copyNode(before);
    }

    const after = { ...before, content };
    this.nodes.set(id, after);
    this.recordChange(id, before, after);
    return copyNode(after);
  }

  setCompleted(id: string, isComplete: boolean): OutlineNode {
    const before = this.requireNode(id);
    if (before.isComplete === isComplete) {
      return copyNode(before);
    }

    const after = { ...before, isComplete };
    this.nodes.set(id, after);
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
    this.nodes.set(id, after);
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
  }

  deleteNode(id: string): void {
    const before = this.requireNode(id);
    if (this.sortedSiblings(id).length > 0) {
      throw new OutlineOperationError("Cannot delete a node that has children.");
    }
    this.nodes.delete(id);
    this.recordChange(id, before, undefined);
  }

  undo(): boolean {
    const entry = this.undoStack.pop();
    if (!entry) {
      return false;
    }

    try {
      this.restoreNode(entry.nodeId, entry.before);
    } catch (error) {
      this.undoStack.push(entry);
      throw error;
    }
    this.redoStack.push(entry);
    return true;
  }

  redo(): boolean {
    const entry = this.redoStack.pop();
    if (!entry) {
      return false;
    }

    try {
      this.restoreNode(entry.nodeId, entry.after);
    } catch (error) {
      this.redoStack.push(entry);
      throw error;
    }
    this.undoStack.push(entry);
    return true;
  }

  private sortedSiblings(parentId: string | null): OutlineNode[] {
    return [...this.nodes.values()]
      .filter((node) => node.parentId === parentId)
      .sort(
        (left, right) =>
          compareText(left.order, right.order) || compareText(left.id, right.id),
      );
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
    this.undoStack.push({
      nodeId,
      before: before ? copyNode(before) : undefined,
      after: after ? copyNode(after) : undefined,
    });
    this.redoStack.length = 0;
  }

  private restoreNode(id: string, node: OutlineNode | undefined): void {
    if (!node) {
      if ([...this.nodes.values()].some((candidate) => candidate.parentId === id)) {
        throw new OutlineOperationError(
          "Cannot undo node creation while the node still has children.",
        );
      }
      this.nodes.delete(id);
      return;
    }

    this.assertParentExists(node.parentId);
    this.assertNoCycle(id, node.parentId);
    this.nodes.set(id, copyNode(node));
  }
}

function copyNode(node: OutlineNode): OutlineNode {
  return { ...node };
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}
