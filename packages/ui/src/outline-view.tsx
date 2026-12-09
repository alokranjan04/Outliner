import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

export interface OutlineViewNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly content: string;
  readonly order: string;
  readonly isComplete: boolean;
}

export interface OutlineFocusRequest {
  readonly nodeId: string;
  readonly caret: number;
}

/** Where a dragged row will land, relative to the row under the pointer. */
export type OutlineDropZone = "before" | "inside" | "after" | "end";

interface DropTarget {
  readonly rowId: string | null;
  readonly zone: OutlineDropZone;
}

interface DragState {
  readonly nodeId: string;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  active: boolean;
}

const DRAG_THRESHOLD_PX = 4;

export interface OutlineViewProps {
  readonly nodes: readonly OutlineViewNode[];
  readonly parentId: string | null;
  readonly onDrillDown: (nodeId: string) => void;
  readonly onEditContent: (nodeId: string, content: string) => void;
  readonly onToggleComplete: (nodeId: string, isComplete: boolean) => void;
  /** Creates a node and returns its id. Enables Enter to add rows. */
  readonly onCreateNode?: (
    parentId: string | null,
    index: number,
    content: string,
  ) => string | undefined;
  /** Enables Tab to nest a row under the row above it. */
  readonly onIndent?: (nodeId: string) => void;
  /** Enables Shift+Tab to move a row out one level. */
  readonly onOutdent?: (nodeId: string) => void;
  /**
   * Enables Backspace at the start of a row to remove it (its children are
   * expected to move up into its place).
   */
  readonly onDelete?: (nodeId: string) => void;
  /** Called when the cursor leaves the first row upwards (e.g. to the title). */
  readonly onExitTop?: () => void;
  /**
   * Enables dragging a row by its bullet. `index` counts the new parent's
   * children with the moved row left out.
   */
  readonly onMoveNode?: (
    nodeId: string,
    parentId: string | null,
    index: number,
  ) => void;
  /** Ask the view to focus a row (e.g. after the parent created it). */
  readonly focusRequest?: OutlineFocusRequest | null;
}

export function OutlineView({
  nodes,
  parentId,
  onDrillDown,
  onEditContent,
  onToggleComplete,
  onCreateNode,
  onIndent,
  onOutdent,
  onDelete,
  onExitTop,
  onMoveNode,
  focusRequest,
}: OutlineViewProps) {
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [pendingFocus, setPendingFocus] = useState<OutlineFocusRequest | null>(
    null,
  );
  const inputRefs = useRef(new Map<string, HTMLInputElement>());
  const treeRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    if (focusRequest) {
      setPendingFocus(focusRequest);
    }
  }, [focusRequest]);

  useLayoutEffect(() => {
    if (!pendingFocus) {
      return;
    }
    const input = inputRefs.current.get(pendingFocus.nodeId);
    if (!input) {
      // The row may not be rendered yet; try again on the next render.
      return;
    }
    input.focus();
    const caret = Math.min(pendingFocus.caret, input.value.length);
    input.setSelectionRange(caret, caret);
    setPendingFocus(null);
  });

  function childrenOf(currentParentId: string | null): OutlineViewNode[] {
    return nodes
      .filter((node) => node.parentId === currentParentId)
      .sort((left, right) =>
        left.order < right.order ? -1 : left.order > right.order ? 1 : 0,
      );
  }

  function hasChildren(nodeId: string): boolean {
    return nodes.some((candidate) => candidate.parentId === nodeId);
  }

  function isExpanded(nodeId: string): boolean {
    return hasChildren(nodeId) && !collapsedNodeIds.has(nodeId);
  }

  function setCollapsed(id: string, collapsed: boolean) {
    setCollapsedNodeIds((current) => {
      if (current.has(id) === collapsed) {
        return current;
      }
      const next = new Set(current);
      if (collapsed) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  function toggleNode(id: string) {
    setCollapsed(id, !collapsedNodeIds.has(id));
  }

  function isSelfOrDescendant(candidateId: string, ancestorId: string): boolean {
    let current: string | null = candidateId;
    while (current !== null) {
      if (current === ancestorId) {
        return true;
      }
      current = nodes.find((node) => node.id === current)?.parentId ?? null;
    }
    return false;
  }

  function findDropTarget(x: number, y: number, dragId: string): DropTarget | null {
    const hit = document.elementFromPoint(x, y);
    const row = hit?.closest<HTMLElement>("[data-row-id]");
    const rowId = row?.dataset.rowId;
    if (row && rowId !== undefined && treeRef.current?.contains(row)) {
      if (isSelfOrDescendant(rowId, dragId)) {
        return null;
      }
      const rect = row.getBoundingClientRect();
      const ratio = (y - rect.top) / rect.height;
      const zone: OutlineDropZone =
        ratio < 0.3 ? "before" : ratio > 0.7 ? "after" : "inside";
      return { rowId, zone };
    }
    const tree = treeRef.current?.getBoundingClientRect();
    if (tree && y > tree.bottom && x >= tree.left && x <= tree.right) {
      return { rowId: null, zone: "end" };
    }
    return null;
  }

  function resolveDrop(
    target: DropTarget,
    dragId: string,
  ): { parentId: string | null; index: number } | null {
    const without = (list: OutlineViewNode[]) =>
      list.filter((node) => node.id !== dragId);
    if (target.zone === "end" || target.rowId === null) {
      return { parentId, index: without(childrenOf(parentId)).length };
    }
    const row = nodes.find((node) => node.id === target.rowId);
    if (!row) {
      return null;
    }
    if (target.zone === "inside") {
      return { parentId: row.id, index: without(childrenOf(row.id)).length };
    }
    if (target.zone === "after" && isExpanded(row.id)) {
      // Just below an open parent is visually its first child slot.
      return { parentId: row.id, index: 0 };
    }
    const siblings = without(childrenOf(row.parentId));
    const rowIndex = siblings.findIndex((node) => node.id === row.id);
    return {
      parentId: row.parentId,
      index: target.zone === "before" ? rowIndex : rowIndex + 1,
    };
  }

  function endDrag() {
    dragRef.current = null;
    setDraggingId(null);
    setDropTarget(null);
    setGhost(null);
  }

  function handleBulletPointerDown(
    event: PointerEvent<HTMLButtonElement>,
    node: OutlineViewNode,
  ) {
    if (!onMoveNode || event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      nodeId: node.id,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
  }

  function handleBulletPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (!drag.active) {
      const distance = Math.hypot(
        event.clientX - drag.startX,
        event.clientY - drag.startY,
      );
      if (distance < DRAG_THRESHOLD_PX) {
        return;
      }
      drag.active = true;
      setDraggingId(drag.nodeId);
    }
    event.preventDefault();
    setGhost({ x: event.clientX, y: event.clientY });
    setDropTarget(findDropTarget(event.clientX, event.clientY, drag.nodeId));
  }

  function handleBulletPointerUp(event: PointerEvent<HTMLButtonElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    if (drag.active) {
      suppressClickRef.current = true;
      const target = findDropTarget(event.clientX, event.clientY, drag.nodeId);
      const destination = target ? resolveDrop(target, drag.nodeId) : null;
      if (target && destination && onMoveNode) {
        if (target.zone === "inside" && target.rowId !== null) {
          setCollapsed(target.rowId, false);
        }
        onMoveNode(drag.nodeId, destination.parentId, destination.index);
      }
    }
    endDrag();
  }

  // Rows currently on screen, top to bottom, for arrow-key navigation.
  const visibleIds: string[] = [];
  function collectVisible(currentParentId: string | null) {
    for (const node of childrenOf(currentParentId)) {
      visibleIds.push(node.id);
      if (isExpanded(node.id)) {
        collectVisible(node.id);
      }
    }
  }
  collectVisible(parentId);

  function focusRow(nodeId: string | undefined, caret: number) {
    if (nodeId !== undefined) {
      setPendingFocus({ nodeId, caret });
    }
  }

  function commit(node: OutlineViewNode, value: string) {
    if (value !== node.content) {
      onEditContent(node.id, value);
    }
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLInputElement>,
    node: OutlineViewNode,
  ) {
    const input = event.currentTarget;
    const value = input.value;
    const caret = input.selectionStart ?? value.length;
    const siblings = childrenOf(node.parentId);
    const index = siblings.findIndex((sibling) => sibling.id === node.id);
    const visibleIndex = visibleIds.indexOf(node.id);

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!onCreateNode) {
        input.blur();
        return;
      }
      if (caret === 0 && value !== "") {
        // Cursor at the start: open an empty row above, keep editing here.
        commit(node, value);
        onCreateNode(node.parentId, index, "");
        focusRow(node.id, 0);
        return;
      }
      const before = value.slice(0, caret);
      const after = value.slice(caret);
      commit(node, before);
      const newId = isExpanded(node.id)
        ? onCreateNode(node.id, 0, after)
        : onCreateNode(node.parentId, index + 1, after);
      focusRow(newId, 0);
    } else if (event.key === "Tab") {
      event.preventDefault();
      if (event.shiftKey) {
        if (!onOutdent || node.parentId === parentId) {
          return;
        }
        commit(node, value);
        onOutdent(node.id);
      } else {
        const previous = siblings[index - 1];
        if (!onIndent || !previous) {
          return;
        }
        commit(node, value);
        setCollapsed(previous.id, false);
        onIndent(node.id);
      }
      focusRow(node.id, caret);
    } else if (
      event.key === "Backspace" &&
      onDelete &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0
    ) {
      const previousId = visibleIds[visibleIndex - 1];
      const previousValue =
        previousId === undefined
          ? ""
          : (inputRefs.current.get(previousId)?.value ??
            nodes.find((candidate) => candidate.id === previousId)?.content ??
            "");
      if (value !== "") {
        // Cursor at the start of a row with text: merge it into the row above.
        if (previousId === undefined) {
          return;
        }
        event.preventDefault();
        onEditContent(previousId, previousValue + value);
        onDelete(node.id);
        focusRow(previousId, previousValue.length);
        return;
      }
      event.preventDefault();
      const nextId = visibleIds[visibleIndex + 1];
      onDelete(node.id);
      if (previousId !== undefined) {
        focusRow(previousId, previousValue.length);
      } else if (onExitTop) {
        onExitTop();
      } else {
        focusRow(nextId, 0);
      }
    } else if (event.key === "ArrowUp" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      if (hasChildren(node.id)) {
        setCollapsed(node.id, true);
      }
    } else if (event.key === "ArrowDown" && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      setCollapsed(node.id, false);
    } else if (event.key === "ArrowUp") {
      const previousId = visibleIds[visibleIndex - 1];
      if (previousId !== undefined) {
        event.preventDefault();
        inputRefs.current.get(previousId)?.focus();
      } else if (onExitTop) {
        event.preventDefault();
        onExitTop();
      }
    } else if (event.key === "ArrowDown") {
      const nextId = visibleIds[visibleIndex + 1];
      if (nextId !== undefined) {
        event.preventDefault();
        inputRefs.current.get(nextId)?.focus();
      }
    } else if (event.key === "Escape") {
      input.value = node.content;
      input.blur();
    }
  }

  function renderNodes(currentParentId: string | null) {
    const children = childrenOf(currentParentId);
    if (children.length === 0) {
      return null;
    }

    return (
      <ul
        className="outline-tree"
        aria-label={currentParentId === parentId ? "Outline items" : undefined}
      >
        {children.map((node) => {
          const nodeHasChildren = hasChildren(node.id);
          const expanded = isExpanded(node.id);
          const label = node.content || "Untitled";
          return (
            <li key={node.id}>
              <div
                className="outline-row"
                data-row-id={node.id}
                data-dragging={draggingId === node.id ? "true" : undefined}
                data-drop={
                  dropTarget?.rowId === node.id ? dropTarget.zone : undefined
                }
              >
                {nodeHasChildren ? (
                  <button
                    type="button"
                    className="outline-expander"
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${label}`}
                    aria-expanded={expanded}
                    onClick={() => toggleNode(node.id)}
                  >
                    {expanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="outline-expander-spacer" aria-hidden="true" />
                )}
                <button
                  type="button"
                  className="outline-completion"
                  data-collapsed={nodeHasChildren && !expanded ? "true" : undefined}
                  aria-label={`Mark ${label} ${node.isComplete ? "incomplete" : "complete"}`}
                  aria-pressed={node.isComplete}
                  title={onMoveNode ? "Click to complete · drag to move" : undefined}
                  onClick={() => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      return;
                    }
                    onToggleComplete(node.id, !node.isComplete);
                  }}
                  onPointerDown={(event) => handleBulletPointerDown(event, node)}
                  onPointerMove={handleBulletPointerMove}
                  onPointerUp={handleBulletPointerUp}
                  onPointerCancel={endDrag}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && dragRef.current) {
                      endDrag();
                    }
                  }}
                >
                  <span aria-hidden="true">{node.isComplete ? "✓" : "•"}</span>
                </button>
                <input
                  key={`${node.id}:${node.content}`}
                  ref={(element) => {
                    if (element) {
                      inputRefs.current.set(node.id, element);
                    } else {
                      inputRefs.current.delete(node.id);
                    }
                  }}
                  className="outline-text"
                  data-complete={node.isComplete ? "true" : undefined}
                  aria-label={`Edit note ${label}`}
                  defaultValue={node.content}
                  onBlur={(event) => commit(node, event.currentTarget.value)}
                  onKeyDown={(event) => handleKeyDown(event, node)}
                />
                <button
                  type="button"
                  className="outline-drill"
                  aria-label={`Open ${label}`}
                  title="Zoom into this item"
                  onClick={() => onDrillDown(node.id)}
                >
                  ›
                </button>
              </div>
              {expanded && renderNodes(node.id)}
            </li>
          );
        })}
      </ul>
    );
  }

  const draggedNode =
    draggingId === null
      ? undefined
      : nodes.find((node) => node.id === draggingId);

  return (
    <div
      ref={treeRef}
      className="outline-root"
      data-drop-end={dropTarget?.zone === "end" ? "true" : undefined}
      data-dragging={draggingId !== null ? "true" : undefined}
    >
      {renderNodes(parentId)}
      {draggedNode && ghost && (
        <div
          className="outline-drag-ghost"
          aria-hidden="true"
          style={{ left: ghost.x + 12, top: ghost.y + 8 }}
        >
          {draggedNode.content || "Untitled"}
        </div>
      )}
    </div>
  );
}
