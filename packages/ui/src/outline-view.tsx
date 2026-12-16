import {
  defaultRangeExtractor,
  useWindowVirtualizer,
  type Range,
} from "@tanstack/react-virtual";
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

export interface OutlineViewNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly content: string;
  readonly order: string;
  readonly isComplete: boolean;
  /** Set on rows that stand for a file. */
  readonly attachmentId?: string;
}

/**
 * Shows only part of the outline, e.g. search results. Rows in `includeIds`
 * are shown with their ancestors (for context) and everything is expanded.
 */
export interface OutlineFilter {
  /** Rows to show (matches plus any the user is working on). */
  readonly includeIds: ReadonlySet<string>;
  /** Rows to highlight as matches. */
  readonly matchIds: ReadonlySet<string>;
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

interface VisibleRow {
  readonly node: OutlineViewNode;
  readonly depth: number;
}

/** Fixed row height; rows are single-line, so the list can be virtualized. */
export const OUTLINE_ROW_HEIGHT = 30;
const INDENT_PX = 24;
const DRAG_THRESHOLD_PX = 4;
const AUTO_SCROLL_EDGE_PX = 56;
const EMPTY: readonly OutlineViewNode[] = [];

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
  /**
   * Runs several of the callbacks above as one undoable step, e.g. the text
   * edit and new row that Enter makes. Without it each callback stands alone.
   */
  readonly runAsOneStep?: (work: () => void) => void;
  /** Ask the view to focus a row (e.g. after the parent created it). */
  readonly focusRequest?: OutlineFocusRequest | null;
  /** When set, show only these rows and their ancestors. */
  readonly filter?: OutlineFilter | null;
  /** Extra controls after a row's text, e.g. an attached file's chip. */
  readonly renderRowAccessory?: (node: OutlineViewNode) => ReactNode;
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
  runAsOneStep,
  focusRequest,
  filter = null,
  renderRowAccessory,
}: OutlineViewProps) {
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [pendingFocus, setPendingFocus] = useState<OutlineFocusRequest | null>(
    null,
  );
  const inputRefs = useRef(new Map<string, HTMLInputElement>());
  const listRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);
  const focusedIdRef = useRef<string | null>(null);
  const focusAttemptsRef = useRef(0);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const [scrollMargin, setScrollMargin] = useState(0);

  // ---- Tree index: built once per `nodes` array, not per lookup. ----------
  const index = useMemo(() => {
    const byId = new Map<string, OutlineViewNode>();
    const children = new Map<string | null, OutlineViewNode[]>();
    for (const node of nodes) {
      byId.set(node.id, node);
      const list = children.get(node.parentId);
      if (list) {
        list.push(node);
      } else {
        children.set(node.parentId, [node]);
      }
    }
    for (const list of children.values()) {
      list.sort((left, right) =>
        left.order < right.order
          ? -1
          : left.order > right.order
            ? 1
            : left.id < right.id
              ? -1
              : 1,
      );
    }
    return { byId, children };
  }, [nodes]);

  const childrenOf = useCallback(
    (currentParentId: string | null): readonly OutlineViewNode[] =>
      index.children.get(currentParentId) ?? EMPTY,
    [index],
  );

  const hasChildren = useCallback(
    (nodeId: string): boolean => (index.children.get(nodeId)?.length ?? 0) > 0,
    [index],
  );

  // With a filter: the included rows plus every ancestor, for context.
  const filterVisible = useMemo(() => {
    if (!filter) {
      return null;
    }
    const visible = new Set<string>();
    for (const id of filter.includeIds) {
      let current = index.byId.get(id);
      while (current && !visible.has(current.id)) {
        visible.add(current.id);
        current =
          current.parentId === null ? undefined : index.byId.get(current.parentId);
      }
    }
    return visible;
  }, [filter, index]);

  const visibleChildrenOf = useCallback(
    (currentParentId: string | null): readonly OutlineViewNode[] => {
      const children = childrenOf(currentParentId);
      return filterVisible
        ? children.filter((child) => filterVisible.has(child.id))
        : children;
    },
    [childrenOf, filterVisible],
  );

  const isExpanded = useCallback(
    (nodeId: string): boolean =>
      filterVisible
        ? visibleChildrenOf(nodeId).length > 0
        : hasChildren(nodeId) && !collapsedNodeIds.has(nodeId),
    [filterVisible, visibleChildrenOf, hasChildren, collapsedNodeIds],
  );

  // Rows on screen, top to bottom. Iterative so deep outlines can't overflow
  // the call stack.
  const rows = useMemo(() => {
    const result: VisibleRow[] = [];
    const stack: VisibleRow[] = [];
    const pushChildren = (id: string | null, depth: number) => {
      const children = visibleChildrenOf(id);
      for (let i = children.length - 1; i >= 0; i--) {
        stack.push({ node: children[i]!, depth });
      }
    };
    pushChildren(parentId, 0);
    while (stack.length > 0) {
      const row = stack.pop()!;
      result.push(row);
      if (isExpanded(row.node.id)) {
        pushChildren(row.node.id, row.depth + 1);
      }
    }
    return result;
  }, [visibleChildrenOf, isExpanded, parentId]);

  const rowIndexById = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, i) => map.set(row.node.id, i));
    return map;
  }, [rows]);

  // ---- Virtualization ------------------------------------------------------
  // Keep the focused and dragged rows mounted even when scrolled away, so the
  // caret, unsaved text and pointer capture are never lost.
  const rangeExtractor = useCallback(
    (range: Range) => {
      const indexes = defaultRangeExtractor(range);
      for (const id of [focusedIdRef.current, dragRef.current?.nodeId]) {
        const pinned = id ? rowIndexById.get(id) : undefined;
        if (pinned !== undefined && !indexes.includes(pinned)) {
          indexes.push(pinned);
        }
      }
      return indexes.sort((left, right) => left - right);
    },
    [rowIndexById],
  );

  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => OUTLINE_ROW_HEIGHT,
    overscan: 12,
    scrollMargin,
    rangeExtractor,
    getItemKey: (i) => rows[i]?.node.id ?? i,
  });

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) {
      return;
    }
    const offset = list.getBoundingClientRect().top + window.scrollY;
    if (Math.abs(offset - scrollMargin) > 0.5) {
      setScrollMargin(offset);
    }
  });

  // ---- Focus ---------------------------------------------------------------
  useLayoutEffect(() => {
    if (focusRequest) {
      focusAttemptsRef.current = 0;
      setPendingFocus(focusRequest);
    }
  }, [focusRequest]);

  useLayoutEffect(() => {
    if (!pendingFocus) {
      return;
    }
    const input = inputRefs.current.get(pendingFocus.nodeId);
    if (input) {
      input.focus();
      const caret = Math.min(pendingFocus.caret, input.value.length);
      input.setSelectionRange(caret, caret);
      setPendingFocus(null);
      return;
    }
    const rowIndex = rowIndexById.get(pendingFocus.nodeId);
    const nodeExists = index.byId.has(pendingFocus.nodeId);
    if (focusAttemptsRef.current > 5 || (nodeExists && rowIndex === undefined)) {
      // Hidden inside a collapsed row, or never appeared: give up quietly so
      // it can't steal focus later.
      setPendingFocus(null);
      return;
    }
    focusAttemptsRef.current += 1;
    if (rowIndex !== undefined) {
      // Off screen: scroll it in; the next render mounts it and we retry.
      virtualizer.scrollToIndex(rowIndex, { align: "auto" });
    }
  });

  function focusRow(nodeId: string | undefined, caret: number) {
    if (nodeId !== undefined) {
      focusAttemptsRef.current = 0;
      setPendingFocus({ nodeId, caret });
    }
  }

  // ---- Collapse ------------------------------------------------------------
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

  // ---- Editing -------------------------------------------------------------
  const step = runAsOneStep ?? ((work: () => void) => work());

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
    const siblingIndex = siblings.findIndex((sibling) => sibling.id === node.id);
    const visibleIndex = rowIndexById.get(node.id) ?? -1;
    const previousId = rows[visibleIndex - 1]?.node.id;
    const nextId = rows[visibleIndex + 1]?.node.id;

    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (!onCreateNode) {
        input.blur();
        return;
      }
      // Undo history: the typing is one step, the new row another.
      commit(node, value);
      if (caret === 0 && value !== "") {
        // Cursor at the start: open an empty row above, keep editing here.
        onCreateNode(node.parentId, siblingIndex, "");
        focusRow(node.id, 0);
        return;
      }
      const before = value.slice(0, caret);
      const after = value.slice(caret);
      let newId: string | undefined;
      // Splitting a row is a single step: undo rejoins it.
      step(() => {
        if (after !== "") {
          onEditContent(node.id, before);
        }
        newId = isExpanded(node.id)
          ? onCreateNode(node.id, 0, after)
          : onCreateNode(node.parentId, siblingIndex + 1, after);
      });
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
        const previousSibling = siblings[siblingIndex - 1];
        if (!onIndent || !previousSibling) {
          return;
        }
        setCollapsed(previousSibling.id, false);
        commit(node, value);
        onIndent(node.id);
      }
      focusRow(node.id, caret);
    } else if (
      event.key === "Backspace" &&
      onDelete &&
      input.selectionStart === 0 &&
      input.selectionEnd === 0
    ) {
      const previousValue =
        previousId === undefined
          ? ""
          : (inputRefs.current.get(previousId)?.value ??
            index.byId.get(previousId)?.content ??
            "");
      if (value !== "") {
        // Cursor at the start of a row with text: merge it into the row above.
        // A file row's text is the file's label, so it never merges.
        if (
          previousId === undefined ||
          node.attachmentId !== undefined ||
          index.byId.get(previousId)?.attachmentId !== undefined
        ) {
          return;
        }
        event.preventDefault();
        commit(node, value);
        step(() => {
          onEditContent(previousId, previousValue + value);
          onDelete(node.id);
        });
        focusRow(previousId, previousValue.length);
        return;
      }
      event.preventDefault();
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
      if (previousId !== undefined) {
        event.preventDefault();
        focusRow(previousId, caret);
      } else if (onExitTop) {
        event.preventDefault();
        onExitTop();
      }
    } else if (event.key === "ArrowDown") {
      if (nextId !== undefined) {
        event.preventDefault();
        focusRow(nextId, caret);
      }
    } else if (event.key === "Escape") {
      input.value = node.content;
      input.blur();
    }
  }

  // ---- Drag and drop -------------------------------------------------------
  function isSelfOrDescendant(candidateId: string, ancestorId: string): boolean {
    let current: string | null = candidateId;
    while (current !== null) {
      if (current === ancestorId) {
        return true;
      }
      current = index.byId.get(current)?.parentId ?? null;
    }
    return false;
  }

  function findDropTarget(x: number, y: number, dragId: string): DropTarget | null {
    const hit = document.elementFromPoint(x, y);
    // The indent gap belongs to the row's wrapper, so look up from there.
    const row = hit
      ?.closest(".outline-item")
      ?.querySelector<HTMLElement>("[data-row-id]");
    const rowId = row?.dataset.rowId;
    if (row && rowId !== undefined && listRef.current?.contains(row)) {
      if (isSelfOrDescendant(rowId, dragId)) {
        return null;
      }
      const rect = row.getBoundingClientRect();
      const ratio = (y - rect.top) / rect.height;
      const zone: OutlineDropZone =
        ratio < 0.3 ? "before" : ratio > 0.7 ? "after" : "inside";
      return { rowId, zone };
    }
    const list = listRef.current?.getBoundingClientRect();
    if (list && y > list.bottom && x >= list.left && x <= list.right) {
      return { rowId: null, zone: "end" };
    }
    return null;
  }

  function resolveDrop(
    target: DropTarget,
    dragId: string,
  ): { parentId: string | null; index: number } | null {
    const without = (list: readonly OutlineViewNode[]) =>
      list.filter((node) => node.id !== dragId);
    if (target.zone === "end" || target.rowId === null) {
      return { parentId, index: without(childrenOf(parentId)).length };
    }
    const row = index.byId.get(target.rowId);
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
    // Scroll the page when dragging near the top or bottom edge.
    if (event.clientY < AUTO_SCROLL_EDGE_PX) {
      window.scrollBy(0, -OUTLINE_ROW_HEIGHT);
    } else if (event.clientY > window.innerHeight - AUTO_SCROLL_EDGE_PX) {
      window.scrollBy(0, OUTLINE_ROW_HEIGHT);
    }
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

  // ---- Render --------------------------------------------------------------
  function renderRow({ node, depth }: VisibleRow) {
    const nodeHasChildren = hasChildren(node.id);
    const expanded = isExpanded(node.id);
    const label = node.content || "Untitled";
    return (
      <div
        className="outline-row"
        data-row-id={node.id}
        data-dragging={draggingId === node.id ? "true" : undefined}
        data-drop={dropTarget?.rowId === node.id ? dropTarget.zone : undefined}
        data-match={filter?.matchIds.has(node.id) ? "true" : undefined}
        data-context={
          filter && !filter.includeIds.has(node.id) ? "true" : undefined
        }
        style={{ marginLeft: depth * INDENT_PX }}
      >
        {nodeHasChildren && !filter ? (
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
          data-node-id={node.id}
          data-complete={node.isComplete ? "true" : undefined}
          aria-label={`Edit note ${label}`}
          defaultValue={node.content}
          onFocus={() => {
            focusedIdRef.current = node.id;
          }}
          onBlur={(event) => {
            if (focusedIdRef.current === node.id) {
              focusedIdRef.current = null;
            }
            commit(node, event.currentTarget.value);
          }}
          onKeyDown={(event) => handleKeyDown(event, node)}
        />
        {renderRowAccessory?.(node)}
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
    );
  }

  const draggedNode =
    draggingId === null ? undefined : index.byId.get(draggingId);

  return (
    <div
      className="outline-root"
      data-drop-end={dropTarget?.zone === "end" ? "true" : undefined}
      data-dragging={draggingId !== null ? "true" : undefined}
    >
      <div
        ref={listRef}
        role="list"
        aria-label="Outline items"
        className="outline-list"
        style={{ height: virtualizer.getTotalSize() }}
      >
        {virtualizer.getVirtualItems().map((item) => {
          const row = rows[item.index];
          if (!row) {
            return null;
          }
          return (
            <div
              key={item.key}
              role="listitem"
              aria-level={row.depth + 1}
              className="outline-item"
              style={{
                height: OUTLINE_ROW_HEIGHT,
                transform: `translateY(${item.start - scrollMargin}px)`,
              }}
            >
              {renderRow(row)}
            </div>
          );
        })}
      </div>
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
