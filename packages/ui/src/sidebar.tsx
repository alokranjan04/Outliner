import { useState, type FormEvent } from "react";

export interface SidebarSpace {
  readonly id: string;
  readonly name: string;
}

export interface SidebarNode {
  readonly id: string;
  readonly parentId: string | null;
  readonly content: string;
}

export interface SidebarProps {
  readonly spaces: readonly SidebarSpace[];
  readonly activeSpaceId: string | null;
  readonly nodes: readonly SidebarNode[];
  readonly currentNodeId: string | null;
  readonly onSelectSpace: (spaceId: string) => void;
  readonly onCreateSpace: (name: string) => void;
  readonly onNavigateToNode: (nodeId: string) => void;
}

export function Sidebar({
  spaces,
  activeSpaceId,
  nodes,
  currentNodeId,
  onSelectSpace,
  onCreateSpace,
  onNavigateToNode,
}: SidebarProps) {
  const [newSpaceName, setNewSpaceName] = useState("");
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<ReadonlySet<string>>(
    new Set(),
  );

  function toggleNode(id: string) {
    setCollapsedNodeIds((collapsed) => {
      const next = new Set(collapsed);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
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
    const children = nodes.filter((node) => node.parentId === parentId);
    if (children.length === 0) {
      return null;
    }

    return (
      <ul className="sidebar-node-list">
        {children.map((node) => {
          const hasChildren = nodes.some(
            (candidate) => candidate.parentId === node.id,
          );
          const expanded = hasChildren && !collapsedNodeIds.has(node.id);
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
