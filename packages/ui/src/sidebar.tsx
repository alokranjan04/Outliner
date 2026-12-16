import { useEffect, useMemo, useState, type FormEvent } from "react";

/** Children shown per parent before a "Show more" button. */
const CHILD_PAGE_SIZE = 100;

export interface SidebarSpace {
  readonly id: string;
  readonly name: string;
}

export interface SidebarNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly content: string;
}

export interface SidebarTag {
  readonly label: string;
  readonly count: number;
}

export interface SidebarProps {
  readonly spaces: readonly SidebarSpace[];
  readonly activeSpaceId: string | null;
  readonly nodes: readonly SidebarNode[];
  readonly currentNodeId: string | null;
  readonly onSelectSpace: (spaceId: string) => void;
  readonly onCreateSpace: (name: string) => void;
  readonly onNavigateToNode: (nodeId: string) => void;
  /** Tags in the active Space; shows a Tags section when given. */
  readonly tags?: readonly SidebarTag[];
  /** The tag currently filtering the outline, if any. */
  readonly activeTag?: string | null;
  readonly onSelectTag?: (label: string) => void;
}

export function Sidebar({
  spaces,
  activeSpaceId,
  nodes,
  currentNodeId,
  onSelectSpace,
  onCreateSpace,
  onNavigateToNode,
  tags,
  activeTag = null,
  onSelectTag,
}: SidebarProps) {
  const [newSpaceName, setNewSpaceName] = useState("");
  const index = useMemo(() => {
    const byId = new Map<string, SidebarNode>();
    const children = new Map<string | null, SidebarNode[]>();
    for (const node of nodes) {
      byId.set(node.id, node);
      const list = children.get(node.parentId);
      if (list) {
        list.push(node);
      } else {
        children.set(node.parentId, [node]);
      }
    }
    return { byId, children };
  }, [nodes]);

  function ancestorsOf(nodeId: string | null): string[] {
    const ids: string[] = [];
    const seen = new Set<string>();
    let current = nodeId === null ? undefined : index.byId.get(nodeId);
    while (current?.parentId && !seen.has(current.parentId)) {
      seen.add(current.parentId);
      ids.push(current.parentId);
      current = index.byId.get(current.parentId);
    }
    return ids;
  }

  // Start collapsed (large outlines stay light) but always reveal the path to
  // where the user is.
  const [expandedNodeIds, setExpandedNodeIds] = useState<ReadonlySet<string>>(
    () => new Set(ancestorsOf(currentNodeId)),
  );
  const [shownCounts, setShownCounts] = useState<ReadonlyMap<string, number>>(
    new Map(),
  );

  useEffect(() => {
    const path = ancestorsOf(currentNodeId);
    if (path.some((id) => !expandedNodeIds.has(id))) {
      setExpandedNodeIds((expanded) => new Set([...expanded, ...path]));
    }
    // Only react to navigation, not to every toggle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentNodeId, index]);

  function toggleNode(id: string) {
    setExpandedNodeIds((expanded) => {
      const next = new Set(expanded);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function showMore(key: string) {
    setShownCounts((counts) => {
      const next = new Map(counts);
      next.set(key, (counts.get(key) ?? CHILD_PAGE_SIZE) + CHILD_PAGE_SIZE * 5);
      return next;
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newSpaceName.trim();
    if (name === "") {
      return;
    }
    onCreateSpace(name);
    setNewSpaceName("");
  }

  function renderNodes(parentId: string | null) {
    const allChildren = index.children.get(parentId) ?? [];
    if (allChildren.length === 0) {
      return null;
    }
    const key = parentId ?? "";
    const limit = shownCounts.get(key) ?? CHILD_PAGE_SIZE;
    const children = allChildren.slice(0, limit);
    const hidden = allChildren.length - children.length;

    return (
      <ul className="sidebar-node-list">
        {children.map((node) => {
          const hasChildren = (index.children.get(node.id)?.length ?? 0) > 0;
          const expanded = hasChildren && expandedNodeIds.has(node.id);
          return (
            <li key={node.id}>
              <div className="sidebar-node-row">
                {hasChildren ? (
                  <button
                    type="button"
                    className="sidebar-node-toggle"
                    aria-label={`${expanded ? "Collapse" : "Expand"} ${node.content}`}
                    aria-expanded={expanded}
                    onClick={() => toggleNode(node.id)}
                  >
                    {expanded ? "▾" : "▸"}
                  </button>
                ) : (
                  <span className="sidebar-node-spacer" aria-hidden="true" />
                )}
                <button
                  type="button"
                  className="sidebar-node-link"
                  aria-current={currentNodeId === node.id ? "location" : undefined}
                  onClick={() => onNavigateToNode(node.id)}
                >
                  {node.content || "Untitled"}
                </button>
              </div>
              {expanded && renderNodes(node.id)}
            </li>
          );
        })}
        {hidden > 0 && (
          <li>
            <button
              type="button"
              className="sidebar-show-more"
              onClick={() => showMore(key)}
            >
              Show {Math.min(hidden, CHILD_PAGE_SIZE * 5).toLocaleString()} more…
            </button>
          </li>
        )}
      </ul>
    );
  }

  return (
    <aside aria-label="Space navigation">
      <h2>Spaces</h2>
      {spaces.length === 0 ? (
        <p>No spaces yet</p>
      ) : (
        <nav aria-label="Spaces">
          <ul>
            {spaces.map((space) => (
              <li key={space.id}>
                <button
                  type="button"
                  aria-pressed={space.id === activeSpaceId}
                  onClick={() => onSelectSpace(space.id)}
                >
                  {space.name}
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {activeSpaceId !== null && (
        <nav aria-label="Outline tree" className="sidebar-outline-tree">
          {nodes.length === 0 ? (
            <p className="sidebar-empty">No nodes yet</p>
          ) : (
            renderNodes(null)
          )}
        </nav>
      )}
      {activeSpaceId !== null && tags && tags.length > 0 && (
        <nav aria-label="Tags" className="sidebar-tags">
          <h3>Tags</h3>
          <ul>
            {tags.map((tag) => (
              <li key={tag.label}>
                <button
                  type="button"
                  className="sidebar-tag"
                  aria-pressed={activeTag === tag.label}
                  aria-label={`#${tag.label}, ${tag.count} ${tag.count === 1 ? "item" : "items"}`}
                  onClick={() => onSelectTag?.(tag.label)}
                >
                  <span className="sidebar-tag-label">#{tag.label}</span>
                  <span className="sidebar-tag-count" aria-hidden="true">
                    {tag.count.toLocaleString()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <form onSubmit={handleSubmit}>
        <label htmlFor="new-space-name">New space</label>
        <input
          id="new-space-name"
          value={newSpaceName}
          onChange={(event) => setNewSpaceName(event.currentTarget.value)}
        />
        <button
          type="submit"
          aria-label="Add space"
          disabled={newSpaceName.trim() === ""}
        >
          +
        </button>
      </form>
    </aside>
  );
}
